# Dia 3 — Logs

Material completo (versão web): https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL#dia-3

## Objetivo
Trocar os `console.log` por logs estruturados em JSON, enviá-los ao Loki e ligar cada log
ao trace da requisição.

## Conceitos
- **Log estruturado**: cada linha é um JSON com campos (`evento`, `motivo`, `pedidoId`),
  e não uma frase solta. Dá para filtrar e contar por campo.
- **Níveis** (pino): 30 info, 40 warn, 50 error. Regra usada: 5xx = error, 4xx = warn.
- **Correlação**: o `trace_id` em cada log liga o log ao trace (Tempo) da mesma requisição.
- **Labels x metadados no Loki**: só `service_name` é label (índice). `evento`, `motivo`,
  `trace_id` ficam como *structured metadata*: filtráveis, sem explodir o índice.
- **Nunca logar dados sensíveis**: `redact` remove senha, token, telefone e Authorization.

## O que mudou
| Arquivo | Mudança |
|---|---|
| `api/src/logger.js` | Logger pino em JSON, com `redact`. |
| `api/src/server.js` | `pino-http`: um log por requisição (método, URL, status, tempo). Erros 500 logados com a pilha. |
| `api/src/telemetria.js` | Traces ligados + `PinoInstrumentation` (injeta trace_id e envia logs) + exportador OTLP de logs. |
| `routes/auth.js` | Eventos `login_ok` e `login_falhou` (com motivo). |
| `routes/pedidos.js` | Eventos `pedido_criado` e `pedido_recusado`. |
| `routes/*.js` | **Correção de bug**: 24 rotas async sem `rota()`; com o banco fora, a API inteira caía. |

Pegadinha encontrada: na versão 0.223 do SDK, `BatchLogRecordProcessor` recebe
`{ exporter }` e não mais o exportador direto. Sem isso os logs não saíam (sem erro visível).

## O bug que a observabilidade revelou
Ao derrubar o MySQL, `GET /catalogo/veiculos` derrubou o processo Node
(`triggerUncaughtException ... ENOTFOUND mysql`). Express 4 não captura erros de funções
async; só as rotas com o wrapper `rota()` passavam o erro adiante. Depois da correção:
500 com log de erro e trace_id, e recuperação automática quando o banco volta.
Esse bug também existe na `main` (API do Railway).

## LogQL usada
```logql
{service_name="solus-frete-api"}                                   # todos os logs
{service_name="solus-frete-api"} |= "Login falhou"                 # contém o texto
{service_name="solus-frete-api"} | detected_level=~"warn|error"    # avisos e erros
sum by (evento) (count_over_time({service_name="solus-frete-api"} | evento != "" [$__auto]))
sum by (motivo) (count_over_time({service_name="solus-frete-api"} | evento="pedido_recusado" [$__range]))
avg by (categoria) (avg_over_time({service_name="solus-frete-api"} | evento="pedido_criado" | unwrap valorTotal [10m]))
```
`unwrap` transforma um campo do log em número. Sem `avg by (...)` cada combinação de
metadados vira uma série (cada pedido!), por isso agregue sempre.

## Dashboard
Nova linha **Logs**: logs por nível, eventos de negócio, recusas por motivo e um painel de
avisos/erros em que o `trace_id` abre o trace no Tempo.

## Exercícios
1. No Explore (Loki), filtre `evento="login_falhou"` e conte por `motivo`.
2. Derrube o MySQL, gere tráfego e encontre o primeiro log de erro. Clique no trace_id.
3. Compare: painel "Pedidos recusados" (métrica) x "Recusas por motivo (logs)". Quando usar cada um?
4. Adicione `pedidoId` como label em vez de metadado. Por que isso é má ideia?
