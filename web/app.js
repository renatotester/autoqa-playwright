// No GitHub Pages, a página chama o servidor no Render. Servida pelo próprio servidor, usa o mesmo endereço.
const SERVIDOR = location.hostname.endsWith('github.io') ? 'https://autoqa-playwright.onrender.com' : '';

const $ = (id) => document.getElementById(id);
const form = $('form');
const campo = $('url');
const botao = $('botao');
const servidorEl = $('servidor');
let servidorAcordado = false;

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const seg = (ms) => (ms == null ? '–' : `${(ms / 1000).toFixed(1).replace('.', ',')} s`);

// O plano grátis do Render "dorme" sem uso. Já acorda o servidor quando a página abre.
async function acordarServidor() {
  const inicio = Date.now();
  servidorEl.textContent = 'Conectando ao servidor de testes…';
  const aviso = setTimeout(() => {
    servidorEl.textContent = 'O servidor estava dormindo (plano gratuito) e está acordando. Isso leva até 1 minuto, só na primeira vez.';
  }, 4000);
  for (let tentativa = 0; tentativa < 12; tentativa++) {
    try {
      const r = await fetch(`${SERVIDOR}/api/saude`, { cache: 'no-store' });
      if (r.ok) {
        clearTimeout(aviso);
        servidorAcordado = true;
        servidorEl.textContent = `● Servidor pronto${Date.now() - inicio > 4000 ? ' (acordou agora)' : ''}.`;
        servidorEl.className = 'servidor ok';
        return true;
      }
    } catch { /* ainda acordando */ }
    await new Promise((r) => setTimeout(r, 5000));
  }
  clearTimeout(aviso);
  servidorEl.textContent = 'Não consegui falar com o servidor agora. Tente recarregar a página em instantes.';
  servidorEl.className = 'servidor falha';
  return false;
}
const prontoPromessa = acordarServidor();

document.querySelectorAll('.chip').forEach((c) =>
  c.addEventListener('click', () => {
    campo.value = c.dataset.url;
    form.requestSubmit();
  })
);

const PASSOS = ['Abrindo o Chromium', 'Carregando a página', 'Medindo tempo e requisições', 'Conferindo SEO e acessibilidade', 'Tirando os prints'];

