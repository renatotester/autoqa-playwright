# AutoQA Playwright

Auditoria automática de páginas web com [Playwright](https://playwright.dev).

**[▶ Ver o último relatório de testes](https://renatotester.github.io/autoqa-playwright/)**: resultado de cada teste, prints, vídeo e trace passo a passo.

## O que os testes verificam

| Teste | O que confere |
|---|---|
| `tests/auditoria.spec.js` | Abre a página e registra o status HTTP, o título, o tempo de carregamento, os erros de JavaScript e as requisições com falha (4xx/5xx). Anexa ao relatório o JSON da auditoria e um print da página inteira. Falha se a página responder com erro ou tiver erro de JavaScript. |
| `tests/titulo.spec.js` | Confere o título de uma página (exemplo de asserção simples). |

Para auditar outras páginas, acrescente o endereço na lista `PAGINAS` de `tests/auditoria.spec.js`.

## Como rodar

Requer Node.js 18 ou mais novo.

```bash
npm install
npx playwright install chromium
npm test              # roda os testes sem abrir o navegador
npm run test:headed   # roda vendo o navegador
npm run report        # abre o relatório HTML
```

O relatório HTML fica em `playwright-report/` e o JSON de cada auditoria em `reports/`.

## Tecnologias

JavaScript · Node.js · Playwright Test · relatório HTML com screenshots, vídeo e trace
