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
  botao.textContent = 'Auditando…';
  const timer = mostrarCarregando();

  try {
    if (!servidorAcordado) await prontoPromessa;
    const r = await fetch(`${SERVIDOR}/api/auditar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const dados = await r.json().catch(() => ({ erro: 'Resposta inválida do servidor.' }));
    if (!r.ok) throw new Error(dados.erro || `Erro ${r.status}`);
    mostrarResultado(dados);
  } catch (erro) {
    $('erro').textContent = erro.message === 'Failed to fetch' ? 'Sem conexão com o servidor de testes. Tente de novo em instantes.' : erro.message;
    $('erro').hidden = false;
  } finally {
    clearInterval(timer);
    $('carregando').hidden = true;
    botao.disabled = false;
    botao.textContent = 'Auditar';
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

  $('print-desktop').src = d.prints.desktop;
  $('print-celular').src = d.prints.celular;

  const { prints, ...semPrints } = d;
  $('json').textContent = JSON.stringify(semPrints, null, 2);

  $('resultado').hidden = false;
  $('resultado').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('res-titulo').setAttribute('tabindex', '-1');
  $('res-titulo').focus({ preventScroll: true });
}
