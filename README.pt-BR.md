<p align="center">
  <img src="docs/project-banner.svg" alt="WhatsApp Bot Boilerplate — automação de conversas configurável" width="100%">
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="#como-rodar">Como rodar</a> ·
  <a href="#demonstração">Demonstração</a> ·
  <a href="#arquitetura">Arquitetura</a> ·
  <a href="docs/portfolio-case.pt-BR.md">Case</a>
</p>

# WhatsApp Bot Boilerplate

Bot de atendimento para WhatsApp em TypeScript, com motor de conversas declarativo, sessão por contato, captura de leads e atendimento humano. Roda na **WhatsApp Cloud API oficial** ou no **WhatsApp Web**, atrás da mesma porta de mensageria, e é distribuído como imagem Docker multi-arquitetura que você testa com um comando.

[![CI](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/ci.yml/badge.svg)](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/ci.yml)
[![Cobertura](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fericnacif%2Ftemplate-bot-whatsapp%2Fbadges%2Fcoverage.json)](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/ci.yml)
[![Security](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/security.yml/badge.svg)](https://github.com/ericnacif/template-bot-whatsapp/actions/workflows/security.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-26%20LTS-339933?logo=node.js&logoColor=white)
[![Licença: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Imagem](https://img.shields.io/badge/ghcr.io-template--bot--whatsapp-2496ED?logo=docker&logoColor=white)](https://github.com/ericnacif/template-bot-whatsapp/pkgs/container/template-bot-whatsapp)

**Teste com um comando**, sem clonar o repositório, sem conta de WhatsApp e sem chaves de API:

```bash
docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo
```

## Demonstração

![Demonstração do fluxo de reservas da pousada fictícia](docs/demo-pousada.gif)

A Pousada Serra Verde, fictícia, mostra uma jornada completa: ver os quartos, pedir uma reserva, validar as datas, salvar o lead e passar a conversa para uma pessoa.

Digite `oi`, depois `2`, e siga as perguntas. Digite `falar com atendente` para o atendimento humano e `/sair` para encerrar. A mesma demo roda a partir do código:

```bash
npm ci
npm run simulate:pousada
```

- [Assistir ao vídeo de 33 segundos](docs/demo-pousada.mp4)
- [Ler o case completo](docs/portfolio-case.pt-BR.md)

O GIF, o vídeo e a imagem são desenhados a partir da saída real do simulador pelo [`scripts/generate-demo-assets.py`](scripts/generate-demo-assets.py), então sempre batem com o fluxo.

## Destaques

- **Dois canais, um bot.** Uma porta `MessagingProvider` com adaptadores para a WhatsApp Cloud API (webhook assinado, Graph API com retry, botões e listas) e para o whatsapp-web.js (QR Code e reconexão com espera progressiva).
- **Conversas como dados.** Os fluxos são JSON com JSON Schema publicado para autocompletar no editor, validados no carregamento e convertidos numa união discriminada tipada. Um fluxo quebrado falha na subida, não no meio de uma conversa.
- **Seguro por padrão.** Fila ordenada por contato, rate limit, webhook com assinatura HMAC e logs anônimos que nunca trazem telefone, nem o texto das mensagens a menos que você ative. CodeQL, Gitleaks, Trivy e `npm audit` de produção limpo na CI.
- **Escala horizontal.** Com Redis, sessões, deduplicação de webhooks e rate limit são compartilhados, e uma trava por contato impede duas instâncias de processar o mesmo contato ao mesmo tempo. Várias instâncias podem rodar atrás de um balanceador na Cloud API.
- **Operável.** `/health`, `/ready`, `/metrics` no formato Prometheus, painel protegido por token, desligamento que termina as mensagens em andamento e imagem multi-arquitetura sem npm, que a CI varre, sobe e testa.
- **Testado.** Suítes Vitest sobre o pipeline do bot, os dois adaptadores de canal, o motor de fluxos, a camada HTTP, a página do painel e o adaptador de IA, mais testes de integração com Redis e PostgreSQL reais na CI, com limites de cobertura que barram o build.

O projeto está na versão 4.0.0. É um projeto de portfólio e uma base técnica para protótipos e automações controladas. O canal `cloud` usa a API oficial da Meta; o canal `wwebjs` usa o `whatsapp-web.js`, uma solução não oficial, indicada só para testes e protótipos. A IA é opcional e fica desligada sem `ANTHROPIC_API_KEY`.

## Arquitetura

```mermaid
flowchart LR
    subgraph Canais
        Meta[WhatsApp Cloud API<br/>webhook + Graph API]
        Web[WhatsApp Web<br/>whatsapp-web.js]
    end

    Meta --> Cloud[CloudApiProvider]
    Web --> Wweb[WwebjsProvider]
    Cloud --> Port{{MessagingProvider}}
    Wweb --> Port

    subgraph Bot[createBot]
        direction LR
        Filter[filtro] --> Limit[rate limit] --> Queue[fila por contato] --> Router[roteador]
    end

    Port --> Filter
    Router --> Commands[comandos por palavra-chave]
    Router --> Engine[motor de fluxos]
    Engine --> Flow[(fluxo JSON)]
    Engine --> Sessions[(sessões<br/>memória / Redis)]
    Engine --> Leads[(leads<br/>PostgreSQL / NDJSON / memória)]
```

O `src/index.ts` é o ponto de montagem e o único módulo que lê o ambiente: monta a configuração com `loadConfig()`, escolhe o canal por `MESSAGING_PROVIDER`, abre a conexão Redis compartilhada, sobe o servidor HTTP e cuida do desligamento. Todo o resto recebe as configurações por parâmetro e pode ser trocado nos testes.

```text
src/
    index.ts        Ponto de montagem: ambiente, canal, Redis e HTTP
    bot.ts          createBot(): filtro → rate limit → fila por contato → roteador
    lifecycle.ts    Sequência de desligamento, com prazo
    config.ts       loadConfig(env): configuração tipada
    messaging/      Porta MessagingProvider, adaptadores Cloud API e whatsapp-web.js, deduplicação
    flows/          Roteador, motor de fluxos e o tipo do fluxo (união discriminada)
    config/         Leitura e validação dos fluxos JSON
    commands/       Registro de comandos por palavra-chave
    domain/         Contratos de mensagem, sessão, lead e stores
    database/       Executor das migrações SQL
    http/           /health, /ready, autenticação por token, API de leitura e painel
    ai/             Porta AiProvider e adaptador Claude
    knowledge/      Porta Retriever, divisão do Markdown, busca BM25 e sua avaliação
    observability/  Métricas Prometheus
    middlewares/    Log estruturado e rate limit
    utils/          Sessões, conexão Redis, filas, trava por contato, leads, validadores e templates
config/flows/       Fluxo padrão em JSON
schemas/            JSON Schema dos fluxos
examples/           Pousada (demo) e pousada-ia (dúvidas com ai_reply e base de conhecimento)
scripts/            Simulador de terminal, avaliação da busca e geração dos assets da demo
tests/              Suítes Vitest e fixtures
migrations/         Esquema SQL versionado
docker/             Comandos demo e simulate da imagem
docs/               Case, ADRs, roadmap, GIF, vídeo e captura do painel
.github/            CI, segurança, publicação da imagem e Dependabot
Dockerfile          Imagem multi-stage, sem npm no runtime
docker-compose.yml  Bot, Redis e PostgreSQL com volumes
```

As decisões de arquitetura estão em [ADRs](docs/adr/README.md):

- [ADR 0001 — TypeScript e união discriminada para o fluxo](docs/adr/0001-typescript-and-discriminated-union-for-flows.md)
- [ADR 0002 — Porta de mensageria com dois providers](docs/adr/0002-messaging-port-with-two-providers.md)
- [ADR 0003 — Leads no PostgreSQL com jsonb e migrações SQL](docs/adr/0003-postgres-leads-with-jsonb-and-sql-migrations.md)
- [ADR 0004 — Painel só de leitura, sem histórico de conversas](docs/adr/0004-read-only-panel-without-conversation-history.md)

## Como rodar

Requer Node.js 26 (LTS ativo, veja o [`.nvmrc`](.nvmrc)).

```bash
git clone https://github.com/ericnacif/template-bot-whatsapp.git
cd template-bot-whatsapp
npm ci
cp .env.example .env
npm run simulate
```

No PowerShell do Windows, use `Copy-Item .env.example .env`.

`npm run dev` roda o TypeScript direto, com o type stripping nativo do Node e reinício ao salvar. `npm run build` compila para `dist/` e `npm start` roda o build.

### Variáveis de ambiente

| Variável                    | Padrão                      | Descrição                                                                |
| --------------------------- | --------------------------- | ------------------------------------------------------------------------ |
| `BOT_FLOW_FILE`             | `config/flows/default.json` | Fluxo JSON ativo                                                         |
| `SESSION_TTL_MINUTES`       | `30`                        | Tempo de vida da sessão de conversa                                      |
| `SESSION_DRIVER`            | `memory`                    | `memory` ou `redis` (Redis guarda sessões, deduplicação e rate limit)    |
| `REDIS_URL`                 | `redis://127.0.0.1:6379`    | URL do Redis, quando `SESSION_DRIVER=redis`                              |
| `REDIS_KEY_PREFIX`          | vazio                       | Prefixo de todas as chaves, para vários bots dividirem um Redis          |
| `RATE_LIMIT_WINDOW_SECONDS` | `10`                        | Janela do rate limit                                                     |
| `RATE_LIMIT_MAX_MESSAGES`   | `5`                         | Máximo de mensagens por contato na janela                                |
| `LOG_LEVEL`                 | `info`                      | `error`, `warn`, `info` ou `debug`                                       |
| `LOG_MESSAGE_BODY`          | `false`                     | Inclui o texto recebido nos logs                                         |
| `LOG_HASH_SECRET`           | vazio (aleatório)           | Mantém o hash anônimo do contato estável entre reinícios e instâncias    |
| `LEAD_STORE_DRIVER`         | `file`                      | `file` (NDJSON), `memory` ou `postgres`                                  |
| `LEAD_STORE_PATH`           | `data/leads.ndjson`         | Arquivo de leads do driver `file`                                        |
| `DATABASE_URL`              | vazio                       | URL do PostgreSQL, quando `LEAD_STORE_DRIVER=postgres`                   |
| `POSTGRES_PASSWORD`         | `bot`                       | Senha do Postgres do Docker Compose (troque fora do seu computador)      |
| `HTTP_PORT`                 | `3000`                      | Porta de `/health`, `/ready`, `/metrics`, do webhook, da API e do painel |
| `HTTP_HOST`                 | `0.0.0.0`                   | Interface do servidor HTTP (`::` para IPv6)                              |
| `ADMIN_API_TOKEN`           | vazio                       | Liga a API de leitura e o painel em `/admin` (24+ caracteres)            |
| `METRICS_TOKEN`             | vazio                       | Exige esse token Bearer no `/metrics` (24+ caracteres)                   |
| `MESSAGING_PROVIDER`        | `wwebjs`                    | `wwebjs` (WhatsApp Web, QR Code) ou `cloud` (Cloud API da Meta)          |
| `RECONNECT_INITIAL_SECONDS` | `5`                         | Primeira espera para reconectar o WhatsApp Web                           |
| `RECONNECT_MAX_SECONDS`     | `60`                        | Espera máxima entre tentativas                                           |
| `PUPPETEER_EXECUTABLE_PATH` | vazio                       | Chromium usado pelo WhatsApp Web (a imagem já define)                    |
| `CLOUD_API_ACCESS_TOKEN`    | vazio                       | Token da Graph API                                                       |
| `CLOUD_API_PHONE_NUMBER_ID` | vazio                       | Phone number ID do número                                                |
| `CLOUD_API_APP_SECRET`      | vazio                       | App Secret, que assina os webhooks                                       |
| `CLOUD_API_VERIFY_TOKEN`    | vazio                       | Texto que a Meta envia ao verificar o webhook                            |
| `CLOUD_API_GRAPH_VERSION`   | `v26.0`                     | Versão da Graph API                                                      |
| `CLOUD_API_WEBHOOK_PATH`    | `/webhook`                  | Caminho do webhook, começando com `/` e fora das rotas do próprio bot    |
| `ANTHROPIC_API_KEY`         | vazio                       | Liga os nodes `ai_reply`                                                 |
| `AI_MODEL`                  | `claude-opus-5-5`           | Modelo usado pelo `ai_reply`                                             |
| `AI_TIMEOUT_SECONDS`        | `20`                        | Tempo máximo de cada resposta da IA, com a nova tentativa incluída       |

Sem `LOG_HASH_SECRET`, cada processo sorteia o seu segredo e o hash de um contato muda a cada reinício. `HEALTH_PORT` continua aceito como nome antigo de `HTTP_PORT`. O [`.env.example`](.env.example) traz todas as variáveis comentadas.

### Rodar no WhatsApp Web

```bash
npm run build
npm start
```

Abra o WhatsApp no celular, vá em **Dispositivos conectados** › **Conectar dispositivo** e escaneie o QR Code do terminal. A sessão fica salva localmente, então você só escaneia uma vez.

### Rodar na WhatsApp Cloud API

Com `MESSAGING_PROVIDER=cloud`, o bot recebe mensagens por webhook e responde pela Graph API, sem navegador nem QR Code. O mesmo fluxo JSON funciona nos dois canais. O adaptador segue os contratos documentados pela Meta e os testes o exercitam de ponta a ponta por HTTP (payloads de exemplo assinados na entrada, requisições à Graph API conferidas na saída), mas ele ainda não rodou com um número de produção: faça um teste com o número de teste da Meta antes de colocar no ar.

1. Em [developers.facebook.com/apps](https://developers.facebook.com/apps), clique em **Create App** e escolha o caso de uso **Connect with customers through WhatsApp**.
2. Em **Connect on WhatsApp › API Setup**, clique em **Generate access token**. Anote o token e o **Phone number ID** do número de teste, e cadastre o seu WhatsApp como destinatário.
3. Em **App settings › Basic**, copie o **App Secret**. Ele assina cada evento do webhook.
4. Suba o bot com as variáveis abaixo e exponha a porta 3000 com um túnel HTTPS (`cloudflared tunnel --url http://localhost:3000` ou `ngrok http 3000`).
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

Segurança e entrega do webhook:

- `GET /webhook` só responde ao desafio quando `hub.mode` é `subscribe` e o `hub.verify_token` confere.
- `POST /webhook` confere o `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com o App Secret) em tempo constante e responde 403 se não bater. Um pedido sem assinatura bem formada é recusado antes de o corpo ser lido. Corpos acima de 3 MB (o máximo da Meta) recebem 413, e com mais de 24 MB de corpos sendo lidos ao mesmo tempo os novos recebem 503, que a Meta reenvia.
- O bot responde 200 antes de processar, para a Meta não reenviar o evento. Antes de subir e durante o desligamento, responde 503, e a Meta entrega de novo depois.
- Só são atendidas as mensagens enviadas ao `CLOUD_API_PHONE_NUMBER_ID` configurado; eventos de outros números do mesmo app são ignorados.
- Eventos reenviados são descartados pelo id da mensagem por 24 horas. Com `SESSION_DRIVER=redis`, esse registro fica no Redis e vale entre reinícios e entre instâncias.
- As respostas pela Graph API são repetidas em 429, 5xx, nos códigos de limite da Meta (4, 80007, 130429 e 131056, que vêm com HTTP 400), timeout e erro de rede, com backoff exponencial e respeitando o `Retry-After` da Meta (até 30 segundos). Cada resposta tem até 3 tentativas, e cada tentativa tem timeout de 10 segundos. Um menu só é reenviado como texto quando a Meta recusa o formato (códigos 100, 131008 e 131009). Os códigos seguem a [referência de erros](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes) da Meta e não foram testados com um número real.
- Textos acima de 4096 caracteres (o limite da Meta) saem em mais de uma mensagem, quebrados em quebras de linha ou palavras.
- Mensagens que a Meta não conseguiu entregar (status `failed`) aparecem no log com o código de erro da Meta, sem telefone nem texto.

### Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

O Compose sobe o bot, o Redis (sessões) e o PostgreSQL (leads), com volumes persistentes e imagens fixadas por digest. A porta 3000 fica publicada só em `127.0.0.1`; para expor o webhook, o painel ou o `/metrics`, coloque um proxy reverso com TLS na frente. O bot roda sem nenhuma capability do Linux, com `no-new-privileges` e limites de memória (1 GB) e de processos. Defina `POSTGRES_PASSWORD` no `.env` antes de subir num servidor; sem ela, a senha é `bot`. Na primeira execução no WhatsApp Web, escaneie o QR Code exibido no terminal.

A cada release, o workflow [`release.yml`](.github/workflows/release.yml) roda a CI inteira, monta a imagem para `linux/amd64` e `linux/arm64`, varre as duas com Trivy, testa a demo nas duas e só então publica no GitHub Container Registry, com atestado de proveniência do build e SBOM. As tags seguem a versão (`4.0.0`, `4.0`, `4`) mais `sha-<commit>`, e `latest` só anda em release estável. Dentro da imagem, `demo` abre o fluxo da pousada e `simulate`, o fluxo padrão; o `tini` roda como PID 1 e recolhe os processos do Chromium.

## Personalizar uma conversa

Copie o [fluxo padrão](config/flows/default.json), altere mensagens e transições e aponte `BOT_FLOW_FILE` para o novo arquivo.

```json
{
    "$schema": "../../schemas/flow.schema.json",
    "id": "meu-negocio",
    "initialStep": "menu",
    "triggerWords": ["oi", "menu"],
    "nodes": {
        "menu": {
            "type": "menu",
            "message": "Como posso ajudar?",
            "options": { "1": { "next": "nome", "label": "Deixar contato" } }
        },
        "nome": {
            "type": "input",
            "message": "Qual é o seu nome?",
            "field": "name",
            "validator": "non_empty",
            "next": "obrigado"
        },
        "obrigado": {
            "type": "message",
            "message": "Obrigado, {{lead.name}}! Respondemos em breve."
        }
    }
}
```

O motor mantém uma sessão por contato e percorre os nodes do fluxo:

```mermaid
flowchart TD
    A[Mensagem recebida] --> B{Comando?}
    B -->|Sim| C[Executa o comando]
    B -->|Não| D[Carrega sessão e node]
    D --> E{Tipo do node}
    E -->|menu| F[Escolhe o próximo node]
    E -->|input| G[Valida e guarda o campo]
    E -->|message| M[Envia o texto e segue]
    E -->|handoff| H[Pausa a automação]
    E -->|save_lead| I[Salva o lead]
    E -->|ai_reply| J[Responde com IA]
```

Tipos de node: `menu`, `input`, `message`, `handoff`, `save_lead` e `ai_reply`. Nodes `message` e `save_lead` com `next` enviam o texto e já mostram o node seguinte. Quando todas as opções de um menu têm `label` (até 24 caracteres, sem repetir), a Cloud API mostra o menu como botões (até 3 opções de 20 caracteres) ou como lista (até 10). O toque envia a chave da opção, então digitar `1` continua funcionando, e canais sem botões recebem o texto. Se a Meta recusar o formato da mensagem interativa, o menu sai como texto. Os botões seguem as opções em ordem crescente, com o `0` (normalmente "voltar") por último. Respostas, palavras de gatilho e palavras-chave são comparadas sem diferenciar maiúsculas, espaços extras e forma Unicode, então `Sim` escolhe a opção `sim`. Para mudar a resposta a imagens, áudios e outras mídias, use `messages.unsupported`. Validadores de input:

| Validador            | Aceita                                                   |
| -------------------- | -------------------------------------------------------- |
| `non_empty`          | Qualquer texto (é o padrão)                              |
| `positive_integer`   | Inteiro de 1 a 9999                                      |
| `max:<n>`            | Inteiro de 1 a `n`, como `max:20`                        |
| `date_br`            | Data real no formato DD/MM/AAAA                          |
| `future_date_br`     | Data de hoje em diante, pelo calendário de Brasília      |
| `email`              | Endereço com um `@` e domínio com ponto                  |
| `phone_br`           | Telefone brasileiro com 10 ou 11 dígitos, `+55` opcional |
| `date_after:<campo>` | Data posterior à guardada em outro campo do lead         |

As mensagens podem usar os campos coletados, como `{{lead.name}}`. São recusados no carregamento: tipos e validadores desconhecidos, chaves desconhecidas (um `nxt` no lugar de `next`), campos obrigatórios ausentes, `next` apontando para nodes que não existem, o id `idle` (e `human_handoff` fora de um node `handoff`), campos de lead que o bot já preenche (`id`, `flowId`, `contactId`, `createdAt`), nomes de campo com algo além de letras sem acento, dígitos e `_` (um placeholder não conseguiria lê-los), textos em branco (a Meta recusa mensagem vazia), duas opções de menu que só diferem em maiúsculas ou espaços, `date_after:<campo>` sem outro input que guarde uma data nesse campo, um laço de nodes `message` e `save_lead`, `handoff.keywords` sem `handoff.node` e um `handoff.node` que não seja node `handoff`. Em execução, uma cadeia de mais de 10 nodes sem esperar o contato (possível por um `ai_reply` com a IA desligada) é interrompida.

A linha [`$schema`](schemas/flow.schema.json) dá ao VS Code e a outros editores autocompletar, documentação dos campos e validação enquanto você escreve. Um teste mantém o schema alinhado ao carregador em toda regra que o JSON Schema consegue expressar; referências entre nodes e campos são conferidas só pelo carregador.

### Adicionar um comando por palavra-chave

Crie `src/commands/meuComando.ts`:

```ts
import type { Command } from './index.ts';

export const meuComando: Command = (message) => message.reply('Resposta do meu comando!');
```

E registre em `src/commands/index.ts`:

```ts
import { meuComando } from './meuComando.ts';

export const commands: Readonly<Record<string, Command>> = {
    ping: pingCommand,
    'minha-palavra': meuComando,
};
```

O roteador resolve o comando sozinho, sem mudar o `router.ts`. Durante o atendimento humano, comandos não respondem: o bot fica em silêncio até o prazo acabar.

### Respostas com IA

O node `ai_reply` responde perguntas livres com o Claude, dentro dos limites escritos em `instructions`. Ele fica desligado até `ANTHROPIC_API_KEY` ser definida. Sem a chave, ou se a API falhar, o contato recebe o `fallbackMessage` e o fluxo segue para o `next`; sem `next`, a conversa se encerra e recomeça quando o contato manda uma palavra de gatilho. Uma chave ausente nunca quebra a conversa.

```json
"duvidas": {
    "type": "ai_reply",
    "message": "Pode perguntar! Respondo sobre horários, quartos e café da manhã.",
    "instructions": "Você é a recepção da Pousada Serra Verde. Check-in a partir das 14h, check-out até as 12h. Café das 7h30 às 10h30. Para preços, peça que o cliente fale com um atendente.",
    "fallbackMessage": "O assistente está indisponível. Digite *atendente* para falar com a equipe."
}
```

Sem `next`, o node continua respondendo até o contato digitar uma palavra de gatilho; com `next`, responde uma vez e segue. Cada pergunta é uma chamada independente: vão só as instruções do node, os trechos encontrados para a pergunta e a própria pergunta, nunca o telefone nem o histórico. As respostas são curtas (até 800 tokens) e, quando a IA não sabe, ela sugere a palavra de atendimento humano do próprio fluxo, ou nenhuma se o fluxo não tem handoff. Por trás do node há uma porta `AiProvider`, então trocar de modelo é escrever outro adaptador. Teste com `npm run simulate -- --flow=examples/pousada-ia/flow.json`.

#### Respostas a partir de uma base de conhecimento (RAG)

`knowledge` aponta para um arquivo ou pasta de Markdown, relativo ao arquivo do fluxo. Assim os fatos ficam em documentos que qualquer pessoa edita, e não dentro do prompt:

```json
"instructions": "Você é a recepção da Pousada Serra Verde. Para preços, peça que o cliente fale com um atendente.",
"knowledge": "knowledge"
```

Ao iniciar, o bot divide cada documento em seções pelos títulos e as indexa em memória. A cada pergunta, envia ao modelo as 3 melhores seções; quando nenhuma combina, avisa o modelo, que sugere um atendente. Pasta ausente ou vazia impede o bot de subir. A busca é BM25 sobre texto em português (ignora acentos, plurais e hífens), sem chave de API nem serviço extra, atrás de uma porta `Retriever`. Ela não conhece sinônimos: escreva os documentos com as palavras que o cliente usa.

`npm run eval` mede se a seção certa chega ao modelo, com as perguntas de [`evals.json`](examples/pousada-ia/evals.json):

| Perguntas                                      | Seção certa em 1º | Entre as 3 enviadas |
| ---------------------------------------------- | ----------------- | ------------------- |
| 24 usadas para melhorar os textos (`cases`)    | 87,5%             | 95,8%               |
| 14 nunca usadas para melhorar nada (`heldOut`) | 78,6%             | 78,6%               |

A segunda linha é a que se deve esperar de perguntas reais; os erros são sinônimos ("garagem" no lugar de "estacionamento"). `npm run eval -- --answers` também pergunta ao modelo e confere se cada resposta traz os fatos esperados; precisa de `ANTHROPIC_API_KEY` e é cobrado. O [ADR 0005](docs/adr/0005-bm25-search-for-the-knowledge-base.md) explica a escolha e quando migrar para embeddings.

## Atendimento humano e leads

O node `handoff` pausa as respostas automáticas pelo período configurado, inclusive o aviso de mensagens rápidas e uma palavra-chave de atendimento repetida, que não responde nem estende o prazo; qualquer palavra de gatilho (`triggerWords`) reativa o bot antes do prazo. A sessão do contato dura pelo menos até o fim do atendimento, mesmo que `SESSION_TTL_MINUTES` seja menor. O node `save_lead` registra os campos coletados no driver escolhido.

### Leads no PostgreSQL

```bash
LEAD_STORE_DRIVER=postgres
DATABASE_URL=postgres://bot:bot@127.0.0.1:5432/bot
```

A origem do lead fica em colunas (`id`, `flow_id`, `contact_id`, `created_at`) e os campos coletados pelo fluxo numa coluna `jsonb`, então um fluxo novo não exige mudar o esquema. O esquema está em arquivos SQL numerados em [`migrations/`](migrations): o bot aplica os pendentes ao subir, cada um numa transação e sob um advisory lock. O Docker Compose já sobe o Postgres com esse driver, então `docker compose up` cria a tabela sem passo manual. Conexão, consulta e conexões ociosas têm timeout (5 s, 10 s e 30 s), então um banco fora do ar não trava a fila do contato. Os outros drivers são `file` (NDJSON, o padrão, gravado com permissão 0600; linhas corrompidas são puladas e contadas no log) e `memory`. O simulador nunca grava no store real: os leads dele ficam só na memória.

### Painel e API de leitura

![Painel de atendimento com leads recentes e contatos com atendente](docs/admin-panel.png)

Defina `ADMIN_API_TOKEN` (24 caracteres ou mais, por exemplo `openssl rand -hex 32`) e abra `http://localhost:3000/admin`. O painel mostra os leads recentes e os contatos em atendimento humano, atualizando a cada 15 segundos. Ele consome uma API só de leitura, que também pode ser chamada direto:

```bash
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" "http://localhost:3000/api/leads?limit=20&flow=pousada-serra-verde"
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" http://localhost:3000/api/handoffs
```

Sem o token, as rotas respondem `401`; sem `ADMIN_API_TOKEN`, nem existem. Contatos que o WhatsApp identifica por `@lid` (sem número visível) aparecem como tal, não como um telefone falso. O token é comparado em tempo constante, a página roda com CSP restrita por hash e monta os dados com `textContent`. O histórico das conversas não é armazenado, por decisão ([ADR 0004](docs/adr/0004-read-only-panel-without-conversation-history.md)). Fora do localhost, sirva por HTTPS.

## Operação

### Saúde e desligamento

- `GET /health` confirma que o processo está de pé (liveness). É o que o healthcheck da imagem usa, na porta de `HTTP_PORT`.
- `GET /ready` responde `200` só quando o canal está conectado e, se o bot usa Redis, o Redis responde (readiness). Orquestradores e balanceadores devem usar esse endpoint para mandar tráfego.
- No WhatsApp Web, depois de uma desconexão, o cliente fecha o navegador antigo e conecta de novo com espera progressiva até o limite configurado.
- Se a porta HTTP não abrir (por exemplo, já em uso), o processo sai com código 1 para o orquestrador reiniciá-lo.
- No desligamento (`SIGTERM`), o bot para de aceitar webhooks (no WhatsApp Web, mensagens novas), termina as mensagens já aceitas, inclusive webhooks confirmados que ainda não entraram na fila (até 8 segundos), e só então fecha o canal, o Redis e o banco. Conexões HTTP lentas são cortadas depois de 5 segundos e o desligamento inteiro tem prazo de 15 segundos; se algo falhar ou passar do prazo, o código de saída é 1.

### Métricas

`GET /metrics` responde no formato do Prometheus, na mesma porta. Nenhum label leva número de telefone ou texto de mensagem.

| Métrica                                           | Tipo      | O que mede                                               |
| ------------------------------------------------- | --------- | -------------------------------------------------------- |
| `whatsapp_bot_messages_received_total`            | counter   | Mensagens recebidas do canal, inclusive as barradas      |
| `whatsapp_bot_messages_failed_total`              | counter   | Mensagens que falharam e receberam a resposta de erro    |
| `whatsapp_bot_messages_rate_limited_total`        | counter   | Mensagens barradas pelo rate limit                       |
| `whatsapp_bot_leads_saved_total{flow}`            | counter   | Leads salvos, por fluxo                                  |
| `whatsapp_bot_handoffs_active`                    | gauge     | Contatos em atendimento humano, com o bot em silêncio    |
| `whatsapp_bot_message_processing_seconds`         | histogram | Tempo de processamento, da fila por contato à resposta   |
| `whatsapp_bot_process_*`, `whatsapp_bot_nodejs_*` | vários    | Métricas do processo Node: CPU, memória, event loop e GC |

O gauge de atendimentos lê o store de sessões na hora da coleta, então continua certo depois de um reinício com Redis. Por padrão o endpoint é público, porque o Prometheus costuma coletar numa rede interna. Para exigir um token, defina `METRICS_TOKEN` (24+ caracteres):

```yaml
scrape_configs:
    - job_name: whatsapp-bot
      authorization:
          credentials: <METRICS_TOKEN>
      static_configs:
          - targets: ['bot:3000']
```

## Qualidade

O badge de cobertura é publicado pela CI a partir da `main`. Na CI, com Redis e PostgreSQL de verdade, o build falha abaixo de 95% dos statements, 90% dos branches, 94% das funções ou 97% das linhas. Os drivers Redis e PostgreSQL entram na conta; sem `TEST_REDIS_URL` e `TEST_DATABASE_URL`, os testes de integração são pulados e o piso local é menor (a CI se recusa a rodar sem elas).

Cada pull request roda:

| Job        | Etapas                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quality`  | ESLint (`typescript-eslint` strict, type-aware, sem `any`), Prettier, `tsc --noEmit`, build, Vitest com cobertura e `npm audit` de produção sem nenhum alerta |
| `docker`   | Build multi-stage, scan da imagem com Trivy, teste do `/health` e do simulador dentro do container e criação do esquema pelo Compose                          |
| `security` | CodeQL e Gitleaks nos pull requests e na `main`; toda segunda-feira, `npm audit` de produção e Trivy na imagem publicada                                      |

| Comando                    | O que faz                                       |
| -------------------------- | ----------------------------------------------- |
| `npm run build`            | Compila o TypeScript para `dist/`               |
| `npm start`                | Inicia o bot compilado                          |
| `npm run dev`              | Roda o TypeScript direto, reiniciando ao salvar |
| `npm run simulate`         | Testa o fluxo padrão no terminal                |
| `npm run simulate:pousada` | Executa o case da pousada                       |
| `npm test`                 | Roda os testes                                  |
| `npm run test:coverage`    | Roda os testes e confere a cobertura            |
| `npm run check`            | Lint, formatação, tipos e testes                |
| `npm run audit`            | Audita as dependências de produção              |
| `npm run format`           | Formata o código com Prettier                   |

## Escopo e limitações

- O `whatsapp-web.js` automatiza o WhatsApp Web de forma não oficial e pode quebrar ou ser restringido. Prefira a Cloud API para qualquer coisa além de protótipos, e nunca use nenhum dos dois para spam ou contra os [Termos de Serviço do WhatsApp](https://www.whatsapp.com/legal/terms-of-service).
- Leads são dados pessoais. Qualquer que seja o driver, defina consentimento, controle de acesso e retenção; o arquivo NDJSON serve só para demonstrações.
- O texto das mensagens não é registrado por padrão. Ative `LOG_MESSAGE_BODY` só com finalidade e política de retenção definidas.
- O Redis compartilha o estado da conversa, a deduplicação de webhooks, o rate limit e uma trava por contato entre reinícios e instâncias, mas a autenticação do WhatsApp Web fica num volume local, então o canal `wwebjs` roda numa instância só.
- O adaptador da Cloud API foi verificado contra os payloads documentados pela Meta, ainda não contra um número de produção.
- Nos dois canais o bot lê textos (e, na Cloud API, toques em botões e listas) e responde mídia, localização e contatos com um aviso de que só entende texto. Ele não envia mídia. Só responde dentro da janela de 24 horas aberta pelo contato, então não precisa de templates; mensagens ativas (lembretes, campanhas) estão fora do escopo.

Fases entregues, decisões e próximos passos estão no [roadmap](docs/PLANO-DE-MELHORIAS.md).

## Contribuindo

Issues e pull requests são bem-vindos. Comece pelo [CONTRIBUTING.md](CONTRIBUTING.md), pelo [código de conduta](CODE_OF_CONDUCT.md) e pelas issues marcadas com [`good first issue`](https://github.com/ericnacif/template-bot-whatsapp/labels/good%20first%20issue). Vulnerabilidades devem ser relatadas pelo [SECURITY.md](SECURITY.md).

## Licença e autor

MIT — [LICENSE](LICENSE).

Feito por [Eric Nacif](https://github.com/ericnacif), desenvolvedor de software no Brasil. Leia o [case](docs/portfolio-case.pt-BR.md) ([English](docs/portfolio-case.md)).

[Portfólio](https://ericnacif.com.br) · [LinkedIn](https://www.linkedin.com/in/eric-nacif/)
