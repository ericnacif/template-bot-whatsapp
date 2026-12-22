# Case de portfólio — atendimento para pousada

[English](portfolio-case.md) · Português (Brasil)

## Visão geral

Este case demonstra como o boilerplate pode atender uma pequena pousada sem transformar regras de negócio em código espalhado. A empresa é fictícia e os preços são meramente ilustrativos.

O visitante consulta acomodações, envia uma solicitação de reserva e pode pedir atendimento humano. O bot valida os dados, registra o lead e pausa a automação durante a transferência.

## Problema

Pequenos negócios costumam responder repetidamente às mesmas perguntas e perdem solicitações que chegam fora do horário. Uma solução de portfólio precisa mostrar a conversa inteira, persistir o interesse e continuar simples de adaptar.

## Solução entregue

- Fluxos declarativos em JSON, sem alteração do motor para trocar textos ou caminhos.
- Coleta e validação de nome, entrada, saída e quantidade de hóspedes.
- Leads no PostgreSQL com migrações versionadas, ou em NDJSON e memória para demonstração e testes.
- Handoff que pausa respostas automáticas por um período configurável.
- Sessões em memória ou Redis, fila por contato e rate limiting.
- Endpoints de saúde, reconexão progressiva, logs privados e desligamento que termina as mensagens em andamento.
- Menus da Cloud API como botões e listas, retry na Graph API, e deduplicação e rate limit compartilhados pelo Redis.
- Docker Compose com bot, Redis, PostgreSQL e volumes persistentes.
- Dois canais atrás da mesma porta de mensageria: WhatsApp Cloud API oficial (webhook assinado) e WhatsApp Web.
- Código em TypeScript strict, com o fluxo validado e tipado no carregamento.

```mermaid
flowchart TD
    A[Menu da pousada] --> B[Solicitar reserva]
    B --> C[Validar dados]
    C --> D[Salvar lead]
    A --> E[Atendimento humano]
    E --> F[Pausar automação]
```

## Como demonstrar

Não é necessário conectar um número para apresentar o fluxo:

```bash
npm ci
npm run simulate:pousada
```

Digite, em sequência: `oi`, `2`, um nome, uma data de entrada, uma data de saída e o número de hóspedes. Use `falar com atendente` para demonstrar o handoff e `/sair` para encerrar.

- [Vídeo de 33 segundos](demo-pousada.mp4)
- [Captura estática](demo-pousada.png)
- Arquivo do fluxo: [`examples/pousada/flow.json`](../examples/pousada/flow.json)

## Evidências técnicas

Depois da terceira rodada de revisão (medição de 22/12/2026), a suíte tem 343 testes em 32 arquivos, incluindo testes de integração com Redis e PostgreSQL reais e o script do painel rodando num DOM, com 97,9% de cobertura de linhas, 96,3% de statements, 91,4% de branches e 95,6% de funções. A CI falha abaixo de 95/90/94/97 (statements, branches, funções, linhas), se recusa a rodar sem os bancos de teste, roda lint type-aware, typecheck, build e auditoria de produção, analisa o código com CodeQL, o histórico com Gitleaks e a imagem com Trivy, e sobe a imagem Docker para conferir o `/health`, abrir o Chromium e rodar a demo, e sobe o Compose com o `.env.example` até aparecer o QR code.

As decisões de arquitetura estão em [ADRs](adr/README.md): [TypeScript e união discriminada](adr/0001-typescript-and-discriminated-union-for-flows.md), [porta de mensageria com dois providers](adr/0002-messaging-port-with-two-providers.md), [leads no PostgreSQL com jsonb](adr/0003-postgres-leads-with-jsonb-and-sql-migrations.md) e [painel só de leitura](adr/0004-read-only-panel-without-conversation-history.md).

Para reproduzir a validação:

```bash
npm run check
npm run test:coverage
npm run audit
```

## Decisões e limites

O JSON torna a personalização acessível e testável, mas não substitui um editor visual. Os leads vão para o PostgreSQL no Docker Compose (o NDJSON fica para a demonstração sem configuração), com os campos coletados em `jsonb`, então um fluxo novo não exige migração. O `whatsapp-web.js` permite um protótipo rápido com QR Code; para operação real, o mesmo bot roda na Cloud API oficial, trocando só `MESSAGING_PROVIDER`.

Por isso, esta entrega é posicionada como projeto de portfólio e base técnica. Ela não promete SLA, conformidade ou operação comercial crítica.

## Próxima etapa comercial

A versão 3.0 já traz imagem publicada para amd64 e arm64, métricas Prometheus, leads no PostgreSQL, passo opcional de IA, painel só de leitura protegido por token, menus interativos e estado compartilhado pelo Redis. Uma evolução comercial ainda deve incluir um teste com número de produção, mídia e templates na Cloud API, contas por usuário com papéis e trilha de auditoria, alertas sobre as métricas, políticas LGPD (consentimento, retenção e exclusão) e isolamento multiempresa. As fases entregues e os próximos passos estão no [roadmap](PLANO-DE-MELHORIAS.md).

## Resumo para portfólio

> Desenvolvi em TypeScript um bot de atendimento para WhatsApp que roda na Cloud API oficial da Meta ou no WhatsApp Web, atrás de uma porta de mensageria. Tem fluxos configuráveis por JSON validados e tipados, captura de leads, transferência para atendimento humano, sessões Redis, fila por contato, webhook com assinatura HMAC, observabilidade básica, Docker multi-stage e mais de 260 testes automatizados. Criei um case fictício de pousada e um simulador de terminal para demonstrar a jornada sem depender de um número conectado.
