import { describe, expect, it } from 'vitest';
import {
  calculatePayroll,
  getPack,
  incomeTaxLabel,
  incomeTaxName,
  irtGroupA,
  kz,
  payrollDeadlines,
} from '../src/index.js';

const jan = (extra: Partial<Parameters<typeof calculatePayroll>[0]> = {}) =>
  calculatePayroll({ period: '2027-01', baseMinor: kz(400_000), ...extra });

describe('IRPS Categoria A (2027)', () => {
  const pack = getPack('AO', 2027);
  it('tabela mensal: isento até 150 000 e escalões seguintes', () => {
    expect(irtGroupA(kz(150_000), pack)).toEqual({ amountMinor: 0, bracket: 1 });
    expect(irtGroupA(kz(500_000), pack).amountMinor).toBe(kz(56_000));
    expect(irtGroupA(kz(1_500_000), pack).amountMinor).toBe(kz(246_000));
    expect(irtGroupA(kz(2_500_000), pack).amountMinor).toBe(kz(466_000));
    expect(irtGroupA(kz(20_000_000), pack).amountMinor).toBe(kz(4_841_000));
    expect(irtGroupA(kz(21_000_000), pack)).toEqual({ amountMinor: kz(5_141_000), bracket: 6 });
  });
  it('nome do imposto por ano', () => {
    expect(incomeTaxName(2026)).toBe('IRT');
    expect(incomeTaxName(2027)).toBe('IRPS');
    expect(incomeTaxName(2030)).toBe('IRPS');
    expect(incomeTaxLabel(2027)).toBe('IRPS Categoria A');
    expect(
      calculatePayroll({ period: '2026-12', baseMinor: kz(400_000) }).lines.find(l => l.code === 'IRT')!.name,
    ).toBe('IRT Grupo A (escalão 4)');
  });
  it('alimentação e transporte não sujeitos até 43 000 cada', () => {
    const r = jan({ mealMinor: kz(50_000), transportMinor: kz(40_000) });
    // 400 000 − 12 000 de INSS + 7 000 de alimentação acima do limite
    expect(r.irtTaxableMinor).toBe(kz(395_000));
    expect(r.irtMinor).toBe(kz(39_200));
    expect(r.lines.find(l => l.code === 'IRT')!.name).toBe('IRPS Categoria A (escalão 2)');
  });
  it('subsídio de Natal a 10%, depois do INSS que lhe corresponde, fora da tabela mensal', () => {
    const r = jan({ christmasSubsidy: true, mealMinor: kz(50_000), transportMinor: kz(40_000) });
    expect(r.irtTaxableMinor).toBe(kz(395_000));
    expect(r.irtSubsidyMinor).toBe(kz(19_400));
    expect(r.irtMinor).toBe(kz(39_200 + 19_400));
    const line = r.lines.find(l => l.code === 'IRT_SUB')!;
    expect(line).toMatchObject({ name: 'IRPS — Subsídio de Natal (10%)', amountMinor: kz(19_400) });
    // férias não entram no INSS: 10% sobre o valor inteiro
    expect(jan({ holidaySubsidy: true }).irtSubsidyMinor).toBe(kz(20_000));
  });
  it('subsídios isentos quando o rendimento mensal está no escalão isento', () => {
    const r = calculatePayroll({ period: '2027-01', baseMinor: kz(120_000), holidaySubsidy: true });
    expect(r.irtMinor).toBe(0);
    expect(r.lines.find(l => l.code === 'IRT_SUB')!.name).toBe('IRPS — Subsídio de férias (isento)');
  });
  it('parte do subsídio acima de 100% do salário base segue a tabela mensal', () => {
    const r = jan({
      christmasSubsidy: 1,
      otherEarnings: [],
      pack: { ...pack, labour: { ...pack.labour, christmasSubsidyBps: 15_000 } },
    });
    // Natal = 600 000; 400 000 à taxa de 10%, 200 000 à tabela
    expect(r.irtTaxableMinor).toBe(kz(400_000 + 200_000 - 30_000 + 12_000));
    expect(r.irtSubsidyMinor).toBe(kz(38_800));
  });
  it('trabalhador isento não retém imposto', () => {
    const r = jan({ incomeTaxExempt: true, christmasSubsidy: true });
    expect(r.irtMinor).toBe(0);
    expect(r.lines.find(l => l.code === 'IRT')!.name).toBe('IRPS Categoria A (isento)');
  });
  it('2026 mantém o IRT com os subsídios na tabela', () => {
    const r = calculatePayroll({ period: '2026-12', baseMinor: kz(400_000), christmasSubsidy: true });
    expect(r.irtSubsidyMinor).toBe(0);
    expect(r.lines.some(l => l.code === 'IRT_SUB')).toBe(false);
  });
  it('imposto entregue até ao último dia útil do mês seguinte', () => {
    expect(payrollDeadlines('2027-01', pack).irt).toBe('2027-02-26');
    expect(payrollDeadlines('2027-04', pack).irt).toBe('2027-05-31');
    expect(payrollDeadlines('2026-12', getPack('AO', 2026)).irt).toBe('2027-01-31');
  });
});
