// Motor da auditoria: abre a página num navegador real (Playwright) e coleta métricas e verificações.
// Usado pelo servidor (auditoria pela web) e pelos testes automatizados (tests/).

const TEMPO_LIMITE_MS = 30_000;

/**
 * Audita uma página já aberta num contexto do Playwright.
 * @param {import('@playwright/test').Page} page
 * @param {string} url
 */
async function auditarPagina(page, url) {
  const errosJs = [];
  const errosConsole = [];
  const requestsComErro = [];
  let totalRequests = 0;
  let totalBytes = 0;

  page.on('pageerror', (erro) => errosJs.push(erro.message.split('\n')[0].slice(0, 300)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errosConsole.push(msg.text().slice(0, 300));
  });
  page.on('requestfinished', async (req) => {
    totalRequests += 1;
    try {
      const tamanhos = await req.sizes();
      totalBytes += tamanhos.responseBodySize + tamanhos.responseHeadersSize;
    } catch {
      /* requisição sem corpo */
    }
  });
  page.on('requestfailed', (req) => {
    totalRequests += 1;
    const motivo = req.failure()?.errorText || 'falhou';
    if (!motivo.includes('ERR_ABORTED')) requestsComErro.push({ url: req.url(), status: motivo });
  });
  page.on('response', (resp) => {
    if (resp.status() >= 400) requestsComErro.push({ url: resp.url(), status: resp.status() });
  });

  const inicio = Date.now();
  const resposta = await page.goto(url, { waitUntil: 'load', timeout: TEMPO_LIMITE_MS });
  const tempoCarregamentoMs = Date.now() - inicio;
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});

  const tempos = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    return {
      primeiraPinturaMs: fcp ? Math.round(fcp.startTime) : null,
      domProntoMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
    };
  });

  const conteudo = await page.evaluate(() => {
    const meta = (nome) => document.querySelector(`meta[name="${nome}"]`)?.getAttribute('content')?.trim() || '';
    const imagens = [...document.images];
    const links = [...document.querySelectorAll('a[href]')];
    const campos = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea')];
    const temRotulo = (el) =>
      el.labels?.length > 0 || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title');
    return {
      titulo: document.title.trim(),
      descricao: meta('description'),
      viewport: meta('viewport'),
      idioma: document.documentElement.lang || '',
      h1: document.querySelectorAll('h1').length,
      imagens: imagens.length,
      imagensSemAlt: imagens.filter((i) => !i.hasAttribute('alt')).length,
      links: links.length,
      linksSemTexto: links.filter((a) => !(a.textContent.trim() || a.getAttribute('aria-label') || a.getAttribute('aria-labelledby') ||
        a.getAttribute('title') || a.querySelector('img[alt]:not([alt=""]), svg title, [aria-label]'))).length,
      campos: campos.length,
      camposSemRotulo: campos.filter((c) => !temRotulo(c)).length,
    };
  });

  const urlFinal = page.url();
  const status = resposta ? resposta.status() : null;
  const kb = (b) => Math.round(b / 1024);

  const verificacoes = [
    { nome: 'Página responde sem erro', ok: status !== null && status < 400, detalhe: `HTTP ${status ?? 'sem resposta'}` },
    { nome: 'Conexão segura (HTTPS)', ok: urlFinal.startsWith('https://'), detalhe: urlFinal },
    { nome: 'Carrega em menos de 5 segundos', ok: tempoCarregamentoMs < 5_000, detalhe: `${(tempoCarregamentoMs / 1000).toFixed(1)} s` },
    { nome: 'Sem erros de JavaScript', ok: errosJs.length === 0, detalhe: errosJs.length ? `${errosJs.length} erro(s)` : 'nenhum' },
    { nome: 'Sem requisições com falha', ok: requestsComErro.length === 0, detalhe: requestsComErro.length ? `${requestsComErro.length} falha(s)` : 'nenhuma' },
    { nome: 'Tem título', ok: conteudo.titulo.length > 0, detalhe: conteudo.titulo || 'vazio' },
    { nome: 'Tem meta description (SEO)', ok: conteudo.descricao.length > 0, detalhe: conteudo.descricao ? `${conteudo.descricao.length} caracteres` : 'ausente' },
    { nome: 'Adaptada para celular (meta viewport)', ok: /width\s*=\s*device-width|initial-scale\s*=\s*1/.test(conteudo.viewport), detalhe: conteudo.viewport || 'ausente' },
    { nome: 'Idioma declarado (<html lang>)', ok: conteudo.idioma.length > 0, detalhe: conteudo.idioma || 'ausente' },
    { nome: 'Exatamente um título principal (h1)', ok: conteudo.h1 === 1, detalhe: `${conteudo.h1} h1` },
    { nome: 'Imagens com texto alternativo (alt)', ok: conteudo.imagensSemAlt === 0, detalhe: `${conteudo.imagensSemAlt} de ${conteudo.imagens} sem alt` },
    { nome: 'Links com texto acessível', ok: conteudo.linksSemTexto === 0, detalhe: `${conteudo.linksSemTexto} de ${conteudo.links} sem texto` },
    { nome: 'Campos de formulário com rótulo', ok: conteudo.camposSemRotulo === 0, detalhe: `${conteudo.camposSemRotulo} de ${conteudo.campos} sem rótulo` },
  ];

  return {
    url,
    urlFinal,
    status,
    titulo: conteudo.titulo,
    tempoCarregamentoMs,
    ...tempos,
    totalRequests,
    tamanhoTotalKb: kb(totalBytes),
    errosJs,
    errosConsole: errosConsole.slice(0, 20),
    requestsComErro: requestsComErro.slice(0, 20),
    verificacoes,
    aprovadas: verificacoes.filter((v) => v.ok).length,
    total: verificacoes.length,
    dataExecucao: new Date().toISOString(),
  };
}

module.exports = { auditarPagina, TEMPO_LIMITE_MS };
