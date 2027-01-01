import { applyBps, assertMinor, prorate, sum, type Minor } from './money.js';
import { getPack, type CountryPack } from './packs/index.js';
import { fullMonthsBetween } from './leave.js';

export interface EarningInput {
  code: string;
  name: string;
  amountMinor: Minor;
  /** Incide INSS (por defeito sim). */
  inInss?: boolean;
  /** Incide IRT (por defeito sim). */
  inIrt?: boolean;
}

export interface PayrollInput {
  /** Período no formato AAAA-MM. */
  period: string;
  baseMinor: Minor;
  mealMinor?: Minor;
  transportMinor?: Minor;
  otherEarnings?: EarningInput[];
  overtimeHours?: number;
  /** Faltas injustificadas descontadas, em dias. */
  absenceDays?: number;
  /** Horário normal semanal do trabalhador (LGT, art. 237.º, n.º 7). */
  normalWeeklyHours?: number;
  /** Horas de falta (regime de horário): desconto = valor-hora × horas (LGT, arts. 237.º, n.º 7 e 240.º). Sem isto: dias × horas diárias. */
  absenceHours?: number;
  /** Licença não remunerada (ex.: paternidade complementar, art. 218.º): horas a descontar ao valor-hora. */
  unpaidLeaveHours?: number;
  /** Atrasos e saídas antecipadas (faltas em horas), descontados ao valor-hora. */
  latenessHours?: number;
  unpaidLeaveLabel?: string;
  /** Dia de descanso semanal trabalhado: horas a pagar com +75% (art. 194.º; o mínimo de 3 h já vem aplicado). */
  restDayHours?: number;
  /** Feriados trabalhados (fora de turnos): mais um dia de salário por feriado (art. 200.º). */
  holidayWorkDays?: number;
  /**
   * Suspensão do contrato no mês (ex.: licença de maternidade — LGT, arts. 267.º, c) e 268.º, n.º 1): dias de calendário sem
   * direito a salário (o subsídio é pago pela segurança social). Salário-base, alimentação e transporte ÷ 30 × dias.
   */
  suspendedDays?: number;
  suspendedLabel?: string;
  /** Alimentação e transporte não são devidos nos dias de férias, salvo acordo (art. 213.º, n.º 2): fracção a retirar (0–1). */
  vacationAllowanceCut?: { fraction: number; days: number };
  /** Faltas injustificadas no mês: alimentação e transporte não pagos nesses dias (regra da empresa). */
  absenceAllowanceCut?: { fraction: number; days: number };
  advancesMinor?: Minor;
  otherDeductionsMinor?: Minor;
  /** Descontos discriminados (cada um com a sua rubrica no recibo). Se indicados, substituem otherDeductionsMinor. */
  otherDeductions?: { name: string; amountMinor: Minor }[];
  /** Compensação por falta de aviso prévio do trabalhador, descontada no fecho de contas (não reduz bases). */
  noticeDeductionMinor?: Minor;
  /** Mês incompleto (admissão ou cessação a meio do mês): dias de calendário trabalhados; base e subsídios ÷ 30 × dias. */
  workedDays?: number;
  /** Subsídio de férias: true (por inteiro) ou fracção 0–1 (proporcional, ex.: ano de admissão). */
  holidaySubsidy?: boolean | number;
  /** Subsídio de Natal: true (por inteiro) ou fracção 0–1 (proporcional). */
  christmasSubsidy?: boolean | number;
  /** Permite injectar um pacote (testes ou regras próprias da empresa). */
  pack?: CountryPack;
  /** Simulações: alimentação e transporte também na base do INSS (o processamento deixa-os fora). */
  allowancesInInss?: boolean;
  /** Descrição da linha do vencimento base (ex.: salário indexado ao USD com o câmbio aplicado). */
  baseLabel?: string;
  /** Trabalhador isento do imposto sobre o rendimento (IRPS: deficiência igual ou superior a 50%, comprovada). */
  incomeTaxExempt?: boolean;
}

export interface PayrollLine {
  code: string;
  name: string;
  kind: 'earning' | 'deduction' | 'employer';
  amountMinor: Minor;
}

