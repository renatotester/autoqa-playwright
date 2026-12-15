const { defineConfig } = require('@playwright/test');

const PORTA = 3100;

module.exports = defineConfig({
  testDir: './tests',
  timeout: 90_000,
  workers: 1,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    browserName: 'chromium',
    headless: true,
    baseURL: `http://localhost:${PORTA}`,
    screenshot: 'on',
    // Vídeo e trace ficam desligados: páginas com WebGL (jogos 3D) travam a gravação ao fechar o navegador.
    video: 'off',
    trace: 'off',
  },
  // Sobe o servidor do AutoQA antes dos testes de API e de ponta a ponta.
  webServer: {
    command: 'node src/server.js',
    url: `http://localhost:${PORTA}/api/saude`,
    env: { PORT: String(PORTA) },
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
