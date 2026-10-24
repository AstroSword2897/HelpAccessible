#!/usr/bin/env bash
# Runtime probe of the Test Inbox route boundary in the REAL application bootstrap (AUDIT-2
# AUX-AUD-02). Unit tests mount registerMailRoutes in a harness; this boots the actual server.
#
#   production: the built artifact (node --import ./dist/instrumentation.cjs dist/index.cjs) under the
#     production boot policies. A signed-in synthetic user (control: /api/auth/me = 200) must get the
#     catch-all "API route not found" 404 on every test-inbox path — the routes are not registered.
#   development (control): the dev entry point (node --import tsx server/index.ts). The routes must exist:
#     anonymous 401, signed-in 200, unknown id -> the handler's own "Message not found" 404.
# Without the control, a probe that always saw 404 would prove nothing.
#
# Env: DATABASE_URL (migrated database), REDIS_URL (default redis://127.0.0.1:6379),
#      PROBE_PORT (default 5171). Needs `npm run build` output in dist/. Local or CI only.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
: "${DATABASE_URL:?DATABASE_URL is required (a migrated database)}"
REDIS="${REDIS_URL:-redis://127.0.0.1:6379}"
PORT="${PROBE_PORT:-5171}"
B="http://127.0.0.1:$PORT"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/auxel-inbox-probe.XXXXXX")"
SECRET="$(openssl rand -hex 16)"
PASSWORD="Synth-$(openssl rand -hex 6)-Aa9!"
PIN="$(( (RANDOM % 9000) + 1000 ))"
APP_PID=""
fail=0

[[ -f "$ROOT/dist/index.cjs" && -f "$ROOT/dist/public/index.html" ]] || { echo "probe: FAIL no build in dist/ (run npm run build)" >&2; exit 1; }

stop_app() {
  [[ -n "$APP_PID" ]] || return 0
  kill "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
  APP_PID=""
}
trap 'stop_app; rm -rf -- "$WORK"' EXIT
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }

start() { # start <production|development>
  if curl -s -o /dev/null "$B/health"; then echo "probe: FAIL port $PORT already in use" >&2; exit 1; fi
  local common=(PATH="$PATH" HOME="$HOME" USER="${USER:-$(id -un)}" PORT="$PORT" DATABASE_URL="$DATABASE_URL"
    REDIS_URL="$REDIS" REDIS_PREFIX="auxel-inbox-probe-$$"
    SYNTHETICS_ENABLED=1 SYNTHETICS_SHARED_SECRET="$SECRET" SYNTHETICS_CAREGIVER_PIN="$PIN")
  if [[ "$1" == "production" ]]; then
    # Production boot policies require these; the probe never uses object storage or reCAPTCHA, and its local
    # test database and Redis have no TLS, so it opts out explicitly (B4: production never assumes a local database).
    # (synthetic logins bypass captcha), so placeholders satisfy the presence checks. The child-id
    # hash secret is required in production once #175 lands; a per-run value is harmless before that.
    (cd "$ROOT" && exec env -i "${common[@]}" NODE_ENV=production PUBLIC_APP_URL=https://localhost \
      OBJECT_STORE_BUCKET=auxel-probe-unused RECAPTCHA_SECRET_KEY=probe-unused-recaptcha-key \
      TELEMETRY_HASH_SECRET="$(openssl rand -hex 16)" \
      DATABASE_TLS_POLICY=allow-plaintext TRANSPORT_TLS_POLICY=allow-plaintext \
      node --import ./dist/instrumentation.cjs dist/index.cjs > "$WORK/$1.log" 2>&1) &
  else
    (cd "$ROOT" && exec env -i "${common[@]}" NODE_ENV=development \
      node --import tsx server/index.ts > "$WORK/$1.log" 2>&1) &
  fi
  APP_PID=$!
  for _ in $(seq 1 120); do
    [[ "$(curl -s -o /dev/null -w '%{http_code}' "$B/ready")" == "200" ]] && return 0
    kill -0 "$APP_PID" 2>/dev/null || { tail -20 "$WORK/$1.log" >&2; echo "probe: FAIL $1 app exited" >&2; exit 1; }
    sleep 1
  done
  echo "probe: FAIL $1 app not ready" >&2
  exit 1
}

synth() { curl -s -X POST -H "X-Synthetic-Secret: $SECRET" -H 'Content-Type: application/json' "$@"; }
field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s)[process.argv[1]];process.stdout.write(v==null?"":String(v))})' "$1"; }
login() { # login -> sets COOKIE (sent explicitly: production cookies are Secure and curl will not resend them over http)
  local lease
  synth -o /dev/null -d "{\"password\":\"$PASSWORD\"}" "$B/internal/synthetics/provision"
  lease="$(synth -d '{"persona":"returning"}' "$B/internal/synthetics/lease")"
  LEASED="$(printf '%s' "$lease" | field publicId)"
  synth -D "$WORK/hdr" -o /dev/null -d "{\"email\":\"$(printf '%s' "$lease" | field email)\",\"password\":\"$PASSWORD\"}" "$B/api/auth/login"
  COOKIE="$(grep -i '^set-cookie:' "$WORK/hdr" | head -1 | sed -E 's/^[Ss]et-[Cc]ookie: ([^;]+).*/\1/')"
}
release() { synth -o /dev/null -d "{\"publicId\":\"$LEASED\"}" "$B/internal/synthetics/release"; }
get() { curl -s -o "$WORK/body" -w '%{http_code}' ${COOKIE:+-H "Cookie: $COOKIE"} "$B$1"; }

# --- production: routes must not exist -------------------------------------------------------
start production
login
[[ "$(get /api/auth/me)" == "200" ]] && ok "production: synthetic $LEASED is signed in" || bad "production: session not established (cannot judge 404s)"
for p in /api/email/test-inbox /api/email/test-inbox/1 "/api/email/test-inbox/1?raw=1"; do
  s="$(get "$p")"
  if [[ "$s" == "404" ]] && grep -q "API route not found" "$WORK/body"; then
    ok "production: GET $p -> 404 catch-all (route not registered)"
  else
    bad "production: GET $p -> $s $(head -c 160 "$WORK/body")"
  fi
done
release
stop_app

# --- development control: routes must exist --------------------------------------------------
start development
COOKIE=""
[[ "$(get /api/email/test-inbox)" == "401" ]] && ok "development: anonymous -> 401 (route registered)" || bad "development: anonymous -> $(cat "$WORK/body" | head -c 120)"
login
s="$(get /api/email/test-inbox)"; [[ "$s" == "200" ]] && ok "development: signed in -> 200" || bad "development: signed in -> $s"
s="$(get /api/email/test-inbox/999999)"
if [[ "$s" == "404" ]] && grep -q "Message not found" "$WORK/body"; then ok "development: unknown id -> handler 404"; else bad "development: unknown id -> $s $(head -c 120 "$WORK/body")"; fi
release
stop_app

exit "$fail"
