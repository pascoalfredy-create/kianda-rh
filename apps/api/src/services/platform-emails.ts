import { and, asc, companies, eq, gte, inArray, outboundEmails, sql, users, type Db } from '@kianda/db';

/** Tipos de email agrupados como a consola os mostra e filtra. */
export const EMAIL_CATEGORIES = {
  confirmacao: 'Confirmação de email',
  boas_vindas: 'Boas-vindas e cadastro',
  administracao: 'Aviso à administração',
  acessos: 'Convites e acessos',
  pagamentos: 'Pagamentos',
  avisos: 'Avisos de licença',
  outros: 'Outros',
} as const;
export type EmailCategory = keyof typeof EMAIL_CATEGORIES;

export function categoryOf(kind: string): EmailCategory {
  if (kind.startsWith('plataforma_') || kind === 'alerta_erro') return 'administracao';
  if (['confirmacao_email', 'lembrete_confirmacao', 'alteracao_email', 'email_alterado'].includes(kind))
    return 'confirmacao';
  if (['boas_vindas', 'cadastro_aprovado'].includes(kind)) return 'boas_vindas';
  if (['convite', 'recuperacao'].includes(kind)) return 'acessos';
  if (['pedido_pagamento', 'pagamento_confirmado'].includes(kind)) return 'pagamentos';
  if (/renovacao|em_atraso|modo_consulta|experiencia|licenc/.test(kind)) return 'avisos';
  return 'outros';
}

const KINDS_BY_CATEGORY = (cat: EmailCategory, kinds: string[]) => kinds.filter(k => categoryOf(k) === cat);

export type EmailFilters = {
  q?: string;
  status?: 'sent' | 'failed' | 'skipped';
  category?: EmailCategory;
  /** 0 = todo o histórico. */
  days: number;
};

export type EmailRow = {
  id: string;
  createdAt: string;
  toAddress: string;
  subject: string;
  kind: string;
  category: EmailCategory;
  status: string;
  error: string | null;
};

export type EmailGroup = {
  companyId: string | null;
  name: string;
  nif: string | null;
  ownerEmail: string | null;
  /** Proprietário que ainda não confirmou o email: desde quando (data do registo). */
  pendingConfirmationSince: string | null;
  lastAt: string;
  sent: number;
  failed: number;
  skipped: number;
  emails: EmailRow[];
};

const MAX_ROWS = 10_000;

/**
 * Emails enviados, com a empresa resolvida: a do registo do envio ou, nos avisos «Nova empresa no Kianda»
 * antigos (gravados sem empresa), a empresa cujo nome está no assunto.
 */
async function filteredEmails(db: Db, f: EmailFilters, now: Date) {
  const kinds = f.category
    ? KINDS_BY_CATEGORY(
        f.category,
        (await db.selectDistinct({ kind: outboundEmails.kind }).from(outboundEmails)).map(r => r.kind),
      )
    : null;
  if (kinds && !kinds.length) return [];
  const resolved = sql<string | null>`coalesce(${outboundEmails.companyId}, (
    select c.id from companies c
    where (${outboundEmails.kind} = 'plataforma_registo' and ${outboundEmails.subject} = 'Nova empresa no Kianda — ' || c.name)
       or (${outboundEmails.kind} = 'plataforma_pagamento' and ${outboundEmails.subject} like 'Pagamento recebido — ' || c.name || ' — %')
    order by c.created_at desc limit 1))`;
  const conditions = [
    f.days > 0 ? gte(outboundEmails.createdAt, new Date(now.getTime() - f.days * 86_400_000)) : undefined,
    f.status ? eq(outboundEmails.status, f.status) : undefined,
    kinds ? inArray(outboundEmails.kind, kinds) : undefined,
  ].filter(Boolean);
  const rows = await db
    .select({
      id: outboundEmails.id,
      createdAt: outboundEmails.createdAt,
      toAddress: outboundEmails.toAddress,
      subject: outboundEmails.subject,
      kind: outboundEmails.kind,
      status: outboundEmails.status,
      error: outboundEmails.error,
      companyId: resolved,
    })
    .from(outboundEmails)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(sql`${outboundEmails.createdAt} desc`)
    .limit(MAX_ROWS);
  return rows;
}

