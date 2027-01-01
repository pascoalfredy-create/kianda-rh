import { kz } from '../money.js';
import { angolaHolidays } from '../holidays.js';
import { AO_2026 } from './ao-2026.js';
import type { CountryPack, IrtBracket } from './types.js';

const b = (upper: number, fixed: number, ratePct: number, excessFrom: number): IrtBracket =>
  [
    upper === Infinity ? Number.MAX_SAFE_INTEGER : kz(upper),
    kz(fixed),
    Math.round(ratePct * 100),
    kz(excessFrom),
  ] as const;

/**
 * Angola 2027 — Código do IRPS (Lei n.º 12/26, de 29 de Dezembro; em vigor a 1 de Janeiro de 2027). O IRT deixa de existir:
 * os rendimentos do trabalho dependente passam a ser a Categoria A do IRPS. O resto (INSS, salário mínimo, LGT) continua
 * como em 2026 até haver diploma novo.
 */
export const AO_2027: CountryPack = {
  ...AO_2026,
  year: 2027,
  version: 'AO-2027.1',
  irt: {
    tax: 'IRPS',
    // Anexo II — Tabela de Retenções Mensais, Rendimento do Trabalho Dependente.
    brackets: [
      b(150_000, 0, 0, 0),
      b(500_000, 0, 16, 150_000),
      b(1_500_000, 56_000, 19, 500_000),
      b(2_500_000, 246_000, 22, 1_500_000),
      b(20_000_000, 466_000, 25, 2_500_000),
      b(Infinity, 4_841_000, 30, 20_000_000),
    ],
    // Art. 18.º, n.º 1, e) e f): alimentação e transporte não sujeitos até 43 000 Kz por mês, cada.
    allowanceExemptionMinor: kz(43_000),
    // Art. 39.º: subsídios de férias e de Natal à taxa autónoma de 10%, até 100% do salário base.
    subsidyFlatRate: { bps: 1000, maxBaseShareBps: 10_000 },
  },
  // Art. 58.º: imposto retido entregue até ao último dia útil do mês seguinte ao do pagamento.
  deadlines: { ...AO_2026.deadlines, irtLastWorkingDay: true },
  holidays: angolaHolidays(2027),
  sources: [
    { title: 'Lei n.º 12/26, de 29 de Dezembro — Código do IRPS (Diário da República, I Série, n.º 246)' },
    ...AO_2026.sources.filter(s => !s.title.startsWith('Lei n.º 14/25')),
  ],
  toValidate: [
    ...AO_2026.toValidate.map(t => t.replaceAll('INSS/IRT', 'INSS/IRPS')),
    'IRPS — subsídios de férias e de Natal (taxa de 10%): aplicada ao subsídio depois do INSS que lhe corresponde (regra do rendimento colectável da Categoria A); isentos quando o rendimento mensal do trabalhador está no escalão isento; a parte acima de 100% do salário base segue a tabela mensal — leitura do Kianda, a confirmar na prática',
    'IRPS — Mapa de remunerações: o Código pede-o até ao último dia útil do processamento; o Kianda mantém o modelo de ficheiro do portal da AGT até sair o novo',
    'IRPS — isenção por deficiência (≥ 50%), seguro de saúde e rendimentos em espécie (viatura, habitação): o motor só aplica o que vem marcado nos abonos; o resto é lançado à mão',
  ],
  confirmed: [
    'IRPS Categoria A (Lei n.º 12/26): tabela de retenção mensal do Anexo II, com isenção até 150 000 Kz; alimentação e transporte não sujeitos até 43 000 Kz cada; férias e Natal a 10%; imposto entregue até ao último dia útil do mês seguinte; rendimento colectável = bruto − INSS − componentes não sujeitas',
    ...AO_2026.confirmed!.filter(c => !c.startsWith('IRT Grupo A')),
  ],
};
