#!/usr/bin/env bash
# Importa (ou atualiza) os dashboards da pasta grafana/ no Grafana local.
# Uso: ./observabilidade/importar-dashboard.sh
cd "$(dirname "$0")"
for f in grafana/dashboard-*.json; do
  case "$f" in *-cloud.json) continue;; esac   # o da nuvem é importado no Grafana Cloud
  node -e 'process.stdout.write(JSON.stringify({dashboard:require("./"+process.argv[1]),overwrite:true}))' "$f" \
    | curl -s -u admin:admin -H 'Content-Type: application/json' -X POST http://localhost:3000/api/dashboards/db -d @- \
    | node -pe 'const r=JSON.parse(require("fs").readFileSync(0)); r.status+" http://localhost:3000"+r.url'
done
