const { test, expect } = require('@playwright/test');

test('Título da página do Playwright', async ({ page }) => {
  await page.goto('https://playwright.dev');
  await expect(page).toHaveTitle(/Playwright/);
});
