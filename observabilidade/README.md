# Laboratório de Observabilidade — Solus Frete

Material de estudo: instrumentar a API do Solus Frete (Node/Express + MySQL) com
métricas, logs e traces e visualizar tudo no Grafana.

Plano completo: https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL

## Diário de estudo

| Dia | Tema | Material |
|-----|------|----------|
| 1 | Preparação do ambiente | [estudo/dia-01-ambiente.md](estudo/dia-01-ambiente.md) |
| 2 | Métricas | [estudo/dia-02-metricas.md](estudo/dia-02-metricas.md) |
| 3 | Logs | [estudo/dia-03-logs.md](estudo/dia-03-logs.md) |
| 4 | Traces | [estudo/dia-04-traces.md](estudo/dia-04-traces.md) |
| 5 | Alertas e SLO | [estudo/dia-05-alertas-slo.md](estudo/dia-05-alertas-slo.md) |
| 6 | Carga e incidentes | [estudo/dia-06-carga-incidentes.md](estudo/dia-06-carga-incidentes.md) |
| 7 | Produção (Grafana Cloud) | [estudo/dia-07-producao-grafana-cloud.md](estudo/dia-07-producao-grafana-cloud.md) |
| 8 | Monitoramento sintético (Blackbox Exporter) | [estudo/dia-08-blackbox-exporter.md](estudo/dia-08-blackbox-exporter.md) |

## Subir e parar

```bash
colima start                                              # liga o Docker
cd ~/Developer/solus-frete-obs
docker compose -f observabilidade/docker-compose.yml up -d --build
# Grafana: http://localhost:3000  (admin / admin)
# API:     http://localhost:3333/health
docker compose -f observabilidade/docker-compose.yml down # para (mantém o banco)
docker compose -f observabilidade/docker-compose.yml down -v # para e apaga o banco
colima stop                                               # libera memória do Mac
```
