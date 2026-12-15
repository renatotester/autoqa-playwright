// Teste de ponta a ponta do site: o usuário digita um endereço e vê o resultado.
const { test, expect } = require('@playwright/test');

test('o visitante audita um site pela página', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Teste seu site' })).toBeVisible();
  await expect(page.locator('#servidor')).toContainText('Servidor pronto');

  await page.getByLabel('Endereço do site').fill('playwright.dev');
  await page.getByRole('button', { name: 'Testar' }).click();

  await expect(page.locator('#resultado')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#res-url')).toContainText('playwright.dev');
  await expect(page.locator('#checks li')).toHaveCount(13);
  await expect(page.locator('#print-celular')).toHaveAttribute('src', /^data:image/, { timeout: 30_000 });

  // Relatório técnico para programadores
  await page.getByRole('tab', { name: 'Relatório técnico' }).click();
  await expect(page.getByRole('tab', { name: 'Relatório técnico' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#painel-tecnico')).toContainText('Cabeçalhos de segurança');
  await expect(page.locator('#painel-tecnico')).toContainText('TTFB');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar relatório (JSON)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^autoqa-playwright-dev-.*\.json$/);
});

test('mostra erro amigável para domínio inexistente', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Endereço do site').fill('dominio-que-nao-existe-123456.com.br');
  await page.getByRole('button', { name: 'Testar' }).click();
  await expect(page.getByRole('alert')).toContainText('não existe', { timeout: 30_000 });
});
