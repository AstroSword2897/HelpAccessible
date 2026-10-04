#!/usr/bin/env bash
# Backup/restore drill (AUDIT-2 gate G4): proves a logical backup can bring the system back.
#
#   seed a fresh, fully migrated database through the real app API (user, child, tablet event)
#   -> fingerprint critical tables + dump the schema -> pg_dump -Fc backup
#   -> DROP the source database (total loss) -> restore into a new database
#   -> schema identical -> critical-table fingerprints identical
#   -> start the app on the restored database -> smoke: login, child profile, tablet event
#
# Env:
#   ADMIN_DATABASE_URL   database the drill may CREATE/DROP databases from (required)
#   REDIS_URL            Redis for the app (auth rate limits need it; default redis://127.0.0.1:6379)
#   DRILL_KEEP=1         keep the restored database afterwards (default: drop it)
#   DRILL_SELFTEST_CORRUPT=1  delete the seeded tablet event after restore; the drill MUST fail
# Needs psql, pg_dump, pg_restore, curl, node/npx. Local or CI only: never point it at production.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL is required (e.g. postgres://user:pw@host:5432/postgres)}"
BASE="${ADMIN_DATABASE_URL%/*}"
SRC="auxel_drill_src_$$"
RST="auxel_drill_restore_$$"
WORK="$(mktemp -d)"
APP_PID=""
APP_PORT="${DRILL_APP_PORT:-5099}"

log() { echo "drill: $*"; }
die() { echo "drill: FAIL $*" >&2; exit 1; }
admin() { psql "$ADMIN_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
cleanup() {
  [[ -n "$APP_PID" ]] && kill "$APP_PID" 2>/dev/null || true
  admin -c "DROP DATABASE IF EXISTS $SRC" >/dev/null 2>&1 || true
  [[ "${DRILL_KEEP:-}" == "1" ]] || admin -c "DROP DATABASE IF EXISTS $RST" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

start_app() { # start_app <database-url> <log-file>
  if curl -s -o /dev/null "http://127.0.0.1:$APP_PORT/health"; then die "port $APP_PORT already in use (set DRILL_APP_PORT)"; fi
  # exec: the tracked PID is the server itself, so cleanup really stops it and releases the database.
  (cd "$ROOT" && exec env NODE_ENV=development PORT="$APP_PORT" DATABASE_URL="$1" \
    REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}" REDIS_PREFIX="auxel-drill-$$" \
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
stop_app() {
  [[ -n "$APP_PID" ]] || return 0
  kill "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
  APP_PID=""
  sleep 1
}
api() { # api <method> <path> [json-body] -> body to $WORK/body, prints status
  local args=(-s -o "$WORK/body" -w '%{http_code}' -b "$WORK/cookies" -c "$WORK/cookies" -X "$1" -H 'Content-Type: application/json')
  [[ $# -ge 3 ]] && args+=(-d "$3")
  curl "${args[@]}" "http://127.0.0.1:$APP_PORT$2"
}
json() { node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],b);process.stdout.write(v==null?"":String(v))' "$WORK/body" "$1"; }

# Critical tables: identity, children, the child's communication record, behavior, crisis, assessment.
CRITICAL="public.users public.child_profiles public.tablet_events public.behavior_events public.crisis_events auth.users assessment.item_bank"
fingerprint() { # fingerprint <database-url>: "table count md5" per existing critical table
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

# 2. Seed through the real API.
start_app "$SRC_URL" "$WORK/app-src.log"
EMAIL="drill-$$-$(date +%s)@example.test"
PASSWORD="Drill-Restore-2026!"
[[ "$(api POST /api/auth/signup "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"name\":\"Drill Caregiver\"}")" =~ ^20 ]] || die "signup: $(cat "$WORK/body")"
[[ "$(api POST /api/children '{"name":"Drill Child"}')" =~ ^20 ]] || die "create child: $(cat "$WORK/body")"
CHILD_ID="$(json id)"
[[ -n "$CHILD_ID" ]] || die "no child id: $(cat "$WORK/body")"
EVENT_ID="drill-event-$$"
status="$(api POST /api/tablet/events "{\"childId\":$CHILD_ID,\"events\":[{\"clientEventId\":\"$EVENT_ID\",\"eventType\":\"mode_switch\",\"payload\":{},\"occurredAt\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}]}")"
[[ "$status" =~ ^20 ]] || die "tablet event ingest ($status): $(cat "$WORK/body")"
stop_app
log "seeded user, child $CHILD_ID, tablet event $EVENT_ID"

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
fi

# 5. Schema and data must match what was backed up.
schema "$RST_URL" > "$WORK/schema-after"
diff -u "$WORK/schema-before" "$WORK/schema-after" > "$WORK/schema.diff" || { head -20 "$WORK/schema.diff" >&2; die "restored schema differs"; }
fingerprint "$RST_URL" > "$WORK/fp-after"
diff -u "$WORK/fp-before" "$WORK/fp-after" > "$WORK/fp.diff" || { cat "$WORK/fp.diff" >&2; die "critical data differs after restore"; }
log "schema identical; $(wc -l < "$WORK/fp-before" | tr -d ' ') critical tables identical (count + content hash)"

# 6. The application runs on the restored data.
start_app "$RST_URL" "$WORK/app-rst.log"
rm -f "$WORK/cookies"
[[ "$(api POST /api/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")" == "200" ]] || die "login on restore: $(cat "$WORK/body")"
[[ "$(api GET "/api/child-profile?childId=$CHILD_ID")" == "200" && "$(json name)" == "Drill Child" ]] || die "child profile on restore: $(cat "$WORK/body")"
[[ "$(api GET "/api/tablet/events?childId=$CHILD_ID")" == "200" ]] && grep -q "$EVENT_ID" "$WORK/body" || die "tablet event missing on restore: $(head -c 300 "$WORK/body")"
stop_app
log "PASS: login, child profile and tablet event served from the restored database (backup $((t1 - t0))s, restore $((t3 - t2))s)"
