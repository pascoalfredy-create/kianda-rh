/**
 * Envia ao servidor as falhas de ligação registadas pelo ecrã /offline.html neste aparelho.
 * Corre quando uma página do Kianda abre (a ligação voltou); apaga o registo depois de aceite.
 */
const KEY = 'kianda_connectivity';

type Stored = {
  id: string;
  startedAt: string;
  recoveredAt?: string;
  path: string;
  deviceOnline?: boolean;
  serverStatus?: string | null;
  tries?: number;
};

export async function flushConnectivityReports(now = new Date()) {
  let list: Stored[];
  try {
    list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Stored[];
  } catch {
    return;
  }
  if (!Array.isArray(list) || !list.length || !navigator.onLine) return;
  const batch = list.slice(0, 10);
  const reports = batch.map(r => ({
    startedAt: r.startedAt,
    // A página abriu: se o ecrã não chegou a ver o servidor voltar, a ligação voltou agora.
    recoveredAt: r.recoveredAt ?? now.toISOString(),
    path: r.path || '/',
    deviceOnline: r.deviceOnline !== false,
    serverStatus: r.serverStatus ?? null,
    tries: r.tries ?? 0,
  }));
  try {
    const res = await fetch('/api/v1/public/connectivity', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reports }),
      keepalive: true,
    });
    if (!res.ok && res.status !== 400) return;
    const sent = new Set(batch.map(r => r.id));
    const left = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Stored[]).filter(r => !sent.has(r.id));
    if (left.length) localStorage.setItem(KEY, JSON.stringify(left));
    else localStorage.removeItem(KEY);
  } catch {
    /* ainda sem ligação: fica para a próxima página */
  }
}
