import Link from 'next/link';
import { api } from '@/lib/api';
import { MAIL, requirePlatformAdmin, when } from '../data';
import { ResendConfirmation } from '../forms';
import { CollapseAll, MoreEmails } from './collapse';

/** Emails visíveis por empresa antes de «Ver mais». */
const VISIBLE = 5;

export const dynamic = 'force-dynamic';

type EmailRow = {
  id: string;
  createdAt: string;
  toAddress: string;
  subject: string;
  category: string;
  status: string;
  error: string | null;
};
type Group = {
  companyId: string | null;
  name: string;
  nif: string | null;
  ownerEmail: string | null;
  pendingConfirmationSince: string | null;
  lastAt: string;
  sent: number;
  failed: number;
  skipped: number;
  emails: EmailRow[];
};
type Data = {
  groups: Group[];
  totals: { emails: number; failed: number; pendingConfirmation: number; companies: number };
  page: number;
  pages: number;
  truncated: boolean;
  categories: Record<string, string>;
};

const STATUS: [string, string][] = [
  ['', 'Todos os estados'],
  ['failed', 'Falhados'],
  ['skipped', 'Não enviados'],
  ['sent', 'Enviados'],
];
const PERIOD: [string, string][] = [
  ['30', 'Últimos 30 dias'],
  ['90', 'Últimos 90 dias'],
  ['365', 'Último ano'],
  ['0', 'Todo o histórico'],
];
const LABEL: Record<string, string> = { sent: 'Enviado', skipped: 'Não enviado', failed: 'Falhou' };

function daysSince(iso: string) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d <= 0 ? 'hoje' : d === 1 ? 'há 1 dia' : `há ${d} dias`;
}

