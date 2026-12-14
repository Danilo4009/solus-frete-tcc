# Monitoramento e observabilidade

Este documento descreve o monitoramento implantado na API do Solus Frete e reúne as evidências de
que ele funciona: prints do Grafana em produção e no laboratório, resultados dos testes de carga,
alertas medidos e os problemas reais que o monitoramento revelou e que foram corrigidos.

Todas as evidências foram coletadas em 14/12/2026.

## Resumo

- A API (Node/Express + MySQL) emite **métricas, logs e traces** no padrão aberto **OpenTelemetry**.
- Em **produção** (Railway), os três sinais chegam ao **Grafana Cloud** e são exibidos num dashboard
  de 29 painéis. A telemetria é ligada só por variáveis de ambiente: sem elas, a API roda igual.
- Um **laboratório local** (Docker) reproduz a produção com Grafana, Prometheus, Loki e Tempo, e foi
  usado para testes de carga e falhas simuladas.
- Foram definidos **dois SLOs** (99% das requisições sem erro; 95% das cotações e pedidos em até
  500 ms) e **quatro alertas**, testados com falhas reais e com tempo de detecção medido.
- O monitoramento encontrou **dois bugs reais**, ambos corrigidos e publicados em produção:
  a API caía inteira quando o banco ficava indisponível, e pedidos simultâneos recebiam código duplicado
  (16% dos pedidos falhavam sob carga).

| Indicador | Resultado |
|---|---|
| Carga suportada no laboratório (2 CPUs) | ~160 req/s com 300 usuários simultâneos, p95 da cotação ≤ 30 ms |
| Falhas de pedido sob carga, antes → depois da correção | 16% → 0% |
| p95 da criação de pedido sob carga, antes → depois | 170 ms → 25 ms |
| Detecção de banco fora do ar | ~1 min |
| Detecção de pedidos falhando | ~1 min 16 s |
| Detecção de lentidão (p95 > 500 ms) | ~2 min |

## Arquitetura

```mermaid
flowchart LR
  app[App Flutter / web] --> api
  k6[k6 · teste de carga] -. laboratório .-> api
  subgraph api_box[API Solus Frete]
    api[Express] --> sdk[SDK OpenTelemetry]
  end
  api --> db[(MySQL)]
  sdk -- OTLP --> cloud[Grafana Cloud<br/>produção]
  sdk -. OTLP .-> lgtm[grafana/otel-lgtm<br/>laboratório]
  cloud --> g1[Dashboard · alertas]
  lgtm --> g2[Dashboard · alertas · webhook]
```

| Pilar | Pergunta que responde | Onde fica | Como é gerado |
|---|---|---|---|
| Métricas | Quanto? (volume, erros, latência, negócio) | Prometheus / Mimir | Instrumentação automática de HTTP + métricas próprias em `api/src/metricas.js` |
| Logs | O quê? (cada evento, com detalhe) | Loki | Logs JSON com `pino`, com o `trace_id` da requisição (`api/src/logger.js`) |
| Traces | Onde? (caminho da requisição, etapa por etapa) | Tempo | HTTP, Express e cada query do MySQL automaticamente + etapas de negócio em `api/src/rastreamento.js` |

A telemetria só é carregada quando `OTEL_EXPORTER_OTLP_ENDPOINT` existe (`api/src/server.js`).
Em produção, as variáveis ficam no serviço `api` do Railway; o token do Grafana Cloud nunca vai
para o código. Senha, token e telefone são removidos dos logs (`redact`).

### O que é medido

