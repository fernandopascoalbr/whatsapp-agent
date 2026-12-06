// Negação por padrão (FR-011 a FR-014): rota sem declaração exige administrador com senha
// definitiva. Cada exceção é declarada na própria rota.
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { type Access, AccessService } from './access.service.js';

export const COOKIE = 'account_session';

const LEVEL = 'access-level';
type Level = 'public' | 'signed-in' | 'own';

/** Sem login. */
export const Public = () => SetMetadata(LEVEL, 'public' satisfies Level);
/** Qualquer conta autenticada, inclusive com senha provisória. */
export const SignedIn = () => SetMetadata(LEVEL, 'signed-in' satisfies Level);
/** Toda conta ativa com senha definitiva, somente sobre o que é dela: a rota usa o acesso. */
export const OwnAccount = () => SetMetadata(LEVEL, 'own' satisfies Level);

const SCREEN_FREE = 'screen-free';
/** Dispensa `x-account-name`: a rota que diz à tela qual é a conta. */
export const WithoutScreenAccount = () => SetMetadata(SCREEN_FREE, true);

export const ACCOUNT_HEADER = 'x-account-name';

type Authenticated = Request & { access?: Access };

/** O acesso do pedido, conferido pela guarda. Só existe em rota que não é pública. */
export const CurrentAccess = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<Authenticated>().access,
);

function accessToken(request: Request): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE) return value;
  }
  return undefined;
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AccessService) private readonly accesses: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const level = this.reflector.getAllAndOverride<Level | undefined>(LEVEL, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (level === 'public') return true;
    const request = context.switchToHttp().getRequest<Authenticated>();
    const token = accessToken(request);
    const access = token ? await this.accesses.find(token) : undefined;
    if (!access) throw new ApiException(401, 'UNAUTHORIZED');
    request.access = access;
    // A tela mostra uma conta: se o acesso é de outra, nada é lido nem alterado (FR-005, FR-006).
    const free = this.reflector.getAllAndOverride<boolean | undefined>(SCREEN_FREE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!free && request.headers[ACCOUNT_HEADER] !== access.account.name) {
      throw new ApiException(409, 'ACCOUNT_CHANGED');
    }
    if (level === 'signed-in') return true;
    if (access.account.mustChangePassword) {
      throw new ApiException(403, 'PASSWORD_CHANGE_REQUIRED');
    }
    if (level === 'own') return true;
    // A recusa por papel vem antes de qualquer busca: não revela o que existe.
    if (access.account.role !== 'administrator') throw new ApiException(403, 'FORBIDDEN');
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
