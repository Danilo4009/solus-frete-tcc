#!/usr/bin/env bash
# Gera trafego variado na API de PRODUCAO para alimentar logs, metricas e traces no Grafana Cloud.
# Nao grava nada no banco: cotacoes, consultas, logins (certos e errados), pedidos recusados
# pela validacao de carga (antes de qualquer INSERT) e rotas inexistentes.
# Uso: ./observabilidade/gerar-trafego-producao.sh [minutos]   (padrao: 5)
API=${API:-https://api-production-8f0ad.up.railway.app}
FIM=$(( $(date +%s) + ${1:-5} * 60 ))
CT='Content-Type: application/json'
PARADAS='[{"latitude":-23.5505,"longitude":-46.6333,"tipo":"coleta"},{"latitude":-23.5617,"longitude":-46.6560,"tipo":"entrega"}]'
token() { curl -s -m 30 -X POST "$API/auth/login" -H "$CT" -d '{"telefone":"11940135904","senha":"solus123"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).token || ""'; }

# acorda a API e o MySQL (modo Sleeping do Railway)
until curl -s -m 30 "$API/health" | grep -q '"ok"'; do sleep 5; done
TOKEN=$(token); AUTH="Authorization: Bearer $TOKEN"; i=0
while [ "$(date +%s)" -lt "$FIM" ]; do
  i=$((i+1)); CAT=$(( RANDOM % 3 + 2 ))
  r() { curl -s -o /dev/null -m 30 -w "%{http_code} $1\n" "${@:2}"; }
  r catalogo "$API/catalogo/veiculos"
  r cotacao -X POST "$API/cotacao" -H "$CT" -H "$AUTH" -d "{\"categoriaId\":$CAT,\"paradas\":$PARADAS}"
  r meus-pedidos "$API/pedidos" -H "$AUTH"
  [ $((i % 3)) -eq 0 ] && r cidades "$API/catalogo/cidades"
  # pedido com 9 toneladas num carro: a API recusa (422) antes de gravar
  [ $((i % 4)) -eq 0 ] && r pedido-recusado -X POST "$API/pedidos" -H "$CT" -H "$AUTH" -d "{\"categoriaId\":2,\"parceiroTipo\":\"motorista\",\"parceiroId\":1,\"paradas\":$PARADAS,\"carga\":{\"tipoCarga\":\"caixas_pacotes\",\"pesoKg\":9000,\"comprimentoCm\":50,\"larguraCm\":40,\"alturaCm\":30,\"volumes\":2},\"formaPagamento\":\"pix\",\"aceiteItensProibidos\":true}"
  # carga invalida (sem peso): 400
  [ $((i % 6)) -eq 0 ] && r pedido-invalido -X POST "$API/pedidos" -H "$CT" -H "$AUTH" -d "{\"categoriaId\":2,\"parceiroTipo\":\"motorista\",\"parceiroId\":1,\"paradas\":$PARADAS,\"carga\":{\"tipoCarga\":\"caixas_pacotes\",\"volumes\":1},\"formaPagamento\":\"pix\",\"aceiteItensProibidos\":true}"
  [ $((i % 5)) -eq 0 ] && r login-errado -X POST "$API/auth/login" -H "$CT" -d '{"telefone":"11940135904","senha":"errada"}'
  [ $((i % 7)) -eq 0 ] && r login-ok -X POST "$API/auth/login" -H "$CT" -d '{"telefone":"11940135904","senha":"solus123"}'
  [ $((i % 8)) -eq 0 ] && r sem-token "$API/pedidos"
  [ $((i % 9)) -eq 0 ] && r rota-inexistente "$API/rota-que-nao-existe"
  sleep $(( RANDOM % 3 + 1 ))
done | sort | uniq -c
