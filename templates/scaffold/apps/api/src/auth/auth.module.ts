import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';
import { AUTH } from './auth.constants.js';
import { createAuth } from './auth.js';
import { MeController } from './me.controller.js';
import { SessionGuard } from './session.guard.js';

@Global()
@Module({
  controllers: [MeController],
  providers: [
    {
      provide: AUTH,
      inject: [ConfigService, PrismaService, REDIS],
      useFactory: (config: ConfigService<Env, true>, prisma: PrismaService, redis: Redis) =>
        createAuth(
          {
            secret: config.get('BETTER_AUTH_SECRET', { infer: true }),
            baseURL: config.get('BETTER_AUTH_URL', { infer: true }),
            webOrigin: config.get('WEB_ORIGIN', { infer: true }),
            production: config.get('NODE_ENV', { infer: true }) === 'production',
          },
          prisma,
          redis,
        ),
    },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [AUTH],
})
export class AuthModule {}
