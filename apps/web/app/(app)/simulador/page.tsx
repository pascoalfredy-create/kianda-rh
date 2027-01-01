'use client';

import {
  baseForNet,
  calculatePayroll,
  getPack,
  incomeTaxName,
  convertUsdMinor,
  formatFxRate,
  indexedBaseLabel,
  formatKz,
  formatUsd,
  kz,
  parseFxRate,
  type PayrollInput,
  type PayrollResult,
  parseAmount,
} from '@kianda/core';
import { useMemo } from 'react';
import { useWorkspaceState } from '@/components/workspace-state';

type Mode = 'net' | 'gross';
const num = (s: string) => {
  const n = (parseAmount(s) ?? 0) / 100;
  return n > 0 ? n : 0;
};
const thisMonth = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 7);

/**
 * Simulador salarial: do líquido pretendido ao salário base (cálculo inverso ao cêntimo) ou do salário base ao líquido,
 * com o mesmo motor do processamento, a correr no navegador. Salário em USD convertido ao câmbio indicado.
 */
export default function Simulador() {
  const [mode, setMode] = useWorkspaceState<Mode>('simulator:mode', 'net');
  const [period, setPeriod] = useWorkspaceState('simulator:period', thisMonth());
  const [target, setTarget] = useWorkspaceState('simulator:target', '500000');
  const [base, setBase] = useWorkspaceState('simulator:base', '420000');
  const [usd, setUsd] = useWorkspaceState('simulator:usd', false);
  const [baseUsd, setBaseUsd] = useWorkspaceState('simulator:baseUsd', '1500');
  const [rate, setRate] = useWorkspaceState('simulator:rate', '');
  const [meal, setMeal] = useWorkspaceState('simulator:meal', '30000');
  const [transport, setTransport] = useWorkspaceState('simulator:transport', '25000');
  const [other, setOther] = useWorkspaceState('simulator:other', '0');
  const [deductions, setDeductions] = useWorkspaceState('simulator:deductions', '0');
  const [overtime, setOvertime] = useWorkspaceState('simulator:overtime', '0');
  const [allowancesInInss, setAllowancesInInss] = useWorkspaceState('simulator:allowancesInInss', false);
  const [otherInInss, setOtherInInss] = useWorkspaceState('simulator:otherInInss', true);
  const [otherInIrt, setOtherInIrt] = useWorkspaceState('simulator:otherInIrt', true);
  const fx = usd ? parseFxRate(rate) : null;

  const out = useMemo<{ r?: PayrollResult; baseMinor?: number; error?: string }>(() => {
    try {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return { error: 'Indique o mês (AAAA-MM).' };
      if (usd && !fx) return { error: 'Indique o câmbio USD→Kz do dia.' };
      const common: Omit<PayrollInput, 'baseMinor'> = {
        period,
        mealMinor: kz(num(meal)),
        transportMinor: kz(num(transport)),
        otherDeductionsMinor: kz(num(deductions)),
        allowancesInInss,
        otherEarnings: num(other)
          ? [
              {
                code: 'OUTABN',
                name: 'Outros abonos',
                amountMinor: kz(num(other)),
                inInss: otherInInss,
                inIrt: otherInIrt,
              },
            ]
          : [],
        overtimeHours: mode === 'gross' ? num(overtime) : 0,
      };
      if (mode === 'net') {
        const found = baseForNet(common, kz(num(target)));
        return found
          ? { r: found.result, baseMinor: found.baseMinor }
          : { error: 'Não foi possível chegar a esse líquido.' };
      }
      const usdMinor = Math.round(num(baseUsd) * 100);
      const baseMinor = usd ? convertUsdMinor(usdMinor, fx!) : kz(num(base));
      return {
        r: calculatePayroll({ ...common, baseMinor, baseLabel: usd ? indexedBaseLabel(usdMinor, fx!) : undefined }),
        baseMinor,
      };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [
    mode,
    period,
    target,
    base,
    usd,
    baseUsd,
    fx,
    meal,
    transport,
    other,
    deductions,
    overtime,
    allowancesInInss,
    otherInInss,
    otherInIrt,
  ]);

  const r = out.r;
  const allowances = r
    ? r.lines.filter(l => l.kind === 'earning' && l.code !== 'BASE').reduce((s, l) => s + l.amountMinor, 0)
    : 0;
  const other$ = r
    ? r.lines
        .filter(l => l.kind === 'deduction' && l.code !== 'INSS' && l.code !== 'IRT' && l.code !== 'IRT_SUB')
        .reduce((s, l) => s + l.amountMinor, 0)
    : 0;
  const year = /^\d{4}-/.test(period) ? Number(period.slice(0, 4)) : new Date().getFullYear();
  const tax = incomeTaxName(year);
  let exemptionKz = '43 000';
  try {
    exemptionKz = formatKz(getPack('AO', year).irt.allowanceExemptionMinor)
      .replace(/,00 Kz$/, '')
      .replace(' Kz', '');
  } catch {
    /* ano sem regras: mantém o valor indicativo */
  }
  const usdOfBase = fx && out.baseMinor ? Math.round(out.baseMinor / fx) : null;
  const field = (label: string, value: string, set: (v: string) => void, extra?: React.ReactNode) => (
    <label>
      {label}
      <input inputMode="decimal" value={value} onChange={e => set(e.target.value)} />
      {extra}
    </label>
  );
  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8, fontWeight: 500 }}>
      <input type="checkbox" checked={value} onChange={e => set(e.target.checked)} style={{ height: 'auto' }} />
      {label}
    </label>
  );

  return (
    <>
      <h1>Simulador salarial</h1>
      <p className="sub">
        Quanto é preciso pagar para dar um certo líquido, ou quanto fica de um salário. As contas são as do
        processamento.
      </p>
      <nav className="tabs" role="tablist">
        {(
          [
            ['net', 'Líquido pretendido → salário base'],
            ['gross', 'Salário base → líquido'],
          ] as const
        ).map(([m, label]) => (
          <a
            key={m}
            href="#"
            role="tab"
            aria-selected={mode === m}
            className={mode === m ? 'on' : ''}
            onClick={e => {
              e.preventDefault();
              setMode(m);
            }}
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="card section">
        <div className="form">
          <label>
            Mês
            <input type="month" value={period} onChange={e => setPeriod(e.target.value)} />
          </label>
          {mode === 'net'
            ? field('Líquido pretendido (Kz)', target, setTarget)
            : usd
              ? field('Salário base (USD)', baseUsd, setBaseUsd)
              : field('Salário base (Kz)', base, setBase)}
          {field('Subsídio de alimentação (Kz)', meal, setMeal)}
          {field('Subsídio de transporte (Kz)', transport, setTransport)}
          {field('Outros abonos (Kz)', other, setOther)}
          {field(`Outros descontos após ${tax} (Kz)`, deductions, setDeductions)}
          {mode === 'gross' && field('Horas extra', overtime, setOvertime)}
          <h3>Salário indexado ao dólar</h3>
          {check('Contrato em USD, pago em Kz ao câmbio do dia', usd, setUsd)}
          {usd && field('Câmbio USD→Kz do dia', rate, setRate)}
          <h3>Incidências</h3>
          {check('Alimentação e transporte incidem INSS', allowancesInInss, setAllowancesInInss)}
          {check('Outros abonos incidem INSS', otherInInss, setOtherInInss)}
          {check(`Outros abonos incidem ${tax}`, otherInIrt, setOtherInIrt)}
          <p className="muted wide">
            {tax === 'IRPS' ? 'IRPS Categoria A' : 'IRT Grupo A'}, mês normal. Alimentação e transporte isentos de {tax}{' '}
            até {exemptionKz} Kz cada; no processamento ficam fora do INSS. Confirme as incidências do contrato antes da
            folha.
          </p>
        </div>
      </div>

      {out.error && <div className="alert">{out.error}</div>}
      {r && out.baseMinor !== undefined && (
        <>
          <div className="grid">
            <div className="card kpi">
              <div className="l">{mode === 'net' ? 'Salário base necessário' : 'Salário base'}</div>
              <div className="v">{formatKz(out.baseMinor)}</div>
              {usd &&
                (mode === 'gross' ? (
                  <div className="muted">
                    {formatUsd(Math.round(num(baseUsd) * 100))} × {fx ? formatFxRate(fx) : '—'} Kz
                  </div>
                ) : usdOfBase !== null ? (
                  <div className="muted">
                    ≈ {formatUsd(usdOfBase)} ao câmbio de {formatFxRate(fx!)} Kz
                  </div>
                ) : null)}
            </div>
            <div className="card kpi">
              <div className="l">Salário líquido</div>
              <div className="v" style={{ color: 'var(--brand)' }}>
                {formatKz(r.netMinor)}
              </div>
            </div>
            <div className="card kpi">
              <div className="l">
                {tax} (escalão {r.irtBracket})
              </div>
              <div className="v">{formatKz(r.irtMinor)}</div>
            </div>
            <div className="card kpi">
              <div className="l">Custo mensal para a empresa</div>
              <div className="v">{formatKz(r.totalCostMinor)}</div>
            </div>
          </div>
          <div className="two">
            <div className="card section">
              <h2>Resultado</h2>
              <table className="dense">
                <tbody>
                  <tr>
                    <td>Salário base bruto{mode === 'net' ? ' necessário' : ''}</td>
                    <td className="num">
                      <b>{formatKz(out.baseMinor)}</b>
                    </td>
                  </tr>
                  <tr>
                    <td>Abonos totais</td>
                    <td className="num">{formatKz(allowances)}</td>
                  </tr>
                  <tr>
                    <td>Bruto total pago</td>
                    <td className="num">
                      <b>{formatKz(r.grossMinor)}</b>
                    </td>
                  </tr>
                  <tr>
                    <td>Base de incidência do INSS</td>
                    <td className="num">{formatKz(r.inssBaseMinor)}</td>
                  </tr>
                  <tr>
                    <td>INSS do trabalhador (3%)</td>
                    <td className="num">−{formatKz(r.inssEmployeeMinor)}</td>
                  </tr>
                  <tr>
                    <td>Base tributável de {tax}</td>
                    <td className="num">{formatKz(r.irtTaxableMinor)}</td>
                  </tr>
                  <tr>
                    <td>
                      {tax} (escalão {r.irtBracket})
                    </td>
                    <td className="num">−{formatKz(r.irtMinor)}</td>
                  </tr>
                  <tr>
                    <td>Outros descontos</td>
                    <td className="num">{other$ ? `−${formatKz(other$)}` : formatKz(0)}</td>
                  </tr>
                  <tr>
                    <td>
                      <b>Salário líquido calculado</b>
                    </td>
                    <td className="num">
                      <b style={{ color: 'var(--brand)' }}>{formatKz(r.netMinor)}</b>
                    </td>
                  </tr>
                  {mode === 'net' && (
                    <tr>
                      <td>Diferença para o objectivo</td>
                      <td className="num">{formatKz(r.netMinor - kz(num(target)))}</td>
                    </tr>
                  )}
                  <tr>
                    <td>INSS da empresa (8%)</td>
                    <td className="num">{formatKz(r.inssEmployerMinor)}</td>
                  </tr>
                  <tr>
                    <td>
                      <b>Custo mensal para a empresa</b>
                    </td>
                    <td className="num">
                      <b>{formatKz(r.totalCostMinor)}</b>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="card section">
              <h2>Recibo simulado</h2>
              <table className="dense">
                <thead>
                  <tr>
                    <th>Rubrica</th>
                    <th>Tipo</th>
                    <th className="num">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map(l => (
                    <tr key={l.code}>
                      <td>{l.name}</td>
                      <td className="muted">
                        {{ earning: 'Abono', deduction: 'Desconto', employer: 'Encargo da empresa' }[l.kind]}
                      </td>
                      <td className="num">{formatKz(l.amountMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {mode === 'net' && (
            <p className="muted">
              Cálculo inverso: o menor salário base, ao cêntimo, cujo líquido atinge o pretendido.
            </p>
          )}
        </>
      )}
    </>
  );
}
