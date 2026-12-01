import { connectivityReports, desc, gte, type Db } from '@kianda/db';
import { deviceOf, normalisePath } from './site-visits.js';

export type ConnectivityInput = {
  startedAt: string;
  recoveredAt?: string | null;
  path: string;
  deviceOnline: boolean;
  serverStatus?: string | null;
  tries?: number;
};

/** O que o Cloudflare diz da ligação que trouxe o relatório (a mesma rede, já recuperada). */
export type EdgeInfo = { network: string | null; asn: number | null; colo: string | null; country: string | null };

const DAY = 86_400_000;

/**
 * Guarda falhas de ligação enviadas pelo aparelho quando a ligação volta.
 * Ignora datas impossíveis (futuras ou com mais de 7 dias) e limita os textos.
 */
export async function recordConnectivity(
  db: Db,
  reports: ConnectivityInput[],
  ctx: EdgeInfo & { ua: string; now?: Date },
) {
  const now = (ctx.now ?? new Date()).getTime();
  const rows = reports
    .map(r => {
      const started = Date.parse(r.startedAt),
        recovered = r.recoveredAt ? Date.parse(r.recoveredAt) : NaN;
      if (!Number.isFinite(started) || started > now + 60_000 || started < now - 7 * DAY) return null;
      return {
        startedAt: new Date(started),
        recoveredAt:
          Number.isFinite(recovered) && recovered >= started && recovered <= now + 60_000 ? new Date(recovered) : null,
        path: normalisePath(r.path),
        deviceOnline: r.deviceOnline,
        serverStatus: r.serverStatus?.slice(0, 80) ?? null,
        tries: Math.max(0, Math.min(10_000, Math.trunc(r.tries ?? 0))),
        device: deviceOf(ctx.ua),
        network: ctx.network?.slice(0, 120) ?? null,
        asn: ctx.asn,
        colo: ctx.colo && /^[A-Z]{3}$/.test(ctx.colo) ? ctx.colo : null,
        country: ctx.country && /^[A-Z]{2}$/.test(ctx.country) && ctx.country !== 'XX' ? ctx.country : null,
      };
    })
    .filter(r => r !== null);
  if (rows.length) await db.insert(connectivityReports).values(rows);
  return rows.length;
}

/** Falhas recentes para a consola: lista e totais por operadora. */
export async function connectivitySummary(db: Db, days: number, now = new Date()) {
  const from = new Date(now.getTime() - days * DAY);
  const rows = await db
    .select()
    .from(connectivityReports)
    .where(gte(connectivityReports.startedAt, from))
    .orderBy(desc(connectivityReports.startedAt))
    .limit(500);
  const byNetwork = new Map<string, number>();
  for (const r of rows)
    byNetwork.set(r.network ?? 'Desconhecida', (byNetwork.get(r.network ?? 'Desconhecida') ?? 0) + 1);
  return {
    days,
    total: rows.length,
    networks: [...byNetwork].map(([network, count]) => ({ network, count })).sort((a, b) => b.count - a.count),
    recent: rows.slice(0, 50).map(r => ({
      startedAt: r.startedAt.toISOString(),
      recoveredAt: r.recoveredAt?.toISOString() ?? null,
      seconds: r.recoveredAt ? Math.round((r.recoveredAt.getTime() - r.startedAt.getTime()) / 1000) : null,
      path: r.path,
      deviceOnline: r.deviceOnline,
      serverStatus: r.serverStatus,
      tries: r.tries,
      device: r.device,
      network: r.network,
      colo: r.colo,
      country: r.country,
    })),
  };
}
