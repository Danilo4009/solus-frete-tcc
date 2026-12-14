#!/usr/bin/env bash
# Cria (ou atualiza) pasta, ponto de contato, politica e regras de alerta no Grafana local.
# Uso: ./observabilidade/aplicar-alertas.sh
set -e
cd "$(dirname "$0")"
G=http://localhost:3000; A=(-s -u admin:admin -H 'Content-Type: application/json' -H 'X-Disable-Provenance: true')
j() { node -e "const c=require('./grafana/alertas.js'); process.stdout.write(JSON.stringify($1))"; }

curl "${A[@]}" -X POST $G/api/folders -d "$(j c.pasta)" >/dev/null || true
# cria o ponto de contato; se ja existir (resposta sem uid), atualiza
curl "${A[@]}" -X POST $G/api/v1/provisioning/contact-points -d "$(j c.contato)" | grep -q '"uid"' \
  || curl "${A[@]}" -X PUT $G/api/v1/provisioning/contact-points/lab-webhook -d "$(j c.contato)" >/dev/null
curl "${A[@]}" -X PUT $G/api/v1/provisioning/policies -d "$(j c.politica)" >/dev/null
curl "${A[@]}" -X PUT "$G/api/v1/provisioning/folder/solus-frete/rule-groups/api-solus-frete" -d "$(j c.grupo)" \
  | node -pe 'const r=JSON.parse(require("fs").readFileSync(0)); r.rules? r.rules.length+" regras aplicadas: "+r.rules.map(x=>x.title).join(" | ") : JSON.stringify(r)'
