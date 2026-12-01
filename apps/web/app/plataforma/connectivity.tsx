import { when } from './data';

/** Falhas de ligação vistas pelos aparelhos dos utilizadores (ecrã «Não foi possível ligar ao Kianda»). */
export type ConnectivitySummary = {
  days: number;
  total: number;
  networks: { network: string; count: number }[];
  recent: {
    startedAt: string;
    recoveredAt: string | null;
    seconds: number | null;
    path: string;
    deviceOnline: boolean;
    serverStatus: string | null;
    tries: number;
    device: string;
    network: string | null;
    colo: string | null;
    country: string | null;
  }[];
};

function duration(s: number | null) {
  if (s === null) return 'por fechar';
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}

/** Centros de dados do Cloudflare mais prováveis para Angola, com nome legível. */
const COLO: Record<string, string> = {
  LAD: 'Luanda',
  JNB: 'Joanesburgo',
  CPT: 'Cidade do Cabo',
  LIS: 'Lisboa',
  LOS: 'Lagos',
};

export function Connectivity({ c }: { c: ConnectivitySummary }) {
  return (
    <div className="card section" id="ligacao">
      <h2>Falhas de ligação · últimos {c.days} dias</h2>
      <p className="muted" style={{ padding: '0 16px' }}>
        Quando um aparelho não consegue ligar ao Kianda, regista a falha e envia-a quando a ligação volta. A operadora e
        o centro de dados do Cloudflare ajudam a separar falhas da rede do utilizador de falhas do servidor.
      </p>
      {c.total ? (
        <>
          <p style={{ padding: '0 16px' }}>
            <b>{c.total}</b> {c.total === 1 ? 'falha registada' : 'falhas registadas'}
            {c.networks.length > 0 && (
              <span className="muted">
                {' '}
                · por operadora: {c.networks.map(n => `${n.network} (${n.count})`).join(', ')}
              </span>
            )}
          </p>
          <table className="dense">
            <thead>
              <tr>
                <th>Início</th>
                <th>Duração</th>
                <th>Operadora</th>
                <th>Centro</th>
                <th>Aparelho</th>
                <th>Página</th>
                <th>O que o aparelho viu</th>
              </tr>
            </thead>
            <tbody>
              {c.recent.map(r => (
                <tr key={`${r.startedAt}-${r.path}-${r.tries}`}>
                  <td>{when(r.startedAt)}</td>
                  <td>{duration(r.seconds)}</td>
                  <td>{r.network ?? '—'}</td>
                  <td>{r.colo ? `${COLO[r.colo] ?? r.colo}` : '—'}</td>
                  <td>{r.device === 'mobile' ? 'Telemóvel' : 'Computador'}</td>
                  <td className="muted">{r.path}</td>
                  <td>
                    {r.deviceOnline ? (r.serverStatus ?? 'servidor sem resposta') : 'aparelho sem rede'}
                    {r.tries > 1 && <span className="muted"> · {r.tries} tentativas</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="muted" style={{ padding: '0 16px 16px' }}>
          Nenhuma falha de ligação registada pelos aparelhos.
        </p>
      )}
    </div>
  );
}