export interface PayrollResult {
  period: string;
  packVersion: string;
  lines: PayrollLine[];
  grossMinor: Minor;
  inssBaseMinor: Minor;
  irtTaxableMinor: Minor;
  irtBracket: number;
  inssEmployeeMinor: Minor;
  /** Imposto total retido (tabela mensal + taxa autónoma dos subsídios). */
  irtMinor: Minor;
  /** Parte do imposto retido à taxa autónoma dos subsídios de férias e de Natal (IRPS); 0 no IRT. */
  irtSubsidyMinor: Minor;
  netMinor: Minor;
  inssEmployerMinor: Minor;
  totalCostMinor: Minor;
}

const SUBSIDY_CODES = new Set(['SUBFER', 'SUBFERPROP', 'SUBNAT']);

/** IRT Grupo A: parcela fixa + (matéria colectável − limite inferior) × taxa marginal. */
export function irtGroupA(taxableMinor: Minor, pack: CountryPack): { amountMinor: Minor; bracket: number } {
  assertMinor(taxableMinor, 'matéria colectável');
  const brackets = pack.irt.brackets;
  const i = brackets.findIndex(br => taxableMinor <= br[0]);
  const idx = i < 0 ? brackets.length - 1 : i;
  const [, fixed, rate, from] = brackets[idx]!;
  const amountMinor = rate === 0 ? 0 : sum(fixed, applyBps(Math.max(0, taxableMinor - from), rate));
  return { amountMinor, bracket: idx + 1 };
}

/** Valor/hora = salário base × 12 / (52 × horas semanais). */
export function hourlyRateMinor(
  baseMinor: Minor,
  pack: CountryPack,
  normalWeeklyHours = pack.labour.weeklyHours,
): Minor {
  if (!Number.isFinite(normalWeeklyHours) || normalWeeklyHours <= 0) throw new RangeError('horário semanal inválido');
  return Math.round((baseMinor * 12) / (52 * normalWeeklyHours));
}

export function overtimeMinor(baseMinor: Minor, hours: number, pack: CountryPack, normalWeeklyHours?: number): Minor {
  if (hours < 0 || !Number.isFinite(hours)) throw new RangeError('horas extra inválidas');
  const rate = hourlyRateMinor(baseMinor, pack, normalWeeklyHours);
  const { tier1MaxHoursPerMonth, tier1Bps, tier2Bps } = pack.labour.overtime;
  const h1 = Math.min(hours, tier1MaxHoursPerMonth);
  const h2 = Math.max(0, hours - tier1MaxHoursPerMonth);
  return Math.round(h1 * rate * (1 + tier1Bps / 10000) + h2 * rate * (1 + tier2Bps / 10000));
}

function periodYear(period: string): number {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  if (!m) throw new RangeError('período inválido (use AAAA-MM)');
  return Number(m[1]);
}

export class NegativeNetError extends RangeError {
  constructor(public readonly netMinor: Minor) {
    super('Os descontos excedem a remuneração ilíquida');
    this.name = 'NegativeNetError';
  }
}

/**
 * Fracção do ano para os subsídios quando não há um ano completo de serviço: meses completos trabalhados / 12
 * (LGT, art. 238.º, n.º 3).
 */
export function yearServiceFraction(year: number, from: string, until?: string | null): number {
  const start = from > `${year}-01-01` ? from : `${year}-01-01`;
  const end = until && until < `${year}-12-31` ? until : `${year}-12-31`;
  if (end < start) return 0;
  if (start === `${year}-01-01` && end === `${year}-12-31`) return 1;
  return Math.min(12, fullMonthsBetween(start, end)) / 12;
}

/** @deprecated proporção por dias (versões anteriores do pacote); mantida para recálculo de históricos. */
export function yearServiceFractionByDays(year: number, from: string, until?: string | null): number {
  const start = from > `${year}-01-01` ? from : `${year}-01-01`;
  const end = until && until < `${year}-12-31` ? until : `${year}-12-31`;
  if (end < start) return 0;
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
  const total = (Date.parse(`${year}-12-31T00:00:00Z`) - Date.parse(`${year}-01-01T00:00:00Z`)) / 86_400_000 + 1;
  return Math.round((days / total) * 10_000) / 10_000;
}

