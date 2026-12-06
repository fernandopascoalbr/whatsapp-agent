import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { requireOwnRequest } from './features/accounts/index.js';
import { isWebhookJson, requireWebhookSecret, WEBHOOK_PATH } from './features/notices/index.js';
import { loadConfig } from './shared/config.js';
import { SafeExceptionFilter } from './shared/safe-exception.filter.js';
import type { Storage } from './storage/index.js';

/** Monta a aplicação sem escutar porta, para os testes usarem a mesma composição da execução. */
export async function createApp(
  env: NodeJS.ProcessEnv = process.env,
  storage?: Storage,
): Promise<NestExpressApplication> {
  const config = loadConfig(env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config, storage), {
    // Os logs do NestJS ficam desligados: o backend registra somente mensagens constantes.
    logger: false,
    abortOnError: false,
    bodyParser: false,
  });
  app.disable('x-powered-by');
  app.use('/api', (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', requireOwnRequest);
  // O segredo do aviso é conferido antes de interpretar o corpo.
  app.use(WEBHOOK_PATH, requireWebhookSecret(config.webhookSecret));
  // O limite maior vale só para a rota do aviso; o segundo leitor ignora o corpo já lido.
  app.useBodyParser('json', { limit: '24mb', type: isWebhookJson });
  app.useBodyParser('json', { limit: '16kb' });
  app.useGlobalFilters(new SafeExceptionFilter());
  return app;
}