| Métrica | Tipo | Para quê |
|---|---|---|
| `http_server_request_duration_seconds` | histograma | Volume, erros e latência por rota (método RED) |
| `solus_cotacoes_total` | contador | Cotações por cidade e categoria de veículo |
| `solus_cotacao_ofertas` | histograma | Ofertas por cotação (o app promete até 10) |
| `solus_pedidos_criados_total` | contador | Pedidos por categoria e tipo de parceiro |
| `solus_pedido_valor_BRL` | histograma | Valor dos pedidos |
| `solus_pedidos_recusados_total` | contador | Pedidos recusados por motivo (ex.: carga incompatível) |
| `solus_db_conexoes` | gauge | Conexões do MySQL em uso e livres |
| `solus_db_disponivel` | gauge | 1 se o MySQL respondeu ao último ping, 0 se não |

Eventos de negócio nos logs: `login_ok`, `login_falhou`, `pedido_criado`, `pedido_recusado`.
Etapas nos traces: `cotacao.montar`, `cotacao.selecionar_ofertas`, `pedido.verificar_compatibilidade`, `pedido.gravar`.

## Evidências em produção (Railway → Grafana Cloud)

Dashboard **API Solus Frete — Produção (Railway)** no Grafana Cloud, janela de 30 minutos
(14:44 a 15:14 UTC). O tráfego foi gerado às 12:06 (horário de Brasília) com 120 requisições reais
de leitura e cotação e 4 logins com senha errada. Nenhum pedido foi criado, para não alterar o banco
de demonstração; por isso os painéis de pedidos aparecem sem dados.

**SLO e saúde da API:** disponibilidade de 100%, orçamento de erro intacto, p95 de 45,6 ms.

![Produção: SLO e RED](monitoramento/prod-1-slo-e-red.png)

**Tráfego e latência por rota:** as quatro rotas usadas aparecem separadas; o login é a rota mais
lenta (p95 ~250 ms), pelo custo intencional do `bcrypt` na verificação da senha.

![Produção: tráfego e latência](monitoramento/prod-2-trafego-e-latencia.png)

**Negócio:** cotações por categoria (Carro, Utilitário, Van) e 10 ofertas por cotação, como o app promete.

![Produção: negócio](monitoramento/prod-3-negocio.png)

**Logs:** os 4 logins errados aparecem como `WARN`, com o evento `login_falhou` e o motivo `senha_incorreta`.

![Produção: logs](monitoramento/prod-4-logs.png)

**Traces:** as requisições mais lentas, cada uma com o link para a cascata completa.

![Produção: traces](monitoramento/prod-5-traces.png)

Verificação feita no Explore do Grafana Cloud (últimas 3 horas):

| Sinal | Resultado |
|---|---|
| Métricas | `/cotacao`, `/catalogo/veiculos` e `/pedidos` com 40 requisições cada; `/auth/login` com 5 |
| Logs | 131 linhas, incluindo os 4 "Login falhou" e as respostas 401 |
| Traces | `POST /cotacao` com 5 spans `SELECT`, `cotacao.montar`, `cotacao.selecionar_ofertas` e os middlewares |

## Evidências no laboratório

Cenário dos prints: **100 usuários simultâneos** (k6) com uma **falha simulada** em 20% das criações
de pedido (`LAB_ERRO_PCT=20`), às 12:19 de 14/12/2026.

**Dashboard durante o incidente:** a disponibilidade cai para 98% (abaixo da meta de 99%), o orçamento
de erro estoura (−100%), a velocidade de queima vai a 2x e o alerta **Pedidos falhando** está disparado.

![Laboratório: SLO e alertas durante a falha](monitoramento/lab-1-dashboard-slo-red.png)

<details>
<summary>Dashboard completo (29 painéis)</summary>

![Laboratório: dashboard completo](monitoramento/lab-2-dashboard-completo.png)

</details>

**Regras de alerta:** as quatro regras da pasta Solus Frete, com "Pedidos falhando" disparado.

![Laboratório: regras de alerta](monitoramento/lab-3-alertas.png)

**Trace de um pedido criado:** 36 spans em 11,5 ms. Mostra a cotação refeita no servidor (5 `SELECT`),
a verificação de compatibilidade da carga, a gravação (`START`, `INSERT`, `UPDATE`, ... `COMMIT`) e o
`UPDATE` que gera o código do pedido a partir do id (correção do problema 2 abaixo).

