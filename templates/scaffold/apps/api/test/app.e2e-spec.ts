import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';

// 需要真实的 MySQL 与 Redis（docker compose 或 CI services），并已执行 prisma migrate。
describe('API (e2e)', () => {
  let app: NestExpressApplication;
  let server: App;
  const origin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health reports MySQL and Redis', async () => {
    const res = await request(server).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', mysql: true, redis: true });
  });

  it('GET /api/me rejects anonymous requests', async () => {
    await request(server).get('/api/me').expect(401);
  });

  it('sign-up creates a session that /api/me accepts', async () => {
    const agent = request.agent(server);
    const email = `e2e-${randomUUID()}@example.com`;
    await agent
      .post('/api/auth/sign-up/email')
      .set('Origin', origin)
      .send({ email, password: 'password1234', name: 'E2E' })
      .expect(200);
    const me = await agent.get('/api/me').expect(200);
    expect(me.body).toMatchObject({ email, name: 'E2E' });
  });

  it('rejects auth requests from an untrusted origin', async () => {
    await request(server)
      .post('/api/auth/sign-in/email')
      .set('Origin', 'http://untrusted.test')
      .send({ email: 'nobody@example.com', password: 'password1234' })
      .expect(403);
  });
});