/** Emails agrupados por empresa: falhados primeiro, depois email por confirmar, depois o mais recente. */
export async function emailGroups(db: Db, f: EmailFilters, now = new Date()) {
  const rows = await filteredEmails(db, f, now);
  const ids = [...new Set(rows.map(r => r.companyId).filter((v): v is string => Boolean(v)))];
  const [cos, owners] = ids.length
    ? await Promise.all([
        db
          .select({ id: companies.id, name: companies.name, nif: companies.nif })
          .from(companies)
          .where(inArray(companies.id, ids)),
        db
          .select({
            companyId: users.companyId,
            email: users.email,
            createdAt: users.createdAt,
            required: users.emailVerificationRequired,
            verifiedAt: users.emailVerifiedAt,
          })
          .from(users)
          .where(and(inArray(users.companyId, ids), eq(users.role, 'owner')))
          .orderBy(asc(users.createdAt), asc(users.id)),
      ])
    : [[], []];
  const companyById = new Map(cos.map(c => [c.id, c]));
  const ownerByCompany = new Map<string, (typeof owners)[number]>();
  for (const o of owners) if (!ownerByCompany.has(o.companyId)) ownerByCompany.set(o.companyId, o);

  const groups = new Map<string, EmailGroup>();
  for (const r of rows) {
    const key = r.companyId && companyById.has(r.companyId) ? r.companyId : '';
    let g = groups.get(key);
    if (!g) {
      const co = key ? companyById.get(key)! : null,
        owner = key ? ownerByCompany.get(key) : undefined;
      g = {
        companyId: co?.id ?? null,
        name: co?.name ?? 'Plataforma (sem empresa)',
        nif: co?.nif ?? null,
        ownerEmail: owner?.email ?? null,
        pendingConfirmationSince: owner && owner.required && !owner.verifiedAt ? owner.createdAt.toISOString() : null,
        lastAt: r.createdAt.toISOString(),
        sent: 0,
        failed: 0,
        skipped: 0,
        emails: [],
      };
      groups.set(key, g);
    }
    if (r.status === 'sent') g.sent += 1;
    else if (r.status === 'failed') g.failed += 1;
    else g.skipped += 1;
    g.emails.push({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      toAddress: r.toAddress,
      subject: r.subject,
      kind: r.kind,
      category: categoryOf(r.kind),
      status: r.status,
      error: r.error,
    });
  }
  const q = f.q?.trim().toLowerCase();
  const list = [...groups.values()]
    .map(g => {
      if (!q) return g;
      if ([g.name, g.nif ?? '', g.ownerEmail ?? ''].some(v => v.toLowerCase().includes(q))) return g;
      const emails = g.emails.filter(e => `${e.toAddress} ${e.subject}`.toLowerCase().includes(q));
      if (!emails.length) return null;
      const n = (st: string) => emails.filter(e => e.status === st).length;
      return { ...g, emails, sent: n('sent'), failed: n('failed'), skipped: emails.length - n('sent') - n('failed') };
    })
    .filter((g): g is EmailGroup => g !== null)
    .sort(
      (a, b) =>
        Number(b.failed > 0) - Number(a.failed > 0) ||
        Number(Boolean(b.pendingConfirmationSince)) - Number(Boolean(a.pendingConfirmationSince)) ||
        b.lastAt.localeCompare(a.lastAt),
    );
  return {
    groups: list,
    totals: {
      emails: list.reduce((s, g) => s + g.emails.length, 0),
      failed: list.reduce((s, g) => s + g.failed, 0),
      pendingConfirmation: list.filter(g => g.pendingConfirmationSince).length,
      companies: list.filter(g => g.companyId).length,
    },
    truncated: rows.length === MAX_ROWS,
  };
}