![Laboratório: trace de um pedido](monitoramento/lab-4-trace-pedido.png)

**Trace de um pedido com falha:** o span do handler aparece em vermelho, com a resposta 500.

![Laboratório: trace com erro](monitoramento/lab-5-trace-erro.png)

**Logs de erro:** a mensagem, a pilha de chamadas e os campos da requisição, pesquisáveis no Loki.

![Laboratório: logs de erro](monitoramento/lab-6-logs-erros.png)

Saída do k6 desse cenário: [`monitoramento/k6-100vus-com-falha-injetada.txt`](monitoramento/k6-100vus-com-falha-injetada.txt)
(10.392 requisições, 1.125 pedidos criados, 234 falhas simuladas, p95 do pedido 24 ms).
Notificações recebidas pelo webhook: [`monitoramento/notificacao-webhook.txt`](monitoramento/notificacao-webhook.txt).

## SLOs e alertas

| SLO | Indicador | Meta |
|---|---|---|
| Disponibilidade | Requisições sem erro 5xx ÷ total | 99% |
| Latência | Cotações e pedidos respondidos em até 500 ms | 95% |

| Alerta | Condição | Espera | Severidade | Tempo de detecção medido |
|---|---|---|---|---|
| Banco de dados indisponível | `solus_db_disponivel < 1` | 30 s | crítico | ~63 s |
| Taxa de erro 5xx acima de 5% | 5xx ÷ total em 2 min > 5% | 1 min | crítico | ~109 s |
| Pedidos falhando acima de 5% | 5xx em `POST /pedidos` em 2 min > 5% | 1 min | crítico | ~76 s |
| Latência p95 acima de 500 ms | p95 de cotação e pedidos em 2 min > 0,5 s | 1 min | aviso | ~123 s |

As regras ficam em código (`observabilidade/grafana/alertas.js`) e são aplicadas por script
(`observabilidade/aplicar-alertas.sh`). Cada notificação traz um resumo e um link para o roteiro de
resposta do alerta (`observabilidade/runbooks.md`). Ao normalizar, chega a mensagem `[RESOLVED]`.

Os tempos de detecção somam a janela da consulta (2 min), a espera e o intervalo de avaliação (30 s).
Janelas menores detectam mais rápido, mas disparam por qualquer oscilação.

## Testes de carga

Fluxo simulado (`observabilidade/k6/fluxo-pedido.js`): cada usuário abre o catálogo, pede uma cotação e,
em 30% das vezes, cria o pedido, com pausas de uma pessoa real. Os SLOs são critérios de aprovação.

| Cenário | Usuários | Requisições | Falhas | p95 cotação | p95 pedido | Resultado |
|---|---|---|---|---|---|---|
| Antes da correção do código do pedido | 300 | 15.753 | 1,96% (310 pedidos) | 67 ms | 170 ms | reprovado |
| Depois da correção | 300 | 15.736 | 0% | 12 ms | 25 ms | aprovado |
| Falha simulada em 20% dos pedidos | 40 | — | 2,54% | — | — | reprovado (esperado) |
| Banco fora por 46 s durante a carga | 40 | 2.946 | 26,5% | — | — | reprovado (esperado) |

## Problemas encontrados e corrigidos

### 1. A API inteira caía quando o banco ficava indisponível

- **Como apareceu:** ao parar o MySQL de propósito para gerar logs de erro, o processo Node encerrou
  (`triggerUncaughtException ... ENOTFOUND mysql`) em vez de responder com erro.
- **Causa:** 24 rotas `async` não repassavam erros ao tratador do Express 4. Uma falha do banco em
  qualquer uma delas virava uma promise rejeitada sem tratamento, que derruba o Node.
