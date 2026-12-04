import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, eq, getDb, outboundEmails, sql, users } from '@kianda/db';
import { buildApp } from '../src/app.js';
import { categoryOf } from '../src/services/platform-emails.js';
import { emailConfirmationReminders } from '../src/services/jobs.js';
import { platformCookie } from './platform-admin.js';
import { testClient } from './inject.js';

const app = testClient(buildApp({ rateLimit: false }), { confirmEmails: false });
let seq = 0;
const tail = () => `${Date.now()}${seq++}`.slice(-7);
const messages: { to: string[]; subject: string }[] = [];

afterAll(async () => {
  await app.close();
  if (process.env.DATABASE_URL) await closeDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  messages.length = 0;
  vi.stubEnv('RESEND_API_KEY', 'chave-sintetica');
  vi.stubEnv('MAIL_FROM', 'Kianda <nao-responder@kianda.test>');
  vi.stubEnv('APP_BASE_URL', 'https://kianda.test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_u: string, init: RequestInit) => {
      messages.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: 'sintetico' }), { status: 200 });
    }),
  );
});

const register = async (name: string) => {
  const email = `ana.${tail()}@empresa.test`;
  const r = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: {
      company: { name, nif: `5${`${Date.now()}${seq++}`.slice(-9)}` },
      name: 'Ana Mateus',
      email,
      password: 'EmailsSeguros2026',
      acceptTerms: true,
    },
  });
  expect(r.statusCode, r.body).toBe(201);
  return { ...(r.json() as { company: { id: string; name: string }; user: { id: string } }), email };
};

describe('tipos de email', () => {
  it('agrupa os tipos como a consola os mostra', () => {
    expect(categoryOf('confirmacao_email')).toBe('confirmacao');
    expect(categoryOf('lembrete_confirmacao')).toBe('confirmacao');
    expect(categoryOf('plataforma_registo')).toBe('administracao');
    expect(categoryOf('modeling_renovacao_7d')).toBe('avisos');
    expect(categoryOf('convite')).toBe('acessos');
  });
});

describe.skipIf(!process.env.DATABASE_URL)('consola › emails por empresa', () => {
  it('agrupa por empresa (incluindo avisos antigos sem empresa), filtra, exporta e reenvia a confirmação', async () => {
    const admin = await platformCookie(app, `emails.${tail()}@kianda.test`);
    const name = `Emails Lda ${tail()}`;
    const { company, email } = await register(name);
    // Aviso antigo gravado sem empresa: associado pelo nome no assunto.
    await getDb()
      .insert(outboundEmails)
      .values({
        toAddress: 'admin@kianda.test',
        subject: `Nova empresa no Kianda — ${name}`,
        kind: 'plataforma_registo',
        status: 'failed',
        error: 'Caixa inexistente',
      });
    const get = (qs: string) =>
      app.inject({ method: 'GET', url: `/v1/platform/emails?${qs}`, headers: { cookie: admin } });

    const all = await get(`q=${encodeURIComponent(name)}&days=1`);
    expect(all.statusCode, all.body).toBe(200);
    const [group] = all.json().groups;
    expect(group).toMatchObject({ companyId: company.id, name, failed: 1 });
    expect(group.pendingConfirmationSince).toBeTruthy();
    expect(group.emails.map((e: { category: string }) => e.category)).toEqual(
      expect.arrayContaining(['administracao', 'boas_vindas', 'confirmacao']),
    );
    // Falhados primeiro na lista geral.
    const first = (await get('days=1')).json().groups[0];
    expect(first.failed).toBeGreaterThan(0);

    const failed = await get(`q=${encodeURIComponent(name)}&status=failed&days=1`);
    expect(failed.json().groups[0].emails).toHaveLength(1);
    const onlyConfirm = await get(`q=${encodeURIComponent(name)}&category=confirmacao&days=1`);
    expect(onlyConfirm.json().groups[0].emails.every((e: { category: string }) => e.category === 'confirmacao')).toBe(
      true,
    );

    const sheet = await get(`q=${encodeURIComponent(name)}&status=failed&days=1&format=xlsx`);
    expect(sheet.statusCode).toBe(200);
    expect(sheet.headers['content-type']).toContain('spreadsheetml');
    expect(Buffer.from(sheet.bytes).toString('utf8')).toContain('Caixa inexistente');

    expect((await app.inject({ method: 'GET', url: '/v1/platform/emails' })).statusCode).toBe(401);

    const resend = await app.inject({
      method: 'POST',
      url: `/v1/platform/companies/${company.id}/resend-confirmation`,
      headers: { cookie: admin },
    });
    // Acabou de receber a primeira ligação no registo: pede para esperar.
    expect(resend.statusCode).toBe(429);
    await getDb()
      .update(users)
      .set({ createdAt: new Date(Date.now() - 50 * 3_600_000) })
      .where(eq(users.companyId, company.id));
    await getDb().execute(
      sql`update email_verifications set created_at = now() - interval '50 hours' where company_id = ${company.id}`,
    );
    const again = await app.inject({
      method: 'POST',
      url: `/v1/platform/companies/${company.id}/resend-confirmation`,
      headers: { cookie: admin },
    });
    expect(again.statusCode, again.body).toBe(200);
    expect(messages.at(-1)!.subject).toBe('Lembrete: confirme o seu email — Kianda');
    // O lembrete automático não repete o que a administração já reenviou.
    const auto = await emailConfirmationReminders(getDb());
    expect(messages.filter(m => m.subject.startsWith('Lembrete') && m.to.includes(email)).length).toBe(1);
    expect(auto.checked).toBeGreaterThanOrEqual(1);
  });

  it('lembrete automático: uma vez, 2 dias depois do registo', async () => {
    const { company, user, email } = await register(`Lembrete Lda ${tail()}`);
    await getDb()
      .update(users)
      .set({ createdAt: new Date(Date.now() - 50 * 3_600_000) })
      .where(eq(users.id, user.id));
    await getDb().execute(
      sql`update email_verifications set created_at = now() - interval '50 hours' where company_id = ${company.id}`,
    );
    messages.length = 0;
    const first = await emailConfirmationReminders(getDb());
    expect(first.sent).toBeGreaterThanOrEqual(1);
    const mine = () =>
      messages.filter(m => m.subject === 'Lembrete: confirme o seu email — Kianda' && m.to.includes(email));
    expect(mine()).toHaveLength(1);
    await emailConfirmationReminders(getDb());
    expect(mine()).toHaveLength(1);
  });
});
