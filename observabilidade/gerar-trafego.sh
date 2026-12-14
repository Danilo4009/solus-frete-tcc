#!/usr/bin/env bash
# Gera trafego simples na API para popular as metricas do dashboard.
# (O teste de carga de verdade e no Dia 6, com k6.)
# Uso: ./observabilidade/gerar-trafego.sh [repeticoes]
API=${API:-http://localhost:3333}
N=${1:-30}
json() { node -pe "const d=JSON.parse(require('fs').readFileSync(0)); $1"; }

TOKEN=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d '{"telefone":"11940135904","senha":"solus123"}' | json 'd.token')
AUTH="Authorization: Bearer $TOKEN"
CT='Content-Type: application/json'
PARADAS='[{"latitude":-23.5505,"longitude":-46.6333,"tipo":"coleta","logradouro":"Av. Paulista","numero":"1000","cidade":"Sao Paulo","uf":"SP"},
          {"latitude":-23.5617,"longitude":-46.6560,"tipo":"entrega","logradouro":"Rua Augusta","numero":"500","cidade":"Sao Paulo","uf":"SP"}]'
CARGA_OK='{"tipoCarga":"caixas_pacotes","pesoKg":20,"comprimentoCm":50,"larguraCm":40,"alturaCm":30,"volumes":2}'
CARGA_PESADA='{"tipoCarga":"caixas_pacotes","pesoKg":9000,"comprimentoCm":50,"larguraCm":40,"alturaCm":30,"volumes":2}'

for i in $(seq 1 "$N"); do
  CAT=$(( (i % 3) + 2 ))   # Carro, Utilitario e Van (a Moto nao leva a carga de teste)
  # 1. cotacao: guarda a primeira oferta para fazer o pedido
  OFERTA=$(curl -s -X POST "$API/cotacao" -H "$CT" -H "$AUTH" \
    -d "{\"categoriaId\":$CAT,\"paradas\":$PARADAS}" \
    | json 'const o=(d.ofertas||[])[0]; o ? o.parceiroTipo+" "+o.parceiroId : ""')
  echo "cotacao"
  # 2. a cada 3 voltas cria um pedido; a cada 5, tenta um pedido com carga pesada demais (422)
  if [ -n "$OFERTA" ]; then
    read -r TIPO ID <<< "$OFERTA"
    CARGA=$CARGA_OK; [ $((i % 5)) -eq 0 ] && CARGA=$CARGA_PESADA
    if [ $((i % 3)) -eq 0 ] || [ $((i % 5)) -eq 0 ]; then
      curl -s -o /dev/null -w "%{http_code} pedido\n" -X POST "$API/pedidos" -H "$CT" -H "$AUTH" -d "{
        \"categoriaId\":$CAT,\"parceiroTipo\":\"$TIPO\",\"parceiroId\":$ID,\"paradas\":$PARADAS,
        \"carga\":$CARGA,\"formaPagamento\":\"pix\",\"aceiteItensProibidos\":true}"
    fi
  fi
  # 3. leituras comuns do app e uma rota inexistente (404)
  curl -s -o /dev/null -w "%{http_code} catalogo\n" "$API/catalogo/veiculos"
  curl -s -o /dev/null -w "%{http_code} pedidos\n" "$API/pedidos" -H "$AUTH"
  curl -s -o /dev/null -w "%{http_code} 404\n" "$API/rota-que-nao-existe"
  sleep 0.3
done | sort | uniq -c
