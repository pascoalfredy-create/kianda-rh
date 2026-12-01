import { afterAll, describe, expect, it } from 'vitest';
import { closeDb, eq, getDb, siteVisits } from '@kianda/db';
import { buildApp } from '../src/app.js';
import { platformCookie } from './platform-admin.js';
import { testClient } from './inject.js';

const app = testClient(buildApp({ rateLimit: false }));
afterAll(async () => {
  await app.close();
  if (process.env.DATABASE_URL) await closeDb();
});

describe.skipIf(!process.env.DATABASE_URL)('visitas da administração', () => {
  it('com sessão de administrador da plataforma, a visita não conta; sem sessão, conta', async () => {
    const cookie = await platformCookie(app, `visitas.${Date.now()}@kianda.test`);
    const source = `adm${Date.now()}`;
    const visit = (headers: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: '/v1/public/visit',
        headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', ...headers },
        payload: { path: '/', source },
      });
    const count = async () => (await getDb().select().from(siteVisits).where(eq(siteVisits.source, source))).length;

    expect((await visit({ cookie })).statusCode).toBe(204);
    expect(await count()).toBe(0);
    // Sessão inválida não impede a contagem nem dá erro.
    expect((await visit({ cookie: 'kianda_session=lixo' })).statusCode).toBe(204);
    expect(await count()).toBe(1);
  });
});
