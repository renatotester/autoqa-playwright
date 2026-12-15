// Usa o mesmo motor do site (src/auditar.js) como teste automatizado de páginas.
const { test, expect } = require('@playwright/test');
const { auditarPagina } = require('../src/auditar');

// Páginas auditadas. Para auditar outra, acrescente o endereço aqui.
const PAGINAS = ['https://playwright.dev', 'https://renatotester.github.io/CARFUT2050/'];

for (const url of PAGINAS) {
  test(`Auditoria: ${url}`, async ({ page }, testInfo) => {
    const r = await auditarPagina(page, url);

    await testInfo.attach('auditoria.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
    await testInfo.attach('pagina', { body: await page.screenshot(), contentType: 'image/png' });

    expect(r.status, 'a página deve responder sem erro').toBeLessThan(400);
    expect(r.errosJs, 'a página não deve ter erros de JavaScript').toEqual([]);
    expect(r.titulo, 'a página deve ter título').not.toBe('');
  });
}
