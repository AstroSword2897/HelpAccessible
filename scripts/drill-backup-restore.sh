#!/usr/bin/env bash
# Backup/restore drill (AUDIT-2 gate G4): proves a logical backup can bring the system back.
#
# Uses the synthetic-user pool (server/routes/registerSyntheticRoutes.ts, docs/MAPS_SYNTHETIC_TESTING.md)
# rather than ad-hoc accounts, so it exercises the same provision / lease / login path synthetic
# monitoring relies on:
#
#   fresh, fully migrated database -> provision the synthetic pool -> lease a power_user (child +
#   session logs) -> log in -> ingest a tablet event for that child -> release the lease
#   -> fingerprint critical tables + dump the schema -> pg_dump -Fc backup
#   -> DROP the source database (total loss) -> restore into a new database
#   -> schema identical -> critical-table fingerprints identical
#   -> start the app on the restore -> the same synthetic user logs in and sees the child and the
#      event; the pool still leases
#
# Env:
#   ADMIN_DATABASE_URL        database the drill may CREATE/DROP databases from (required)
#   REDIS_URL                 Redis for the app (auth rate limits need it; default redis://127.0.0.1:6379)
#   DRILL_APP_PORT            port for the app under test (default 5099; must be free)
#   DRILL_KEEP=1              keep the restored database afterwards (default: drop it)
#   DRILL_SELFTEST_CORRUPT=1       delete the seeded tablet event after restore; the drill MUST fail
#   DRILL_SELFTEST_CORRUPT=shadow  delete only its aac.tablet_events shadow row; the drill MUST fail
# Synthetic secret, password and caregiver PIN are generated per run and never leave this process.
# Needs psql, pg_dump, pg_restore, curl, openssl, node. Local or CI only: never point it at production.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL is required (e.g. postgres://user:pw@host:5432/postgres)}"
BASE="${ADMIN_DATABASE_URL%/*}"
SRC="auxel_drill_src_$$"
RST="auxel_drill_restore_$$"
WORK="" # created after the trap below, so an early exit leaves no temp directory
APP_PID=""
APP_PORT="${DRILL_APP_PORT:-5099}"

# Per-run synthetic credentials (meet the password policy: 3+ character classes, 12+ chars).
SYNTH_SECRET="$(openssl rand -hex 16)"
SYNTH_PASSWORD="Synth-$(openssl rand -hex 6)-Aa9!"
SYNTH_PIN="$(( (RANDOM % 9000) + 1000 ))"

