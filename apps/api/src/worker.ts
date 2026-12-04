/**
 * Ponto de entrada em Cloudflare Workers.
 * Cada pedido tem a sua ligação ao PostgreSQL (o runtime proíbe partilhar sockets entre pedidos).
 * Este Worker NÃO tem endereço público: só o Worker web lhe chega, por service binding.
 */
import { luandaDate } from '@kianda/core';
import { getDb, lte, revokedSessions, withRequestDb } from '@kianda/db';
import type { ExecutionContext } from 'hono';
import { buildApp, type App } from './app.js';
import { syncGatewayPayments } from './services/billing.js';
import { dailyReminders, emailConfirmationReminders } from './services/jobs.js';
import { dispatchPush, setPushRunner } from './services/push.js';
import { dispatchRecruitmentMail, setRecruitmentMailRunner } from './services/recruitment-mail.js';
import { drainR2Deletions, r2Store, setObjectStore, type R2BucketLike } from './services/storage.js';

interface Env {
  /** Hyperdrive (produção): pool de ligações do Cloudflare à base de dados PostgreSQL (Neon). */
  HYPERDRIVE?: { connectionString: string };
  /** Alternativa sem Hyperdrive (ex.: wrangler dev). */
  DATABASE_URL?: string;
  API_JWT_SECRET: string;
  /** R2 (opcional): conteúdo dos ficheiros anexados. Sem ele, os ficheiros ficam na base de dados. */
  FILES?: R2BucketLike;
  [key: string]: unknown;
}

/** Secrets e variáveis do Worker → process.env, lidos pela app (mesmo código que em Node). */
const SETTINGS = [
  'API_JWT_SECRET',
  'APP_BASE_URL',
  'KIANDA_HOSTNAME',
  'KIANDA_MODELING_OWNER_USER_ID',
  'PROXYPAY_API_KEY',
  'PROXYPAY_ENV',
  'PROXYPAY_ENTITY',
  'RESEND_API_KEY',
  'MAIL_FROM',
  'VENDUS_API_KEY',
  'VENDUS_MODE',
];
function loadEnv(env: Env) {
  setObjectStore(env.FILES ? r2Store(env.FILES) : null);
  for (const k of SETTINGS) if (typeof env[k] === 'string' && env[k]) process.env[k] ??= env[k] as string;
}

let app: App | undefined;
const connection = (env: Env) => env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    loadEnv(env);
    // Sem segredo de sessão forte, a API não arranca: nunca assina sessões com o segredo de desenvolvimento.
    if (!process.env.API_JWT_SECRET || process.env.API_JWT_SECRET.length < 32)
      return Response.json({ error: 'configuracao', message: 'Segredo de sessão em falta' }, { status: 500 });
    app ??= buildApp();
    const connectionString = connection(env);
    if (!connectionString)
      return Response.json(
        { error: 'configuracao', message: 'Base de dados não configurada (HYPERDRIVE ou DATABASE_URL)' },
        { status: 500 },
      );
    // O envio de notificações corre depois da resposta, com uma ligação própria (a do pedido fecha-se).
    setPushRunner(work => withRequestDb(connectionString, () => work(getDb())));
    setRecruitmentMailRunner(work => withRequestDb(connectionString, () => work(getDb())));
    return withRequestDb(connectionString, async () => app!.fetch(request, env, ctx));
  },

  /** Tarefas agendadas: a cada 30 min sincroniza o Multicaixa; às 07:00 UTC (08:00 em Luanda) envia os avisos de licença. */
  async scheduled(event: { cron: string }, env: Env): Promise<void> {
    loadEnv(env);
    const connectionString = connection(env);
    if (!connectionString) return;
    await withRequestDb(connectionString, async () => {
      const db = getDb();
      console.log('r2_deletions', JSON.stringify(await drainR2Deletions(db)));
      if (event.cron === '0 7 * * *') {
        await db.delete(revokedSessions).where(lte(revokedSessions.expiresAt, new Date()));
        console.log('avisos', JSON.stringify(await dailyReminders(db, luandaDate(new Date()))));
        console.log('lembrete_confirmacao', JSON.stringify(await emailConfirmationReminders(db)));
      } else console.log('multicaixa', JSON.stringify(await syncGatewayPayments(db)));
      // Reserva: notificações que não saíram logo depois do pedido.
      console.log('push', JSON.stringify(await dispatchPush(db)));
      console.log('recruitment_mail', JSON.stringify(await dispatchRecruitmentMail(db)));
    });
  },
};
