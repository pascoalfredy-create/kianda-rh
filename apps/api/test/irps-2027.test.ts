import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, getDb, sql } from '@kianda/db';
import { buildApp } from '../src/app.js';
import { testClient, type InjectResponse } from './inject.js';

const app = testClient(buildApp({ rateLimit: false }));
const cookie = (r: InjectResponse) => 'kianda_session=' + r.cookies.find(c => c.name === 'kianda_session')!.value;
const req = (actor: string, method: string, url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { cookie: actor }, ...(payload === undefined ? {} : { payload }) });
const stamp = String(Date.now()) + Math.floor(Math.random() * 10000),
  password = 'Irps2027Kianda-seguro';
afterAll(async () => {
  await app.close();
  if (process.env.DATABASE_URL) await closeDb();
});

describe.skipIf(!process.env.DATABASE_URL)('IRPS no processamento de Janeiro de 2027', () => {
  let owner = '',
    payroll = '',
    finance = '',
    ana = '',
    rui = '',
    runId = '';
  beforeAll(async () => {
    const r = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        acceptTerms: true,
        company: { name: 'Exemplo IRPS', nif: stamp.slice(-10).padStart(10, '0') },
        name: 'Responsável',
        email: stamp + '@irps.test',
        password,
        modules: ['hr'],
      },
    });
    expect(r.statusCode, r.body).toBe(201);
    owner = cookie(r);
    const companyId = r.json().company.id as string;
    // Exportar mapas exige o módulo pago.
    await getDb().execute(
      sql`update subscriptions set status='active', paid_until='2099-12-31' where company_id=${companyId}`,
    );
    for (const role of ['payroll', 'finance']) {
      const email = stamp + '.' + role + '@irps.test';
      expect((await req(owner, 'POST', '/v1/users', { name: role, role, email, password })).statusCode).toBe(201);
      const s = cookie(await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password } }));
      if (role === 'payroll') payroll = s;
      else finance = s;
    }
    const hire = async (number: string, name: string, base: number) => {
      const e = await req(owner, 'POST', '/v1/employees', {
        number,
        name,
        jobTitle: 'Técnica',
        contract: { type: 'indefinite', startDate: '2026-01-01', base, meal: 50000, transport: 40000 },
      });
      expect(e.statusCode, e.body).toBe(201);
      return e.json().id as string;
    };
    ana = await hire('1', 'Ana Exemplo', 400000);
    rui = await hire('2', 'Rui Exemplo', 400000);
    // Rui é isento (marcado na ficha, com comprovativo na empresa).
    expect((await req(owner, 'PATCH', `/v1/employees/${rui}`, { incomeTaxExempt: 'yes' })).statusCode).toBe(200);
  });

  it('aplica a tabela do IRPS, a taxa de 10% no subsídio e a isenção da ficha', async () => {
    const draft = await req(payroll, 'POST', '/v1/payroll-runs', { period: '2027-01' });
    expect(draft.statusCode, draft.body).toBe(201);
    runId = draft.json().run.id;
    const toggle = await req(payroll, 'POST', `/v1/payroll-runs/${runId}/subsidies`, {
      employeeId: ana,
      christmas: true,
    });
    expect(toggle.statusCode, toggle.body).toBeLessThan(300);
    const again = await req(payroll, 'POST', '/v1/payroll-runs', { period: '2027-01' });
    expect(again.statusCode, again.body).toBeLessThan(300);
    const run = (await req(payroll, 'GET', `/v1/payroll-runs/${runId}`)).json();
    expect(run.withholdingRule).toMatchObject({ tax: 'IRPS', subsidyFlatRate: { bps: 1000 } });
    const line = (id: string) => run.lines.find((l: { employeeId: string }) => l.employeeId === id);
    const a = line(ana);
    const names = a.breakdown.map((b: { name: string }) => b.name);
    expect(names).toContain('IRPS Categoria A (escalão 2)');
    expect(names).toContain('IRPS — Subsídio de Natal (10%)');
    expect(a.irtTaxableMinor).toBe(39_500_000);
    expect(a.irtMinor).toBe(3_920_000 + 1_940_000);
    const r = line(rui);
    expect(r.irtMinor).toBe(0);
    expect(r.breakdown.map((b: { name: string }) => b.name)).toContain('IRPS Categoria A (isento)');
  });

  it('obrigação com o nome do IRPS, prazo no último dia útil e mapa próprio', async () => {
    expect((await req(finance, 'POST', `/v1/payroll-runs/${runId}/close`)).statusCode).toBe(200);
    const obligations = (await req(finance, 'GET', '/v1/obligations')).json();
    const flat = JSON.stringify(obligations);
    expect(flat).toContain('IRPS retido (Categoria A)');
    expect(flat).toContain('2027-02-26');
    const csv = await req(finance, 'GET', `/v1/payroll-runs/${runId}/maps/irt?format=csv`);
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-disposition']).toContain('mapa-irps-2027-01.csv');
    expect(csv.body).toContain('Imposto sobre férias/Natal');
    expect(csv.body).toContain('IRPS retido');
    // O mapa da AGT não trata o subsídio de Natal tributado a 10% como isento.
    const agt = await req(finance, 'GET', `/v1/payroll-runs/${runId}/maps/agt`);
    expect(agt.statusCode, agt.body).toBe(200);
    const cols: string[] = agt.json().columns;
    const row = (name: string) => agt.json().rows.find((x: unknown[]) => x[1] === name);
    expect(row('Ana Exemplo')[cols.indexOf('Subsídio de Natal')]).toBe(20_000_000);
    expect(row('Ana Exemplo')[cols.indexOf('Outros')]).toBe(0);
    expect(row('Rui Exemplo')[cols.indexOf('Isento IRT?')]).toBe('S');
  });
});
