#!/bin/sh
# Script de inicialização unificada para Google Cloud Run (API Fastify + Frontend Next.js).
set -e

# Define as URLs internas de comunicação do Next.js para a API local na porta 4001
export API_INTERNAL_URL="http://127.0.0.1:4001"
export API_URL="http://127.0.0.1:4001"

# Boot da API (@lagos/api) em segundo plano na porta 4001 (executa seed condicional no startup conforme configuração)
echo "Iniciando Lagos Video Studio API na porta 4001..."
PORT=4001 node apps/api/dist/index.js &
API_PID=$!

# Aguarda o healthcheck da API responder com sucesso antes de subir o frontend (máx. 40 tentativas / 20s)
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

# Boot do frontend Next.js (@lagos/web) escutando na porta pública configurada (padrão 8080)
echo "API pronta. Iniciando Next.js (@lagos/web) na porta ${PORT:-8080}..."
exec ./node_modules/.bin/next start apps/web -H 0.0.0.0 -p "${PORT:-8080}"