log() { echo "drill: $*"; }
die() { echo "drill: FAIL $*" >&2; exit 1; }
admin() { psql "$ADMIN_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

# Dump and restore with the client tools of the server's major version. A newer pg_dump writes settings an older
# server rejects (pg_dump 17 emits "SET transaction_timeout = 0;", which PostgreSQL 15 refuses), so a mismatch would
# fail the restore for a reason that has nothing to do with the backup. PG_BINDIR overrides the search.
SERVER_MAJOR="$(psql "$ADMIN_DATABASE_URL" -X -Atc "SELECT current_setting('server_version_num')::int / 10000")"
for dir in "${PG_BINDIR:-}" "/usr/lib/postgresql/$SERVER_MAJOR/bin" "/Applications/Postgres.app/Contents/Versions/$SERVER_MAJOR/bin" \
  "/opt/homebrew/opt/postgresql@$SERVER_MAJOR/bin" "/usr/local/opt/postgresql@$SERVER_MAJOR/bin"; do
  if [[ -n "$dir" && -x "$dir/pg_dump" && -x "$dir/pg_restore" ]]; then PATH="$dir:$PATH"; break; fi
done
pg_major() { "$1" --version | sed -E 's/^[^0-9]*([0-9]+).*/\1/'; }
for tool in pg_dump pg_restore; do
  [[ "$(pg_major "$tool")" == "$SERVER_MAJOR" ]] ||
    die "$tool $(pg_major "$tool") does not match the server's major version $SERVER_MAJOR: install postgresql-client-$SERVER_MAJOR or set PG_BINDIR"
done
stop_app() {
  [[ -n "$APP_PID" ]] || return 0
  kill "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
  APP_PID=""
  sleep 1
}
cleanup() {
  stop_app
  admin -c "DROP DATABASE IF EXISTS $SRC" >/dev/null 2>&1 || true
  [[ "${DRILL_KEEP:-}" == "1" ]] || admin -c "DROP DATABASE IF EXISTS $RST" >/dev/null 2>&1 || true
  rm -rf -- "$WORK"
}
trap cleanup EXIT
WORK="$(mktemp -d "${TMPDIR:-/tmp}/auxel-drill.XXXXXX")"

start_app() { # start_app <database-url> <log-file>
  if curl -s -o /dev/null "http://127.0.0.1:$APP_PORT/health"; then die "port $APP_PORT already in use (set DRILL_APP_PORT)"; fi
  # exec: the tracked PID is the server itself, so cleanup really stops it and releases the database.
  (cd "$ROOT" && exec env NODE_ENV=development PORT="$APP_PORT" DATABASE_URL="$1" \
    REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}" REDIS_PREFIX="auxel-drill-$$" \
    AAC_SCHEMA_DUAL_WRITE=true SYNTHETICS_ENABLED=1 SYNTHETICS_SHARED_SECRET="$SYNTH_SECRET" SYNTHETICS_CAREGIVER_PIN="$SYNTH_PIN" \
    node --import tsx server/index.ts > "$2" 2>&1) &
  APP_PID=$!
  for _ in $(seq 1 120); do
    if [[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$APP_PORT/ready")" == "200" ]]; then return 0; fi
    kill -0 "$APP_PID" 2>/dev/null || { tail -20 "$2" >&2; die "app exited during startup"; }
    sleep 1
  done
  tail -20 "$2" >&2
  die "app not ready after 120s"
}
api() { # api <method> <path> [json-body] -> body in $WORK/body; prints the HTTP status
  local args=(-s -o "$WORK/body" -w '%{http_code}' -b "$WORK/cookies" -c "$WORK/cookies"
    -X "$1" -H 'Content-Type: application/json' -H "X-Synthetic-Secret: $SYNTH_SECRET")
  [[ $# -ge 3 ]] && args+=(-d "$3")
  curl "${args[@]}" "http://127.0.0.1:$APP_PORT$2"
}
json() { node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],b);process.stdout.write(v==null?"":String(v))' "$WORK/body" "$1"; }
expect_status() { # expect_status <want> <what> <method> <path> [body]
  local want="$1" what="$2" got
  shift 2
  got="$(api "$@")"
  [[ "$got" == "$want" ]] || die "$what: HTTP $got (want $want): $(head -c 300 "$WORK/body")"
}

# Critical tables: identity, children, the child's communication and session record, behavior,
# crisis, assessment, the AAC dual-write shadow of tablet events, and the synthetic pool itself.
CRITICAL="public.users public.child_profiles public.tablet_events public.session_logs public.parental_controls public.behavior_events public.crisis_events public.synthetic_accounts aac.tablet_events auth.users assessment.item_bank"
fingerprint() { # fingerprint <database-url>: "table|count|md5" per existing critical table
  local url="$1" t
  for t in $CRITICAL; do
    if [[ "$(psql "$url" -X -Atc "SELECT to_regclass('$t') IS NOT NULL")" == "t" ]]; then
      psql "$url" -X -Atc "SELECT '$t', count(*), coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM $t x"
    fi
  done
}
schema() { pg_dump --schema-only --no-comments "$1" | grep -vE '^\\(un)?restrict|^--'; }

# 1. Provision the source exactly like CI: drizzle push, then every up-migration in order.
log "provision $SRC"
admin -c "CREATE DATABASE $SRC"
SRC_URL="$BASE/$SRC"
(cd "$ROOT" && DATABASE_URL="$SRC_URL" npx drizzle-kit push --force > "$WORK/push.log" 2>&1) || { tail -20 "$WORK/push.log" >&2; die "drizzle push"; }
for f in "$ROOT"/migrations/*.sql; do
  case "$f" in *_down.sql) continue ;; esac
  PGOPTIONS='-c client_min_messages=warning' psql "$SRC_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" > /dev/null || die "migration $(basename "$f")"
done

# 2. Seed through the synthetic pool and the real API.
start_app "$SRC_URL" "$WORK/app-src.log"
expect_status 200 "provision synthetic pool" POST /internal/synthetics/provision "{\"password\":\"$SYNTH_PASSWORD\"}"
expect_status 200 "lease power_user" POST /internal/synthetics/lease '{"persona":"power_user"}'
SYNTH_EMAIL="$(json email)"
SYNTH_ID="$(json publicId)"
[[ -n "$SYNTH_EMAIL" && -n "$SYNTH_ID" ]] || die "lease returned no account"
expect_status 200 "synthetic login" POST /api/auth/login "{\"email\":\"$SYNTH_EMAIL\",\"password\":\"$SYNTH_PASSWORD\"}"
expect_status 200 "child profile (seed)" GET /api/child-profile
CHILD_ID="$(json id)"
CHILD_NAME="$(json name)"
[[ -n "$CHILD_ID" ]] || die "power_user has no child profile"
EVENT_ID="drill-event-$$"
status="$(api POST /api/tablet/events "{\"childId\":$CHILD_ID,\"events\":[{\"clientEventId\":\"$EVENT_ID\",\"eventType\":\"mode_switch\",\"payload\":{},\"occurredAt\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}]}")"
[[ "$status" =~ ^20 ]] || die "tablet event ingest: HTTP $status: $(head -c 300 "$WORK/body")"
expect_status 200 "release lease" POST /internal/synthetics/release "{\"publicId\":\"$SYNTH_ID\"}"
stop_app
# The AAC dual-write shadow swallows its own failures, so prove it actually wrote; otherwise the
# aac.tablet_events comparison below would silently check an empty table.
[[ "$(psql "$SRC_URL" -X -Atc "SELECT count(*) FROM aac.tablet_events WHERE client_event_id = '$EVENT_ID'")" == "1" ]] || die "AAC shadow row for $EVENT_ID was not written (dual-write off?)"
log "seeded via synthetic $SYNTH_ID (power_user): child $CHILD_ID, tablet event $EVENT_ID; lease released"

# 3. Fingerprint, back up, then lose the source entirely.
fingerprint "$SRC_URL" > "$WORK/fp-before"
schema "$SRC_URL" > "$WORK/schema-before"
t0=$(date +%s)
pg_dump -Fc -f "$WORK/backup.dump" "$SRC_URL"
t1=$(date +%s)
log "backup $(du -h "$WORK/backup.dump" | cut -f1) in $((t1 - t0))s; dropping source database"
admin -c "DROP DATABASE $SRC"
psql "$SRC_URL" -X -Atc "select 1" > /dev/null 2>&1 && die "source still reachable after drop"

# 4. Restore into a new database.
admin -c "CREATE DATABASE $RST"
RST_URL="$BASE/$RST"
t2=$(date +%s)
pg_restore --exit-on-error -d "$RST_URL" "$WORK/backup.dump"
t3=$(date +%s)
log "restore in $((t3 - t2))s"
if [[ "${DRILL_SELFTEST_CORRUPT:-}" == "1" ]]; then
  log "SELF-TEST: corrupting the restore (deleting the seeded tablet event)"
  psql "$RST_URL" -X -q -c "DELETE FROM public.tablet_events WHERE client_event_id = '$EVENT_ID'"
elif [[ "${DRILL_SELFTEST_CORRUPT:-}" == "shadow" ]]; then
  log "SELF-TEST: corrupting the restore (deleting only the aac.tablet_events shadow row)"
  psql "$RST_URL" -X -q -c "DELETE FROM aac.tablet_events WHERE client_event_id = '$EVENT_ID'"
fi

# 5. Schema and data must match what was backed up.
schema "$RST_URL" > "$WORK/schema-after"
diff -u "$WORK/schema-before" "$WORK/schema-after" > "$WORK/schema.diff" || { head -20 "$WORK/schema.diff" >&2; die "restored schema differs"; }
fingerprint "$RST_URL" > "$WORK/fp-after"
diff -u "$WORK/fp-before" "$WORK/fp-after" > "$WORK/fp.diff" || { cat "$WORK/fp.diff" >&2; die "critical data differs after restore"; }
log "schema identical; $(wc -l < "$WORK/fp-before" | tr -d ' ') critical tables identical (count + content hash)"

# 6. The application runs on the restored data, for the same synthetic user.
start_app "$RST_URL" "$WORK/app-rst.log"
rm -f "$WORK/cookies"
expect_status 200 "synthetic login on restore" POST /api/auth/login "{\"email\":\"$SYNTH_EMAIL\",\"password\":\"$SYNTH_PASSWORD\"}"
expect_status 200 "child profile on restore" GET "/api/child-profile?childId=$CHILD_ID"
[[ "$(json name)" == "$CHILD_NAME" ]] || die "child profile on restore: name '$(json name)' != '$CHILD_NAME'"
expect_status 200 "tablet events on restore" GET "/api/tablet/events?childId=$CHILD_ID"
grep -q "$EVENT_ID" "$WORK/body" || die "tablet event $EVENT_ID missing on restore"
expect_status 200 "pool leases on restore" POST /internal/synthetics/lease '{"persona":"power_user"}'
expect_status 200 "release on restore" POST /internal/synthetics/release "{\"publicId\":\"$(json publicId)\"}"
stop_app
log "PASS: synthetic $SYNTH_ID logged in, child and tablet event served, pool leases on the restore (backup $((t1 - t0))s, restore $((t3 - t2))s)"
