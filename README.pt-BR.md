# 🤖 WhatsApp Bot Boilerplate — TypeScript

[English](README.md) · Português (Brasil)

> Bot de atendimento para WhatsApp em TypeScript, com fluxos em JSON, captura de leads e atendimento humano. Roda na **WhatsApp Cloud API oficial** ou no **WhatsApp Web**, atrás da mesma porta de mensageria.

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-26_LTS-339933?style=for-the-badge&logo=node.js&logoColor=white" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/WhatsApp-Cloud_API_%2B_Web-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" />
  <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fericnacif%2Ftemplate-bot-whatsapp%2Fbadges%2Fcoverage.json&style=for-the-badge" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" />
</p>

**Teste em 1 comando**, sem clonar o repositório, sem WhatsApp e sem chaves de API:

```bash
docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo
```

![Demonstração do fluxo de pousada](docs/demo-pousada.gif)

---

## ✨ Por que usar este template?

- ✅ **Dois canais, um bot** — Cloud API oficial (webhook assinado) ou WhatsApp Web (QR Code), por `MESSAGING_PROVIDER`
- ✅ **TypeScript strict** — fluxo tipado como união discriminada e validado no carregamento
- ✅ **Sessão salva** — no WhatsApp Web, faça o login via QR Code apenas uma vez
- ✅ **Sistema de fluxos e menus** — navegação por números e palavras-chave
- ✅ **Fluxos configuráveis por JSON** — personalize o atendimento sem alterar o motor
- ✅ **Sessões por usuário** — cada pessoa tem seu próprio estado de conversa
- ✅ **Textos centralizados** — edite todas as mensagens em um único arquivo
- ✅ **Estrutura modular** — fácil de escalar e adicionar novas funcionalidades
- ✅ **Registro de comandos** — adicione comandos sem mexer no roteador
- ✅ **Sessões com TTL** — estado expira automaticamente e é trocável por Redis
- ✅ **Rate limiting** — proteção básica contra flood por usuário
- ✅ **Fila por usuário** — mensagens do mesmo contato são processadas na ordem correta
- ✅ **Captura de leads** — PostgreSQL com migrações versionadas, ou arquivo NDJSON para demonstrações
- ✅ **Atendimento humano** — pausa automática do bot durante o handoff, acompanhada no painel web
- ✅ **Saúde, métricas e reconexão** — liveness/readiness, `/metrics` no formato Prometheus e retry progressivo
- ✅ **Logs estruturados e privados** — identificadores anônimos e corpo oculto por padrão
- ✅ **Qualidade automatizada** — testes com limites de cobertura, ESLint type-aware, Prettier, typecheck, CodeQL, Gitleaks e Trivy na CI

## 📌 Status do projeto

Versão 3.0.0. É um projeto de portfólio e uma base técnica para protótipos e automações controladas. O canal `cloud` usa a API oficial da Meta; o canal `wwebjs` usa o `whatsapp-web.js`, uma solução não oficial baseada no WhatsApp Web, indicada só para testes e protótipos. A IA é opcional e fica desligada sem `ANTHROPIC_API_KEY`.

As decisões de arquitetura estão registradas em [ADRs](docs/adr/README.md): [TypeScript e união discriminada para o fluxo](docs/adr/0001-typescript-and-discriminated-union-for-flows.md), [porta de mensageria com dois providers](docs/adr/0002-messaging-port-with-two-providers.md), [leads no PostgreSQL com jsonb e migrações SQL](docs/adr/0003-postgres-leads-with-jsonb-and-sql-migrations.md) e [painel só de leitura, sem histórico de conversas](docs/adr/0004-read-only-panel-without-conversation-history.md).

---

## 📁 Estrutura do Projeto

