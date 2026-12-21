# Plano de melhorias — template-bot-whatsapp

Plano aprovado em 21/12/2026. Ele descreve o que fazer, não como o código vai ficar.

## Objetivo

Fazer este repositório funcionar como vitrine para vagas de **backend Node.js/TypeScript** (Brasil e exterior, meio a meio). Um recrutador ou tech lead deve abrir o repositório e, em 2 a 5 minutos:

1. entender o que o projeto faz;
2. ver que funciona;
3. perceber que o código foi escrito por alguém que sabe trabalhar em time.

## Ponto de partida (medido em 21/12/2026)

- `npm run lint`, `prettier --check` e `npm run test:coverage` passam: 52 testes em 14 arquivos.
- Cobertura de `src/`: 88,6% statements, 83,1% branches, 90,2% funções, 92,0% linhas. O `index.js` está fora da medição, e `redisSessionStore.js` está excluído dela.
- Todos os repositórios em TypeScript do autor são privados. Hoje não há TypeScript público para um recrutador ver.

### Problemas que o plano resolve

- CI, `.nvmrc` e `Dockerfile` usam Node 20, e `engines` aceita `>=18`. As duas versões estão fora de suporte.
- 6 PRs do Dependabot abertos. O do `redis` 6.4.0 falha na CI.
- `index.js` (158 linhas, com estado global) não tem testes e concentra a ligação com o WhatsApp, a reconexão e o shutdown.
- Código morto: `src/flows/iaFlow.js` está todo comentado; 6 das 10 mensagens de `messages.js` repetem o texto de `config/flows/default.json`; as chaves `config.ai` e o parâmetro `client` de `handleMessage` não são usados.
- `flowLoader` não confere o nome do `validator` nem se um node `input` tem `field`. O erro só aparece no meio de uma conversa.
- Sessões, leads e o fluxo ativo são criados no momento do `require`.
- A descrição do repositório no GitHub está em português e desatualizada; não há homepage; não existe release da v1.1.0.
- Faltam CONTRIBUTING, templates de issue e PR e registro das decisões técnicas.

## Como os itens foram priorizados

Cada item tem uma nota de impacto de 1 a 5. A nota é um julgamento: o efeito do item numa avaliação rápida para vaga de backend Node/TS. Os itens estão ordenados por impacto ÷ horas, e as dependências definem a ordem de execução.

Regras gerais:

- A **fase 1 termina antes** de começar a fase 2 e é publicada como `v2.0.0`.
- Cada item da fase 2 sai como uma versão menor (`v2.1.0`, `v2.2.0`…), para o repositório nunca ficar com trabalho pela metade na `main`.
- Todo item termina com `npm run check` passando e CI verde.

## Resumo

| Fase | #   | Item                                                      | Impacto |  Horas   | Impacto ÷ h |
| ---- | --- | --------------------------------------------------------- | :-----: | :------: | :---------: |
| 1    | 1   | Higiene do repositório e Node com suporte                 |    4    |    1     |     4,0     |
| 1    | 2   | Limpeza de código morto e validação do fluxo              |    3    |    1     |     3,0     |
| 1    | 3   | Migração para TypeScript (strict)                         |    5    |   4,5    |     1,1     |
| 1    | 4   | Porta de mensageria e `index` testável                    |    3    |   1,5    |     2,0     |
| 1    | 5   | Adaptador para a WhatsApp Cloud API, com teste real       |    4    |   3,5    |     1,1     |
| 1    | 6   | Documentação, release v2.0.0 e sinais de trabalho em time |    4    |   1,5    |     2,7     |
| 2    | 7   | Imagem Docker publicada e demo em 1 comando               |    3    |    1     |     3,0     |
| 2    | 8   | Métricas no formato Prometheus                            |    2    |    1     |     2,0     |
| 2    | 9   | Leads no PostgreSQL                                       |    4    |   3,5    |     1,1     |
| 2    | 10  | Resposta com IA como tipo de passo do fluxo               |    2    |    2     |     1,0     |
| 2    | 11  | API de leitura com login e painel web simples             |    3    |    5     |     0,6     |
|      |     | **Total**                                                 |         | **25,5** |             |

