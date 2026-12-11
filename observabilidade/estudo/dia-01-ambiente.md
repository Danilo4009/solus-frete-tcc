# Dia 1 — Preparação do ambiente

## Objetivo
Ter, com um único comando, a API do Solus Frete, o MySQL e uma stack completa do
Grafana rodando localmente.

## Conceitos

**Observabilidade** é a capacidade de entender o estado interno de um sistema a partir
dos dados que ele emite. Os três pilares:

| Pilar | Pergunta que responde | Ferramenta no lab |
|-------|-----------------------|-------------------|
| Métricas | *Quanto?* Números agregados no tempo (req/s, % erro, latência) | Prometheus |
| Logs | *O quê?* Eventos individuais com detalhe | Loki |
| Traces | *Onde?* Caminho de uma requisição entre componentes | Tempo |

**Monitoramento** é olhar sinais conhecidos (está no ar? erro alto?). **Observabilidade**
é conseguir investigar problemas que você não previu.

**Stack LGTM** — Loki (logs), Grafana (visualização), Tempo (traces), Mimir/Prometheus
(métricas). A imagem `grafana/otel-lgtm` junta tudo num contêiner, ótima para estudo
(não é para produção).

**OpenTelemetry (OTel)** — padrão aberto para gerar e enviar telemetria. O código fala
OTel; o destino (Grafana local, Grafana Cloud, Datadog...) é só configuração. O
protocolo de envio se chama **OTLP** (portas 4317 gRPC e 4318 HTTP).

## Arquitetura

```
 ┌────────┐  SQL   ┌────────┐
 │  API   │──────▶│ MySQL  │
 │ :3333  │        └────────┘
 └───┬────┘
     │ OTLP (http :4318)
     ▼
 ┌──────────────────────────────────────────┐
 │ grafana/otel-lgtm                         │
 │  OTel Collector → Prometheus / Loki / Tempo│
 │  Grafana :3000                            │
 └──────────────────────────────────────────┘
```

## O que foi feito

1. Ferramentas instaladas pelo Homebrew:
   ```bash
   brew install colima docker docker-compose k6
   colima start --cpu 2 --memory 4 --disk 30
   ```
   - **Colima**: máquina virtual leve que roda o Docker no macOS (substitui o Docker Desktop).
   - **k6**: ferramenta de teste de carga da Grafana (usada no Dia 6).
2. Branch `lab/observabilidade` criada num *git worktree* separado
   (`~/Developer/solus-frete-obs`), para não misturar com o trabalho da `main`:
   ```bash
   git worktree add -b lab/observabilidade ~/Developer/solus-frete-obs main
   ```
3. `api/Dockerfile` — empacota a API em Node 22.
4. `observabilidade/docker-compose.yml` — três serviços:
   - `mysql`: carrega `db/01_schema.sql` e `db/02_seed.sql` na primeira subida
     (pasta `docker-entrypoint-initdb.d`). Tem *healthcheck* para a API só subir com o banco pronto.
   - `api`: recebe as variáveis `OTEL_*` que dizem para onde mandar a telemetria.
   - `lgtm`: Grafana na porta 3000 e receptor OTLP nas portas 4317/4318.

## Verificação
```bash
curl localhost:3333/health      # {"status":"ok","banco":"conectado"}
curl localhost:3000/api/health  # {"database":"ok", ...}
docker stats --no-stream        # ~1,2 GB de RAM no total
```

## Exercícios
1. Abra o Grafana → **Connections → Data sources** e veja as fontes já configuradas
   (Prometheus, Loki, Tempo). O que cada uma guarda?
2. Rode `docker compose ... logs -f api` e faça uma requisição. Onde esse log aparece hoje? (Spoiler: só no terminal — o Dia 3 resolve.)
3. Pare o MySQL (`docker compose ... stop mysql`) e chame `/health`. Que resposta vem? Esse é o sinal que vamos alertar no Dia 5.