```
template-bot-whatsapp/
├── src/
│   ├── flows/
│   │   ├── types.ts          # Esquema do fluxo (união discriminada por type)
│   │   ├── router.ts         # Roteador central — toda mensagem passa por aqui
│   │   └── configurableFlow.ts # Motor declarativo de atendimento
│   ├── config/
│   │   └── flowLoader.ts     # Leitura e validação dos fluxos JSON
│   ├── http/
│   │   ├── server.ts         # /health, /ready e rotas do canal (webhook)
│   │   ├── adminApi.ts       # API de leitura com token (/api/leads, /api/handoffs)
│   │   └── adminPage.ts      # Painel web em /admin, com CSP por hash
│   ├── ai/
│   │   ├── provider.ts       # Porta AiProvider usada pelo node ai_reply
│   │   └── claudeProvider.ts # Adaptador Claude (SDK oficial da Anthropic)
│   ├── observability/
│   │   └── metrics.ts        # Métricas Prometheus em /metrics
│   ├── database/
│   │   └── migrate.ts        # Aplica as migrações SQL na subida
│   ├── commands/
│   │   ├── index.ts          # Registro de comandos (keyword → handler)
│   │   └── ping.ts           # Exemplo de comando por palavra-chave
│   ├── middlewares/
│   │   ├── logger.ts         # Logger estruturado (JSON) com níveis
│   │   └── rateLimiter.ts    # Rate limit por contato (memória ou Redis)
│   ├── utils/
│   │   ├── messages.ts       # Textos padrão do bot (os da conversa ficam no fluxo)
│   │   ├── sessionStore.ts   # Sessões em memória com TTL
│   │   ├── redisSessionStore.ts # Implementação opcional com Redis
│   │   ├── redisConnection.ts # Cliente Redis compartilhado
│   │   ├── keyedQueue.ts     # Fila independente por usuário
│   │   ├── leadStore.ts      # Leads em memória ou NDJSON
│   │   ├── postgresLeadStore.ts # Leads no PostgreSQL (jsonb)
│   │   ├── inputValidators.ts # Validadores reutilizáveis
│   │   └── messageFilter.ts  # Filtro de origens e mensagens ignoradas
│   ├── domain/
│   │   └── types.ts          # Mensagem, sessão, lead e contratos dos stores
│   ├── messaging/
│   │   ├── provider.ts       # Porta MessagingProvider (onMessage, start, stop)
│   │   ├── wwebjsProvider.ts # Adaptador whatsapp-web.js com reconexão
│   │   ├── cloudApiProvider.ts # Adaptador WhatsApp Cloud API (webhook assinado, botões)
│   │   ├── deduplicator.ts   # Deduplicação de webhooks (memória ou Redis)
│   │   └── index.ts          # Escolhe o canal por MESSAGING_PROVIDER
│   ├── bot.ts                # createBot: filtro → rate limit → fila → router
│   ├── index.ts              # Ponto de montagem: lê o ambiente, provider, Redis e shutdown
│   └── config.ts             # loadConfig(env): configuração tipada
├── config/flows/             # Fluxo padrão em JSON
├── examples/pousada/         # Caso demonstrativo completo
├── examples/pousada-ia/      # Dúvidas respondidas com IA (ai_reply)
├── migrations/               # Esquema SQL versionado
├── schemas/                  # JSON Schema dos fluxos
├── docker/                   # Comandos demo e simulate da imagem
├── docs/                     # Case, ADRs, GIF, vídeo e captura do painel
├── tests/                    # Testes (Vitest)
├── tsconfig.json             # TypeScript strict
├── .env.example              # Variáveis de ambiente de exemplo
├── eslint.config.mjs         # Configuração do ESLint
├── .prettierrc.json          # Configuração do Prettier
├── vitest.config.mjs         # Configuração de testes
├── .gitignore
└── package.json
```

---

## 🚀 Como rodar

### 1. Clone o repositório

```bash
git clone https://github.com/ericnacif/template-bot-whatsapp.git
cd template-bot-whatsapp
```

### 2. Instale as dependências

```bash
npm install
```

### 3. Configure as variáveis de ambiente

```bash
cp .env.example .env
```

Edite o `.env` com suas configurações. As variáveis disponíveis:

