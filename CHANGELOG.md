# Changelog

Todas as mudanças relevantes deste projeto são documentadas neste arquivo.

## [Unreleased]

### Added

- Graph API replies retry 429, 5xx, timeouts and network errors with exponential backoff and jitter, honour `Retry-After`, and time out after 10 seconds per attempt.
- With `SESSION_DRIVER=redis`, Cloud API webhook deduplication lives in Redis (`SET NX EX`), so restarts and parallel instances do not answer the same message twice. Sessions and deduplication share one Redis client.
- With `SESSION_DRIVER=redis`, the per-contact rate limit is a sliding window in a Redis sorted set, shared by every instance.
- Cloud API menus as reply buttons (up to 3 options) or lists (up to 10) when every option has a `label`; taps on buttons, list rows and template quick replies arrive as the option key (closes #31).
- Images, audio, locations and other messages the bot cannot read get a text-only notice (`messages.unsupported` in the flow) instead of silence, and the conversation stays where it was.
- `METRICS_TOKEN` (optional, 24+ characters) makes `/metrics` require a bearer token.
- JSON Schema for flows (`schemas/flow.schema.json`), referenced by every bundled flow through `$schema`, for autocompletion and validation in the editor. A test keeps it in step with the loader.

### Security

- `npm audit --omit=dev` is clean: Puppeteer is overridden to 26 under whatsapp-web.js (dropping `extract-zip`, `proxy-agent` and `basic-ftp`), and `unzipper` and `glob` to fixed versions. CI now fails on high advisories instead of critical only.
- New `security` workflow: CodeQL (`security-extended`) and Gitleaks over the full history, on every push and weekly. The docker job scans the image with Trivy. Third-party actions are pinned to commits.
- The runtime image no longer ships npm or corepack, which the bot never uses and whose bundled `tar` carried high CVEs. **Breaking:** inside the container, `npm run simulate:pousada` becomes `demo` (and `npm run simulate` becomes `simulate`), e.g. `docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo`.
- `ADMIN_API_TOKEN` and `METRICS_TOKEN` are compared through an HMAC with a per-process random key, instead of a plain SHA-256.

### Changed

- The environment is read only in the composition root: `loadConfig(env)` is a pure function and modules receive their settings as arguments.

## [2.5.0] - 2026-12-21

### Adicionado

- API de leitura protegida por token (`ADMIN_API_TOKEN`): `GET /api/leads` (limite e filtro por fluxo) e `GET /api/handoffs`. Token comparado em tempo constante; sem token configurado, as rotas não existem.
- Painel web em `/admin`, sem dependências nem build: leads recentes e contatos em atendimento humano, atualizados a cada 15 s, com CSP restrita por hash e tema claro e escuro.
- ADR 0004: painel só de leitura, sem histórico de conversas.
- Teste de integração da API lendo leads do PostgreSQL.

## [2.4.0] - 2026-12-21

### Adicionado

- Node `ai_reply`: responde perguntas livres com o Claude, dentro das `instructions` do node. Sem `ANTHROPIC_API_KEY`, ou se a API falhar, envia o `fallbackMessage` e segue para o `next` sem quebrar a conversa.
- Porta `AiProvider` e adaptador `ClaudeAiProvider` (`@anthropic-ai/sdk`), com esforço baixo, timeout configurável e fallback do lado do servidor quando o modelo recusa.
- Variáveis `ANTHROPIC_API_KEY`, `AI_MODEL` e `AI_TIMEOUT_SECONDS`, e o exemplo `examples/pousada-ia/flow.json`.

## [2.3.0] - 2026-12-21

### Adicionado

- Driver `LEAD_STORE_DRIVER=postgres` (`DATABASE_URL`): colunas fixas para a origem do lead e `jsonb` para os campos de cada fluxo.
- Migrações SQL versionadas em `migrations/`, aplicadas quando o bot sobe, cada uma numa transação e sob advisory lock.
- `LeadStore.list({ limit, flowId })` em todos os drivers, e os ganchos `init`/`close` chamados no início e no fim do bot.
- Postgres no Docker Compose, com a tabela criada sem passo manual; a CI confere isso e roda os testes de integração com um Postgres de serviço.
- ADR 0003: leads no PostgreSQL com jsonb e migrações SQL.

## [2.2.0] - 2026-12-21

### Adicionado

- `GET /metrics` no formato do Prometheus: mensagens recebidas, com falha e barradas pelo rate limit, leads salvos por fluxo, atendimentos humanos ativos, histograma do tempo de processamento e métricas do processo Node.
- `SessionStore.activeHandoffs(now)` lista os contatos em atendimento humano. No Redis, um sorted set guarda os atendimentos para listar e contar sem varrer chaves.
- Teste de integração do driver Redis, com um Redis de serviço na CI.

## [2.1.0] - 2026-12-21

### Adicionado

- Imagem Docker publicada no GitHub Container Registry a cada release (`ghcr.io/ericnacif/template-bot-whatsapp`), para `linux/amd64` e `linux/arm64`, com atestado de proveniência do build e SBOM.
- Demo em 1 comando: `docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp npm run simulate:pousada`.
- O job `docker` da CI também roda o simulador dentro da imagem.

### Alterado

- O estágio de build do `Dockerfile` roda na plataforma de quem constrói, para a imagem arm64 não compilar TypeScript sob emulação.
- Na imagem, `npm run simulate` e `npm run simulate:pousada` rodam o simulador compilado em `dist/`.

## [2.0.0] - 2026-12-21

Versão major: o projeto virou TypeScript (ES modules), `npm start` passou a rodar o build em `dist/` e algumas variáveis mudaram.

### Adicionado

- Adaptador para a **WhatsApp Cloud API** oficial: webhook com verificação `GET`, assinatura `X-Hub-Signature-256` conferida em tempo constante, limite de 1 MB, descarte de eventos reenviados e respostas pela Graph API (v26.0).
- Porta `MessagingProvider` e `MESSAGING_PROVIDER=wwebjs|cloud` para escolher o canal.
- `createBot(provider, deps)`: filtro, rate limit, fila por contato, router e resposta de falha, com dependências criadas por fábricas.
- Validação completa do fluxo no carregamento: tipos de node, validadores, `field` e `next` de inputs, referências e tipos de cada campo.
- ADRs em `docs/adr/`, `CONTRIBUTING.md`, templates de issue e de PR, e o case de portfólio em inglês.
- Job de typecheck e build na CI, e teste do `/health` na imagem Docker.

### Alterado

- Todo o código e os testes em **TypeScript strict**, com `typescript-eslint` type-aware e `any` proibido. O fluxo é uma união discriminada por `type`.
- Node.js 26 LTS (suporte até abril de 2029) na CI, no `.nvmrc`, no Docker e em `engines`.
- `Dockerfile` multi-stage: a imagem de runtime leva só `dist/`, os fluxos e as dependências de produção.
- `npm run dev` e o simulador rodam o TypeScript direto no Node; `npm run build` compila para `dist/` e `npm start` roda o build.
- `HTTP_PORT` substitui `HEALTH_PORT` (o nome antigo continua aceito). O mesmo servidor serve `/health`, `/ready` e o webhook; o `/ready` informa o provider.
- O filtro de grupos e status passou para o adaptador do WhatsApp Web.
- Dependências: redis 6, dotenv 18, ESLint 10, Vitest 5, commitlint 21.
- Limites de cobertura da CI elevados para 90/80/90/90 (statements, branches, funções, linhas).

### Removido

- `src/flows/iaFlow.js` comentado, as chaves `config.ai` e as variáveis de IA. A IA volta como passo do fluxo (fase 2 do plano).
- `HEALTH_ENABLED`: o servidor HTTP sempre sobe, porque o webhook depende dele.
- Textos de conversa duplicados em `messages.ts`.

## [1.2.0] - 2026-09-15

### Adicionado

- Motor declarativo de conversas configurado por JSON.
- Case fictício de pousada com demonstração em GIF, PNG e vídeo.
- Captura de leads em memória ou arquivo NDJSON.
- Pausa do bot para transferência ao atendimento humano.
- Endpoints `/health` e `/ready` e reconexão com espera progressiva.
- Docker Compose com Redis e volumes persistentes.
- Relatório de cobertura com limites mínimos na CI.

### Alterado

- O fluxo padrão passou a usar o mesmo motor configurável do case.
- O simulador aceita a seleção de um arquivo de fluxo.
- A documentação separa claramente a versão de portfólio do roadmap comercial.

## [1.1.0] - 2026-09-15

### Adicionado

- Fila por usuário para preservar a ordem das mensagens.
- Anonimização dos identificadores nos logs.
- Validação estrita das variáveis de ambiente.
- Testes de fila, filtros, privacidade e configuração.
- Dependabot e verificação do Docker na CI.
- Arquivos de licença e política de segurança.

### Alterado

- Docker executado como usuário sem privilégios e sem instalar dependências de desenvolvimento.
- Dependências diretas atualizadas para versões compatíveis mais recentes.
- Documentação reposicionada como boilerplate, com limitações explícitas.

### Removido

- Cache gerado pelo WhatsApp Web que havia sido versionado por engano.
