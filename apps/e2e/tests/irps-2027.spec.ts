import { expect, test } from '@playwright/test';
import { apiAs, closePool, openMaps, registerCompany, signIn, watchErrors } from './support.js';

test.afterAll(closePool);

test('Janeiro de 2027 processa com o IRPS: tabela nova, 10% no subsídio, isenção e prazo de entrega', async ({
  page,
  context,
}) => {
  const owner = await registerCompany();
  const ids: Record<string, string> = {};
  for (const [i, [name, base]] of (
    [
      ['Ana Fictícia', 400000],
      ['Bruno Fictício', 140000],
      ['Rui Fictício', 400000],
    ] as const
  ).entries()) {
    const r = await apiAs(owner.token, 'POST', '/v1/employees', {
      number: String(i + 1),
      name,
      jobTitle: 'Técnico',
      contract: { type: 'indefinite', startDate: '2026-01-01', base, meal: 50000, transport: 40000 },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    ids[name] = r.body.id;
  }
  expect(
    (await apiAs(owner.token, 'PATCH', `/v1/employees/${ids['Rui Fictício']}`, { incomeTaxExempt: 'yes' })).status,
  ).toBe(200);
  const draft = await apiAs(owner.token, 'POST', '/v1/payroll-runs', { period: '2027-01' });
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  const runId = draft.body.run.id as string;
  await apiAs(owner.token, 'POST', `/v1/payroll-runs/${runId}/subsidies`, {
    employeeId: ids['Ana Fictícia'],
    christmas: true,
  });
  await apiAs(owner.token, 'POST', '/v1/payroll-runs', { period: '2027-01' });

  await signIn(context, owner.token);
  const errors = watchErrors(page);
  await page.goto('/processamento?mes=2027-01');
  const kpi = page.locator('.kpi').filter({ hasText: 'IRPS retido' });
  await expect(kpi).toContainText(/58[\s.]600,00/);
  await expect(kpi).toContainText('sobre férias e Natal');
  await openMaps(page);
  await expect(page.getByRole('columnheader', { name: 'IRPS', exact: true })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Ana Fictícia' })).toContainText('19 400,00 férias/Natal');

  // A ficha mostra a isenção.
  await page.goto(`/colaboradores/${ids['Rui Fictício']}`);
  await expect(page.locator('select[name="incomeTaxExempt"]')).toHaveValue('yes');

  // Fechado o mês, a obrigação chama-se IRPS e vence no último dia útil de Fevereiro.
  expect((await apiAs(owner.token, 'POST', `/v1/payroll-runs/${runId}/close`)).status).toBe(200);
  await page.goto('/obrigacoes');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('INSS e pagamentos');
  await expect(page.getByText('Resumo IRPS (CSV)')).toBeVisible();
  await openMaps(page);
  await expect(page.getByText('IRPS retido (Categoria A)').first()).toBeVisible();
  await expect(page.getByText('26/02/2027').first()).toBeVisible();
  expect(errors).toEqual([]);
});
