#!/usr/bin/env bash
# B4 driver-level drill: start throwaway TLS-only PostgreSQL servers and run
# test/system/database-tls.system.test.ts against them through the app's real pool (server/db.ts).
#
# Certificates (generated per run, deleted afterwards):
#   - a trusted CA, and an unrelated CA (an untrusted chain);
#   - server "match": a certificate from the trusted CA for DNS "localhost";
#   - server "mismatch": a certificate from the trusted CA for DNS "elsewhere.auxel-drill.test" only, so
#     connecting to it as "localhost" is a hostname mismatch with an otherwise valid chain.
# Servers accept only TLS connections (hostssl), from loopback, as a passwordless test role.
#
# Needs: initdb, pg_ctl, psql and openssl on PATH (or under /usr/lib/postgresql/*/bin). Touches nothing but
# temporary directories and two free loopback ports. Usage: bash scripts/drill-db-tls.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v initdb >/dev/null 2>&1; then
  for d in /usr/lib/postgresql/*/bin; do [[ -x "$d/initdb" ]] && PATH="$d:$PATH"; done
fi
for bin in initdb pg_ctl psql openssl python3; do
  command -v "$bin" >/dev/null 2>&1 || { echo "drill-db-tls: $bin not found" >&2; exit 2; }
done

WORK="$(mktemp -d "${TMPDIR:-/tmp}/auxel-db-tls.XXXXXX")"
# Unix socket paths are limited to ~104 characters, so sockets get their own short directory.
SOCK="$(mktemp -d /tmp/pgtls.XXXXXX)"
cleanup() {
  for name in match mismatch; do pg_ctl -D "$WORK/$name" -m immediate stop >/dev/null 2>&1 || true; done
  rm -rf "$WORK" "$SOCK"
}
trap cleanup EXIT

free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()'; }

cd "$WORK"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=auxel-drill-ca" -keyout ca.key -out ca.crt >/dev/null 2>&1
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=auxel-drill-other-ca" -keyout other.key -out other.crt >/dev/null 2>&1

server_cert() { # server_cert <name> <dns-name>
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$2" -keyout "$1.key" -out "$1.csr" >/dev/null 2>&1
  printf "subjectAltName=DNS:%s\n" "$2" > "$1.ext"
  openssl x509 -req -in "$1.csr" -CA ca.crt -CAkey ca.key -CAcreateserial -days 1 -extfile "$1.ext" -out "$1.crt" >/dev/null 2>&1
  chmod 600 "$1.key"
}

start_server() { # start_server <name> <port>  (certificate <name>.crt)
  initdb -D "$WORK/$1" -U postgres --auth=trust >/dev/null
  cat >> "$WORK/$1/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = $2
unix_socket_directories = '$SOCK'
ssl = on
ssl_cert_file = '$WORK/$1.crt'
ssl_key_file = '$WORK/$1.key'
EOF
  printf "local all all trust\nhostssl all all 127.0.0.1/32 trust\n" > "$WORK/$1/pg_hba.conf"
  pg_ctl -D "$WORK/$1" -l "$WORK/$1.log" -w start >/dev/null || { tail -20 "$WORK/$1.log" >&2; exit 1; }
  psql -h "$SOCK" -p "$2" -U postgres -qc "CREATE ROLE auxel_tls LOGIN" postgres
}

server_cert match localhost
server_cert mismatch elsewhere.auxel-drill.test
PORT="$(free_port)"
start_server match "$PORT"
MISMATCH_PORT="$(free_port)"
start_server mismatch "$MISMATCH_PORT"

cd "$ROOT"
DB_TLS_DRILL_PORT="$PORT" DB_TLS_DRILL_MISMATCH_PORT="$MISMATCH_PORT" \
  DB_TLS_DRILL_CA="$WORK/ca.crt" DB_TLS_DRILL_OTHER_CA="$WORK/other.crt" \
  npx vitest run --config vitest.system.config.ts test/system/database-tls.system.test.ts
