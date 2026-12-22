# syntax=docker/dockerfile:1

# ── Build: compiles TypeScript to dist/ ─────────────────────────────────
# Runs on the builder's platform: the generated JavaScript is the same on
# amd64 and arm64, so the multi-arch image never compiles under emulation.
# Base images are pinned by digest (Dependabot updates them), so a rebuild of the same commit
# uses the same base.
FROM --platform=$BUILDPLATFORM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build

WORKDIR /app

COPY package*.json ./
# The "prepare" lifecycle only sets up Husky in development.
RUN npm ci --ignore-scripts

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

# ── Runtime: only dist/, JSON flows and production dependencies ─────────
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime

# Chromium for whatsapp-web.js (Puppeteer). The Debian package brings the
# system libraries the browser needs. tini runs as PID 1: it forwards SIGTERM to Node and
# reaps the Chromium helper processes that would otherwise pile up as zombies.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        chromium \
        ca-certificates \
        fonts-liberation \
        tini \
    && rm -rf /var/lib/apt/lists/*

# Use the system Chromium and never let Puppeteer download one.
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production

WORKDIR /app

COPY package*.json ./
# npm is only needed to install: removing it (and corepack) keeps unused code with its own
# CVEs out of the image. `demo` and `simulate` replace `npm run` inside the container.
RUN npm ci --omit=dev --ignore-scripts \
    && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /root/.npm
COPY --chmod=755 docker/demo.sh /usr/local/bin/demo
COPY --chmod=755 docker/simulate.sh /usr/local/bin/simulate

COPY --from=build /app/dist ./dist
COPY config ./config
COPY examples ./examples
COPY migrations ./migrations

RUN mkdir -p /app/.wwebjs_auth /app/data \
    && chown -R node:node /app/.wwebjs_auth /app/data
# Numeric, so Kubernetes can verify runAsNonRoot without resolving the name. 1000 is `node`.
USER 1000:1000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "const e=process.env;fetch('http://127.0.0.1:'+(e.HTTP_PORT||e.HEALTH_PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/src/index.js"]
