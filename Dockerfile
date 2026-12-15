# Imagem oficial do Playwright: já vem com o Chromium e as dependências do sistema.
FROM mcr.microsoft.com/playwright:v1.65.2-noble

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY web ./web

USER pwuser
EXPOSE 3000
CMD ["node", "src/server.js"]
