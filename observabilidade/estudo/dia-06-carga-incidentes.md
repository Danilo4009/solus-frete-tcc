# Dia 6 — Carga e incidentes

Material completo (versão web): https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL#dia-6

## Objetivo
Simular clientes com k6, provocar falhas e treinar o diagnóstico usando só o Grafana.
Cada incidente vira um relatório: linha do tempo, impacto, causa, evidência e ação.

## O que mudou
| Arquivo | Mudança |
|---|---|
| `observabilidade/k6/fluxo-pedido.js` | Teste de carga: catálogo → cotação → 30% viram pedido. Rampa até `PICO` VUs; SLOs como thresholds. |
| `api/src/server.js` | `LAB_ERRO_PCT`: % de `POST /pedidos` que falham com 500 (só no laboratório). |
| `api/src/routes/pedidos.js` | **Correção**: código do pedido gerado a partir do id do INSERT (corrida achada no incidente 1). |
| `observabilidade/grafana/alertas.js` | Novo alerta **Pedidos falhando** (achado no incidente 2). |
| `observabilidade/runbooks.md` | Runbook do novo alerta. |

## Conceitos
- **VU** (usuário virtual): um "cliente" do k6 repetindo o fluxo, com pausas de pessoa real.
- **Threshold**: critério de aprovação do teste (p95 < 500 ms, falhas < 1%). Os SLOs do Dia 5 viram teste.
- **Postmortem sem culpa**: relatório focado em sistema e sinais, não em pessoas.
- **Tempo de detecção (TTD)** e **tempo de recuperação (TTR)**.

## Incidente 1 — Saturação revela corrida no código do pedido
- **Carga:** rampa até 300 VUs (~160 req/s no pico), 2 CPUs.
- **Impacto:** 310 de 2052 pedidos falharam (16%). Cotação e catálogo: 0 erros. p95 do pedido 170 ms.
- **Detecção:** threshold do k6 (`http_req_failed` 1,96%). Nenhum alerta (taxa geral baixa).
- **Diagnóstico:** Loki → 310 respostas 500 em `POST /pedidos` → `exception_stacktrace`:
  `Duplicate entry 'SF-002105' for key 'pedido.uk_pedido_codigo'`.
- **Causa:** o código era `MAX(id)+1` lido antes do INSERT. Dois pedidos simultâneos liam o mesmo
  número. Bug invisível com um usuário por vez. Bônus: rollbacks consumiam ids e o código deixava de bater com o id.
- **Correção:** INSERT com código provisório único e `UPDATE` para `SF-` + id logo depois.
- **Verificação:** mesmo teste: 0% de falhas, 2067 pedidos, p95 do pedido 25 ms. Todos os pedidos novos com código = id.
- **A API aguentou** ~160 req/s com p95 da cotação ≤ 30 ms e CPU da API ~50%; o pool chegou a 10/10 em um instante.
- **Também corrigido na `main` (commit fdfc953) e publicado no Railway em 14/12/2026.**

## Incidente 2 — Falha intermitente diluída
- **Injeção:** `LAB_ERRO_PCT=20` com 40 VUs.
- **Impacto:** 78 de 386 pedidos falharam (20%).
- **Detecção:** **nenhum alerta.** Erro geral 2,5% (< 5%); por rota, `/pedidos` = 20%.
- **Ação:** novo alerta "Pedidos falhando" (5xx de POST /pedidos > 5%). Reteste: Pending em 15 s, Firing em ~76 s, notificação recebida; o alerta geral seguiu inativo.
- **Lição:** alerte por jornada crítica, não só no agregado.

## Incidente 3 — Banco cai no meio do movimento
- **Injeção:** 40 VUs; MySQL parado de +65 s a +111 s (46 s).
- **Impacto:** 774 requisições com erro (26% do teste); 30% de catálogo e cotação falharam.
  Só 6 pedidos falharam: quem não conseguiu cotar nem chegou a pedir (o impacto real some da métrica de pedidos).
- **Linha do tempo:** +65 s parado · +95 s banco Pending · +110 s 5xx e pedidos Pending · +111 s religado ·
  +115 s `/health` ok · +161 s **5xx Firing (50 s depois de recuperado)**.
- **Lições:**
  1. O alerta de banco (30 s de espera + avaliação a cada 30 s) não pegou uma queda de 46 s.
  2. O alerta de 5xx chegou depois da recuperação: a janela de 2 min "lembra" dos erros. Quem atende encontra tudo normal.
  3. Ajustes possíveis: espera menor no banco, janela menor (com mais ruído) ou alerta por orçamento de erro.

## Exercícios
1. Rode `k6 run -e PICO=600 ...`. Onde está o limite agora? Qual recurso satura primeiro?
2. Ligue `LAB_LATENCIA_MS=300` e rode 100 VUs. O que acontece com o pool de conexões? Por quê?
3. Escreva o relatório do incidente 3 como se fosse para a equipe, em 10 linhas.
4. Proponha um alerta que teria pego a queda de 46 s sem disparar a cada oscilação.
