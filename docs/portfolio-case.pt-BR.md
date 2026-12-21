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
- Persistência local em NDJSON ou armazenamento em memória para testes.
- Handoff que pausa respostas automáticas por um período configurável.
- Sessões em memória ou Redis, fila por contato e rate limiting.
- Endpoints de saúde, reconexão progressiva, logs privados e encerramento seguro.
- Docker Compose com bot, Redis e volumes persistentes.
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

- [Vídeo de 32 segundos](demo-pousada.mp4)
- [Captura estática](demo-pousada.png)
- Arquivo do fluxo: [`examples/pousada/flow.json`](../examples/pousada/flow.json)

## Evidências técnicas

Na versão 2.0.0 (medição de 21/12/2026), a suíte tem 99 testes em 18 arquivos, com 94,8% de cobertura de linhas, 92,4% de statements, 83,5% de branches e 94,0% de funções. A CI falha abaixo de 90/90/80/90, roda lint type-aware, typecheck, build e auditoria, e sobe a imagem Docker para conferir o `/health`.

As decisões de arquitetura estão em [ADRs](adr/README.md).

Para reproduzir a validação:

```bash
npm run check
npm run test:coverage
npm run audit
```

## Decisões e limites

O JSON torna a personalização acessível e testável, mas não substitui um editor visual. O NDJSON deixa a demonstração simples e auditável, mas não é um banco de produção. O `whatsapp-web.js` permite um protótipo rápido com QR Code; para operação real, o mesmo bot roda na Cloud API oficial, trocando só `MESSAGING_PROVIDER`.

Por isso, esta entrega é posicionada como projeto de portfólio e base técnica. Ela não promete SLA, conformidade ou operação comercial crítica.

## Próxima etapa comercial

Uma evolução comercial deve incluir mídia e templates na Cloud API, banco gerenciado, painel administrativo, autenticação e papéis, integração ativa com IA, métricas e alertas, políticas LGPD e isolamento multiempresa. Os próximos passos estão no [plano de melhorias](PLANO-DE-MELHORIAS.md).

## Resumo para portfólio

> Desenvolvi em TypeScript um bot de atendimento para WhatsApp que roda na Cloud API oficial da Meta ou no WhatsApp Web, atrás de uma porta de mensageria. Tem fluxos configuráveis por JSON validados e tipados, captura de leads, transferência para atendimento humano, sessões Redis, fila por contato, webhook com assinatura HMAC, observabilidade básica, Docker multi-stage e 99 testes automatizados. Criei um case fictício de pousada e um simulador de terminal para demonstrar a jornada sem depender de um número conectado.
