# Teste seu site · AutoQA Playwright

Auditoria de sites pela web: você digita um endereço e um **Chromium real, controlado pelo Playwright**, abre a página, mede o carregamento, procura erros e confere SEO e acessibilidade. O resultado aparece na tela, com prints do computador e do celular.

**[▶ Teste seu site](https://renatotester.github.io/autoqa-playwright/)**

> O servidor roda no plano gratuito do Render, que "dorme" sem uso. Na primeira auditoria depois de um tempo parado, ele leva até 1 minuto para acordar.

## Dois relatórios

- **Resumo**, para qualquer pessoa: placar de 13 verificações em verde/vermelho, as principais medidas e os prints.
- **Relatório técnico**, para programadores: tempos de navegação (DNS, TCP, TLS, TTFB, download, DOMContentLoaded, FCP, load), protocolo, cabeçalhos da resposta, redirecionamentos, 6 cabeçalhos de segurança (HSTS, CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy), recursos por tipo, os 8 arquivos mais pesados, domínios de terceiros, DOM, console e o JSON completo para baixar ou copiar.

O resultado chega primeiro e os prints logo depois: a API responde em NDJSON (uma linha com o resultado, outra com os prints), então a tela não espera a parte mais lenta.

## O que é verificado

| Métrica | Verificações (13) |
|---|---|
| Status HTTP, tempo de carregamento, primeira pintura (FCP), número de requisições, tamanho total, erros de JavaScript, erros no console, requisições com falha | Responde sem erro · HTTPS · carrega em menos de 5 s · sem erros de JS · sem requisições com falha · título · meta description · meta viewport · `<html lang>` · exatamente um `h1` · imagens com `alt` · links com texto acessível · campos de formulário com rótulo |

## Arquitetura

```
web/            página (HTML, CSS, JS puro), publicada no GitHub Pages
src/server.js   API Express: POST /api/auditar (NDJSON), GET /api/saude
src/auditar.js  motor da auditoria com Playwright (o mesmo usado nos testes)
tests/          testes automatizados com Playwright Test
Dockerfile      imagem oficial do Playwright, para o deploy no Render
render.yaml     blueprint do Render
```

**Segurança do servidor:** só audita sites públicos. Endereços locais e de rede interna (`localhost`, `127.0.0.1`, `192.168.x.x`, `169.254.169.254`…) são bloqueados, inclusive em redirecionamentos e em qualquer requisição feita pela página (proteção contra SSRF). Também tem limite de auditorias por IP, fila de uma auditoria por vez e tempo limite de 30 segundos.

## Testes automatizados

```bash
npm install
npx playwright install chromium
npm test          # 11 testes: motor, API e o site de ponta a ponta
npm run report    # relatório HTML
```

| Arquivo | O que testa |
|---|---|
| `tests/auditoria.spec.js` | O motor de auditoria em sites reais (status, erros de JS, título) |
| `tests/api.spec.js` | A API: validação, bloqueio de endereços internos e uma auditoria completa |
| `tests/site.spec.js` | Ponta a ponta: o visitante digita um endereço e vê o resultado; erro amigável para domínio inexistente |

O `playwright.config.js` sobe o servidor sozinho antes dos testes (`webServer`).

## Rodar localmente

```bash
npm install
npx playwright install chromium
npm start         # http://localhost:3000
```

## Tecnologias

Playwright · Node.js · Express · JavaScript · HTML · CSS · Docker · Render · GitHub Pages
