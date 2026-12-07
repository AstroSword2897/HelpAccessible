#!/usr/bin/env bash
# Deploy/rollback drill (AUDIT-2 gate G6). Deploys release N, upgrades to N+1, rolls back to N, and
# proves each step with the release ID /health reports and a synthetic-user smoke test.
#
#   release N   = PREVIOUS_REF (default: merge-base of HEAD and origin/main; HEAD~1 if that is HEAD)
#   release N+1 = CANDIDATE_REF (default: HEAD)
#   Each release is a real production build of its own commit (git worktree + npm run build, commit
#   stamped into the bundle and served by /health), run as `node dist/index.cjs` under the
#   production boot policies.
#
#   1. deploy N:     schema + migrations of N; start N; /health release = N; synthetic user writes E1
#   2. upgrade N+1:  migrations of N+1; start N+1; release = N+1; E1 still served; user writes E2
#   3. rollback N:   start N again on the N+1 schema (migrations must be expand-only);
#                    release = N; E1 and E2 served; user writes E3
#
# Env: ADMIN_DATABASE_URL (required; may CREATE/DROP databases), REDIS_URL (default
#      redis://127.0.0.1:6379), PREVIOUS_REF, CANDIDATE_REF, DRILL_APP_PORT (default 5098),
#      DRILL_READY_TIMEOUT_SEC (seconds to wait for /ready per start; default 120; running out is a failure).
#      Self-test only: DRILL_SELFTEST_BREAK_ROLLBACK=1, DRILL_SELFTEST_BREAK_PREV_BUILD=1 (see the .test.sh).
# If release N does not build, the drill stops at "build prev" and names release N as the cause: with the default N,
# main itself is broken and must be fixed first (deploy/runbooks/rollback.md).
# Local or CI only: never point it at production.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL is required (e.g. postgres://user:pw@host:5432/postgres)}"
REDIS="${REDIS_URL:-redis://127.0.0.1:6379}"
PORT="${DRILL_APP_PORT:-5098}"
B="http://127.0.0.1:$PORT"
DB="auxel_deploy_drill_$$"
DB_URL="${ADMIN_DATABASE_URL%/*}/$DB"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/auxel-deploy-drill.XXXXXX")"
SECRET="$(openssl rand -hex 16)"
PASSWORD="Synth-$(openssl rand -hex 6)-Aa9!"
PIN="$(( (RANDOM % 9000) + 1000 ))"
# Same value for every release so child pseudonyms stay stable across upgrade and rollback.
HASH_SECRET="$(openssl rand -hex 16)"
APP_PID=""
READY_TIMEOUT_SEC="${DRILL_READY_TIMEOUT_SEC:-120}"
VERIFIED=0
UNVERIFIED=0

