import { prismaAdapter } from '@better-auth/prisma-adapter';
import { redisStorage } from '@better-auth/redis-storage';
import { betterAuth } from 'better-auth';
import type { Redis } from 'ioredis';
import type { PrismaService } from '../prisma/prisma.service.js';

export interface AuthOptions {
  secret: string;
  baseURL: string;
  webOrigin: string;
  production: boolean;
}

export function createAuth(options: AuthOptions, prisma: PrismaService, redis: Redis) {
  return betterAuth({
    secret: options.secret,
    baseURL: options.baseURL,
    basePath: '/api/auth',
    trustedOrigins: [options.webOrigin],
    database: prismaAdapter(prisma, { provider: 'mysql' }),
    // 会话以 MySQL 为准，Redis 作为缓存与限流存储。
    secondaryStorage: redisStorage({ client: redis, keyPrefix: 'auth:' }),
    session: { storeSessionInDatabase: true },
    rateLimit: { enabled: options.production, storage: 'secondary-storage' },
    emailAndPassword: { enabled: true },
    // better-auth 在 NODE_ENV=test 时默认跳过 Origin/CSRF 校验；显式开启，让测试覆盖与生产相同的行为。
    advanced: { disableOriginCheck: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;