| Variável                    | Padrão                      | Descrição                                               |
| --------------------------- | --------------------------- | ------------------------------------------------------- |
| `BOT_FLOW_FILE`             | `config/flows/default.json` | Fluxo JSON ativo                                        |
| `SESSION_TTL_MINUTES`       | `30`                        | Tempo de vida da sessão de conversa                     |
| `SESSION_DRIVER`            | `memory`                    | Onde guardar sessões: `memory` ou `redis`               |
| `REDIS_URL`                 | —                           | URL do Redis (quando `SESSION_DRIVER=redis`)            |
| `RATE_LIMIT_WINDOW_SECONDS` | `10`                        | Janela do rate limit                                    |
| `RATE_LIMIT_MAX_MESSAGES`   | `5`                         | Máximo de mensagens por janela                          |
| `LOG_LEVEL`                 | `info`                      | Nível de log: `error`/`warn`/`info`/`debug`             |
| `LOG_MESSAGE_BODY`          | `false`                     | Inclui o texto recebido nos logs                        |
| `LOG_HASH_SECRET`           | —                           | Mantém o hash anônimo estável entre reinícios           |
| `LEAD_STORE_DRIVER`         | `file`                      | Armazena leads em `file`, `memory` ou `postgres`        |
| `LEAD_STORE_PATH`           | `data/leads.ndjson`         | Arquivo local de leads                                  |
| `DATABASE_URL`              | —                           | URL do PostgreSQL (quando `LEAD_STORE_DRIVER=postgres`) |
| `ADMIN_API_TOKEN`           | —                           | Liga a API de leitura e o painel em `/admin`            |
| `ANTHROPIC_API_KEY`         | —                           | Liga os nodes `ai_reply` (veja a seção de IA)           |
| `HTTP_PORT`                 | `3000`                      | Porta de /health, /ready e do webhook                   |
| `MESSAGING_PROVIDER`        | `wwebjs`                    | Canal: `wwebjs` (QR Code) ou `cloud` (Meta)             |
| `CLOUD_API_*`               | —                           | Credenciais da Cloud API (veja a seção abaixo)          |
| `RECONNECT_INITIAL_SECONDS` | `5`                         | Espera inicial para reconexão                           |
| `RECONNECT_MAX_SECONDS`     | `60`                        | Espera máxima entre tentativas                          |

### 4. Inicie o bot

```bash
npm run build && npm start   # compila e inicia o bot
npm run dev                  # roda o TypeScript direto, com auto-reload
```

### 5. Escaneie o QR Code

Abra o WhatsApp no celular → **Dispositivos conectados** → **Conectar dispositivo** → escaneie o QR Code que aparece no terminal.

> 💡 A sessão é salva localmente. Você só precisa escanear uma vez.

---

## 🧪 Testar sem WhatsApp

Quer validar os menus e comandos sem conectar um número? Use o simulador:

```bash
npm run simulate
npm run simulate:pousada
```

O segundo comando executa o caso fictício da **Pousada Serra Verde**, com captura de reserva e atendimento humano. Os dois usam o mesmo motor da aplicação real. Use `/sair` para encerrar.

Sem Node instalado, a imagem publicada roda a mesma demo:

```bash
docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo
```

- [Assistir ao vídeo de 32 segundos](docs/demo-pousada.mp4)
- [Ler o case completo](docs/portfolio-case.pt-BR.md)

---

## 💬 Como funciona o sistema de fluxos

O motor lê um arquivo JSON, mantém uma sessão por usuário e percorre os nodes definidos. Menus, perguntas, validações, captura de dados e handoff usam a mesma estrutura declarativa.

```mermaid
flowchart TD
    A[Mensagem recebida] --> B{Comando?}
    B -->|Sim| C[Executa comando]
    B -->|Não| D[Carrega sessão e node]
    D --> E{Tipo do node}
    E -->|Menu| F[Escolhe próximo node]
    E -->|Input| G[Valida e salva campo]
    E -->|Handoff| H[Pausa automação]
    E -->|Lead| I[Persiste solicitação]
```

Os fluxos começam com `"$schema": "../../schemas/flow.schema.json"`. Com isso, editores como o VS Code completam os campos, mostram a documentação de cada um e apontam erros enquanto você escreve. O [schema](schemas/flow.schema.json) é conferido por um teste contra o carregador do fluxo.

Quando todas as opções de um menu têm `label` (até 24 caracteres), a Cloud API mostra o menu como botões (até 3 opções de 20 caracteres) ou como lista (até 10). O toque envia a chave da opção, então digitar `1` continua funcionando, e canais sem botões recebem o texto. Para mudar a resposta a imagens, áudios e outras mídias, use `messages.unsupported`.

---

## 🛠️ Como personalizar

Copie `config/flows/default.json`, altere mensagens e transições e aponte `BOT_FLOW_FILE` para o novo arquivo.

