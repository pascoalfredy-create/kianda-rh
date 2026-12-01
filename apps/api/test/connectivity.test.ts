import { afterAll, describe, expect, it } from 'vitest';
import { closeDb } from '@kianda/db';
import { buildApp } from '../src/app.js';
import { platformCookie } from './platform-admin.js';
import { testClient } from './inject.js';

const app = testClient(buildApp({ rateLimit: false }));
afterAll(async () => {
  await app.close();
  if (process.env.DATABASE_URL) await closeDb();
});

describe.skipIf(!process.env.DATABASE_URL)('falhas de ligação dos aparelhos', () => {
  it('guarda o relatório sem sessão e mostra-o só na consola', async () => {
    const started = new Date(Date.now() - 5 * 60_000).toISOString();
    const sent = await app.inject({
      method: 'POST',
      url: '/v1/public/connectivity',
      headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Mobile', 'cf-ipcountry': 'AO' },
      payload: {
        reports: [
          {
            startedAt: started,
            recoveredAt: new Date().toISOString(),
            path: '/colaboradores?x=1',
            deviceOnline: true,
            serverStatus: 'sem ligação ao servidor',
            tries: 4,
          },
          // Datas impossíveis são ignoradas.
          { startedAt: '2001-01-01T00:00:00Z', path: '/', deviceOnline: true },
        ],
      },
    });
    expect(sent.statusCode, sent.body).toBe(204);
    const invalid = await app.inject({ method: 'POST', url: '/v1/public/connectivity', payload: { reports: [] } });
    expect(invalid.statusCode).toBe(400);

    expect((await app.inject({ method: 'GET', url: '/v1/platform/connectivity' })).statusCode).toBe(401);
    const cookie = await platformCookie(app, `ligacao.${Date.now()}@kianda.test`);
    const list = await app.inject({ method: 'GET', url: '/v1/platform/connectivity?days=1', headers: { cookie } });
    expect(list.statusCode, list.body).toBe(200);
    const mine = list.json().recent.find((r: { startedAt: string }) => r.startedAt === started);
    expect(mine).toMatchObject({
      path: '/colaboradores',
      device: 'mobile',
      country: 'AO',
      deviceOnline: true,
      serverStatus: 'sem ligação ao servidor',
      tries: 4,
    });
    expect(mine.seconds).toBeGreaterThanOrEqual(299);
    expect(list.json().recent.some((r: { startedAt: string }) => r.startedAt.startsWith('2001'))).toBe(false);
  });
});
