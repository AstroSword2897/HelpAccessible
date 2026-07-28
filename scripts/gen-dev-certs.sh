#!/usr/bin/env bash
# Generate local TLS certs with mkcert for Caddy (optional alternative to Caddy tls internal / local_certs).
# Usage: ./scripts/gen-dev-certs.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/deploy/certs"
mkdir -p "$OUT"

if ! command -v mkcert >/dev/null 2>&1; then
  echo "mkcert is not installed. Install: https://github.com/FiloSottile/mkcert"
  echo "Or rely on Caddy local_certs (docker compose) without this script."
  exit 1
fi

mkcert -install
mkcert -cert-file "$OUT/localhost.pem" -key-file "$OUT/localhost-key.pem" \
  localhost auxel.localhost grafana.localhost 127.0.0.1 ::1

echo "Wrote $OUT/localhost.pem and $OUT/localhost-key.pem"
echo "To use with Caddy, mount deploy/certs and set tls in Caddyfile, e.g.:"
echo "  tls /certs/localhost.pem /certs/localhost-key.pem"
