# Dia 5 — Alertas e SLO

Material completo (versão web): https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL#dia-5

## Conceitos
- **SLI** (indicador): o que se mede. Ex.: fração de requisições sem 5xx.
- **SLO** (objetivo): a meta para o SLI. Aqui: 99% sem erro; 95% de cotações/pedidos em até 500 ms.
- **Orçamento de erro**: o que o SLO permite falhar (1% das requisições). Gastar é normal; estourar não.
- **Velocidade de queima**: ritmo de gasto. 1x = acaba exatamente no fim do período.
- **Alerta bom** = sintoma que afeta o usuário + ação clara (runbook). Evite alertar causas sem impacto.
- **Estados no Grafana**: Normal → Pending (condição verdadeira, esperando o `for`) → Firing → Normal.

## O que mudou
| Arquivo | Mudança |
|---|---|
| `api/src/metricas.js` | Gauge `solus_db_disponivel` (ping a cada 5 s; só com telemetria ligada). |
| `api/src/server.js` | `LAB_LATENCIA_MS`: atraso artificial em /cotacao e /pedidos, só no laboratório. |
| `observabilidade/docker-compose.yml` | Serviço `alertas` (webhook que imprime as notificações) e variável `LAB_LATENCIA_MS`. |
| `observabilidade/grafana/alertas.js` | Pasta, ponto de contato, política e 3 regras, como código. |
| `observabilidade/aplicar-alertas.sh` | Aplica tudo pela API de provisionamento do Grafana. |
| `observabilidade/runbooks.md` | O que fazer em cada alerta. |

## Regras
| Alerta | Condição | Espera | Severidade |
|---|---|---|---|
| Banco de dados indisponível | `min(solus_db_disponivel) < 1` | 30 s | crítico |
| Taxa de erro 5xx > 5% | 5xx / total (2 min) > 0,05 | 1 min | crítico |
| Latência p95 > 500 ms | p95 de /cotacao e /pedidos (2 min) > 0,5 s | 1 min | aviso |

## Testes (medidos)
- **MySQL parado** (11:11:51): banco Pending em ~33 s, Firing em ~63 s; 5xx Firing em ~109 s.
  Notificações `[FIRING:1]` chegaram ao webhook. Religado: banco voltou a Normal em ~31 s, 5xx em ~61 s, `[RESOLVED]` enviado.
- **Atraso de 800 ms** (`LAB_LATENCIA_MS=800`): cotação passou a levar 0,9 s; alerta Pending em ~62 s, Firing em ~123 s.
- **Efeito no SLO** (janela de 1 h após os testes): disponibilidade 27%, orçamento −7151%, queima 72x,
  57% rápidas. Três minutos de banco fora com tráfego constante estouram o orçamento de uma hora.

## Por que a demora?
Tempo até disparar ≈ janela da consulta (2 min "enchendo") + `for` (1 min) + intervalo de avaliação (30 s).
Janelas curtas detectam rápido, mas geram alarmes falsos. É uma troca.

## Dashboard
Nova linha no topo, **SLO e alertas**: disponibilidade, orçamento restante, % rápidas, velocidade de queima e lista de alertas.

## Comandos
```bash
./observabilidade/aplicar-alertas.sh                                   # aplica/atualiza os alertas
docker compose -f observabilidade/docker-compose.yml logs -f alertas   # vê as notificações
LAB_LATENCIA_MS=800 docker compose -f observabilidade/docker-compose.yml up -d api   # liga atraso
docker compose -f observabilidade/docker-compose.yml up -d api                       # desliga
```

## Exercícios
1. Crie um alerta de negócio: "nenhum pedido criado em 10 min com cotações acontecendo".
2. Troque o `for` do alerta de banco para 0 s. O que muda? Qual o risco?
3. Calcule quantos minutos de indisponibilidade total cabem num SLO de 99% em 30 dias.
4. Crie um alerta de queima rápida (burn rate > 14x em 1 h) e um de queima lenta (> 1x em 6 h). Por que dois?
