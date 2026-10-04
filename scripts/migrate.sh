#!/usr/bin/env bash
# Migration runner with a ledger (public.schema_migrations): answers "exactly which schema version is
# deployed?" and applies only what is pending.
#
#   scripts/migrate.sh                       apply pending up-migrations in lexical order, record each one
#   scripts/migrate.sh --status              read-only: deployed version, applied count, pending files
#   scripts/migrate.sh --baseline-through X  record every file up to and including X as applied WITHOUT
#                                            running it — only for adopting a database that was migrated by
#                                            hand. X is a 3-digit number (070) when exactly one file has it,
#                                            otherwise the full filename (069_screen_time_override.sql):
#                                            two files may share a number, so a number alone could skip one
#                                            that never ran. Files after X are then applied normally.
#
# Files run through `psql -v ON_ERROR_STOP=1 -f`, exactly like the CI loop, because some migrations
# cannot run inside a transaction (049: CREATE INDEX CONCURRENTLY). A file is recorded only after it
# succeeds. An applied file whose checksum changed, or whose file is gone, is refused.
#
# Runners are serialized with a Postgres advisory lock held for the whole run and taken BEFORE the ledger
# is read, so two deployments cannot both decide a migration is pending and execute it twice.
#
# Env: DATABASE_URL (required); MIGRATIONS_DIR (default: migrations/).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="${MIGRATIONS_DIR:-$ROOT/migrations}"
LOCK_KEY="hashtext('auxel_schema_migrations')"
mode="${1:-apply}"
baseline_n=""
USAGE="usage: $0 [--status | --baseline-through NNN]"
case "$mode" in
  apply | --status) ;;
  --baseline-through)
    baseline_n="${2:-}"
    [[ "$baseline_n" =~ ^[0-9]{3}$ || "$baseline_n" =~ ^[0-9]{3}_[a-z0-9_]+\.sql$ ]] || {
      echo "migrate: --baseline-through needs a 3-digit number (070) or a full filename (069_screen_time_override.sql)" >&2
      exit 2
    }
    ;;
  *) echo "$USAGE" >&2; exit 2 ;;
esac
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "migrate: DATABASE_URL is required" >&2
  exit 2
fi
if [[ ! -d "$DIR" ]]; then
  echo "migrate: migrations directory not found: $DIR" >&2
  exit 2
fi

sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
# NOTICE-level chatter (IF NOT EXISTS skips) hidden; warnings and errors still print.
q() { PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning" psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

record() { # record <filename> <sha256>
  printf "INSERT INTO public.schema_migrations (filename, sha256) VALUES (:'fn', :'sum') ON CONFLICT (filename) DO NOTHING;\n" |
    q -v fn="$1" -v sum="$2" >/dev/null
}

# Enumerate before touching the database: a failing `ls` must stop the run, not yield an empty list.
listing="$(LC_ALL=C ls "$DIR")" || { echo "migrate: cannot list $DIR" >&2; exit 2; }
files=()
while IFS= read -r f; do [[ -n "$f" ]] && files+=("$f"); done < <(printf '%s\n' "$listing" | { grep -E '^[0-9]{3}_[a-z0-9_]+\.sql$' || true; } | { grep -v '_down\.sql$' || true; })
if [[ ${#files[@]} -eq 0 ]]; then
  echo "migrate: no migrations found in $DIR" >&2
  exit 2
fi

work="$(mktemp -d)"
LOCK_PID=""
cleanup() {
  exec 3>&- 2>/dev/null || true # EOF ends the lock session; Postgres then releases the advisory lock
  [[ -n "$LOCK_PID" ]] && wait "$LOCK_PID" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

# Hold the advisory lock in a background psql session fed through a pipe. Mutating modes only.
if [[ "$mode" != "--status" ]]; then
  mkfifo "$work/lock.in"
  psql "$DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1 < "$work/lock.in" > "$work/lock.out" 2> "$work/lock.err" &
  LOCK_PID=$!
  exec 3> "$work/lock.in"
  printf 'SELECT pg_advisory_lock(%s);\n\\echo LOCKED\n' "$LOCK_KEY" >&3
  waited=0
  until grep -q LOCKED "$work/lock.out" 2>/dev/null; do
    if ! kill -0 "$LOCK_PID" 2>/dev/null; then
      echo "migrate: could not take the migration lock: $(head -c 300 "$work/lock.err")" >&2
      exit 1
    fi
    sleep 0.2
    waited=$((waited + 1))
    if [[ $waited -eq 150 ]]; then echo "migrate: waiting for another migration run to finish..." >&2; fi
  done
fi
assert_lock_held() {
  if [[ -n "$LOCK_PID" ]] && ! kill -0 "$LOCK_PID" 2>/dev/null; then
    echo "migrate: lost the migration lock (database connection ended); stopping." >&2
    exit 1
  fi
}

ledger_exists="$(q -Atc "SELECT to_regclass('public.schema_migrations') IS NOT NULL")"
if [[ "$mode" != "--status" && "$ledger_exists" != "t" ]]; then
  q -c "CREATE TABLE IF NOT EXISTS public.schema_migrations (
          filename   text PRIMARY KEY,
          sha256     text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )" >/dev/null
  ledger_exists="t"
fi

# Applied ledger as "filename|sha256" lines (a file, not an associative array: macOS ships bash 3.2).
applied_file="$work/applied"
: > "$applied_file"
if [[ "$ledger_exists" == "t" ]]; then
  q -At -F '|' -c "SELECT filename, sha256 FROM public.schema_migrations" > "$applied_file"
fi
applied_sum() { awk -F'|' -v n="$1" '$1 == n { print $2 }' "$applied_file"; }
applied_count="$(grep -c . "$applied_file" || true)"

# Refuse edited or vanished history before touching anything.
changed=()
for name in "${files[@]}"; do
  recorded="$(applied_sum "$name")"
  if [[ -n "$recorded" && "$recorded" != "$(sha "$DIR/$name")" ]]; then
    changed+=("$name")
  fi
done
if [[ ${#changed[@]} -gt 0 ]]; then
  echo "migrate: checksum changed for applied migration(s): ${changed[*]}" >&2
  echo "  Applied migrations are immutable; add a new numbered migration instead." >&2
  exit 1
fi
missing=()
while IFS='|' read -r name _; do
  [[ -z "$name" ]] && continue
  found=0
  for f in "${files[@]}"; do [[ "$f" == "$name" ]] && found=1 && break; done
  [[ $found -eq 0 ]] && missing+=("$name")
done < "$applied_file"
if [[ ${#missing[@]} -gt 0 ]]; then
  echo "migrate: applied migration(s) whose file no longer exists in $DIR: ${missing[*]}" >&2
  echo "  Restore or rename the file back; the ledger and the files must agree." >&2
  exit 1
fi

pending=()
for name in "${files[@]}"; do [[ -z "$(applied_sum "$name")" ]] && pending+=("$name"); done
last_applied() { if [[ "$ledger_exists" == "t" ]]; then q -Atc "SELECT filename FROM public.schema_migrations ORDER BY filename DESC LIMIT 1"; fi; }

case "$mode" in
  --status)
    echo "version: $(last_applied || true)"
    echo "applied: $applied_count"
    if [[ ${#pending[@]} -gt 0 ]]; then echo "pending: ${pending[*]}"; else echo "pending: none"; fi
    ;;
  --baseline-through)
    # Resolve the argument to ONE exact file; refuse anything ambiguous before recording anything.
    matches=()
    for f in "${files[@]}"; do
      if [[ "$f" == "$baseline_n" || ( ${#baseline_n} -eq 3 && "${f:0:3}" == "$baseline_n" ) ]]; then matches+=("$f"); fi
    done
    if [[ ${#matches[@]} -eq 0 ]]; then echo "migrate: no migration matching $baseline_n in $DIR" >&2; exit 2; fi
    if [[ ${#matches[@]} -gt 1 ]]; then
      echo "migrate: $baseline_n is ambiguous: ${matches[*]}" >&2
      echo "  Pass the full filename of the LAST file the database has really applied." >&2
      exit 2
    fi
    through="${matches[0]}"
    echo "migrate: recording files up to and including $through as applied WITHOUT running them." >&2
    n=0
    for name in ${pending[@]+"${pending[@]}"}; do
      [[ "$name" > "$through" ]] && continue
      record "$name" "$(sha "$DIR/$name")"
      n=$((n + 1))
    done
    echo "migrate: baselined $n (version: $(last_applied))"
    ;;
  apply)
    n=0
    for name in ${pending[@]+"${pending[@]}"}; do
      assert_lock_held
      echo "migrate: applying $name"
      if ! q -f "$DIR/$name" >/dev/null; then
        echo "migrate: FAILED $name (not recorded; later files not applied)" >&2
        exit 1
      fi
      record "$name" "$(sha "$DIR/$name")"
      n=$((n + 1))
    done
    echo "migrate: applied $n (version: $(last_applied))"
    ;;
esac
