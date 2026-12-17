# Dia 8 — Monitoramento sintético com Blackbox Exporter

## A ideia: olhar de fora
Até o Dia 7, toda a observabilidade era **caixa branca**: a própria API conta o que acontece com ela (métricas, logs, traces). Isso tem um ponto cego: se a API morre por inteiro, ou o problema está antes dela (DNS, certificado TLS, rede, Railway dormindo), **ela não consegue avisar nada**. O painel só fica vazio.

O **Blackbox Exporter** (Prometheus) faz o papel de um usuário robô: de tempos em tempos acessa uma URL e mede se respondeu, com qual código, em quanto tempo e se o conteúdo está certo. Isso é **caixa preta** (não sabe nada do código) ou **monitoramento sintético**.

| | Caixa branca (Dias 2–7) | Caixa preta (Dia 8) |
|---|---|---|
| Quem mede | A própria API (OpenTelemetry) | Um agente externo |
| Responde | *Por que* está lento ou falhando | *Se* o usuário consegue usar |
| Se a API morre | Fica sem dados (No Data) | Detecta na hora: `probe_success = 0` |
| Vê DNS, TLS e rede | Não | Sim |

## Como foi montado
```
blackbox (prom/blackbox-exporter :9115)  <-- /probe?module=X&target=URL --  coletor-blackbox (OTel Collector)
                                                                                    |  OTLP
                                                                                    v
                                                                   lgtm (Prometheus + Grafana)
```
- `blackbox/blackbox.yml` define os **módulos** (tipos de sonda):
  - `http_2xx`: a página web precisa responder 2xx.
  - `http_health_solus`: `/health` precisa ter `"banco":"conectado"` no corpo (200 sozinho não basta).
  - `http_catalogo_json`: `/catalogo/veiculos` precisa devolver uma lista JSON.
  - `tcp_connect`: a porta do MySQL do lab precisa aceitar conexão.
- `blackbox/collector.yml` diz **o que** sondar. O truque do `relabel_configs`: o alvo vira o parâmetro `target` e o endereço raspado passa a ser sempre `blackbox:9115`.
- Por que um OTel Collector, e não o Prometheus raspando direto? O LGTM recebe dados por OTLP, e o mesmo coletor serve depois para mandar ao Grafana Cloud.

### Alvos (rótulos `plataforma` e `alvo`)
| plataforma | alvo | URL | módulo |
|---|---|---|---|
| producao | web | web-production-c8c35.up.railway.app | http_2xx |
| producao | api-health | api-production-8f0ad…/health | http_health_solus |
| producao | api-catalogo | …/catalogo/veiculos | http_catalogo_json |
| lab | api-health | api:3333/health | http_health_solus |
| lab | api-catalogo | api:3333/catalogo/veiculos | http_catalogo_json |
| lab | mysql | mysql:3306 | tcp_connect |

## Métricas principais
| Métrica | O que é |
|---|---|
| `probe_success` | 1 = passou, 0 = falhou. Base da disponibilidade |
| `probe_duration_seconds` | tempo total da sonda |
| `probe_http_status_code` | código HTTP (0 = nem respondeu) |
| `probe_http_duration_seconds{phase=...}` | tempo por fase: resolve (DNS), connect, tls, processing, transfer |
| `probe_ssl_earliest_cert_expiry` | data em que o certificado TLS vence |

Consultas úteis:
```promql
avg_over_time(probe_success[24h]) * 100            # disponibilidade % em 24 h
(probe_ssl_earliest_cert_expiry - time()) / 86400   # dias até vencer o certificado
sum by (alvo, phase) (probe_http_duration_seconds{plataforma="producao"})
```
Para depurar uma sonda à mão: `curl 'localhost:9115/probe?module=http_health_solus&target=URL&debug=true'`.

## Dashboard e alerta
- Dashboard **Solus Frete · Disponibilidade (Blackbox)** (`grafana/dashboard-blackbox.json`): no ar ou fora agora, % de disponibilidade, código HTTP, tempo por fase, dias até o certificado vencer e histórico de falhas.
- Alerta **Sonda externa falhando (Blackbox)**: `probe_success < 1` por 1 min. Gera **uma instância por alvo**, então o aviso diz qual URL caiu. Runbook em `runbooks.md#runbooks-sonda`.

## O que foi medido
- Primeira coleta: as 6 sondas em 1. A API de produção respondeu `/health` em cerca de 0,23 s; o certificado do Railway vence em cerca de 69 dias.
- **Teste de falha:** parei a API do lab. As sondas `lab/api-health` e `lab/api-catalogo` foram a 0 em menos de 40 s, e a notificação chegou ao webhook **104 s** depois da parada (15 s de raspagem + avaliação a cada 30 s + `for: 1m` + agrupamento). Produção continuou em 1, como deveria.

## Pegadinha encontrada
O rótulo da sonda se chamava `ambiente`, e a regra de alerta também coloca `ambiente=laboratorio`. **O rótulo da regra sobrescreve o da série**, e o alerta perdia a informação de se era produção ou lab. Solução: renomear o rótulo da sonda para `plataforma`. Lição: rótulos fixos da regra não podem ter o mesmo nome que rótulos dos dados.

## Limitação importante
As sondas de produção saem **do seu Mac**: se o Mac estiver desligado, ninguém vigia a produção. Em produção de verdade a sonda roda em outro lugar. No Grafana Cloud isso é o **Synthetic Monitoring**, que é um Blackbox gerenciado com sondas em várias regiões (inclusive São Paulo), incluído no plano gratuito.