/** Processamento salarial mensal de um trabalhador (regime Angola, Grupo A). */
export function calculatePayroll(input: PayrollInput): PayrollResult {
  const pack = input.pack ?? getPack('AO', periodYear(input.period));
  const fullBase = assertMinor(input.baseMinor, 'salário base');
  const partial = input.workedDays !== undefined && input.workedDays < pack.labour.dailyRateDivisor;
  const part = (v: Minor) => (partial ? prorate(v, Math.max(0, input.workedDays!), pack.labour.dailyRateDivisor) : v);
  const base = part(fullBase);
  const vacCut =
    input.vacationAllowanceCut && input.vacationAllowanceCut.fraction > 0 ? input.vacationAllowanceCut.fraction : 0;
  const absCut =
    input.absenceAllowanceCut && input.absenceAllowanceCut.fraction > 0 ? input.absenceAllowanceCut.fraction : 0;
  const cut = Math.min(1, vacCut + absCut);
  const susp = Math.min(pack.labour.dailyRateDivisor, Math.max(0, input.suspendedDays ?? 0));
  const lessVacation = (v: Minor) => {
    const afterSusp = susp ? v - prorate(v, susp, pack.labour.dailyRateDivisor) : v;
    return cut ? afterSusp - Math.round(afterSusp * cut) : afterSusp;
  };
  const meal = lessVacation(part(assertMinor(input.mealMinor ?? 0, 'subsídio de alimentação')));
  const transport = lessVacation(part(assertMinor(input.transportMinor ?? 0, 'subsídio de transporte')));
  const vacationNote = `${partial ? ` (${input.workedDays} dia(s))` : ''}${vacCut ? ` (sem ${input.vacationAllowanceCut!.days} dia(s) de férias)` : ''}${absCut ? ` (sem ${input.absenceAllowanceCut!.days} dia(s) de falta)` : ''}`;
  const lines: PayrollLine[] = [];
  let inssBase = 0;
  let irtBase = 0;

  const earn = (code: string, name: string, amount: Minor, inInss: boolean, inIrt: boolean) => {
    if (!amount) return;
    lines.push({ code, name, kind: 'earning', amountMinor: amount });
    if (inInss) inssBase += amount;
    if (inIrt) irtBase += amount;
  };

  earn(
    'BASE',
    `${input.baseLabel ?? 'Vencimento base'}${partial ? ` (${input.workedDays} dia(s))` : ''}`,
    base,
    true,
    true,
  );
  // Alimentação e transporte: fora do INSS; isentos de IRT até ao limite do pacote, cada um.
  const ex = pack.irt.allowanceExemptionMinor;
  if (meal) {
    lines.push({ code: 'ALIM', name: `Subsídio de alimentação${vacationNote}`, kind: 'earning', amountMinor: meal });
    irtBase += Math.max(0, meal - ex);
    if (input.allowancesInInss) inssBase += meal;
  }
  if (transport) {
    lines.push({
      code: 'TRANSP',
      name: `Subsídio de transporte${vacationNote}`,
      kind: 'earning',
      amountMinor: transport,
    });
    irtBase += Math.max(0, transport - ex);
    if (input.allowancesInInss) inssBase += transport;
  }
  const deferredSubsidies: { code: string; name: string; amount: Minor; inInss: boolean }[] = [];
  for (const o of input.otherEarnings ?? []) {
    const amount = assertMinor(o.amountMinor, o.name);
    // Subsídios de férias e de Natal vindos de fora (fecho de contas): mesma regra dos do mês.
    if (SUBSIDY_CODES.has(o.code) && (o.inIrt ?? true) && amount > 0)
      deferredSubsidies.push({ code: o.code, name: o.name, amount, inInss: o.inInss ?? true });
    else earn(o.code, o.name, amount, o.inInss ?? true, o.inIrt ?? true);
  }
  if (input.overtimeHours)
    earn(
      'HE',
      `Horas extraordinárias (${input.overtimeHours} h)`,
      overtimeMinor(fullBase, input.overtimeHours, pack, input.normalWeeklyHours),
      true,
      true,
    );
  const hourly = hourlyRateMinor(fullBase, pack, input.normalWeeklyHours);
  if (input.restDayHours) {
    const r = pack.labour.restDayWork;
    earn(
      'HEDESC',
      `Trabalho em dia de descanso (${input.restDayHours} h, +${r.extraBps / 100}%)`,
      Math.round(input.restDayHours * hourly * (1 + r.extraBps / 10_000)),
      true,
      true,
    );
  }
  if (input.holidayWorkDays) {
    earn(
      'FERTRAB',
      `Trabalho em feriado (${input.holidayWorkDays} dia(s), +1 dia de salário)`,
      Math.round(input.holidayWorkDays * pack.labour.holidayWorkExtraDays * pack.labour.dailyHours * hourly),
      true,
      true,
    );
  }
  const subsidy = (flag: boolean | number | undefined, bps: number) => {
    const f = flag === true ? 1 : typeof flag === 'number' ? Math.min(1, Math.max(0, flag)) : 0;
    return { f, amount: f ? Math.round(applyBps(fullBase, bps) * f) : 0 };
  };
  const pct = (f: number) => (f < 1 ? ` (proporcional ${String(Math.round(f * 1000) / 10).replace('.', ',')}%)` : '');
  // IRPS: férias e Natal fora da tabela mensal, à taxa autónoma, até ao limite do salário base; o excesso segue a tabela.
  const flat = pack.irt.subsidyFlatRate;
  const flatParts: { name: string; amount: Minor; inInss: boolean }[] = [];
  const subsidyEarning = (code: string, name: string, amount: Minor, inInss: boolean) => {
    if (!flat) return earn(code, name, amount, inInss, true);
    const part = Math.min(amount, applyBps(fullBase, flat.maxBaseShareBps));
    earn(code, name, amount, inInss, false);
    irtBase += amount - part;
    if (part > 0) flatParts.push({ name, amount: part, inInss });
  };
  const sf = subsidy(input.holidaySubsidy, pack.labour.holidaySubsidyBps);
  if (sf.amount) subsidyEarning('SUBFER', `Subsídio de férias${pct(sf.f)}`, sf.amount, pack.inss.holidaySubsidyInBase);
  const sn = subsidy(input.christmasSubsidy, pack.labour.christmasSubsidyBps);
  if (sn.amount) subsidyEarning('SUBNAT', `Subsídio de Natal${pct(sn.f)}`, sn.amount, pack.inss.christmasSubsidyInBase);
  for (const d of deferredSubsidies) subsidyEarning(d.code, d.name, d.amount, d.inInss);
  // Ausências não pagas: valor-hora × horas (arts. 237.º, n.º 7 e 240.º, n.º 2).
  const deductHours = (code: string, name: string, hours: number) => {
    const v = Math.min(base, Math.round(hours * hourly));
    if (!v) return;
    lines.push({ code, name, kind: 'earning', amountMinor: -v });
    inssBase -= v;
    irtBase -= v;
  };
  if (susp) {
    const v = Math.min(base, prorate(fullBase, susp, pack.labour.dailyRateDivisor));
    if (v) {
      lines.push({
        code: 'SUSP',
        name: input.suspendedLabel ?? `Suspensão do contrato (${susp} dia(s))`,
        kind: 'earning',
        amountMinor: -v,
      });
      inssBase -= v;
      irtBase -= v;
    }
  }
  if (input.absenceDays)
    deductHours(
      'FALTAS',
      `Faltas injustificadas (${input.absenceDays} dia(s))`,
      input.absenceHours ?? input.absenceDays * pack.labour.dailyHours,
    );
  if (input.unpaidLeaveHours)
    deductHours('LICNR', input.unpaidLeaveLabel ?? 'Licença não remunerada', input.unpaidLeaveHours);
  if (input.latenessHours)
    deductHours(
      'ATRASOS',
      `Atrasos e saídas antecipadas (${String(input.latenessHours).replace('.', ',')} h)`,
      input.latenessHours,
    );

  const gross = sum(...lines.filter(l => l.kind === 'earning').map(l => l.amountMinor));
  const inssEmployee = applyBps(Math.max(0, inssBase), pack.inss.employeeBps);
  const inssEmployer = applyBps(Math.max(0, inssBase), pack.inss.employerBps);
  // O INSS que cabe à parte dos subsídios tributada à taxa autónoma sai dessa base, não da base mensal.
  const flatInss = flatParts.map(p => (p.inInss ? applyBps(p.amount, pack.inss.employeeBps) : 0));
  const taxable = Math.max(0, irtBase - (inssEmployee - sum(0, ...flatInss)));
  const exempt = input.incomeTaxExempt === true;
  const table = exempt ? { amountMinor: 0, bracket: 1 } : irtGroupA(taxable, pack);
  // Rendimento mensal no escalão isento: os subsídios também ficam isentos.
  const monthExempt = exempt || pack.irt.brackets[table.bracket - 1]![2] === 0;
  const flatTaxes = flatParts.map((p, i) =>
    monthExempt || !flat ? 0 : applyBps(Math.max(0, p.amount - flatInss[i]!), flat.bps),
  );
  const irtSubsidy = sum(0, ...flatTaxes);
  const irt = { amountMinor: table.amountMinor + irtSubsidy, bracket: table.bracket };
  const taxName = pack.irt.tax === 'IRPS' ? 'IRPS Categoria A' : 'IRT Grupo A';
  lines.push({
    code: 'INSS',
    name: `Segurança Social (${pack.inss.employeeBps / 100}%)`,
    kind: 'deduction',
    amountMinor: inssEmployee,
  });
  lines.push({
    code: 'IRT',
    name: exempt ? `${taxName} (isento)` : `${taxName} (escalão ${table.bracket})`,
    kind: 'deduction',
    amountMinor: table.amountMinor,
  });
  flatParts.forEach((p, i) => {
    if (!flat) return;
    lines.push({
      code: 'IRT_SUB',
      name: `${pack.irt.tax ?? 'IRT'} — ${p.name.replace(/ \(.*\)$/, '')} (${monthExempt ? 'isento' : `${flat.bps / 100}%`})`,
      kind: 'deduction',
      amountMinor: flatTaxes[i]!,
    });
  });
  const adv = assertMinor(input.advancesMinor ?? 0);
  const itemized = (input.otherDeductions ?? []).filter(d => assertMinor(d.amountMinor, d.name) > 0);
  const other = itemized.length
    ? sum(...itemized.map(d => d.amountMinor))
    : assertMinor(input.otherDeductionsMinor ?? 0);
  const notice = assertMinor(input.noticeDeductionMinor ?? 0);
  if (adv) lines.push({ code: 'ADIANT', name: 'Adiantamento salarial', kind: 'deduction', amountMinor: adv });
  if (itemized.length)
    for (const d of itemized)
      lines.push({ code: 'OUTDESC', name: d.name, kind: 'deduction', amountMinor: d.amountMinor });
  else if (other) lines.push({ code: 'OUTDESC', name: 'Outros descontos', kind: 'deduction', amountMinor: other });
  if (notice)
    lines.push({
      code: 'AVISODESC',
      name: 'Falta de aviso prévio do trabalhador',
      kind: 'deduction',
      amountMinor: notice,
    });
  lines.push({
    code: 'INSS_EMP',
    name: `INSS entidade empregadora (${pack.inss.employerBps / 100}%)`,
    kind: 'employer',
    amountMinor: inssEmployer,
  });

  const net = gross - inssEmployee - irt.amountMinor - adv - other - notice;
  if (net < 0) throw new NegativeNetError(net);
  return {
    period: input.period,
    packVersion: pack.version,
    lines,
    grossMinor: gross,
    inssBaseMinor: Math.max(0, inssBase),
    irtTaxableMinor: taxable,
    irtBracket: irt.bracket,
    inssEmployeeMinor: inssEmployee,
    irtMinor: irt.amountMinor,
    irtSubsidyMinor: irtSubsidy,
    netMinor: net,
    inssEmployerMinor: inssEmployer,
    totalCostMinor: gross + inssEmployer,
  };
}

/** Salário base necessário para um líquido pretendido (pesquisa binária; o líquido é monótono no base). */
export function solveBaseForNet(targetNetMinor: Minor, rest: Omit<PayrollInput, 'baseMinor'>): PayrollResult {
  assertMinor(targetNetMinor);
  let lo = 0;
  let hi = Math.max(targetNetMinor, 100) * 2;
  const net = (b: Minor) => calculatePayroll({ ...rest, baseMinor: b }).netMinor;
  let guard = 0;
  while (net(hi) < targetNetMinor) {
    hi *= 2;
    if (++guard > 50) throw new RangeError('líquido fora do intervalo');
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (net(mid) < targetNetMinor) lo = mid + 1;
    else hi = mid;
  }
  return calculatePayroll({ ...rest, baseMinor: hi });
}

/** Alertas de conformidade salarial. */
export function complianceAlerts(
  e: { baseMinor: Minor; microOrStartup?: boolean; internship?: boolean },
  pack: CountryPack,
): string[] {
  const out: string[] = [];
  const min = e.microOrStartup ? pack.minimumWage.microStartupMinor : pack.minimumWage.generalMinor;
  if (!e.internship && e.baseMinor < min) out.push('Salário base abaixo do salário mínimo nacional');
  return out;
}
