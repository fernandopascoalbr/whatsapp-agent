import type { IncomingMessage } from 'node:http';
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { sameSecret } from '../../shared/secrets.js';
import { STORAGE, type Storage } from '../../storage/index.js';
import { Public, stored } from '../accounts/index.js';

export const WEBHOOK_PATH = '/webhooks/evolution';

const EVENT = /^[a-z]+([._-][a-z]+)*$/;

export const requireWebhookSecret =
  (secret: string) => (request: Request, _response: Response, next: NextFunction) => {
    const given = request.headers['x-webhook-secret'];
    if (typeof given !== 'string' || !sameSecret(given, secret)) {
      return next(new ApiException(401, 'UNAUTHORIZED'));
    }
    next();
  };

export function isWebhookJson(request: IncomingMessage): boolean {
  const [path] = (request.url ?? '').split('?');
  const type = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  return path?.toLowerCase().replace(/\/$/, '') === WEBHOOK_PATH && type === 'application/json';
}

/**
 * Lê somente o necessário para validar. `data` tem apenas o tipo conferido; `sender`, `apikey`,
 * `server_url` e `destination` nunca são lidos. Nada do corpo é guardado ou registrado.
 */
function eventOf(body: unknown): string {
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    const { event, instance, data, date_time: dateTime } = body as Record<string, unknown>;
    if (
      typeof event === 'string' &&
      event.length <= 64 &&
      EVENT.test(event) &&
      instance === 'operator' &&
      typeof data === 'object' &&
      data !== null &&
      typeof dateTime === 'string'
    ) {
      return event;
    }
  }
  throw new ApiException(400, 'BAD_REQUEST');
}

/** Sem conta: a origem é autenticada pelo segredo do aviso, antes de ler o corpo. */
@Public()
@Controller(WEBHOOK_PATH)
export class WebhookController {
  constructor(@Inject(STORAGE) private readonly storage: Storage) {}

  /** Só confirma depois de registrado (FR-024). Nada é guardado para gravar mais tarde. */
  @Post()
  @HttpCode(200)
  async receive(@Body() body: unknown): Promise<void> {
    const event = eventOf(body);
    await stored(() => this.storage.recordNotice(event));
  }
}
