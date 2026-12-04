import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiAs, closePool, PASSWORD, registerCompany, signIn, sql } from './support.js';

test.afterAll(closePool);

async function adminToken(seed: string) {
  await sql(
    "insert into companies (id, name, nif) values ($1, 'Administração Kianda', 'PLATAFORMA') on conflict (nif) do nothing",
    [randomUUID()],
  );
  const email = `emails.${randomUUID().slice(0, 8)}@e2e.kianda.test`;
  await sql(
    `insert into users (id, company_id, name, email, role, password_hash)
    select $1, c.id, 'Administrador', $2, 'owner', u.password_hash from companies c
    join users u on u.company_id = $3 where c.nif = 'PLATAFORMA'`,
    [randomUUID(), email, seed],
  );
  await sql('insert into platform_admins (email) values ($1) on conflict do nothing', [email]);
  const login = await apiAs<{ token: string }>('', 'POST', '/v1/auth/login', {
    email,
    password: PASSWORD,
    area: 'plataforma',
  });
  expect(login.status).toBe(200);
  return login.body.token;
}

test('consola › emails agrupados por empresa, com filtros, Excel e reenvio da confirmação', async ({
  page,
  context,
}) => {
  const owner = await registerCompany({ name: `Emails E2E ${randomUUID().slice(0, 6)}` });
  const [co] = await sql<{ name: string }>('select name from companies where id=$1', [owner.id]);
  await sql('update users set email_verification_required = true, email_verified_at = null where company_id = $1', [
    owner.id,
  ]);
  await sql(
    `insert into outbound_emails (company_id, to_address, subject, kind, status, error)
     values ($1, 'rh@e2e.kianda.test', 'Recibo de vencimento — Novembro', 'recibo', 'failed', 'Caixa de correio inexistente'),
            ($1, 'rh@e2e.kianda.test', 'Bem-vindo ao Kianda', 'boas_vindas', 'sent', null)`,
    [owner.id],
  );
  await signIn(context, await adminToken(owner.id));
  await page.goto(`/plataforma/emails?q=${encodeURIComponent(co!.name)}`);
  const group = page.locator('.mail-groups details').first();
  await expect(group.locator('summary')).toContainText(co!.name);
  await expect(group.locator('summary')).toContainText('1 falhado');
  await expect(group.locator('summary')).toContainText('Email por confirmar');
  await expect(group).toHaveAttribute('open', '');
  await expect(group).toContainText('Caixa de correio inexistente');

  // Só os 5 mais recentes à vista; o resto com «Ver mais».
  for (let i = 1; i <= 5; i++)
    await sql(
      `insert into outbound_emails (company_id, to_address, subject, kind, status, created_at)
       values ($1, 'rh@e2e.kianda.test', $2, 'convite', 'sent', now() - ($3 || ' hours')::interval)`,
      [owner.id, `Convite antigo ${i}`, String(i)],
    );
  await page.reload();
  const opened = page.locator('.mail-groups details').first();
  await expect(opened.locator('tbody tr')).toHaveCount(5);
  await opened.getByRole('button', { name: /^Ver mais \d+ emails?$/ }).click();
  await expect.poll(() => opened.locator('tbody tr').count()).toBeGreaterThanOrEqual(9);
  await opened.getByRole('button', { name: 'Recolher', exact: true }).click();
  await expect(opened.locator('tbody tr')).toHaveCount(5);
  await page.getByRole('button', { name: 'Recolher todos' }).click();
  await expect(opened).not.toHaveAttribute('open', '');
  await page.getByRole('button', { name: 'Ver todos' }).click();
  await expect(opened).toHaveAttribute('open', '');

  // Filtro por estado.
  await page.getByLabel('Estado').selectOption('failed');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/estado=failed/);
  await expect(page.locator('.mail-groups details').first()).not.toContainText('Bem-vindo ao Kianda');

  // Excel com o que está filtrado.
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Exportar Excel' }).click();
  expect((await download).suggestedFilename()).toMatch(/^kianda-emails-\d{4}-\d{2}-\d{2}\.xlsx$/);

  // Reenvio: aqui o envio de emails não está configurado, e a consola di-lo.
  await page.locator('.mail-groups details').first().getByRole('button', { name: 'Reenviar confirmação' }).click();
  await expect(page.locator('.mail-groups details').first()).toContainText(
    /Ligação reenviada|não está configurado|Tente daqui a/,
  );
});