log() { echo "deploy-drill: $*"; }
die() { echo "deploy-drill: FAIL $*" >&2; exit 1; }
admin() { psql "$ADMIN_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
stop_app() {
  [[ -n "$APP_PID" ]] || return 0
  kill "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
  APP_PID=""
}
cleanup() {
  stop_app
  admin -c "DROP DATABASE IF EXISTS $DB" >/dev/null 2>&1 || true
  for r in prev cand; do [[ -d "$WORK/$r" ]] && git -C "$ROOT" worktree remove --force "$WORK/$r" >/dev/null 2>&1 || true; done
  git -C "$ROOT" worktree prune >/dev/null 2>&1 || true
  rm -rf -- "$WORK"
}
trap cleanup EXIT

# --- resolve releases ---------------------------------------------------------------------------
CAND_SHA="$(git -C "$ROOT" rev-parse "${CANDIDATE_REF:-HEAD}")"
if [[ -n "${PREVIOUS_REF:-}" ]]; then
  PREV_SHA="$(git -C "$ROOT" rev-parse "$PREVIOUS_REF")"
  PREV_FROM="PREVIOUS_REF=$PREVIOUS_REF"
else
  PREV_FROM="the merge-base with origin/main, so main itself does not build: fix main first, then update this branch with it"
  PREV_SHA="$(git -C "$ROOT" merge-base "$CAND_SHA" origin/main)"
  [[ "$PREV_SHA" == "$CAND_SHA" ]] && PREV_SHA="$(git -C "$ROOT" rev-parse "$CAND_SHA~1")"
fi
log "release N   = $PREV_SHA"
log "release N+1 = $CAND_SHA"

build_release() { # build_release <name> <sha>
  git -C "$ROOT" worktree add --detach "$WORK/$1" "$2" >/dev/null 2>&1 || die "worktree $1"
  if [[ "$1" == "prev" && "${DRILL_SELFTEST_BREAK_PREV_BUILD:-}" == "1" ]]; then
    # Self-test: break release N the way main broke on 2026-12-06 (an import of an export that does not exist).
    log "SELF-TEST: importing a missing export into release N"
    printf '\nimport { DRILL_SELFTEST_MISSING_EXPORT } from "../shared/behavior/feedbackContract";\nexport const drillSelftestMissingExport = DRILL_SELFTEST_MISSING_EXPORT;\n' >> "$WORK/$1/server/index.ts"
  fi
  # Each release installs ITS OWN locked dependencies: a candidate that changes dependencies must not
  # lend them to the older release, or the rollback would run old source on new packages.
  (cd "$WORK/$1" && npm ci --no-audit --no-fund > "$WORK/npm-$1.log" 2>&1) || { tail -20 "$WORK/npm-$1.log" >&2; die "npm ci $1"; }
  (cd "$WORK/$1" && AUXEL_BUILD_SHA="$2" npm run build > "$WORK/build-$1.log" 2>&1) || {
    tail -20 "$WORK/build-$1.log" >&2
    [[ "$1" == "prev" ]] && die "build prev: release N ($2) does not build; the candidate is not at fault. Release N is $PREV_FROM (deploy/runbooks/rollback.md)"
    die "build $1"
  }
}
build_release prev "$PREV_SHA"
build_release cand "$CAND_SHA"
log "built both releases (each with its own npm ci)"

last_up_migration() { # last up-migration file name in a release's tree
  ls "$WORK/$1/migrations" | { grep -E '^[0-9]{3}_[a-z0-9_]+\.sql$' || true; } | { grep -v '_down\.sql$' || true; } | LC_ALL=C sort | tail -1
}
apply_with_psql() { # apply_with_psql <name> [skip-list-file]: psql each up-migration in order (releases without the runner)
  local f
  for f in "$WORK/$1"/migrations/*.sql; do
    case "$f" in *_down.sql) continue ;; esac
    if [[ -n "${2:-}" ]] && grep -qxF "$(basename "$f")" "$2"; then continue; fi
    PGOPTIONS='-c client_min_messages=warning' psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" > /dev/null || die "migration $1 $(basename "$f")"
  done
}
migrate_initial() { # migrate_initial <name>: first-time setup of an empty database — schema push is allowed here only
  (cd "$WORK/$1" && DATABASE_URL="$DB_URL" npx drizzle-kit push --force > "$WORK/push-$1.log" 2>&1) || { tail -20 "$WORK/push-$1.log" >&2; die "schema push $1"; }
  if [[ -f "$WORK/$1/scripts/migrate.sh" ]]; then
    (cd "$WORK/$1" && DATABASE_URL="$DB_URL" bash scripts/migrate.sh > "$WORK/migrate-$1.log" 2>&1) || { tail -20 "$WORK/migrate-$1.log" >&2; die "migration runner $1"; }
    log "$1 initial setup: schema push + ledger runner: $(tail -1 "$WORK/migrate-$1.log")"
  else
    apply_with_psql "$1"
    log "$1 initial setup: schema push + psql migration loop"
  fi
}
migrate_upgrade() { # migrate_upgrade <new> <old>: the DEPLOYMENT path only — never a schema push, so a release that
  # drops schema without a migration cannot get through here and then be "rolled back" successfully.
  if [[ -f "$WORK/$1/scripts/migrate.sh" ]]; then
    local has_ledger
    has_ledger="$(psql "$DB_URL" -X -Atc "SELECT to_regclass('public.schema_migrations') IS NOT NULL")"
    if [[ "$has_ledger" != "t" ]]; then
      # Adopt the old release's database exactly as an operator would: record what it has applied, run nothing.
      local last
      last="$(last_up_migration "$2")"
      (cd "$WORK/$1" && DATABASE_URL="$DB_URL" bash scripts/migrate.sh --baseline-through "$last" > "$WORK/baseline-$1.log" 2>&1) || { tail -20 "$WORK/baseline-$1.log" >&2; die "baseline $1 through $last"; }
      log "$1 upgrade: adopted the old release's database through $last (no replay)"
    fi
    (cd "$WORK/$1" && DATABASE_URL="$DB_URL" bash scripts/migrate.sh > "$WORK/migrate-$1.log" 2>&1) || { tail -20 "$WORK/migrate-$1.log" >&2; die "migration runner $1"; }
    log "$1 upgrade: $(tail -1 "$WORK/migrate-$1.log") (no schema push)"
  else
    ls "$WORK/$2/migrations" > "$WORK/old-migrations.txt"
    apply_with_psql "$1" "$WORK/old-migrations.txt"
    log "$1 upgrade: applied only the migration files the old release lacks (no schema push)"
  fi
}

start_release() { # start_release <name> <expected-sha>
  if curl -s -o /dev/null "$B/health"; then die "port $PORT already in use"; fi
  # Production boot policies require these; the drill never uses object storage or reCAPTCHA, and its local
  # test database and Redis have no TLS, so it opts out explicitly (B4: production never assumes a local database).
  # (synthetic logins bypass captcha), so placeholders satisfy the presence checks.
  (cd "$WORK/$1" && exec env -i PATH="$PATH" HOME="$HOME" USER="${USER:-$(id -un)}" NODE_ENV=production PORT="$PORT" \
    DATABASE_URL="$DB_URL" REDIS_URL="$REDIS" REDIS_PREFIX="auxel-deploy-drill-$$" PUBLIC_APP_URL=https://localhost \
    OBJECT_STORE_BUCKET=auxel-drill-unused RECAPTCHA_SECRET_KEY=drill-unused-recaptcha-key TELEMETRY_HASH_SECRET="$HASH_SECRET" \
    SYNTHETICS_ENABLED=1 SYNTHETICS_SHARED_SECRET="$SECRET" SYNTHETICS_CAREGIVER_PIN="$PIN" \
    DATABASE_TLS_POLICY=allow-plaintext TRANSPORT_TLS_POLICY=allow-plaintext \
    node --import ./dist/instrumentation.cjs dist/index.cjs > "$WORK/app-$1.log" 2>&1) &
  APP_PID=$!
  local ready=0 attempt
  for attempt in $(seq 1 "$READY_TIMEOUT_SEC"); do
    if [[ "$(curl -s -o /dev/null -w '%{http_code}' "$B/ready")" == "200" ]]; then ready=1; break; fi
    kill -0 "$APP_PID" 2>/dev/null || { tail -20 "$WORK/app-$1.log" >&2; die "$1 exited during startup"; }
    sleep 1
  done
  if [[ $ready -ne 1 ]]; then tail -20 "$WORK/app-$1.log" >&2; die "$1 did not become ready (/ready != 200) within ${READY_TIMEOUT_SEC}s"; fi
  local release
  release="$(curl -s "$B/health" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s).release||"")))')"
  if [[ -z "$release" && ! -f "$WORK/$1/server/release.ts" ]]; then
    # Only for a release built before /health carried its commit: report it, never pretend.
    log "$1 serving; it predates release stamping (no server/release.ts), so its identity is NOT verified by /health"
    UNVERIFIED=$((UNVERIFIED + 1))
    return 0
  fi
  [[ "$release" == "$2" ]] || die "$1: /health reports release '$release', expected $2"
  VERIFIED=$((VERIFIED + 1))
  log "$1 serving, /health release = $release"
}

synth() { curl -s -X POST -H "X-Synthetic-Secret: $SECRET" -H 'Content-Type: application/json' "$@"; }
field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=process.argv[1].split(".").reduce((o,k)=>o==null?o:o[k],JSON.parse(s));process.stdout.write(v==null?"":String(v))})' "$1"; }
login() { # leases a power_user (or reuses SYNTH_EMAIL), logs in, sets COOKIE and CHILD_ID
  local lease
  synth -o /dev/null -d "{\"password\":\"$PASSWORD\"}" "$B/internal/synthetics/provision"
  lease="$(synth -d '{"persona":"power_user"}' "$B/internal/synthetics/lease")"
  LEASED="$(printf '%s' "$lease" | field publicId)"
  [[ -n "${SYNTH_EMAIL:-}" ]] || SYNTH_EMAIL="$(printf '%s' "$lease" | field email)"
  synth -D "$WORK/hdr" -o /dev/null -d "{\"email\":\"$SYNTH_EMAIL\",\"password\":\"$PASSWORD\"}" "$B/api/auth/login"
  grep -q '^HTTP/1.1 200' "$WORK/hdr" || die "synthetic login failed"
  # Production session cookies are Secure; curl will not resend them over http, so send explicitly.
  COOKIE="$(grep -i '^set-cookie:' "$WORK/hdr" | head -1 | sed -E 's/^[Ss]et-[Cc]ookie: ([^;]+).*/\1/')"
  CHILD_ID="$(curl -s -H "Cookie: $COOKIE" "$B/api/child-profile" | field id)"
  [[ -n "$CHILD_ID" ]] || die "synthetic user has no child profile"
}
logout_release() { synth -o /dev/null -d "{\"publicId\":\"$LEASED\"}" "$B/internal/synthetics/release"; }
write_event() { # write_event <client-event-id>
  local status
  status="$(curl -s -o "$WORK/body" -w '%{http_code}' -X POST -H "Cookie: $COOKIE" -H 'Content-Type: application/json' \
    -d "{\"childId\":$CHILD_ID,\"events\":[{\"clientEventId\":\"$1\",\"eventType\":\"mode_switch\",\"payload\":{},\"occurredAt\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}]}" \
    "$B/api/tablet/events")"
  [[ "$status" =~ ^20 ]] || die "write $1: HTTP $status $(head -c 200 "$WORK/body")"
}
expect_events() { # expect_events <id>...
  curl -s -H "Cookie: $COOKIE" "$B/api/tablet/events?childId=$CHILD_ID&limit=200" > "$WORK/events"
  for id in "$@"; do grep -q "$id" "$WORK/events" || die "event $id not served"; done
}

E1="deploy-drill-e1-$$"; E2="deploy-drill-e2-$$"; E3="deploy-drill-e3-$$"
admin -c "CREATE DATABASE $DB"

# 1. Deploy release N.
migrate_initial prev
start_release prev "$PREV_SHA"
login; write_event "$E1"; expect_events "$E1"; logout_release
stop_app
log "step 1 ok: N deployed, synthetic $LEASED wrote $E1"

# 2. Upgrade to N+1.
t0=$(date +%s)
migrate_upgrade cand prev
start_release cand "$CAND_SHA"
t1=$(date +%s)
login; expect_events "$E1"; write_event "$E2"; expect_events "$E1" "$E2"; logout_release
stop_app
log "step 2 ok: upgraded to N+1 in $((t1 - t0))s; $E1 survived, $E2 written"

# Self-test: a contract (non-expand-only) migration shipped with N+1. Rollback MUST then fail.
if [[ "${DRILL_SELFTEST_BREAK_ROLLBACK:-}" == "1" ]]; then
  log "SELF-TEST: applying a contract migration before rollback (renaming tablet_events.client_event_id)"
  psql "$DB_URL" -X -q -c "ALTER TABLE public.tablet_events RENAME COLUMN client_event_id TO client_event_uid"
fi

# 3. Roll back to N on the N+1 schema.
t2=$(date +%s)
start_release prev "$PREV_SHA"
t3=$(date +%s)
login; expect_events "$E1" "$E2"; write_event "$E3"; expect_events "$E1" "$E2" "$E3"; logout_release
stop_app
log "step 3 ok: rolled back to N in $((t3 - t2))s; N reads data written by N+1 and keeps writing"
log "PASS: deploy N -> upgrade N+1 -> rollback N (release identity verified by /health at $VERIFIED of 3 starts; $UNVERIFIED start(s) predate stamping)"
