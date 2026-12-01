import {
  AO_2026,
  calculatePayroll,
  getPack,
  kz,
  labourRules,
  listPacks,
  PackNotFoundError,
  solveBaseForNet,
} from '@kianda/core';
import { Hono, type Context } from 'hono';
import { verify } from 'hono/jwt';
import { z } from 'zod';
import { body, clientIp, jwtSecret, rateLimit, sessionToken, type AppEnv } from '../plugins/tenant.js';
import { recordVisit } from '../services/site-visits.js';
import { recordConnectivity } from '../services/connectivity.js';
import { appBaseUrl } from '../services/integrations.js';
import { and, companies, eq, getDb, isNull, PLATFORM_NIF, platformAdmins, sql, users } from '@kianda/db';
import { platformSettingsGet } from '../services/licence.js';

const simulateBody = z
  .object({
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    /** Valores em kwanzas (a API converte para cêntimos). */
    base: z.number().nonnegative().optional(),
    targetNet: z.number().nonnegative().optional(),
    meal: z.number().nonnegative().default(0),
    transport: z.number().nonnegative().default(0),
    overtimeHours: z.number().nonnegative().default(0),
    holidaySubsidy: z.boolean().default(false),
    christmasSubsidy: z.boolean().default(false),
  })
  .refine(b => b.base !== undefined || b.targetNet !== undefined, { message: 'Indique base ou targetNet' });

/** Sessão válida de um administrador da plataforma? Nunca falha: sem sessão ou sessão inválida, responde falso. */
async function platformAdminSession(c: Context<AppEnv>): Promise<boolean> {
  const token = sessionToken(c);
  if (!token) return false;
  try {
    const claims = (await verify(token, jwtSecret(), 'HS256')) as { sub?: unknown; companyId?: unknown };
    if (typeof claims.sub !== 'string' || typeof claims.companyId !== 'string') return false;
    const [row] = await getDb()
      .select({ email: platformAdmins.email })
      .from(users)
      .innerJoin(companies, and(eq(companies.id, users.companyId), eq(companies.nif, PLATFORM_NIF)))
      .innerJoin(platformAdmins, eq(platformAdmins.email, sql`lower(${users.email})`))
      .where(and(eq(users.id, claims.sub), eq(users.companyId, claims.companyId), isNull(users.disabledAt)));
    return Boolean(row);
  } catch {
    return false;
  }
}

/** Rotas sem empresa: saúde, regras publicadas e simulador salarial. */
export function publicRoutes() {
  const app = new Hono<AppEnv>();

  app.get('/health', c => c.json({ status: 'ok', packs: listPacks() }));
  /** Contacto de suporte comercial, para a página pública e o cadastro (sem sessão). */
  app.get('/v1/public/support', async c => {
    const { supportEmail, supportPhone } = await platformSettingsGet(getDb());
    return c.json({ email: supportEmail, phone: supportPhone }, 200, { 'cache-control': 'public, max-age=600' });
  });

  /** Contador de visitas do site público: sem cookies, sem IP guardado; robôs ignorados. Responde sempre 204. */
  app.post('/v1/public/visit', async c => {
    const v = z
      .object({
        path: z.string().max(300).default('/'),
        referrer: z.string().max(500).nullish(),
        source: z.string().max(80).nullish(),
      })
      .safeParse(await body(c));
    // Visitas da administração da plataforma (sessão aberta na consola) não contam.
    if (v.success && !(await platformAdminSession(c))) {
      const host = appBaseUrl()?.replace(/^https?:\/\//, '') ?? null;
      await recordVisit(getDb(), v.data, {
        ip: clientIp(c),
        ua: c.req.header('user-agent') ?? '',
        country: c.req.header('cf-ipcountry')?.toUpperCase() ?? null,
        ownHost: host,
        secret: jwtSecret(),
      });
    }
    return c.body(null, 204, { 'cache-control': 'no-store' });
  });

  /**
   * Falhas de ligação vistas pelo aparelho, enviadas quando a ligação volta. Sem sessão, sem IP guardado:
   * a operadora e o centro de dados vêm do Cloudflare, para perceber se a falha foi da rede ou do servidor.
   */
  app.post('/v1/public/connectivity', rateLimit('connectivity', 20, 3_600_000), async c => {
    const v = z
      .object({
        reports: z
          .array(
            z.object({
              startedAt: z.string().max(40),
              recoveredAt: z.string().max(40).nullish(),
              path: z.string().max(300).default('/'),
              deviceOnline: z.boolean(),
              serverStatus: z.string().max(200).nullish(),
              tries: z.number().int().min(0).max(100_000).optional(),
            }),
          )
          .min(1)
          .max(10),
      })
      .safeParse(await body(c));
    if (!v.success) return c.json({ error: 'pedido_invalido' }, 400);
    const cf = (c.req.raw as Request & { cf?: { asOrganization?: string; asn?: number; colo?: string } }).cf;
    await recordConnectivity(getDb(), v.data.reports, {
      ua: c.req.header('user-agent') ?? '',
      network: cf?.asOrganization ?? null,
      asn: typeof cf?.asn === 'number' ? cf.asn : null,
      colo: cf?.colo ?? null,
      country: c.req.header('cf-ipcountry')?.toUpperCase() ?? null,
    });
    return c.body(null, 204, { 'cache-control': 'no-store' });
  });

  app.get('/v1/packs/AO/:year', c => {
    const { year } = z.object({ year: z.coerce.number().int() }).parse(c.req.param());
    try {
      const p = getPack('AO', year);
      return c.json({
        version: p.version,
        irtBrackets: p.irt.brackets.length,
        minimumWage: p.minimumWage,
        labour: p.labour,
        holidays: p.holidays,
        toValidate: p.toValidate,
        sources: p.sources,
      });
    } catch (e) {
      if (e instanceof PackNotFoundError) return c.json({ error: 'pacote_inexistente', message: e.message }, 404);
      throw e;
    }
  });

  app.post('/v1/payroll/simulate', async c => {
    const b = simulateBody.parse(await body(c));
    const rest = {
      period: b.period,
      mealMinor: kz(b.meal),
      transportMinor: kz(b.transport),
      overtimeHours: b.overtimeHours,
      holidaySubsidy: b.holidaySubsidy,
      christmasSubsidy: b.christmasSubsidy,
    };
    return c.json(
      b.base !== undefined
        ? calculatePayroll({ ...rest, baseMinor: kz(b.base) })
        : solveBaseForNet(kz(b.targetNet!), rest),
    );
  });

  /** Feriados nacionais do ano (gerados; disponíveis mesmo sem pacote fiscal publicado). */
  app.get('/v1/holidays/:year', c => {
    const { year } = z.object({ year: z.coerce.number().int().min(2020).max(2100) }).parse(c.req.param());
    return c.json(labourRules('AO', year).holidays);
  });

  app.get('/v1/packs', c => c.json({ available: listPacks(), current: AO_2026.version }));
  return app;
}
