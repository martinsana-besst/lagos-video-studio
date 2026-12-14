#!/bin/sh
set -e

export API_INTERNAL_URL="http://127.0.0.1:4001"
export API_URL="http://127.0.0.1:4001"

echo "Iniciando Lagos Video Studio API na porta 4001..."
PORT=4001 node apps/api/dist/index.js &
API_PID=$!

i=0
until curl -fsS http://127.0.0.1:4001/api/health >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 40 ]; then
    echo "Timeout aguardando @lagos/api iniciar na porta 4001"
    kill "$API_PID" 2>/dev/null || true
    exit 1
  fi
  sleep 0.5
done

echo "API pronta. Iniciando Next.js (@lagos/web) na porta ${PORT:-8080}..."
exec ./node_modules/.bin/next start apps/web -H 0.0.0.0 -p "${PORT:-8080}"