function mostrarCarregando() {
  $('passos').innerHTML = PASSOS.map((p) => `<li>${p}</li>`).join('');
  const itens = [...$('passos').children];
  let i = 0;
  itens[0].className = 'atual';
  return setInterval(() => {
    if (i < itens.length - 1) {
      itens[i].className = 'feito';
      i += 1;
      itens[i].className = 'atual';
    }
  }, 2500);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = campo.value.trim();
  if (!url) {
    campo.focus();
    return;
  }

  $('erro').hidden = true;
  $('resultado').hidden = true;
  $('carregando').hidden = false;
  botao.disabled = true;
  botao.textContent = 'Testando…';
  const timer = mostrarCarregando();

  try {
    if (!servidorAcordado) await prontoPromessa;
    const r = await fetch(`${SERVIDOR}/api/auditar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!r.ok) {
      const dados = await r.json().catch(() => ({}));
      throw new Error(dados.erro || `Erro ${r.status}`);
    }
    // A resposta chega em partes (NDJSON): primeiro o resultado, depois os prints.
    await lerLinhas(r, (msg) => {
      if (msg.tipo === 'resultado') {
        clearInterval(timer);
        $('carregando').hidden = true;
        mostrarResultado(msg.dados);
      } else if (msg.tipo === 'prints') {
        mostrarPrints(msg.dados);
      }
    });
  } catch (erro) {
    $('erro').textContent = erro.message === 'Failed to fetch' ? 'Sem conexão com o servidor de testes. Tente de novo em instantes.' : erro.message;
    $('erro').hidden = false;
  } finally {
    clearInterval(timer);
    $('carregando').hidden = true;
    botao.disabled = false;
    botao.textContent = 'Testar';
  }
});

function mostrarResultado(d) {
  const pct = Math.round((d.aprovadas / d.total) * 100);
  const nota = $('nota');
  nota.style.setProperty('--pct', pct);
  nota.dataset.nivel = pct >= 85 ? 'bom' : pct >= 60 ? 'medio' : 'ruim';
  nota.innerHTML = `<span>${d.aprovadas}<small>/${d.total}</small></span>`;
  nota.setAttribute('aria-label', `${d.aprovadas} de ${d.total} verificações aprovadas`);

  $('res-titulo').textContent = d.titulo || '(página sem título)';
  $('res-url').innerHTML = `<a href="${esc(d.urlFinal)}" target="_blank" rel="noopener noreferrer">${esc(d.urlFinal)}</a>`;
  $('res-data').textContent = `Auditado em ${new Date(d.dataExecucao).toLocaleString('pt-BR')}`;

  const metricas = [
    ['Carregamento', seg(d.tempoCarregamentoMs)],
    ['Primeira pintura', seg(d.primeiraPinturaMs)],
    ['Requisições', d.totalRequests],
    ['Tamanho', d.tamanhoTotalKb >= 1024 ? `${(d.tamanhoTotalKb / 1024).toFixed(1).replace('.', ',')} MB` : `${d.tamanhoTotalKb} KB`],
    ['Erros de JS', d.errosJs.length],
    ['Status HTTP', d.status ?? '–'],
  ];
  $('metricas').innerHTML = metricas.map(([n, v]) => `<div class="metrica"><b>${esc(v)}</b><span>${n}</span></div>`).join('');

  $('checks').innerHTML = d.verificacoes
    .map((v) => `<li class="${v.ok ? 'ok' : 'falha'}"><span class="icone" aria-hidden="true">${v.ok ? '✔' : '✘'}</span><span class="texto"><span><span class="sr-only">${v.ok ? 'Aprovado: ' : 'Reprovado: '}</span>${esc(v.nome)}</span><small>${esc(v.detalhe)}</small></span></li>`)
    .join('');

  const blocos = [];
  if (d.errosJs.length) blocos.push(`<h3>Erros de JavaScript</h3><ul class="lista">${d.errosJs.map((e) => `<li><code>${esc(e)}</code></li>`).join('')}</ul>`);
  if (d.requestsComErro.length) blocos.push(`<h3>Requisições com falha</h3><ul class="lista">${d.requestsComErro.map((r) => `<li><b>${esc(r.status)}</b> <code>${esc(r.url.slice(0, 120))}</code></li>`).join('')}</ul>`);
  $('problemas').innerHTML = blocos.join('');

  ultimo = d;
  renderTecnico(d);
  selecionarAba('aba-resumo', false);
  $('prints').hidden = true;
  $('prints-status').textContent = 'Gerando os prints da página…';

  $('resultado').hidden = false;
  $('resultado').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('res-titulo').setAttribute('tabindex', '-1');
  $('res-titulo').focus({ preventScroll: true });
}

async function lerLinhas(resposta, aoReceber) {
  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder();
  let resto = '';
  for (;;) {
    const { value, done } = await leitor.read();
    if (value) resto += decodificador.decode(value, { stream: true });
    let i;
    while ((i = resto.indexOf('\n')) >= 0) {
      const linha = resto.slice(0, i).trim();
      resto = resto.slice(i + 1);
      if (linha) aoReceber(JSON.parse(linha));
    }
    if (done) break;
  }
  if (resto.trim()) aoReceber(JSON.parse(resto));
}

function mostrarPrints(p) {
  if (p && p.desktop) {
    $('print-desktop').src = p.desktop;
    $('print-celular').src = p.celular || '';
    $('print-celular').closest('figure').hidden = !p.celular;
    $('prints').hidden = false;
    $('prints-status').textContent = '';
  } else {
    $('prints-status').textContent = 'Não foi possível gerar os prints desta página (o resultado acima não é afetado).';
  }
}

// ---------- Abas: Resumo / Relatório técnico ----------
let ultimo = null;
const abas = [$('aba-resumo'), $('aba-tecnico')];
function selecionarAba(id, focar = true) {
  for (const aba of abas) {
    const ativa = aba.id === id;
    aba.setAttribute('aria-selected', String(ativa));
    aba.tabIndex = ativa ? 0 : -1;
    $(aba.getAttribute('aria-controls')).hidden = !ativa;
    if (ativa && focar) aba.focus();
  }
}
abas.forEach((aba, i) => {
  aba.addEventListener('click', () => selecionarAba(aba.id));
  aba.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      selecionarAba(abas[(i + (e.key === 'ArrowRight' ? 1 : abas.length - 1)) % abas.length].id);
    }
  });
});

const jsonRelatorio = () => JSON.stringify(ultimo, null, 2);
$('baixar-json').addEventListener('click', () => {
  if (!ultimo) return;
  const nome = new URL(ultimo.urlFinal).hostname.replace(/\W+/g, '-');
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([jsonRelatorio()], { type: 'application/json' })),
    download: `autoqa-${nome}-${ultimo.dataExecucao.slice(0, 10)}.json`,
  });
  a.click();
  URL.revokeObjectURL(a.href);
});
$('copiar-json').addEventListener('click', async (e) => {
  if (!ultimo) return;
  try {
    await navigator.clipboard.writeText(jsonRelatorio());
    e.target.textContent = 'Copiado!';
  } catch {
    e.target.textContent = 'Não foi possível copiar';
  }
  setTimeout(() => { e.target.textContent = 'Copiar JSON'; }, 2000);
});

const ms = (v) => (v == null ? '–' : `${v} ms`);
const kbTxt = (v) => (v == null ? '–' : v >= 1024 ? `${(v / 1024).toFixed(2).replace('.', ',')} MB` : `${String(v).replace('.', ',')} KB`);
const tabela = (cab, linhas) =>
  `<div class="tabela-wrap"><table><thead><tr>${cab.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${linhas.join('') || `<tr><td colspan="${cab.length}" class="vazio">nenhum</td></tr>`}</tbody></table></div>`;

function renderTecnico(d) {
  const t = d.tecnico;
  const n = t.navegacao || {};
  const etapas = [
    ['DNS', n.dnsMs], ['Conexão TCP', n.conexaoMs], ['TLS', n.tlsMs], ['TTFB (espera do servidor)', n.ttfbMs],
    ['Download do HTML', n.downloadHtmlMs], ['DOMContentLoaded', n.domProntoMs], ['Primeira pintura (FCP)', n.primeiraPinturaMs], ['Evento load', n.loadMs],
  ];
  const seguranca = t.cabecalhosSeguranca;
  const presentes = seguranca.filter((c) => c.presente).length;

  $('tecnico').innerHTML = `
    <div class="tec-grade">
      <section class="tec-card">
        <h4>Tempos de navegação</h4>
        ${tabela(['Etapa', 'Tempo'], etapas.map(([nome, v]) => `<tr><td>${nome}</td><td class="num">${ms(v)}</td></tr>`))}
        <p class="nota-tec">Medidos pela Navigation Timing API no Chromium do servidor. Protocolo: <code>${esc(n.protocolo || '–')}</code> · HTML transferido: ${kbTxt(n.htmlTransferidoKb)}</p>
      </section>
      <section class="tec-card">
        <h4>Resposta do servidor</h4>
        ${tabela(['Cabeçalho', 'Valor'], [
          ['Status', d.status], ['server', t.servidor.server], ['content-type', t.servidor.contentType],
          ['content-encoding', t.servidor.compressao || 'sem compressão'], ['cache-control', t.servidor.cacheControl],
        ].map(([k, v]) => `<tr><td><code>${k}</code></td><td>${esc(v ?? '–')}</td></tr>`))}
        <h4>Redirecionamentos</h4>
        ${tabela(['Status', 'De'], t.redirecionamentos.map((r) => `<tr><td class="num">${esc(r.status ?? '–')}</td><td class="url">${esc(r.url)}</td></tr>`))}
      </section>
    </div>

    <section class="tec-card">
      <h4>Cabeçalhos de segurança <span class="contagem">${presentes}/${seguranca.length}</span></h4>
      ${tabela(['Cabeçalho', 'Situação', 'Para que serve'], seguranca.map((c) => `<tr>
        <td><code>${c.nome}</code></td>
        <td class="${c.presente ? 'ok' : 'falha'}">${c.presente ? `✔ presente${c.valor ? `<small class="valor">${esc(c.valor)}</small>` : ''}` : '✘ ausente'}</td>
        <td>${esc(c.explicacao)}</td></tr>`))}
    </section>

    <div class="tec-grade">
      <section class="tec-card">
        <h4>Recursos por tipo</h4>
        ${tabela(['Tipo', 'Qtd.', 'Tamanho'], t.recursosPorTipo.map((r) => `<tr><td><code>${esc(r.tipo)}</code></td><td class="num">${r.quantidade}</td><td class="num">${kbTxt(r.kb)}</td></tr>`))}
      </section>
      <section class="tec-card">
        <h4>DOM e SEO técnico</h4>
        ${tabela(['Item', 'Valor'], [
          ['Nós no DOM', t.dom.nos], ['Tamanho do HTML', kbTxt(t.dom.htmlKb)], ['Scripts', t.dom.scripts], ['Folhas de estilo', t.dom.folhasDeEstilo],
          ['iframes', t.dom.iframes], ['charset', t.seo.charset], ['canonical', t.seo.canonical || 'ausente'], ['og:title', t.seo.ogTitle || 'ausente'],
        ].map(([k, v]) => `<tr><td>${k}</td><td class="url">${esc(v)}</td></tr>`))}
      </section>
    </div>

    <section class="tec-card">
      <h4>Recursos mais pesados</h4>
      ${tabela(['URL', 'Tipo', 'Tamanho', 'Tempo', 'Status'], t.maioresRecursos.map((r) => `<tr><td class="url">${esc(r.url)}</td><td><code>${esc(r.tipo)}</code></td><td class="num">${kbTxt(r.kb)}</td><td class="num">${ms(r.ms)}</td><td class="num">${esc(r.status ?? '–')}</td></tr>`))}
    </section>

    <div class="tec-grade">
      <section class="tec-card">
        <h4>Domínios de terceiros</h4>
        ${tabela(['Domínio', 'Requisições'], t.dominiosTerceiros.map((x) => `<tr><td><code>${esc(x.dominio)}</code></td><td class="num">${x.requisicoes}</td></tr>`))}
      </section>
      <section class="tec-card">
        <h4>Console</h4>
        ${tabela(['Nível', 'Mensagem'], [
          ...d.errosJs.map((m) => `<tr><td class="falha">exceção JS</td><td><code>${esc(m)}</code></td></tr>`),
          ...d.errosConsole.map((m) => `<tr><td class="falha">error</td><td><code>${esc(m)}</code></td></tr>`),
          ...t.avisosConsole.map((m) => `<tr><td>warning</td><td><code>${esc(m)}</code></td></tr>`),
        ])}
      </section>
    </div>

    <section class="tec-card">
      <h4>Requisições com falha</h4>
      ${tabela(['Status', 'URL'], d.requestsComErro.map((r) => `<tr><td class="falha num">${esc(r.status)}</td><td class="url">${esc(r.url)}</td></tr>`))}
    </section>

    <details class="json">
      <summary>JSON completo</summary>
      <pre>${esc(jsonRelatorio())}</pre>
    </details>`;
}
