import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { loadConfig } from './config.js';
import { requireOwnRequest } from './operator.guard.js';
import { SafeExceptionFilter } from './safe-exception.filter.js';

/** Monta a aplicação sem escutar porta, para os testes usarem a mesma composição da execução. */
export async function createApp(env: NodeJS.ProcessEnv = process.env): Promise<NestExpressApplication> {
  const config = loadConfig(env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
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
  app.useBodyParser('json', { limit: '16kb' });
  app.useGlobalFilters(new SafeExceptionFilter());
  return app;
}
