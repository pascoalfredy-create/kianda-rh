import { expect, test } from '@playwright/test';
import { apiAs, closePool, registerCompany, signIn, watchErrors } from './support.js';

test.afterAll(closePool);
const usd = (value: string) => new RegExp(`USD ${value.replace('.', '[\\s.]')},00`);

test('corrigir erro salarial actualiza ficha e lista sem recarregar nem criar redução salarial', async ({
  page,
  context,
}) => {
  const company = await registerCompany();
  const created = await apiAs(company.token, 'POST', '/v1/employees', {
    number: '1',
    name: 'Pessoa com erro de digitação',
    jobTitle: 'Técnico',
    contract: { type: 'indefinite', startDate: '2026-11-01', base: 285600000, currency: 'USD', baseUsd: 300000 },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  await signIn(context, company.token);
  const errors = watchErrors(page);
  await page.goto(`/colaboradores?ficha=${created.body.id}&s=contrato`);
  let navigations = 0;
  page.on('request', request => {
    if (request.isNavigationRequest() && request.resourceType() === 'document') navigations++;
  });
  const current = page
    .locator('.card.section')
    .filter({ has: page.getByRole('heading', { name: 'Remuneração em vigor', exact: true }) });
  await expect(current).toContainText(usd('300.000'));
  await page.getByRole('button', { name: 'Corrigir erro de registo', exact: true }).click();
  const form = page.getByRole('form', { name: 'Correcção de remuneração', exact: true });
  await expect(form.getByLabel('Registo a corrigir')).toBeVisible();
  await form.getByLabel('Salário base (USD)', { exact: true }).fill('3000');
  await form.getByLabel('Justificação da correcção', { exact: true }).fill('Zeros a mais na admissão');
  await form.getByRole('button', { name: 'Guardar correcção', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Correcção gravada');
  await expect(current).toContainText(usd('3.000'));
  await expect(current).not.toContainText(usd('300.000'));
  await expect(page.locator('.hero .facts')).toContainText(usd('3.000'));
  const history = page
    .locator('.card.section')
    .filter({ has: page.getByRole('heading', { name: 'Histórico salarial', exact: true }) });
  await expect(history.getByRole('row')).toHaveCount(2);
  await expect(history).not.toContainText('-99');
  const profile = await apiAs(company.token, 'GET', `/v1/employees/${created.body.id}`);
  expect(profile.body.compensation.history).toHaveLength(1);
  expect(profile.body.compensation.current.baseForeignMinor).toBe(300000);
  await page.getByRole('link', { name: 'Histórico', exact: true }).click();
  await expect(page.locator('.timeline')).toContainText('Correcção de remuneração');
  await expect(page.locator('.timeline')).toContainText('Zeros a mais na admissão');
  await expect(page.locator('.timeline')).toContainText(usd('300.000'));
  await expect(page.locator('.timeline')).toContainText(usd('3.000'));
  await page.getByRole('button', { name: 'Fechar janela', exact: true }).click();
  await expect(page.getByRole('row', { name: /Pessoa com erro de digitação/ })).toContainText(
    /2[\s.]856[\s.]000,00 Kz/,
  );
  expect(navigations).toBe(0);
  expect(errors).toEqual([]);
});

test('alteração futura informa o agendamento; efeito hoje actualiza o cartão e os campos reabertos', async ({
  page,
  context,
}) => {
  const company = await registerCompany();
  const created = await apiAs(company.token, 'POST', '/v1/employees', {
    number: '1',
    name: 'Pessoa com aumento',
    jobTitle: 'Técnico',
    contract: { type: 'indefinite', startDate: '2026-11-01', base: 2856000, currency: 'USD', baseUsd: 3000 },
  });
  expect(created.status).toBe(201);
  await signIn(context, company.token);
  await page.goto(`/colaboradores/${created.body.id}?s=contrato`);
  const current = page
    .locator('.card.section')
    .filter({ has: page.getByRole('heading', { name: 'Remuneração em vigor', exact: true }) });
  // Data futura relativa a hoje (dia 1 do mês seguinte, em Luanda), para o teste não caducar.
  const [y, m] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Luanda' })
    .format(new Date())
    .split('-')
    .map(Number);
  const next = m === 12 ? `${y! + 1}-01-01` : `${y}-${String(m! + 1).padStart(2, '0')}-01`;
  await page.getByRole('button', { name: 'Registar alteração salarial', exact: true }).click();
  let form = page.getByRole('form', { name: 'Alteração salarial', exact: true });
  await form.getByLabel('Data de efeito', { exact: true }).fill(next);
  await form.getByLabel('Salário base (USD)', { exact: true }).fill('3300');
  await form.getByLabel('Motivo', { exact: true }).fill('Aumento acordado');
  await expect(form).toContainText(/\+10[,.]00\s*%/);
  await form.getByRole('button', { name: 'Registar', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(
    `Alteração agendada para ${next.split('-').reverse().join('/')}`,
  );
  await expect(current).toContainText(usd('3.000'));
  await page.getByRole('button', { name: 'Registar alteração salarial', exact: true }).click();
  form = page.getByRole('form', { name: 'Alteração salarial', exact: true });
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Luanda' }).format(new Date());
  await form.getByLabel('Data de efeito', { exact: true }).fill(today);
  await form.getByLabel('Salário base (USD)', { exact: true }).fill('3200');
  await form.getByLabel('Motivo', { exact: true }).fill('Ajuste com efeito imediato');
  await form.getByRole('button', { name: 'Registar', exact: true }).click();
  await expect(current).toContainText(usd('3.200'));
  await page.getByRole('button', { name: 'Registar alteração salarial', exact: true }).click();
  await expect(
    page
      .getByRole('form', { name: 'Alteração salarial', exact: true })
      .getByLabel('Salário base (USD)', { exact: true }),
  ).toHaveValue(/3[\s.]200,00/);
});
