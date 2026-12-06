import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { AUTH } from './auth/auth.constants.js';
import type { Auth } from './auth/auth.js';

/**
 * 应用级 HTTP 配置，main.ts 与 e2e 测试共用。
 * better-auth 必须在 JSON body parser 之前挂载，所以创建应用时要传 { bodyParser: false }。
 */
export function configureApp(app: NestExpressApplication): INestApplication {
  const auth = app.get<Auth>(AUTH);
  app.getHttpAdapter().getInstance().all('/api/auth/*splat', toNodeHandler(auth));
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  return app;
}
