# Runbooks — API Solus Frete

Cada alerta do Grafana aponta para a seção correspondente (anotação `runbook_url`).
Versão web: https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL#runbooks

## Banco de dados indisponível (crítico)
**Sinal:** `min(solus_db_disponivel) < 1` por 30 s (o ping ao MySQL falhou).
**Impacto:** login, cotação e pedidos falham com 500.
1. Confirmar: `curl localhost:3333/health` → `"banco":"indisponivel"`.
2. O MySQL está de pé? `docker compose -f observabilidade/docker-compose.yml ps mysql`
   (Railway: `railway status`, serviço MySQL; pode estar acordando do Sleeping).
3. Ler o erro: Loki → `{service_name="solus-frete-api"} | detected_level="error"`. `ENOTFOUND` = host
   inexistente; `ECONNREFUSED` = MySQL parado; `ER_ACCESS_DENIED` = senha/variáveis.
4. Corrigir: `docker compose ... start mysql` (Railway: Deploy/Restart no MySQL).
5. Verificar: alerta volta a Normal e chega `[RESOLVED]` no webhook.

## Taxa de erro 5xx acima de 5% (crítico)
**Sinal:** mais de 5% das requisições com 5xx nos últimos 2 min, por 1 min.
1. O alerta de banco também disparou? Se sim, siga o runbook do banco (é a causa mais comum).
2. Qual rota? Dashboard → "Respostas por status" e "Requisições/s por rota".
3. Qual erro? Loki → avisos e erros; abrir o `trace_id` → span vermelho com a exceção.
4. Começou após um deploy? Reverter para a versão anterior.

## Pedidos falhando acima de 5% (crítico)
**Sinal:** mais de 5% dos `POST /pedidos` com 5xx nos últimos 2 min, por 1 min. Pode disparar sozinho,
com a taxa geral normal: as outras rotas diluem o problema.
1. Loki → `{service_name="solus-frete-api"} |= "Erro nao tratado"` → ler `exception_stacktrace`.
2. Laboratório: `LAB_ERRO_PCT` está ligado? (`printenv LAB_ERRO_PCT` no contêiner da api).
3. `Duplicate entry ... uk_pedido_codigo` → corrida na geração do código (corrigida no Dia 6).
4. Erro de banco → runbook do banco. Erro novo após deploy → reverter.

## Latência p95 acima de 500 ms (aviso)
**Sinal:** p95 de `/cotacao` e `/pedidos` acima de 500 ms por 1 min.
1. Laboratório: `LAB_LATENCIA_MS` está ligado? `docker compose ... exec api printenv LAB_LATENCIA_MS`.
2. Tempo → `{kind=server && duration > 500ms}`; abrir um trace e achar o span mais largo.
   - Spans `SELECT`/`COMMIT` largos → banco lento (pool cheio? painel "Conexões MySQL em uso").
   - Espaço vazio antes do handler → algo antes da rota (middleware, atraso artificial).
3. Volume subiu muito? Painel de req/s. Considerar mais recursos.

## Sonda externa falhando (Blackbox) {#runbooks-sonda}

**O que significa:** o Blackbox Exporter, que acessa a plataforma de fora como um usuário, não recebeu a resposta esperada da URL indicada nos rótulos `plataforma` e `alvo` por mais de 1 minuto.

**Diagnóstico rápido**
1. Abra o dashboard *Solus Frete · Disponibilidade (Blackbox)* e veja qual alvo está vermelho.
2. Rode a sonda na mão e leia o motivo: `curl 'localhost:9115/probe?module=http_health_solus&target=URL&debug=true'`.
3. `probe_http_status_code` = 0 → não houve resposta (serviço parado, DNS ou timeout). 5xx → erro na aplicação. 503 no `/health` → o banco caiu: siga o runbook **Banco de dados indisponível**.
4. Se for produção, confira se o serviço está como *Sleeping* ou *Crashed* no Railway.

**Diferença para os outros alertas:** as métricas da API (RED) só existem se a API estiver viva para enviá-las. A sonda pega exatamente o caso em que a API morreu por inteiro, ou em que o problema está antes dela (DNS, certificado, rede).