function MailTable({ emails, categories }: { emails: EmailRow[]; categories: Record<string, string> }) {
  return (
    <table className="dense mail-table">
      <colgroup>
        <col style={{ width: 130 }} />
        <col style={{ width: '30%' }} />
        <col />
        <col style={{ width: 190 }} />
      </colgroup>
      <tbody>
        {emails.map(e => (
          <tr key={e.id}>
            <td className="muted">{when(e.createdAt)}</td>
            <td>{e.toAddress}</td>
            <td>
              {e.subject}
              <div className="muted" style={{ fontSize: 12 }}>
                {categories[e.category]}
              </div>
            </td>
            <td>
              <span className={MAIL[e.status] ?? 'tag'}>{LABEL[e.status] ?? e.status}</span>
              {e.error && e.status === 'failed' && (
                <div className="muted" style={{ fontSize: 12 }}>
                  {e.error}
                </div>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Emails enviados pelo Kianda, agrupados por empresa: falhados e emails por confirmar primeiro. */
export default async function Emails({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; estado?: string; tipo?: string; dias?: string; p?: string }>;
}) {
  const [, sp] = await Promise.all([requirePlatformAdmin(), searchParams]);
  const filters = new URLSearchParams();
  if (sp.q?.trim()) filters.set('q', sp.q.trim());
  if (sp.estado) filters.set('status', sp.estado);
  if (sp.tipo) filters.set('category', sp.tipo);
  filters.set('days', sp.dias ?? '30');
  const data = await api<Data>(`/v1/platform/emails?${filters}&page=${Number(sp.p) || 1}`);
  const pageHref = (p: number) => {
    const u = new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== 'p' && v) as [string, string][]);
    if (p > 1) u.set('p', String(p));
    return `?${u}`;
  };
  return (
    <>
      <h1>Emails</h1>
      <p className="sub">Os emails enviados pela plataforma, agrupados por empresa.</p>
      <div className="grid" style={{ marginBottom: 12 }}>
        <div className="card kpi">
          <div className="l">Emails{sp.dias === '0' ? '' : ` · ${sp.dias ?? '30'} dias`}</div>
          <div className="v">{data.totals.emails}</div>
        </div>
        <div className="card kpi">
          <div className="l">Falhados</div>
          <div className="v" style={data.totals.failed ? { color: 'var(--red)' } : undefined}>
            {data.totals.failed}
          </div>
        </div>
        <div className="card kpi">
          <div className="l">Email por confirmar</div>
          <div className="v" style={data.totals.pendingConfirmation ? { color: 'var(--amber)' } : undefined}>
            {data.totals.pendingConfirmation} {data.totals.pendingConfirmation === 1 ? 'empresa' : 'empresas'}
          </div>
        </div>
        <div className="card kpi">
          <div className="l">Empresas com emails</div>
          <div className="v">{data.totals.companies}</div>
        </div>
      </div>
      <form className="filter-bar mail-filters" method="get">
        <input
          type="search"
          name="q"
          defaultValue={sp.q ?? ''}
          placeholder="Empresa, NIF ou email"
          aria-label="Pesquisar"
        />
        <select name="estado" defaultValue={sp.estado ?? ''} aria-label="Estado">
          {STATUS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select name="tipo" defaultValue={sp.tipo ?? ''} aria-label="Tipo">
          <option value="">Todos os tipos</option>
          {Object.entries(data.categories).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select name="dias" defaultValue={sp.dias ?? '30'} aria-label="Período">
          {PERIOD.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button className="btn ghost sm">Filtrar</button>
        <a className="btn sm" href={`/api/v1/platform/emails?${filters}&format=xlsx`} download>
          Exportar Excel
        </a>
        <CollapseAll />
      </form>
      <div className="card section mail-groups">
        {data.groups.length ? (
          data.groups.map((g, i) => (
            <details key={g.companyId ?? 'plataforma'} open={i === 0 && (g.failed > 0 || !!g.pendingConfirmationSince)}>
              <summary>
                <span className="mail-co">
                  <b>{g.name}</b>
                  {g.failed > 0 && (
                    <span className="st rejected">
                      {g.failed} {g.failed === 1 ? 'falhado' : 'falhados'}
                    </span>
                  )}
                  {g.pendingConfirmationSince && (
                    <span className="st pending">Email por confirmar {daysSince(g.pendingConfirmationSince)}</span>
                  )}
                  <span className="muted mail-meta">
                    {g.companyId
                      ? `NIF ${g.nif}${g.ownerEmail ? ` · proprietário ${g.ownerEmail}` : ''}`
                      : 'Redefinições de palavra-passe e avisos internos'}
                  </span>
                </span>
                <span className="muted">Último: {when(g.lastAt)}</span>
                <span className="mail-count">
                  {g.sent > 0 && (
                    <span className="st approved">
                      {g.sent} {g.sent === 1 ? 'enviado' : 'enviados'}
                    </span>
                  )}
                  {g.skipped > 0 && (
                    <span className="tag">
                      {g.skipped} não {g.skipped === 1 ? 'enviado' : 'enviados'}
                    </span>
                  )}
                </span>
              </summary>
              <div className="mail-rows">
                {g.pendingConfirmationSince && g.companyId && (
                  <div className="mail-action">
                    <span className="muted">
                      O proprietário ainda não confirmou o email. Sem confirmação, os módulos ficam fechados.
                    </span>
                    <ResendConfirmation companyId={g.companyId} />
                  </div>
                )}
                <MailTable emails={g.emails.slice(0, VISIBLE)} categories={data.categories} />
                {g.emails.length > VISIBLE && (
                  <MoreEmails count={g.emails.length - VISIBLE}>
                    <MailTable emails={g.emails.slice(VISIBLE)} categories={data.categories} />
                  </MoreEmails>
                )}
              </div>
            </details>
          ))
        ) : (
          <div className="empty">Nenhum email com estes filtros.</div>
        )}
      </div>
      {data.truncated && (
        <p className="muted">Mostra os 10 000 emails mais recentes. Reduza o período para ver os anteriores.</p>
      )}
      {data.pages > 1 && (
        <div className="filter-bar" style={{ marginTop: 14, justifyContent: 'center' }}>
          {data.page > 1 && (
            <Link className="btn ghost sm" href={pageHref(data.page - 1)}>
              ← Anterior
            </Link>
          )}
          <span className="muted">
            Página {data.page} de {data.pages}
          </span>
          {data.page < data.pages && (
            <Link className="btn ghost sm" href={pageHref(data.page + 1)}>
              Seguinte →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
