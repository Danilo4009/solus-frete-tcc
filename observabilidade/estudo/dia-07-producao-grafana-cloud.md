# Dia 7 — Produção no Grafana Cloud

Material completo (versão web): https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL#dia-7

## Objetivo
A API real (Railway) enviar métricas, logs e traces para o Grafana Cloud gratuito, sem mudar código:
só variáveis de ambiente.

## Passos
1. **Banco do Railway verificado**: as 6 colunas de restrição de horário (trabalho não commitado que já rodava
   em produção) existiam. Consulta feita de dentro do contêiner (`railway ssh --service api`), sem alterar nada.
2. **Laboratório integrado na `main`** (bae8e52): merge feito numa pasta temporária; 1 conflito em `pedidos.js`
   (a correção do código do pedido existia dos dois lados). A `main` avançou com `stash` → `merge --ff-only` → `stash pop`,
   preservando o trabalho não commitado (backup em patch antes). 9 testes passando.
3. **Deploy com telemetria desligada**: sem as variáveis, a API roda como antes (logs agora em JSON).
4. **Grafana Cloud**: stack criada, bloco OpenTelemetry → token. Variáveis no serviço `api` do Railway:
   `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES=deployment.environment=producao`,
   `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`.
5. **Dashboard** `dashboard-producao-cloud.json` (bf30a70): o mesmo do laboratório, com as fontes de dados
   escolhidas na importação (`${DS_PROM}`, `${DS_LOKI}`, `${DS_TEMPO}`).

## O incidente da configuração
Os valores foram salvos com `<` e `>` (marcadores das instruções). Resultado: **nenhum erro visível**.
A API funcionava normalmente e a telemetria simplesmente não saía. Diagnóstico feito de dentro do contêiner,
testando o envio sem imprimir segredos:
- endpoint: `<https://...>` → URL inválida;
- cabeçalho: chave lida como `<Authorization` → sem autenticação.
Correção: remover `<` e `>` dos dois valores (o token regravado direto no Railway, nunca exibido).
Teste: HTTP 200 (métricas, traces) e 204 (logs).

**Lição:** falha de telemetria é silenciosa. Vale um alerta de **ausência de dados**
(ex.: `absent(http_server_request_duration_seconds_count{job="solus-frete-api"})` por 15 min),
lembrando que com o Railway em Sleeping a ausência pode ser normal.

## Verificação (tráfego real às 12:06: 120 requisições + 4 logins errados, sem criar pedidos)
| Sinal | Fonte no Grafana Cloud | Resultado |
|---|---|---|
| Métricas | `grafanacloud-…-prom` | `/cotacao`, `/catalogo/veiculos`, `/pedidos` com 40 cada; `/auth/login` com 5 |
| Logs | `grafanacloud-…-logs` | 131 linhas, incluindo os 4 "Login falhou" e os 401 |
| Traces | `grafanacloud-…-traces` | `POST /cotacao` com 5 SELECTs, `cotacao.montar`, `cotacao.selecionar_ofertas` e middlewares |

## Segurança
- O token só permite **enviar** dados; ler exige outro token. Nunca colar em chat ou commit.
- Logs com `redact` (Dia 3): senha, token e telefone não saem do servidor.
- Variáveis `LAB_*` não existem em produção: as falhas simuladas ficam desligadas.

## Pendente
- Importar o dashboard: Dashboards → New → Import → `dashboard-solus-frete-producao.json` → escolher as 3 fontes `grafanacloud-…`.
- Opcional: recriar os alertas do Dia 5 na nuvem (o arquivo `grafana/alertas.js` usa uid `prometheus`; trocar pelo uid da fonte da nuvem).

## Exercícios
1. Compare a latência da cotação no laboratório (~3 ms) e em produção. De onde vem a diferença?
2. Com o Railway em Sleeping, o que os gráficos mostram durante a madrugada? Isso é um problema para os alertas?
3. Escreva o alerta de ausência de dados e decida quanto tempo de silêncio é aceitável.
