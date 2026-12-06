import { z } from 'zod';

// 启动时校验全部环境变量；缺失或格式错误时应用拒绝启动。
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().startsWith('mysql://'),
  REDIS_URL: z.string().startsWith('redis'),
  BETTER_AUTH_SECRET: z.string().min(32),
  // 浏览器访问的公开地址。Web 通过 Next rewrites 代理 /api，所以这里是 Web 的地址。
  BETTER_AUTH_URL: z.url(),
  WEB_ORIGIN: z.url(),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error('Invalid environment variables:\n' + z.prettifyError(result.error));
  }
  return result.data;
}
