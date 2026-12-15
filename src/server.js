// Servidor do AutoQA: recebe um endereço, audita com Playwright (Chromium) e devolve o resultado.
const path = require('path');
const dns = require('dns').promises;
const net = require('net');
const express = require('express');
const { chromium } = require('playwright');
const { auditarPagina } = require('./auditar');

const PORT = process.env.PORT || 3000;
const ORIGENS_PERMITIDAS = (process.env.ORIGENS_PERMITIDAS || 'https://renatotester.github.io').split(',');
const LIMITE_POR_IP = 8; // auditorias a cada 10 minutos
const MAX_FILA = 5;

// ---------- Segurança: só sites públicos (nada de localhost ou rede interna) ----------
function ipPrivado(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return ipPrivado(v6.slice(7));
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb');
}

const cacheDns = new Map();
// Retorna 'publico', 'privado' ou 'inexistente'.
async function verificarHost(host) {
  if (cacheDns.has(host)) return cacheDns.get(host);
  let situacao;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) situacao = 'privado';
  else if (net.isIP(host)) situacao = ipPrivado(host) ? 'privado' : 'publico';
  else {
    try {
      const enderecos = await dns.lookup(host, { all: true });
      situacao = enderecos.every((r) => !ipPrivado(r.address)) ? 'publico' : 'privado';
    } catch {
      situacao = 'inexistente';
    }
  }
  if (cacheDns.size > 1000) cacheDns.clear();
  cacheDns.set(host, situacao);
  return situacao;
}

function normalizarUrl(texto) {
  let t = String(texto || '').trim();
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) t = `https://${t}`;
  try {
    const u = new URL(t);
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.') && !net.isIP(u.hostname) && u.hostname !== 'localhost') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// ---------- Limite de uso por IP ----------
const usoPorIp = new Map();
function dentroDoLimite(ip) {
  const agora = Date.now();
  const lista = (usoPorIp.get(ip) || []).filter((t) => agora - t < 10 * 60_000);
  if (lista.length >= LIMITE_POR_IP) return false;
  lista.push(agora);
  usoPorIp.set(ip, lista);
  return true;
}

// ---------- Navegador compartilhado e fila (uma auditoria por vez, cabe no plano grátis) ----------
let navegador;
async function obterNavegador() {
  if (!navegador || !navegador.isConnected()) {
    navegador = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  }
  return navegador;
}

let fila = Promise.resolve();
let naFila = 0;
function enfileirar(tarefa) {
  naFila += 1;
  const execucao = fila.then(tarefa).finally(() => { naFila -= 1; });
  fila = execucao.catch(() => {});
  return execucao;
}

// Envia o resultado assim que a auditoria termina (aoResultado) e só depois tira os prints,
// que são a parte mais lenta (principalmente em páginas 3D, já que o servidor não tem GPU).
async function executarAuditoria(url, aoResultado) {
  const browser = await obterNavegador();
  const contexto = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (AutoQA Playwright; +https://github.com/renatotester/autoqa-playwright) Chrome',
    serviceWorkers: 'block',
    acceptDownloads: false,
  });
  // Toda requisição da página (inclusive redirecionamentos) também precisa ir para um site público.
  await contexto.route('**/*', async (rota) => {
    try {
      const u = new URL(rota.request().url());
      if (['data:', 'blob:'].includes(u.protocol)) return rota.continue();
      if (!['http:', 'https:'].includes(u.protocol) || (await verificarHost(u.hostname)) !== 'publico') return rota.abort('blockedbyclient');
      return rota.continue();
    } catch {
      return rota.abort('blockedbyclient');
    }
  });

  const page = await contexto.newPage();
  try {
    aoResultado(await auditarPagina(page, url));

    const opcoes = { type: 'jpeg', quality: 55, animations: 'disabled', timeout: 15_000 };
    const prints = {};
    try {
      prints.desktop = `data:image/jpeg;base64,${(await page.screenshot(opcoes)).toString('base64')}`;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      prints.celular = `data:image/jpeg;base64,${(await page.screenshot(opcoes)).toString('base64')}`;
    } catch (erro) {
      console.error('Falha no print:', url, String(erro.message).split('\n')[0]);
    }
    return prints;
  } finally {
    await contexto.close().catch(() => {});
  }
}

// ---------- API ----------
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2kb' }));
app.use((req, res, next) => {
  const origem = req.get('origin');
  if (origem && ORIGENS_PERMITIDAS.includes(origem)) {
    res.set('Access-Control-Allow-Origin', origem);
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/saude', (req, res) => res.json({ ok: true, naFila }));

app.post('/api/auditar', async (req, res) => {
  const url = normalizarUrl(req.body?.url);
  if (!url) return res.status(400).json({ erro: 'Digite um endereço válido, por exemplo: https://www.exemplo.com.br' });
  const situacao = await verificarHost(new URL(url).hostname);
  if (situacao === 'inexistente') return res.status(400).json({ erro: 'Esse endereço não existe (o domínio não foi encontrado).' });
  if (situacao === 'privado') {
    return res.status(400).json({ erro: 'Só é possível auditar sites públicos (endereços locais e de rede interna são bloqueados).' });
  }
  if (!dentroDoLimite(req.ip)) return res.status(429).json({ erro: 'Muitas auditorias seguidas. Espere alguns minutos e tente de novo.' });
  if (naFila >= MAX_FILA) return res.status(503).json({ erro: 'O servidor está ocupado com outras auditorias. Tente de novo em instantes.' });

  // Resposta em NDJSON: uma linha com o resultado e, depois, uma linha com os prints.
  let iniciou = false;
  const enviar = (tipo, dados) => {
    if (!iniciou) {
      res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
      iniciou = true;
    }
    res.write(`${JSON.stringify({ tipo, dados })}\n`);
  };

  try {
    const prints = await enfileirar(() => executarAuditoria(url, (resultado) => enviar('resultado', resultado)));
    enviar('prints', prints);
    res.end();
  } catch (erro) {
    const msg = String(erro.message || erro);
    console.error('Falha na auditoria:', url, msg.split('\n')[0]);
    if (iniciou) {
      enviar('prints', {});
      return res.end();
    }
    const amigavel = msg.includes('Timeout') ? 'O site demorou mais de 30 segundos para carregar.'
      : msg.includes('ERR_NAME_NOT_RESOLVED') ? 'Esse endereço não existe (o domínio não foi encontrado).'
      : msg.includes('ERR_BLOCKED_BY_CLIENT') ? 'O site redirecionou para um endereço que não é público, e a auditoria foi bloqueada.'
      : msg.includes('ERR_CONNECTION') || msg.includes('ERR_CERT') ? 'Não foi possível conectar ao site (conexão recusada ou certificado inválido).'
      : 'Não foi possível auditar esse site.';
    res.status(422).json({ erro: amigavel });
  }
});

app.use(express.static(path.join(__dirname, '..', 'web')));

app.listen(PORT, () => console.log(`AutoQA em http://localhost:${PORT}`));

process.on('SIGTERM', async () => {
  await navegador?.close().catch(() => {});
  process.exit(0);
});
