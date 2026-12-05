import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { Operator } from './operator.js';
import { ApiException } from '../../shared/safe-exception.filter.js';

export const COOKIE = 'operator_session';

export function sessionToken(request: Request): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE) return value;
  }
  return undefined;
}

@Injectable()
export class OperatorGuard implements CanActivate {
  constructor(@Inject(Operator) private readonly operator: Operator) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.operator.isActive(sessionToken(request))) {
      throw new ApiException(401, 'UNAUTHORIZED');
    }
    return true;
  }
}

/**
 * Requisições que alteram estado exigem um cabeçalho próprio e corpo JSON: cookies não distinguem
 * portas de `localhost`, e outra página não consegue enviar esse cabeçalho sem CORS.
 */
export function requireOwnRequest(request: Request, _response: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next();
  const { headers } = request;
  const hasBody =
    headers['transfer-encoding'] !== undefined || Number(headers['content-length'] ?? 0) > 0;
  const type = (headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
  if (headers['x-requested-with'] !== 'whatsapp-agent' || (hasBody && type !== 'application/json')) {
    return next(new ApiException(403, 'FORBIDDEN'));
  }
  next();
}
