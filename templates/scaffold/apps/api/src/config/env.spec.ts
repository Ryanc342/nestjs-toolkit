import { validateEnv } from './env.js';

const valid = {
  DATABASE_URL: 'mysql://app:app@127.0.0.1:3306/app',
  REDIS_URL: 'redis://127.0.0.1:6379',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:3000',
  WEB_ORIGIN: 'http://localhost:3000',
};

describe('validateEnv', () => {
  it('applies defaults to a valid environment', () => {
    expect(validateEnv(valid)).toMatchObject({ NODE_ENV: 'development', PORT: 3001 });
  });

  it('rejects a short auth secret and a non-MySQL database URL', () => {
    expect(() =>
      validateEnv({ ...valid, BETTER_AUTH_SECRET: 'short', DATABASE_URL: 'postgres://x' }),
    ).toThrow(/BETTER_AUTH_SECRET[\s\S]*DATABASE_URL|DATABASE_URL[\s\S]*BETTER_AUTH_SECRET/);
  });
});
