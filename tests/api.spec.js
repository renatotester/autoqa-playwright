// Testes da API do servidor (src/server.js), iniciado automaticamente pelo playwright.config.js.
const { test, expect } = require('@playwright/test');

test.describe('API /api/auditar', () => {
  test('o servidor responde na rota de saúde', async ({ request }) => {
    const r = await request.get('/api/saude');
    expect(r.ok()).toBeTruthy();
    expect(await r.json()).toMatchObject({ ok: true });
  });

  test('recusa endereço inválido', async ({ request }) => {
    const r = await request.post('/api/auditar', { data: { url: 'isso não é um site' } });
    expect(r.status()).toBe(400);
  });

  for (const local of ['http://localhost:3000', 'http://127.0.0.1', 'http://192.168.0.1', 'http://169.254.169.254/latest/meta-data']) {
    test(`bloqueia endereço interno: ${local}`, async ({ request }) => {
      const r = await request.post('/api/auditar', { data: { url: local } });
      expect(r.status()).toBe(400);
      expect((await r.json()).erro).toContain('sites públicos');
    });
  }

  test('audita um site real: resultado primeiro, prints depois (NDJSON)', async ({ request }) => {
    const r = await request.post('/api/auditar', { data: { url: 'playwright.dev' }, timeout: 60_000 });
    expect(r.status()).toBe(200);
    expect(r.headers()['content-type']).toContain('application/x-ndjson');
    const linhas = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
    expect(linhas.map((l) => l.tipo)).toEqual(['resultado', 'prints']);

    const d = linhas[0].dados;
    expect(d.urlFinal).toContain('playwright.dev');
    expect(d.verificacoes).toHaveLength(d.total);
    expect(d.aprovadas).toBeGreaterThan(0);
    expect(d.tecnico.cabecalhosSeguranca).toHaveLength(6);
    expect(d.tecnico.recursosPorTipo.length).toBeGreaterThan(0);
    expect(d.tecnico.navegacao.ttfbMs).not.toBeNull();

    const p = linhas[1].dados;
    expect(p.desktop).toMatch(/^data:image\/jpeg;base64,/);
    expect(p.celular).toMatch(/^data:image\/jpeg;base64,/);
  });
});
