import { AO_2026 } from './ao-2026.js';
import { AO_2027 } from './ao-2027.js';
export { AO_2026, AO_2027 };
import { angolaHolidays } from '../holidays.js';
import type { CountryPack } from './types.js';
export type { CountryPack, IrtBracket, Holiday } from './types.js';

const PACKS: Record<string, CountryPack> = { 'AO-2026': AO_2026, 'AO-2027': AO_2027 };

export class PackNotFoundError extends Error {
  constructor(
    public readonly country: string,
    public readonly year: number,
  ) {
    super(`Não existe pacote de regras ${country} para ${year}. Publique a tabela desse ano antes de processar.`);
    this.name = 'PackNotFoundError';
  }
}

/**
 * Pacote de regras do ano. Decisão do dono (09/11/2026): a folha não fica à espera do OGE. Sem pacote
 * publicado para o ano, continuam em vigor as regras do pacote mais recente (IRT, INSS, salário mínimo,
 * LGT), com os feriados do ano pedido; uma regra nova entra publicando o pacote desse ano (registerPack
 * ou um ficheiro ao-AAAA.ts). Antes do primeiro pacote publicado não há regras: erro.
 */
export function getPack(country: 'AO', year: number): CountryPack {
  const exact = PACKS[`${country}-${year}`];
  if (exact) return exact;
  const prior = Object.values(PACKS)
    .filter(p => p.country === country && p.year < year)
    .sort((a, b) => a.year - b.year)
    .at(-1);
  if (!prior) throw new PackNotFoundError(country, year);
  return {
    ...prior,
    year,
    version: `${country}-${year} (regras ${prior.version})`,
    holidays: angolaHolidays(year),
    carriedFrom: prior.version,
  };
}

/**
 * Regras LABORAIS de um ano (férias, licenças, feriados) — para planeamento de ausências.
 * Usa o pacote do ano se existir; senão o mais recente anterior, com os feriados gerados para o ano pedido.
 * NUNCA usar para cálculos fiscais (IRT/INSS/salário mínimo): para isso, getPack (estrito).
 */
export function labourRules(country: 'AO', year: number): CountryPack {
  const exact = PACKS[`${country}-${year}`];
  if (exact) return exact;
  const years = Object.values(PACKS)
    .filter(p => p.country === country)
    .map(p => p.year)
    .sort((a, b) => a - b);
  const base = PACKS[`${country}-${years.filter(y => y <= year).at(-1) ?? years[0]}`]!;
  return { ...base, year, version: `${base.version}+calendário-${year}`, holidays: angolaHolidays(year) };
}

/** Pacote para alertas informativos (ex.: salário mínimo na ficha): o do ano, ou o mais recente publicado. */
export function packOrLatest(country: 'AO', year: number): CountryPack {
  const exact = PACKS[`${country}-${year}`];
  if (exact) return exact;
  const years = Object.values(PACKS)
    .filter(p => p.country === country)
    .map(p => p.year)
    .sort((a, b) => a - b);
  return PACKS[`${country}-${years.filter(y => y <= year).at(-1) ?? years[0]}`]!;
}

/** Regista um pacote (ex.: AO-2027 quando o OGE for publicado), validando a tabela de IRT. */
export function registerPack(pack: CountryPack): void {
  const br = pack.irt.brackets;
  if (!br.length) throw new Error('Tabela de IRT vazia');
  for (let i = 1; i < br.length; i++) {
    const prev = br[i - 1]!,
      cur = br[i]!;
    if (cur[0] <= prev[0] || cur[3] !== prev[0]) throw new Error(`Escalão ${i + 1} incoerente com o anterior`);
  }
  PACKS[`${pack.country}-${pack.year}`] = pack;
}

export function listPacks(): string[] {
  return Object.keys(PACKS).sort();
}

/** Nome do imposto retido nos salários no ano (IRT até 2026, IRPS a partir de 2027). */
export function incomeTaxName(year: number): 'IRT' | 'IRPS' {
  try {
    return labourRules('AO', year).irt.tax ?? 'IRT';
  } catch {
    return 'IRT';
  }
}

/** Designação da retenção nos recibos e mapas: «IRT Grupo A» ou «IRPS Categoria A». */
export function incomeTaxLabel(year: number): string {
  return incomeTaxName(year) === 'IRPS' ? 'IRPS Categoria A' : 'IRT Grupo A';
}
