import 'reflect-metadata';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../app.module.js';
import { configureApp } from '../configure-app.js';
import { APP_CONFIG, loadConfig, type AppConfig } from '../config/config.js';

async function startApp(overrides: Partial<AppConfig> = {}): Promise<INestApplication<Server>> {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue({ ...loadConfig(), ...overrides })
    .compile();
  const app = module.createNestApplication<INestApplication<Server>>({ logger: false });
  configureApp(app);
  return app.init();
}

describe('health endpoints', () => {
  describe('with database and Redis running', () => {
    let app: INestApplication<Server>;
    beforeAll(async () => {
      app = await startApp();
    });
    afterAll(() => app.close());

    it('GET /health/live is ok', async () => {
      await request(app.getHttpServer())
        .get('/api/health/live')
        .expect(200, { status: 'ok', service: 'api' });
    });

    it('GET /health/ready reports both dependencies up', async () => {
      // Redis connects in the background; give it a moment after startup.
      let response = await request(app.getHttpServer()).get('/api/health/ready');
      for (let i = 0; i < 20 && response.status !== 200; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        response = await request(app.getHttpServer()).get('/api/health/ready');
      }
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        status: 'ok',
        checks: { database: 'up', redis: 'up' },
      });
    });
  });

  describe('with database and Redis unreachable', () => {
    let app: INestApplication<Server>;
    beforeAll(async () => {
      // Nothing listens on port 1, so connections are refused at once.
      app = await startApp({
        databaseUrl: 'postgres://orkivo:orkivo@127.0.0.1:1/orkivo',
        redisUrl: 'redis://127.0.0.1:1',
      });
    });
    afterAll(() => app.close());

    it('GET /health/live is still ok', async () => {
      await request(app.getHttpServer()).get('/api/health/live').expect(200);
    });

    it('GET /health/ready answers 503 and names what is down', async () => {
      await request(app.getHttpServer())
        .get('/api/health/ready')
        .expect(503, { status: 'unavailable', checks: { database: 'down', redis: 'down' } });
    });
  });
});
