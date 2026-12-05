import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { log } from './log.js';

const CODES: Partial<Record<number, string>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
};

/** Erro de contrato: o código é uma constante do próprio código-fonte. */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
  ) {
    super(code, status);
  }
}

/**
 * Toda falha vira `{"error":{"code":...}}`. Mensagens de exceção nunca são repassadas nem
 * registradas: a de `JSON.parse`, por exemplo, cita trechos do corpo recebido.
 */
@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const code =
      exception instanceof ApiException ? exception.code : (CODES[status] ?? 'INTERNAL_ERROR');
    if (code === 'INTERNAL_ERROR') log('unexpectedError');
    if (response.headersSent) {
      response.end();
      return;
    }
    response.setHeader('Cache-Control', 'no-store');
    response.status(status).json({ error: { code } });
  }
}
