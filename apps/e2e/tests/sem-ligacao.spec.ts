import { expect, test } from '@playwright/test';
import { closePool, sql } from './support.js';

test.afterAll(closePool);

test.use({ serviceWorkers: 'allow' });

/** Ecrã de falha de ligação: distingue «sem rede» de «servidor sem resposta» e recupera sozinho. */
test('sem ligação ao servidor mostra o motivo certo e volta quando o servidor responde', async ({ page, context }) => {
  await page.goto('/login');
  // O tsconfig dos testes não inclui o DOM: o código corre no navegador, escrito como texto.
  await page.evaluate(`(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
  })()`);
  await page.reload();
  await page.evaluate('navigator.serviceWorker.ready.then(() => true)');
  expect(await page.evaluate('!!navigator.serviceWorker.controller')).toBe(true);

  // Servidor inacessível com o aparelho em rede: o pedido falha ao nível da ligação.
  await context.route('**/*', route => route.abort('connectionrefused'));
  await page.goto('/colaboradores');
  await expect(page.getByRole('heading', { name: 'Não foi possível ligar ao Kianda' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('O servidor continua sem responder a partir desta rede');
  await page.getByText('Detalhes para o suporte').click();
  await expect(page.locator('#d-url')).toHaveText('/colaboradores');
  await expect(page.locator('#d-server')).toContainText('sem ligação ao servidor');

  // O servidor volta: a verificação seguinte abre a página pedida.
  await context.unroute('**/*');
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page).toHaveURL(/\/(colaboradores|login)/);
  await expect(page.getByRole('heading', { name: 'Não foi possível ligar ao Kianda' })).toHaveCount(0);
  // A falha registada no aparelho chega ao servidor quando a ligação volta, e sai do aparelho.
  await expect
    .poll(
      async () =>
        (
          await sql<{ n: number }>(
            "select count(*)::int as n from connectivity_reports where path='/colaboradores' and server_status='sem ligação ao servidor' and created_at > now() - interval '2 minutes'",
          )
        )[0]!.n,
    )
    .toBeGreaterThan(0);
  await expect.poll(() => page.evaluate("localStorage.getItem('kianda_connectivity')")).toBeNull();

  // Aparelho sem rede: o mesmo ecrã diz «Sem rede».
  await context.setOffline(true);
  await page.goto('/ausencias-inexistente').catch(() => {});
  await expect(page.getByRole('heading', { name: 'Sem rede' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('À espera de rede');
  await context.setOffline(false);
});
