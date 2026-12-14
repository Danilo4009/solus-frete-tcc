# Dia 2 — Métricas

## Objetivo
Fazer a API do Solus Frete emitir métricas técnicas (saúde) e de negócio, e montar o
dashboard **“API Solus Frete — Visão geral”** no Grafana.

## Conceitos

### Tipos de métrica (OpenTelemetry)
| Tipo | O que é | Exemplo no Solus Frete |
|------|---------|------------------------|
| **Counter** | Só aumenta. Interessa a *taxa* (`rate`) ou o *aumento* (`increase`). | `solus_cotacoes_total`, `solus_pedidos_criados_total` |
| **Histogram** | Distribui valores em faixas (*buckets*). Permite médias e percentis. | `http_server_request_duration_seconds`, `solus_pedido_valor_BRL` |
| **Gauge** | Valor do momento; sobe e desce. | `solus_db_conexoes` (conexões em uso/livres) |

### Atributos (labels)
Cada métrica pode ter atributos, como `http_route="/cotacao"` ou `categoria="Van"`.
Cada combinação de valores vira uma **série temporal** separada.
**Cuidado com cardinalidade:** nunca use como atributo algo com muitos valores únicos
(id do pedido, telefone, e-mail). Isso explode o número de séries e o custo. Por isso
`http_route` usa o *molde* da rota (`/pedidos/:id`) e não a URL real (`/pedidos/123`).

### Método RED (para serviços que recebem requisições)
- **R**ate — requisições por segundo
- **E**rrors — fração das requisições que falharam (5xx)
- **D**uration — tempo de resposta, olhando **percentis** e não a média

### Por que percentil e não média?
Se 95 requisições levam 10 ms e 5 levam 3 s, a média é ~160 ms e parece “ok”.
O **p95** é o tempo abaixo do qual estão 95% das requisições. O **p99** mostra o pior 1%,
que geralmente é quem reclama.

### Nomes no Prometheus
O OTel usa nomes com ponto (`http.server.request.duration`, unidade `s`). Ao chegar no
Prometheus viram `http_server_request_duration_seconds`, com sufixos:
`_count` (quantidade), `_sum` (soma), `_bucket` (faixas) e `_total` nos counters.
A unidade `BRL` do valor do pedido vira parte do nome: `solus_pedido_valor_BRL_sum`.

## O que foi feito no código

| Arquivo | Papel |
|---------|-------|
| `api/src/telemetria.js` | Liga o SDK do OpenTelemetry, exporta métricas via OTLP a cada 10 s e instrumenta `http` e `express` automaticamente. |
| `api/src/metricas.js` | Define as métricas de negócio com a `@opentelemetry/api`. |
| `api/src/server.js` | Carrega a telemetria **só se** `OTEL_EXPORTER_OTLP_ENDPOINT` existir, e **antes** do express. |
| `api/src/routes/cotacao.js` | Registra cada cotação e quantas ofertas ela trouxe. |
| `api/src/routes/pedidos.js` | Registra pedido criado (categoria, tipo de parceiro, valor) e recusas (`carga_invalida`, `carga_incompativel`). |

Pontos importantes:
- **Por que carregar antes do express?** A auto-instrumentação “embrulha” os módulos no
  momento do `require`. Se o express já foi carregado, ela não consegue mais instrumentá-lo.
- **Por que só com a variável de ambiente?** No Railway (sem Grafana) e no `subir.sh` a
  API continua igual. Sem o SDK, as chamadas de `metricas.js` viram *no-op* (não fazem nada).
- **`/health` é ignorado** nas métricas HTTP para não poluir os números com checagens automáticas.
- O gauge de conexões lê campos internos do `mysql2` (`_allConnections`, `_freeConnections`),
  por isso está protegido com `try`: se uma versão futura mudar, a API não quebra.

## Métricas disponíveis

| Métrica (Prometheus) | Tipo | Atributos |
|----------------------|------|-----------|
| `http_server_request_duration_seconds_*` | histogram | `http_route`, `http_request_method`, `http_response_status_code` |
| `solus_cotacoes_total` | counter | `cidade`, `categoria` (id) |
| `solus_cotacao_ofertas_*` | histogram | `cidade` |
| `solus_pedidos_criados_total` | counter | `categoria` (nome), `parceiro_tipo` |
| `solus_pedido_valor_BRL_*` | histogram | `categoria`, `parceiro_tipo` |
| `solus_pedidos_recusados_total` | counter | `motivo` |
| `solus_db_conexoes` | gauge | `estado` (`em_uso`, `livre`) |

## O dashboard

Arquivo versionado: `observabilidade/grafana/dashboard-visao-geral.json`.
Importar/atualizar: `./observabilidade/importar-dashboard.sh`.
Abrir: http://localhost:3000/d/solus-visao-geral

**Linha “RED — saúde da API”**: req/s, % de erro 5xx, p95 geral, conexões MySQL em uso,
req/s por rota, respostas por status e latência p50/p95/p99 por rota.
**Linha “Negócio”**: cotações por minuto por categoria, ofertas médias por cotação
(o app promete até 10), pedidos criados no período, valor médio e recusas por motivo.

## Gerando dados
```bash
./observabilidade/gerar-trafego.sh 30
```
Faz login como o cliente de demonstração e repete 30 vezes: cotação (categorias Carro,
Utilitário e Van), um pedido a cada 3 voltas, um pedido com carga de 9 toneladas a cada 5
(é recusado com 422), leitura de catálogo e de pedidos, e uma rota inexistente (404).

## PromQL usada (cola para estudo)
```promql
# Rate: requisições por segundo
sum(rate(http_server_request_duration_seconds_count[$__rate_interval]))

# Errors: fração de 5xx
sum(rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[$__rate_interval]))
  / sum(rate(http_server_request_duration_seconds_count[$__rate_interval]))

# Duration: p95 por rota
histogram_quantile(0.95,
  sum by (le, http_route) (rate(http_server_request_duration_seconds_bucket[$__rate_interval])))

# Média a partir de histograma = soma / contagem
sum(rate(solus_pedido_valor_BRL_sum[$__rate_interval]))
  / sum(rate(solus_pedido_valor_BRL_count[$__rate_interval]))

# Quantos no período selecionado no Grafana
sum by (categoria) (increase(solus_pedidos_criados_total[$__range]))
```
- `rate(x[janela])` = aumento por segundo de um counter na janela.
- `increase(x[janela])` = aumento total na janela.
- `$__rate_interval` e `$__range` são variáveis do Grafana (janela adequada ao zoom / período inteiro).
- `sum by (label)` agrega mantendo só aquele label.
- `histogram_quantile` precisa do label `le` (limite do bucket) no `sum by`.

## Resultado observado (primeira execução)
~4 req/s, 0% de erro 5xx, p95 geral ≈ 8 ms, 10 ofertas por cotação, valor médio ≈ R$ 23
(as rotas são rápidas porque o banco é local e pequeno).

## Exercícios
1. No **Explore** do Grafana, rode `http_server_request_duration_seconds_count` sem filtro.
   Quantas séries aparecem? Por que cada combinação de rota+status é uma série?
2. As respostas 404 aparecem **sem** `http_route`. Por quê? (Dica: nenhuma rota do express casou.)
3. Monte um painel novo: **taxa de conversão** = pedidos criados / cotações.
4. Pare o MySQL e rode o gerador. O que muda no painel de status? E no de erro 5xx?
5. Por que `solus_cotacoes_total` usa `categoria` como id e `solus_pedidos_criados_total`
   usa o nome? Qual é melhor para um dashboard? Padronize.
