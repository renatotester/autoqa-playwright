// Motor da auditoria: abre a página num navegador real (Playwright) e coleta métricas e verificações.
// Usado pelo servidor (auditoria pela web) e pelos testes automatizados (tests/).

const TEMPO_LIMITE_MS = 30_000;

const CABECALHOS_SEGURANCA = [
  ['strict-transport-security', 'HSTS: obriga o navegador a usar HTTPS'],
  ['content-security-policy', 'CSP: limita de onde scripts e recursos podem vir'],
  ['x-content-type-options', 'Impede o navegador de "adivinhar" o tipo do arquivo'],
  ['x-frame-options', 'Protege contra clickjacking (página dentro de iframe)'],
  ['referrer-policy', 'Controla o que é enviado no cabeçalho Referer'],
  ['permissions-policy', 'Limita acesso a câmera, microfone, localização…'],
];

const kb = (b) => Math.round((b / 1024) * 10) / 10;

/**
 * Audita uma página já aberta num contexto do Playwright.
 * @param {import('@playwright/test').Page} page
 * @param {string} url
 */
async function auditarPagina(page, url) {
  const errosJs = [];
  const errosConsole = [];
  const avisosConsole = [];
  const requestsComErro = [];
  const recursos = [];

  page.on('pageerror', (erro) => errosJs.push(erro.message.split('\n')[0].slice(0, 300)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errosConsole.push(msg.text().slice(0, 300));
    else if (msg.type() === 'warning') avisosConsole.push(msg.text().slice(0, 300));
  });
  page.on('requestfinished', async (req) => {
    const item = { url: req.url(), tipo: req.resourceType(), bytes: 0, ms: null, status: null };
    recursos.push(item);
    try {
      const [tamanhos, resp] = await Promise.all([req.sizes(), req.response()]);
      item.bytes = tamanhos.responseBodySize + tamanhos.responseHeadersSize;
      item.status = resp ? resp.status() : null;
      const t = req.timing();
      if (t.responseEnd > 0) item.ms = Math.round(t.responseEnd);
    } catch {
      /* requisição sem corpo */
    }
  });
  page.on('requestfailed', (req) => {
    recursos.push({ url: req.url(), tipo: req.resourceType(), bytes: 0, ms: null, status: 'falhou' });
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

  const navegacao = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const ms = (v) => (v == null || Number.isNaN(v) ? null : Math.max(0, Math.round(v)));
    if (!n) return { primeiraPinturaMs: fcp ? ms(fcp.startTime) : null };
    return {
      protocolo: n.nextHopProtocol || null,
      dnsMs: ms(n.domainLookupEnd - n.domainLookupStart),
      conexaoMs: ms(n.connectEnd - n.connectStart),
      tlsMs: n.secureConnectionStart > 0 ? ms(n.connectEnd - n.secureConnectionStart) : null,
      ttfbMs: ms(n.responseStart - n.requestStart),
      downloadHtmlMs: ms(n.responseEnd - n.responseStart),
      domProntoMs: ms(n.domContentLoadedEventEnd),
      loadMs: ms(n.loadEventEnd),
      primeiraPinturaMs: fcp ? ms(fcp.startTime) : null,
      htmlTransferidoKb: Math.round((n.transferSize / 1024) * 10) / 10,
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
      nosDom: document.getElementsByTagName('*').length,
      htmlKb: Math.round((document.documentElement.outerHTML.length / 1024) * 10) / 10,
      scripts: document.scripts.length,
      folhasDeEstilo: document.querySelectorAll('link[rel="stylesheet"], style').length,
      iframes: document.querySelectorAll('iframe').length,
      canonical: document.querySelector('link[rel="canonical"]')?.href || '',
      ogTitle: document.querySelector('meta[property="og:title"]')?.content || '',
      charset: document.characterSet,
    };
  });

  const urlFinal = page.url();
  const status = resposta ? resposta.status() : null;
  const cabecalhos = resposta ? await resposta.allHeaders().catch(() => ({})) : {};

  // Redirecionamentos até a página final
  const redirecionamentos = [];
  for (let r = resposta?.request().redirectedFrom(); r; r = r.redirectedFrom()) {
    const resp = await r.response().catch(() => null);
    redirecionamentos.unshift({ url: r.url(), status: resp ? resp.status() : null });
  }

  // Recursos agrupados por tipo e os mais pesados
  const porTipo = new Map();
  for (const r of recursos) {
    const atual = porTipo.get(r.tipo) || { tipo: r.tipo, quantidade: 0, bytes: 0 };
    atual.quantidade += 1;
    atual.bytes += r.bytes;
    porTipo.set(r.tipo, atual);
  }
  const totalBytes = recursos.reduce((s, r) => s + r.bytes, 0);
  const hostPrincipal = new URL(urlFinal).hostname.replace(/^www\./, '');
  const dominios = new Map();
  for (const r of recursos) {
    try {
      const h = new URL(r.url).hostname;
      if (!h.endsWith(hostPrincipal)) dominios.set(h, (dominios.get(h) || 0) + 1);
    } catch { /* data: e afins */ }
  }

  const tecnico = {
    navegacao,
    servidor: {
      server: cabecalhos.server || null,
      contentType: cabecalhos['content-type'] || null,
      compressao: cabecalhos['content-encoding'] || null,
      cacheControl: cabecalhos['cache-control'] || null,
    },
    cabecalhosSeguranca: CABECALHOS_SEGURANCA.map(([nome, explicacao]) => ({
      nome,
      explicacao,
      presente: nome in cabecalhos,
      valor: cabecalhos[nome] ? cabecalhos[nome].slice(0, 200) : null,
    })),
    redirecionamentos,
    recursosPorTipo: [...porTipo.values()].map((t) => ({ tipo: t.tipo, quantidade: t.quantidade, kb: kb(t.bytes) })).sort((a, b) => b.kb - a.kb),
    maioresRecursos: [...recursos].sort((a, b) => b.bytes - a.bytes).slice(0, 8)
      .map((r) => ({ url: r.url.slice(0, 200), tipo: r.tipo, kb: kb(r.bytes), ms: r.ms, status: r.status })),
    dominiosTerceiros: [...dominios.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([dominio, requisicoes]) => ({ dominio, requisicoes })),
    dom: { nos: conteudo.nosDom, htmlKb: conteudo.htmlKb, scripts: conteudo.scripts, folhasDeEstilo: conteudo.folhasDeEstilo, iframes: conteudo.iframes },
    seo: { canonical: conteudo.canonical || null, ogTitle: conteudo.ogTitle || null, charset: conteudo.charset },
    avisosConsole: avisosConsole.slice(0, 20),
  };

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
    primeiraPinturaMs: navegacao.primeiraPinturaMs ?? null,
    domProntoMs: navegacao.domProntoMs ?? null,
    totalRequests: recursos.length,
    tamanhoTotalKb: Math.round(totalBytes / 1024),
    errosJs,
    errosConsole: errosConsole.slice(0, 20),
    requestsComErro: requestsComErro.slice(0, 20),
    verificacoes,
    aprovadas: verificacoes.filter((v) => v.ok).length,
    total: verificacoes.length,
    tecnico,
    dataExecucao: new Date().toISOString(),
  };
}

module.exports = { auditarPagina, TEMPO_LIMITE_MS };
