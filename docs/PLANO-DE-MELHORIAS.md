# Roadmap — template-bot-whatsapp

O que já foi entregue, as decisões por trás de cada etapa e o que vem depois. Cada versão está detalhada no [CHANGELOG](../CHANGELOG.md), e as decisões de arquitetura estão nos [ADRs](adr/README.md).

## Princípios

- A `main` nunca fica com trabalho pela metade: cada mudança sai num PR próprio, com CI verde, e cada etapa vira uma versão.
- Conversas são dados: fluxos em JSON, validados no carregamento e tipados, para um erro de configuração nunca aparecer no meio de um atendimento.
- O bot não depende de um canal: Cloud API e WhatsApp Web são adaptadores da mesma porta.
- Privacidade por padrão: logs sem telefone nem texto das mensagens, sem histórico de conversas guardado.
- Tudo que pode ser verificado automaticamente é verificado na CI.

## Entregue

### Fase 1 — núcleo (v2.0.0)

- **Repositório e runtime.** Node 26 LTS (suporte até 30/04/2029) na CI, no `.nvmrc`, no Docker e em `engines`; dependências atualizadas.
- **Limpeza e validação do fluxo.** Código morto removido; o carregador rejeita validador desconhecido, `input` sem `field` ou sem `next` e referências quebradas.
- **TypeScript strict.** Código e testes em TypeScript, `typescript-eslint` type-aware sem `any`, fluxo como união discriminada por `type` (ADR 0001). ESM com imports `.ts`: o Node 26 roda o código-fonte direto e o `tsc` gera o build. TypeScript 6.0, porque o `typescript-eslint` ainda não suporta o 7.
- **Porta de mensageria.** `MessagingProvider` e `createBot(provider, deps)`, com o pipeline filtro → rate limit → fila por contato → router testado com um provider falso (ADR 0002).
- **WhatsApp Cloud API.** Webhook com verificação, assinatura HMAC conferida em tempo constante, limite de corpo e descarte de reentregas; respostas pela Graph API.
- **Documentação.** README em inglês e português, ADRs, estudo de caso nos dois idiomas, `CONTRIBUTING.md`, templates de issue e PR e issues `good first issue`.

### Fase 2 — operação (v2.1.0 a v2.5.0)

- **v2.1.0 — imagem publicada.** Imagem multi-arquitetura no GHCR a cada release, com atestado de proveniência e SBOM, e demo em um comando.
- **v2.2.0 — métricas.** `/metrics` no formato Prometheus, com um registro por bot e o gauge de atendimentos lido do store de sessões.
- **v2.3.0 — leads no PostgreSQL.** Colunas fixas para a origem do lead e `jsonb` para os campos de cada fluxo; migrações SQL numeradas, aplicadas na subida sob advisory lock (ADR 0003).
- **v2.4.0 — IA como passo do fluxo.** Node `ai_reply` com o Claude, desligado sem chave, sem histórico nem telefone na chamada, e com fallback que nunca quebra a conversa.
- **v2.5.0 — API e painel.** API de leitura com token e painel em `/admin` sem build, com CSP por hash; sem histórico de conversas (ADR 0004).

### Fase 3 — robustez e acabamento (v3.0.0)

- **Configuração injetável.** `loadConfig(env)` é uma função pura e só o ponto de montagem lê o ambiente.
- **JSON Schema dos fluxos.** `schemas/flow.schema.json`, referenciado pelos fluxos com `$schema`, com autocompletar no editor; um teste mantém o schema alinhado ao carregador.
- **Cloud API resiliente.** Timeout e retry com backoff exponencial (respeitando o `Retry-After`) na Graph API; deduplicação de webhooks no Redis; 503 antes de subir e no desligamento, para a Meta reenviar.
- **Várias instâncias.** Com Redis, sessões, deduplicação, rate limit e uma trava por contato são compartilhados por um único cliente. Se o Redis cair, o bot segue atendendo em vez de travar (deduplicação, rate limit e trava deixam a mensagem passar). Prefixo de chaves para vários bots no mesmo Redis. O desligamento termina as mensagens já aceitas, com prazo, antes de fechar os stores.
- **Menus interativos.** Botões de resposta e listas na Cloud API quando as opções têm `label`, com volta ao texto se a Meta recusar; mídia recebe um aviso em vez de silêncio nos dois canais.
- **Segurança na CI.** `npm audit` de produção zerado e barrando qualquer alerta, CodeQL, Gitleaks e Trivy na imagem (também antes de cada release), que deixou de levar npm. Actions de terceiros fixadas por commit. Token opcional no `/metrics`.
- **Consistência.** Código, comentários e documentação técnica em inglês; textos da conversa em português. Badge de cobertura publicado pela CI.
- **Duas rodadas de revisão.** Agentes revisaram a pilha inteira duas vezes; a segunda rodada achou 87 pontos, todos tratados: travamentos por URL inválida, laços no fluxo, mensagens de outros números, handoff cortado pelo TTL, carregador mais estrito, release que só publica o que passou na CI e no scan das duas arquiteturas, contêiner endurecido, testes de integração isolados e demo gerada da saída real do simulador.
- **Terceira rodada de revisão (v4.0.0).** Uma avaliação do zero da v3.0.0 achou 48 defeitos, todos corrigidos e publicados como v4.0.0, porque o carregador mais estrito pode recusar fluxos personalizados: o Compose documentado que não abria o Chromium (agora a CI abre o navegador e espera o QR), memória do webhook limitada antes da assinatura, códigos de limite da Meta, silêncio total durante o handoff, menus que aceitam "Sim", migrações sem o timeout das consultas, carregador e schema mais estritos, CI e Dependabot sem divergir das imagens do Compose e testes que antes não pegariam a retirada do lock, do prefixo do Redis ou do filtro por número.

## Próximos passos

| Item                                | Situação                                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Teste com o número de teste da Meta | O adaptador segue os contratos documentados e é testado de ponta a ponta contra eles; falta rodar com a Meta.          |
| Envio de mídia pela Cloud API       | Hoje o bot recebe mídia e responde com texto.                                                                          |
| Busca por embeddings                | A busca BM25 da base de conhecimento não entende sinônimos: 78,6% nas perguntas reservadas (`npm run eval`, ADR 0005). |
| Mensagens ativas com templates      | Lembretes e campanhas fora da janela de 24 horas exigem templates aprovados pela Meta.                                 |
| Dependency review nos PRs           | Depende de ativar o dependency graph nas configurações do repositório.                                                 |

## Fora do escopo

| Item                             | Motivo                                                                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Histórico de conversas no painel | Guardar mensagens de clientes é dado pessoal (LGPD) e exige consentimento, retenção e controle de acesso, o que aumenta muito o escopo. |
| Multiempresa (multi-tenant)      | Muda a arquitetura inteira.                                                                                                             |
| Playground no navegador          | A demo em um comando e o GIF já mostram a jornada completa.                                                                             |