```json
{
    "id": "meu-negocio",
    "initialStep": "menu",
    "triggerWords": ["oi", "menu"],
    "nodes": {
        "menu": {
            "type": "menu",
            "message": "Como posso ajudar?",
            "options": {
                "1": { "next": "contato" }
            }
        },
        "contato": {
            "type": "message",
            "message": "Nosso contato é contato@exemplo.com"
        }
    }
}
```

Tipos disponíveis: `menu`, `input`, `message`, `handoff` e `save_lead`. Inputs aceitam os validadores `non_empty`, `positive_integer`, `date_br` e `date_after:campo`; mensagens podem usar variáveis como `{{lead.name}}`.

### Adicionar um novo comando por palavra-chave

1. Crie um arquivo em `src/commands/meuComando.ts`:

```ts
import type { Command } from './index.ts';

export const meuComando: Command = (message) => message.reply('Resposta do meu comando!');
```

2. Registre no `src/commands/index.ts`:

```ts
import { meuComando } from './meuComando.ts';

export const commands: Readonly<Record<string, Command>> = {
    ping: pingCommand,
    'minha-palavra': meuComando,
};
```

O roteador resolve o comando automaticamente — você não precisa tocar no `router.ts`.

## 🙋 Atendimento humano e leads

O node `handoff` pausa respostas automáticas pelo período configurado. A palavra `menu` reativa o bot antes do prazo. O node `save_lead` registra os campos coletados em `data/leads.ndjson`; para testes, use `LEAD_STORE_DRIVER=memory`.

### Leads no PostgreSQL

```bash
LEAD_STORE_DRIVER=postgres
DATABASE_URL=postgres://bot:bot@127.0.0.1:5432/bot
```

A origem do lead fica em colunas (`id`, `flow_id`, `contact_id`, `created_at`) e os campos coletados pelo fluxo numa coluna `jsonb`, então um fluxo novo não exige mudar o esquema. O esquema está em arquivos SQL numerados em [`migrations/`](migrations): o bot aplica os pendentes ao subir, cada um numa transação e sob um advisory lock. O Docker Compose já sobe o Postgres com esse driver, então `docker compose up` cria a tabela sem passo manual. A decisão está no [ADR 0003](docs/adr/0003-postgres-leads-with-jsonb-and-sql-migrations.md).

O arquivo de leads contém dados pessoais. Defina acesso, retenção e consentimento adequados antes de usar o recurso fora de uma demonstração.

---

## 🤖 Integração com IA

O node `ai_reply` responde perguntas livres com o Claude, dentro dos limites escritos em `instructions`. Ele fica desligado até `ANTHROPIC_API_KEY` ser definida. Sem a chave, ou se a API falhar, o contato recebe o `fallbackMessage` e o fluxo segue para o `next` (ou volta ao início): uma chave ausente nunca quebra a conversa.

```json
"duvidas": {
    "type": "ai_reply",
    "message": "Pode perguntar! Respondo sobre horários, quartos e café da manhã.",
    "instructions": "Você é a recepção da Pousada Serra Verde. Check-in a partir das 14h, check-out até as 12h. Café das 7h30 às 10h30. Para preços, peça que o cliente fale com um atendente.",
    "fallbackMessage": "O assistente está indisponível. Digite *atendente* para falar com a equipe."
}
```

Sem `next`, o node continua respondendo até o contato digitar uma palavra de gatilho; com `next`, responde uma vez e segue. Cada pergunta é uma chamada independente: vão só as instruções do node e a pergunta, nunca o telefone nem o histórico. Por trás do node há uma porta `AiProvider`, então trocar de modelo é escrever outro adaptador.

```bash
ANTHROPIC_API_KEY=...        # vazia mantém a IA desligada
AI_MODEL=claude-opus-5-5
AI_TIMEOUT_SECONDS=20
npm run simulate -- --flow=examples/pousada-ia/flow.json
```

---

---

## ☁️ WhatsApp Cloud API (API oficial da Meta)

Com `MESSAGING_PROVIDER=cloud`, o bot recebe mensagens por webhook e responde pela Graph API, sem navegador nem QR Code. O mesmo fluxo JSON funciona nos dois canais.