- **Risco em produção:** com o modo Sleeping do Railway, a API pode acordar antes do MySQL e cair na primeira requisição.
- **Correção:** commit `d3626d2`. Com o banco fora, a API responde 500, registra o erro com `trace_id`
  e volta sozinha. Confirmado em produção logo após o deploy: com o MySQL ainda acordando, as primeiras
  chamadas responderam 500 sem derrubar a API e, ~15 s depois, 200.

### 2. Pedidos simultâneos recebiam o mesmo código

- **Como apareceu:** no teste com 300 usuários, 310 de 2.052 pedidos (16%) falharam. O Loki mostrou
  `Duplicate entry 'SF-002105' for key 'pedido.uk_pedido_codigo'`.
- **Causa:** o código (`SF-000123`) era calculado como `MAX(id)+1` antes do INSERT. Dois pedidos ao mesmo
  tempo liam o mesmo valor. Com um usuário por vez, o problema nunca aparece. Além disso, transações
  desfeitas consumiam ids e o código deixava de corresponder ao id.
- **Correção:** commit `fdfc953`. O código passa a ser gerado a partir do id atribuído pelo MySQL no
  INSERT. Mesmo teste depois: 0% de falhas e p95 do pedido de 170 ms para 25 ms.

### 3. Falha intermitente invisível para os alertas

- **Como apareceu:** com 20% dos pedidos falhando, nenhum alerta disparou. A taxa de erro geral ficou
  em 2,5%, porque catálogo e cotação (a maioria das requisições) diluem o problema.
- **Correção:** alerta específico **Pedidos falhando** para a rota que gera receita. No reteste, disparou
  em ~76 s enquanto o alerta geral continuava inativo.

### 4. Telemetria que não saía, sem nenhum erro visível

- **Como apareceu:** na configuração do Grafana Cloud, os valores foram salvos com `<` e `>` em volta.
  A API funcionava normalmente, mas os dados não chegavam.
- **Diagnóstico e correção:** teste de envio feito de dentro do contêiner (mostrando só o código HTTP,
  nunca o token); valores corrigidos; envio aceito com HTTP 200/204.
- **Lição:** falha de telemetria é silenciosa; ver "Limitações" abaixo.

## Como reproduzir

Laboratório (requer Docker via Colima e k6):

```bash
colima start
docker compose -f observabilidade/docker-compose.yml up -d --build
./observabilidade/importar-dashboard.sh
./observabilidade/aplicar-alertas.sh
k6 run -e PICO=300 -e DURACAO=1m observabilidade/k6/fluxo-pedido.js
# Grafana: http://localhost:3000 (admin/admin)
```

Falhas simuladas (só no laboratório): `LAB_ERRO_PCT=20` (pedidos falhando) e `LAB_LATENCIA_MS=800` (lentidão).

Produção: definir no serviço `api` do Railway `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`,
`OTEL_EXPORTER_OTLP_ENDPOINT` e `OTEL_EXPORTER_OTLP_HEADERS` (gerados no bloco OpenTelemetry do
Grafana Cloud) e importar `observabilidade/grafana/dashboard-producao-cloud.json`.

Material de estudo dia a dia: [`observabilidade/README.md`](../observabilidade/README.md).

## Limitações e próximos passos

- **Alertas só no laboratório.** As regras ainda não foram criadas no Grafana Cloud; a lista de alertas
  do dashboard de produção fica vazia até lá.
- **Ausência de dados não gera alerta.** Uma falha de configuração da telemetria passaria despercebida.
  Próximo passo: alerta de ausência de dados, considerando que no modo Sleeping o silêncio de madrugada é normal.
- **Quedas curtas.** Uma queda de 46 s do banco não chegou a disparar o alerta de banco, e o alerta de
  erro disparou 50 s depois da recuperação. Um alerta baseado no consumo do orçamento de erro é a evolução natural.
- **Painéis de pedidos em produção** ainda sem dados, porque nenhum pedido real foi criado depois da implantação.