**Ordem de execução**

- Fase 1: 1 → 2 → 3 → 4 → 5 → 6. A limpeza vem antes do TypeScript para não migrar código morto. A porta vem antes do adaptador. A documentação descreve o resultado final.
- Fase 2: 7 → 8 → 9 → 10 → 11. O item 11 depende do 9.

**Calendário sugerido:** item 1 antes de 17/01, se sobrar 1 hora. Itens 2 e 3 entre 18 e 24/01. Itens 4, 5 e 6 entre 25 e 31/01. Fase 2 a partir de fevereiro.

**Se o tempo apertar na fase 1:** corte primeiro o teste real e a gravação do item 5, deixando só a validação simulada. Depois corte o item 5 inteiro, que vira uma issue documentada. Os itens 1, 2, 3, 4 e 6 (9,5 h) são o núcleo.

---

## Fase 1 — núcleo (13 h)

> **Situação em 21/12/2026:** código da fase 1 inteiro na `main` (PRs #23 a #29), com 99 testes e 94,8% de cobertura de linhas. Ficam com o dono do repositório: descrição, homepage e topic `typescript` no GitHub (item 1 e 3), o teste real na Meta com GIF (item 5) e a publicação da release `v2.0.0` (item 6).

### 1. Higiene do repositório e Node com suporte — 1 h

- Atualizar CI, `.nvmrc`, `Dockerfile` e `engines` para uma versão LTS do Node com suporte até pelo menos 2028, conferida em nodejs.org no dia.
- Resolver os PRs do Dependabot. Para o `redis` 6, no máximo 30 min. Se não resolver, fechar o PR com um comentário explicando e abrir uma issue.
- Descrição do repositório no GitHub em inglês e homepage apontando para o portfólio. O topic `typescript` é adicionado ao fim do item 3.

**Pronto quando:**

- [x] não há PR do Dependabot aberto há mais de 7 dias;
- [x] a CI está verde na `main` rodando na LTS escolhida;
- [ ] a descrição em inglês aparece na página do repositório.

> Código concluído em 21/12/2026: Node 26 LTS (suporte até 30/04/2029) em #23 e dependências em #24, que substitui os 6 PRs do Dependabot. A descrição e a homepage do repositório são configuradas pelo dono no GitHub (About), porque o acesso automatizado não altera as configurações do repositório.

### 2. Limpeza de código morto e validação completa do fluxo — 1 h ✅

- Remover `src/flows/iaFlow.js`, as mensagens duplicadas de `src/utils/messages.js`, as chaves `config.ai` e as variáveis de IA do `.env.example`, além do parâmetro `client` sem uso. A integração com IA continua citada como trabalho futuro (item 10).
- O `flowLoader` passa a rejeitar, no carregamento, um `validator` desconhecido e um node `input` sem `field`.
- `tests/mainMenu.test.js` deixa de depender das mensagens duplicadas.

**Pronto quando:**

- [x] um teste mostra que um JSON com validador inválido falha no `loadFlow` com uma mensagem clara;
- [x] um teste mostra que um node `input` sem `field` também falha;
- [x] `grep -r "iaFlow\|OPENAI_API_KEY" src .env.example` não encontra nada;
- [x] `npm run check` passa.

> Concluído em 21/12/2026. O `flowLoader` também passou a exigir `next` em nodes `input`, que antes quebrava a conversa no último passo. 60 testes passando.

### 3. Migração para TypeScript, modo strict — 4,5 h ✅

- Todo o `src/` e todos os testes em `.ts`, com `strict: true` e build com `tsc` para `dist/`.
- Adotar `typescript-eslint`, com regra que proíbe `any` explícito.
- Esquema do fluxo tipado como união discriminada por `type` (`menu`, `input`, `message`, `handoff`, `save_lead`).
- Job de typecheck na CI.
- Dockerfile em multi-stage: estágio de build e estágio de runtime só com `dist/` e dependências de produção.

**Pronto quando:**

- [x] não há arquivos `.js` em `src/` nem em `tests/` (arquivos de configuração podem continuar em `.mjs`);
- [x] `npm run typecheck` existe, roda na CI e passa;
- [x] o lint falha se aparecer um `any` explícito;
- [x] `docker compose up --build` sobe o bot e `/health` responde 200;
- [x] `npm run simulate:pousada` continua funcionando;
- [ ] o topic `typescript` foi adicionado ao repositório.

> Concluído em 21/12/2026. Decisões:
>
> - ESM com imports `.ts`: `npm run dev` e o simulador rodam o código-fonte direto no Node 26 (type stripping nativo), e o `tsc` reescreve as extensões no build (`rewriteRelativeImportExtensions`).
> - TypeScript 6.0, porque o `typescript-eslint` ainda não suporta o TypeScript 7.
> - `typescript-eslint` com `strictTypeChecked`; além de `strict`, o `tsconfig` liga `noUncheckedIndexedAccess`, `erasableSyntaxOnly` e `verbatimModuleSyntax`.
> - O fluxo JSON é validado e convertido para o tipo `Flow` no carregamento; o motor usa `switch` exaustivo sobre `node.type`.
> - O job docker da CI sobe a imagem e confere `/health`. Imagem de runtime sem `src/`, testes nem dependências de desenvolvimento.
> - O topic `typescript` do repositório é adicionado pelo dono no GitHub (About), porque o acesso automatizado não altera as configurações do repositório.

### 4. Porta de mensageria e `index` testável — 1,5 h ✅

- Interface `MessagingProvider` com `onMessage`, `start` e `stop`; o whatsapp-web.js vira um adaptador.
- `createBot(provider, deps)` reúne a cadeia filtro → rate limit → fila → router → resposta de erro.
- Sessões, leads e fluxo passam a ser criados por fábricas dentro do `createBot`, não mais no import.
- `index.ts` fica só como ponto de montagem: lê a configuração, escolhe o provider, liga o health check e trata os sinais de shutdown.

**Pronto quando:**

- [x] testes do `createBot` com um provider falso cobrem rate limit, ordem das mensagens do mesmo contato e erro no handler gerando a resposta de falha;
- [x] `index.ts` tem menos de 40 linhas;
- [x] a cobertura medida inclui o `createBot`.

> Concluído em 21/12/2026. `index.ts` ficou com 27 linhas. O adaptador do whatsapp-web.js recebe o cliente por injeção, então a reconexão com backoff também ganhou testes com timers falsos. O simulador usa `createRouter` com sessões em memória. O `/ready` passou a informar o provider. 82 testes; cobertura de linhas em 94,6%.

### 5. Adaptador para a WhatsApp Cloud API, com teste real — 3,5 h 🟡

2,5 h de código e testes; 1 h de configuração na Meta e gravação.

- Webhook HTTP com a verificação `GET` (`hub.mode`, `hub.verify_token`, `hub.challenge`) e validação da assinatura `X-Hub-Signature-256` no `POST`.
- Envio de respostas pela Graph API.
- O provider é escolhido por `MESSAGING_PROVIDER=wwebjs|cloud`. Segredos ficam só em variáveis de ambiente.
- Configuração real com conta gratuita de desenvolvedor da Meta e número de teste, com webhook exposto por túnel.

**Pronto quando:**

- [x] um teste rejeita uma requisição com assinatura inválida (403);
- [x] um teste converte um payload de exemplo da documentação da Meta na mensagem interna e responde pela Graph API (simulada no teste);
- [ ] um GIF de até 30 s mostra o fluxo da pousada respondendo pelo número de teste da Meta, publicado no README;
- [x] o README tem uma seção de setup da Cloud API com os passos na Meta e as variáveis necessárias.

> Código concluído em 21/12/2026 (Graph API v26.0). Além do pedido: corpo limitado a 1 MB (413), descarte de eventos reenviados pelo id, resposta 200 antes do processamento e erro claro listando as variáveis que faltam. O filtro de grupos e status passou para o adaptador do whatsapp-web.js, porque é regra daquele canal. `HEALTH_PORT` virou `HTTP_PORT` (o nome antigo continua aceito) e `HEALTH_ENABLED` saiu: o servidor HTTP sempre sobe, já que o webhook depende dele. 99 testes.
>
> **Pendente:** o teste real com o número de teste da Meta e o GIF dependem da conta de desenvolvedor do dono do repositório.

### 6. Documentação, release v2.0.0 e sinais de trabalho em time — 1,5 h 🟡

- README em inglês: diagrama com os dois providers, cobertura medida com data, comandos atualizados.
- Thresholds de cobertura da CI elevados para perto do valor medido.
- Dois ADRs curtos em `docs/adr/`: "TypeScript e união discriminada para o fluxo" e "porta de mensageria com dois providers".
- Estudo de caso em inglês (`docs/portfolio-case.md`) com a versão em português mantida (`docs/portfolio-case.pt-BR.md`); README em português atualizado.
- `CONTRIBUTING.md`, templates de issue (bug e feature) e de PR.
- 2 ou 3 issues reais com o label `good first issue`.
- CHANGELOG atualizado e release `v2.0.0` com notas. É versão major porque o comando de execução e a stack mudam.

**Pronto quando:**

- [ ] a release v2.0.0 aparece na página do repositório, com notas;
- [x] os thresholds na CI estão a até 5 pontos da cobertura medida;
- [x] o README mostra a cobertura, os dois providers e links para os ADRs e para o case nos dois idiomas;
- [x] `CONTRIBUTING.md` e os templates existem e aparecem ao abrir uma issue ou PR;
- [x] há pelo menos 2 issues abertas com o label `good first issue`.

> Documentação concluída em 21/12/2026: README em inglês reescrito (diagrama com os dois providers, cobertura medida, ADRs, case nos dois idiomas), README em português atualizado, 2 ADRs, `CONTRIBUTING.md`, templates de issue e PR, CHANGELOG e versão 2.0.0 no `package.json`. Thresholds: 90/80/90/90 contra 92,4/83,5/94,0/94,8 medidos.
>
> Issues `good first issue` abertas: #30, #31 e #32.
>
> **Pendente:** a release `v2.0.0` é publicada pelo dono no GitHub, porque o acesso automatizado não cria releases nem tags. As notas estão prontas.

---

## Fase 2 — extras (12,5 h)

> **Situação em 21/12/2026:** código da fase 2 inteiro em PRs (#34 a #38), um por item, de v2.1.0 a v2.5.0. Fica com o dono do repositório: publicar as releases, que disparam a imagem no GHCR (item 7), e tornar o pacote público na primeira publicação.

Só começa depois da `v2.0.0` publicada.

> Em 21/12/2026 o dono do repositório pediu para seguir com a fase 2 sem esperar a publicação da `v2.0.0`. Os itens saem como PRs em sequência, cada um com a sua versão menor.

### 7. Imagem Docker publicada e demo em 1 comando — 1 h 🟡

- Workflow que publica a imagem no GitHub Container Registry a cada release.

**Pronto quando:**

- [ ] numa máquina sem o repositório, `docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp npm run simulate:pousada` abre a conversa da pousada;
- [x] o comando aparece no topo do README.

> Código concluído em 21/12/2026 (v2.1.0). O workflow `release.yml` publica a imagem a cada release, para `linux/amd64` e `linux/arm64`, com atestado de proveniência, SBOM e um teste da demo na imagem publicada. O estágio de build roda na plataforma nativa, então só o runtime passa por emulação. Na imagem não há código-fonte, por isso os scripts `simulate` apontam para `dist/`. A CI de cada PR também roda o simulador dentro da imagem.
>
> **Pendente:** a imagem só aparece depois que o dono do repositório publica uma release. Na primeira publicação, o pacote no GHCR nasce privado e precisa ser tornado público uma vez (Package settings › Change visibility).

### 8. Métricas no formato Prometheus — 1 h ✅

- Endpoint `/metrics` com mensagens recebidas, erros, mensagens barradas pelo rate limit, leads salvos e transbordos ativos.

**Pronto quando:**

- [x] um teste confere os contadores depois de uma conversa simulada;
- [x] o endpoint está documentado no README.

> Concluído em 21/12/2026 (v2.2.0), com `prom-client` e um registro por bot. Além do pedido: histograma do tempo de processamento e métricas do processo Node. O gauge de transbordos lê o store de sessões na hora da coleta (`activeHandoffs`), que o item 11 também usa; no Redis, os atendimentos ficam num sorted set. O driver Redis ganhou teste de integração, com Redis de serviço na CI.

### 9. Leads no PostgreSQL — 3,5 h ✅

- Novo driver `LEAD_STORE_DRIVER=postgres`, implementando a interface `LeadStore` que já existe.
- Migração versionada e Postgres no Docker Compose.

**Pronto quando:**

- [x] a CI sobe um Postgres (service container) e roda um teste de integração que salva e lê um lead;
- [x] `docker compose up` cria a tabela sem passo manual;
- [x] o README explica como ativar o driver.

> Concluído em 21/12/2026 (v2.3.0), com `pg` e SQL à mão, sem ORM. Os campos de cada fluxo ficam em `jsonb`; as migrações são arquivos SQL numerados, aplicados na subida com advisory lock e registrados em `schema_migrations`. O `LeadStore` ganhou `list` (base do item 11) e os ganchos `init`/`close`. O job `docker` da CI sobe o Compose e confere a tabela criada. Decisão registrada no ADR 0003. Postgres 18 no Compose e na CI.

### 10. Resposta com IA como tipo de passo do fluxo — 2 h ✅

- Novo tipo de node `ai_reply`, desligado por padrão, com uma interface de provedor de IA e um provedor real (Claude ou OpenAI, escolhido na hora de implementar).

**Pronto quando:**

- [x] testes usam um provedor falso, sem chamar a API;
- [x] com a chave vazia, o bot avisa o usuário e segue o fluxo sem quebrar;
- [x] o `flowLoader` valida o novo tipo de node;
- [x] o README tem um exemplo de JSON com `ai_reply`.

> Concluído em 21/12/2026 (v2.4.0). Provedor escolhido: Claude (`claude-opus-5-5` por padrão, trocável por `AI_MODEL`), pelo SDK oficial, com esforço baixo e fallback do lado do servidor em caso de recusa. Cada pergunta é uma chamada sem histórico e sem o telefone do contato. Sem `next`, o node segue respondendo até uma palavra de gatilho; com `next`, responde uma vez. O adaptador é testado com um `fetch` falso. Exemplo executável em `examples/pousada-ia/flow.json`.

### 11. API de leitura com login e painel web simples — 5 h ✅

Depende do item 9.

- API REST protegida por token, que lista leads e mostra os contatos em atendimento humano.
- Página web simples que consome essa API.
- **Limite:** o painel não mostra o histórico das conversas (ver "Fora do plano").

**Pronto quando:**

- [x] testes de integração da API: requisição sem token → 401; com token → lista de leads vinda do Postgres;
- [x] a página mostra os leads e os atendimentos humanos ativos;
- [x] há uma captura de tela do painel no README;
- [x] um ADR curto registra por que o histórico de conversas não é armazenado.

> Concluído em 21/12/2026 (v2.5.0). O "login" é um token Bearer (`ADMIN_API_TOKEN`, mínimo de 24 caracteres) comparado em tempo constante; sem ele, API e painel não são montados. O painel é uma página única em `/admin`, sem build nem dependências, com CSP por hash e DOM montado com `textContent`, porque os dados vêm dos contatos. Os atendimentos ativos vêm do `activeHandoffs` criado no item 8. Decisão registrada no ADR 0004.

---

## Fora do plano

| Item                             | Motivo                                                                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Histórico de conversas no painel | Guardar mensagens de clientes é dado pessoal (LGPD) e exige consentimento, retenção e controle de acesso, o que aumenta muito o escopo. |
| Multiempresa (multi-tenant)      | Muda a arquitetura inteira; é projeto para outra hora.                                                                                  |
| Playground no navegador          | O demo em 1 comando (item 7) e o GIF já resolvem a avaliação de 2 a 5 minutos.                                                          |
| Reescrever o histórico do git    | Risco sem ganho para a avaliação.                                                                                                       |
