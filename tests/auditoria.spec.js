const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// A home do GitHub tem uma animação 3D (WebGL) que trava a gravação de vídeo e trace
// ao fechar o navegador. Nesta auditoria a evidência é o print da página inteira.
test.use({ video: 'off', trace: 'off' });

// Páginas auditadas. Para auditar outra, acrescente o endereço aqui.
const PAGINAS = ['https://github.com'];

for (const url of PAGINAS) {
  test(`Auditoria automática: ${url}`, async ({ page }, testInfo) => {
    const errosJs = [];
    const requestsComErro = [];

    page.on('pageerror', (erro) => errosJs.push(erro.message));
    page.on('response', (resposta) => {
      if (resposta.status() >= 400) {
        requestsComErro.push({ url: resposta.url(), status: resposta.status() });
      }
    });

    const inicio = Date.now();
    const resposta = await page.goto(url, { waitUntil: 'load' });
    const tempoCarregamentoMs = Date.now() - inicio;

    const relatorio = {
      url,
      status: resposta ? resposta.status() : null,
      titulo: await page.title(),
      tempoCarregamentoMs,
      errosJs,
      requestsComErro,
      dataExecucao: new Date().toISOString(),
    };

    // Evidências anexadas ao relatório HTML
    await testInfo.attach('relatorio.json', {
      body: JSON.stringify(relatorio, null, 2),
      contentType: 'application/json',
    });
    await testInfo.attach('pagina-inteira', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });

    fs.mkdirSync('reports', { recursive: true });
    const nome = new URL(url).hostname.replace(/\W+/g, '-');
    fs.writeFileSync(path.join('reports', `${nome}.json`), JSON.stringify(relatorio, null, 2));
    console.log(relatorio);

    expect(relatorio.status, 'a página deve responder sem erro').toBeLessThan(400);
    expect(errosJs, 'a página não deve ter erros de JavaScript').toEqual([]);
  });
}