### Passos na Meta (conta de desenvolvedor gratuita)

1. Em [developers.facebook.com/apps](https://developers.facebook.com/apps), clique em **Create App** e escolha o caso de uso **Connect with customers through WhatsApp**.
2. Em **Connect on WhatsApp › API Setup**, clique em **Generate access token**. Anote o token e o **Phone number ID** do número de teste, e cadastre o seu WhatsApp como destinatário.
3. Em **App settings › Basic**, copie o **App Secret**. Ele assina cada evento do webhook.
4. Suba o bot com as variáveis abaixo e exponha a porta 3000 com um túnel HTTPS (por exemplo, `cloudflared tunnel --url http://localhost:3000` ou `ngrok http 3000`).
5. Em **Connect on WhatsApp › Configuration**, informe a **Callback URL** (`https://<seu-túnel>/webhook`) e o **Verify token** igual a `CLOUD_API_VERIFY_TOKEN`. Clique em **Verify and save** e assine o campo **messages**.
6. Mande "oi" do seu WhatsApp para o número de teste.

```bash
MESSAGING_PROVIDER=cloud
CLOUD_API_ACCESS_TOKEN=...        # token do API Setup (ou de um usuário do sistema)
CLOUD_API_PHONE_NUMBER_ID=...     # Phone number ID do número de teste
CLOUD_API_APP_SECRET=...          # App settings › Basic › App Secret
CLOUD_API_VERIFY_TOKEN=...        # texto qualquer, igual ao informado no painel
CLOUD_API_GRAPH_VERSION=v26.0
```

O token gerado no API Setup expira em cerca de 24 horas. Para uso contínuo, crie um token de **usuário do sistema** em **Business Settings › System users**.

### Segurança do webhook

- `GET /webhook` só responde ao desafio quando `hub.verify_token` confere.
- `POST /webhook` confere o `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com o App Secret) em tempo constante e responde 403 se não bater.
- Corpos acima de 1 MB recebem 413. Eventos reenviados pela Meta são descartados pelo id da mensagem. Com `SESSION_DRIVER=redis`, esse registro fica no Redis e vale entre reinícios e entre instâncias.
- As respostas pela Graph API têm timeout de 10 segundos e são repetidas em 429, 5xx, timeout e erro de rede, com backoff exponencial e respeitando o `Retry-After` da Meta.
- O bot responde 200 antes de processar, para a Meta não reenviar o evento.

---

## 💾 Persistência de sessão

Por padrão as sessões ficam em memória (`SESSION_DRIVER=memory`) e expiram pelo
`SESSION_TTL_MINUTES`. Para sobreviver a reinícios e rodar com múltiplas instâncias,
use Redis:

```bash
SESSION_DRIVER=redis
REDIS_URL=redis://127.0.0.1:6379
```

Com Redis, o mesmo cliente também guarda a deduplicação dos webhooks da Cloud API e o rate limit por contato, que passa a valer para todas as instâncias juntas. Os dois drivers usam a mesma interface (`get`/`set`/`reset`/`activeHandoffs`), então os fluxos não mudam. No Redis, os atendimentos humanos ficam também num sorted set, para listar e contar sem varrer as chaves.

---

## 🩺 Saúde e reconexão

- `GET /health` confirma que o processo está em execução.
- `GET /ready` retorna `200` apenas quando o canal está pronto, e informa o provider em uso.
- No WhatsApp Web, após uma desconexão, o cliente tenta se conectar novamente com espera progressiva até o limite configurado.

O healthcheck do contêiner usa o endpoint de liveness. Orquestradores e balanceadores devem usar `/ready` para decidir quando enviar tráfego.

## 🖥️ Painel e API de leitura

![Painel de atendimento com leads recentes e contatos com atendente](docs/admin-panel.png)

Defina `ADMIN_API_TOKEN` (24 caracteres ou mais, por exemplo `openssl rand -hex 32`) e abra `http://localhost:3000/admin`. O painel mostra os leads recentes e os contatos em atendimento humano, atualizando a cada 15 segundos. Ele consome uma API só de leitura, que também pode ser chamada direto:

```bash
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" "http://localhost:3000/api/leads?limit=20&flow=pousada-serra-verde"
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" http://localhost:3000/api/handoffs
```

Sem o token, as rotas respondem `401`; sem `ADMIN_API_TOKEN`, nem existem. O token é comparado em tempo constante, a página roda com CSP restrita por hash e monta os dados com `textContent`. O histórico das conversas não é armazenado, por decisão ([ADR 0004](docs/adr/0004-read-only-panel-without-conversation-history.md)). Fora do localhost, sirva por HTTPS.

---

## 📈 Métricas

`GET /metrics` responde no formato do Prometheus, na mesma porta. Nenhum label leva número de telefone ou texto de mensagem.

| Métrica                                    | Tipo      | O que mede                                             |
| ------------------------------------------ | --------- | ------------------------------------------------------ |
| `whatsapp_bot_messages_received_total`     | counter   | Mensagens aceitas do canal                             |
| `whatsapp_bot_messages_failed_total`       | counter   | Mensagens que falharam e receberam a resposta de erro  |
| `whatsapp_bot_messages_rate_limited_total` | counter   | Mensagens barradas pelo rate limit                     |
| `whatsapp_bot_leads_saved_total{flow}`     | counter   | Leads salvos, por fluxo                                |
| `whatsapp_bot_handoffs_active`             | gauge     | Contatos em atendimento humano, com o bot em silêncio  |
| `whatsapp_bot_message_processing_seconds`  | histogram | Tempo de processamento, da fila por contato à resposta |

Também saem as métricas padrão do processo Node (CPU, memória, atraso do event loop, GC), com o mesmo prefixo. O gauge de atendimentos lê o store de sessões na hora da coleta, então continua certo depois de um reinício com Redis.

Por padrão o endpoint é público, porque o Prometheus costuma coletar numa rede interna. Para exigir um token, defina `METRICS_TOKEN` (24+ caracteres) e configure o job com `authorization: { credentials: <METRICS_TOKEN> }`.

---

## 🐳 Docker

```bash
cp .env.example .env
docker compose up --build
```

O Compose inicia o bot, o Redis (sessões) e o PostgreSQL (leads), preserva autenticação, sessões e leads em volumes e serve na porta `3000` o `/health`, o `/ready`, o `/metrics`, o webhook da Cloud API e, com `ADMIN_API_TOKEN`, a API e o painel. Na primeira execução, escaneie o QR Code exibido no terminal.

### Imagem publicada

A cada release, o workflow [`release.yml`](.github/workflows/release.yml) publica a imagem no GitHub Container Registry para `linux/amd64` e `linux/arm64`, com atestado de proveniência do build e SBOM. As tags seguem a versão (`3.0.0`, `3.0`, `3`) mais `latest`. Dentro da imagem, `demo` abre o fluxo da pousada e `simulate`, o fluxo padrão. A imagem não traz npm.

```bash
docker pull ghcr.io/ericnacif/template-bot-whatsapp:latest
```

---

## 🧪 Scripts

| Comando                    | O que faz                                      |
| -------------------------- | ---------------------------------------------- |
| `npm run build`            | Compila o TypeScript para `dist/`              |
| `npm start`                | Inicia o bot compilado (`dist/`)               |
| `npm run dev`              | Roda o TypeScript direto, com auto-reload      |
| `npm run typecheck`        | Verifica os tipos (`tsc`, modo strict)         |
| `npm run simulate`         | Testa o fluxo padrão sem WhatsApp              |
| `npm run simulate:pousada` | Executa o case completo da pousada             |
| `npm test`                 | Roda os testes (Vitest)                        |
| `npm run test:coverage`    | Roda testes e verifica os limites de cobertura |
| `npm run test:watch`       | Testes em modo watch                           |
| `npm run lint`             | Verifica o código com ESLint                   |
| `npm run check`            | Executa lint, formatação, tipos e testes       |
| `npm run audit`            | Audita dependências de produção                |
| `npm run format`           | Formata o código com Prettier                  |

---

## ✅ Qualidade

O badge de cobertura é publicado pela CI a partir da `main`. O build falha se a cobertura cair abaixo de 92% dos statements, 82% dos branches, 92% das funções ou 92% das linhas. Os drivers Redis e PostgreSQL têm testes de integração que rodam na CI contra containers de serviço (`REDIS_URL`, `DATABASE_URL`) e são pulados localmente sem eles.

Cada PR roda `quality` (ESLint type-aware sem `any`, Prettier, `tsc`, build, testes com cobertura e `npm audit` de produção, que falha em alertas high), `docker` (build multi-stage, scan da imagem com Trivy, teste do `/health` e do simulador dentro do container) e `security` (CodeQL e Gitleaks sobre todo o histórico, também toda segunda-feira).

---

## 📦 Dependências

| Pacote                                                                      | Versão  | Descrição                               |
| --------------------------------------------------------------------------- | ------- | --------------------------------------- |
| [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js)           | ^1.34.8 | Interface não oficial para WhatsApp Web |
| [qrcode-terminal](https://github.com/gtanner/qrcode-terminal)               | ^0.12.0 | Exibe QR Code no terminal               |
| [dotenv](https://github.com/motdotla/dotenv)                                | ^18.0   | Carrega variáveis de ambiente do `.env` |
| [redis](https://github.com/redis/node-redis)                                | ^6.4    | Persistência de sessão (driver Redis)   |
| [pg](https://github.com/brianc/node-postgres)                               | ^8.23   | Leads no PostgreSQL                     |
| [prom-client](https://github.com/siimon/prom-client)                        | ^15.1   | Métricas no formato Prometheus          |
| [@anthropic-ai/sdk](https://github.com/anthropics/anthropic-sdk-typescript) | ^1.23   | Respostas com IA (node `ai_reply`)      |

A Cloud API não precisa de SDK: o adaptador usa o `fetch` nativo do Node.

---

## ⚠️ Limitações e segurança

- O adaptador da Cloud API segue os contratos documentados pela Meta e é testado de ponta a ponta contra eles, mas ainda não rodou com um número de produção. Faça um teste com o número de teste da Meta antes de colocar no ar.
- O canal `wwebjs` usa automação não oficial do WhatsApp Web e pode ser afetado por mudanças na plataforma. Para operação real, use o canal `cloud`.
- No canal `cloud` o bot lê textos e toques em botões e listas, e responde mídia, localização e contatos com um aviso de que só entende texto. Ele não envia mídia. Como só responde dentro da janela de 24 horas aberta pelo contato, não precisa de templates de mensagem; mensagens ativas (lembretes, campanhas) estão fora do escopo.
- Não utilize o projeto para spam ou ações contrárias aos [Termos de Serviço do WhatsApp](https://www.whatsapp.com/legal/terms-of-service).
- O corpo das mensagens não é registrado por padrão. Ative `LOG_MESSAGE_BODY` somente com uma finalidade e política de retenção definidas.
- Em múltiplas instâncias, use Redis para o estado da conversa. A autenticação `LocalAuth` continua dependente de armazenamento persistente e requer uma estratégia operacional própria.
- Leads podem conter dados pessoais. Defina consentimento, controle de acesso, retenção e descarte antes de colocar o armazenamento em produção.
- Consulte [SECURITY.md](SECURITY.md) para relatar vulnerabilidades.

---

## 🗺️ Roadmap

Fases entregues, decisões e próximos passos estão no [roadmap](docs/PLANO-DE-MELHORIAS.md).

- **v2.0.0:** TypeScript strict, porta de mensageria, adaptador da WhatsApp Cloud API, Node 26 LTS, ADRs e cobertura acima de 90%.
- **v2.1.0:** imagem Docker publicada no GHCR e demo em 1 comando.
- **v2.2.0:** métricas no formato Prometheus em `/metrics`.
- **v2.3.0:** leads no PostgreSQL, com migrações versionadas.
- **v2.4.0:** passo `ai_reply` no fluxo, com o Claude e desligado sem chave.
- **v2.5.0:** API de leitura com token e painel web de atendimento.
- **v3.0.0 (atual):** retry na Graph API, estado compartilhado no Redis (deduplicação e rate limit), botões e listas na Cloud API, JSON Schema dos fluxos, varredura de segurança na CI e imagem sem npm.

---

## 🤝 Contribuindo

Leia o [CONTRIBUTING.md](CONTRIBUTING.md) e veja as issues marcadas com [`good first issue`](https://github.com/ericnacif/template-bot-whatsapp/labels/good%20first%20issue).

---

## 📄 Licença

MIT © [Eric Nacif](https://github.com/ericnacif)
