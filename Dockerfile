# syntax=docker/dockerfile:1

# ── Build: compila o TypeScript para dist/ ──────────────────────────────
# Roda na plataforma de quem constrói: o JavaScript gerado é o mesmo em
# amd64 e arm64, então a imagem multi-arquitetura não compila sob emulação.
FROM --platform=$BUILDPLATFORM node:26-trixie-slim AS build

WORKDIR /app

COPY package*.json ./
# O lifecycle "prepare" é usado apenas pelo Husky em desenvolvimento.
RUN npm ci --ignore-scripts

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

# ── Runtime: só dist/, fluxos JSON e dependências de produção ───────────
FROM node:26-trixie-slim AS runtime

# Chromium usado pelo whatsapp-web.js (Puppeteer). O pacote do Debian já traz
# as bibliotecas de sistema de que o navegador depende.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        chromium \
        ca-certificates \
        fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

# Usa o Chromium do sistema e evita o download do Chromium pelo Puppeteer.
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app

COPY package*.json ./
# Na imagem não há código-fonte: os scripts do simulador apontam para o build,
# então `npm run simulate:pousada` funciona igual dentro e fora do container.
RUN npm ci --omit=dev --ignore-scripts \
    && npm cache clean --force \
    && npm pkg set \
        'scripts.simulate=node dist/scripts/simulate.js' \
        'scripts.simulate:pousada=node dist/scripts/simulate.js --flow=examples/pousada/flow.json'

COPY --from=build /app/dist ./dist
COPY config ./config
COPY examples ./examples
COPY migrations ./migrations

RUN mkdir -p /app/.wwebjs_auth /app/data \
    && chown -R node:node /app/.wwebjs_auth /app/data
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/src/index.js"]
