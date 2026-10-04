#!/usr/bin/env bash
# Migration runner with a ledger (public.schema_migrations): answers "exactly which schema version is
# deployed?" and applies only what is pending.
#
#   scripts/migrate.sh             apply pending up-migrations in lexical order, record each one
#   scripts/migrate.sh --status    read-only: deployed version, applied count, pending files
#   scripts/migrate.sh --baseline  record every current file as applied WITHOUT running it — only for
#                                  adopting a database that was migrated by hand (the old psql loop)
#
# Files run through `psql -v ON_ERROR_STOP=1 -f`, exactly like the CI loop, because some migrations
# cannot run inside a transaction (049: CREATE INDEX CONCURRENTLY). A file is recorded only after it
# succeeds. An applied file whose checksum changed is refused: write a new migration instead.
#
# Env: DATABASE_URL (required); MIGRATIONS_DIR (default: migrations/).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="${MIGRATIONS_DIR:-$ROOT/migrations}"
mode="${1:-apply}"
case "$mode" in apply | --status | --baseline) ;; *) echo "usage: $0 [--status|--baseline]" >&2; exit 2 ;; esac
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "migrate: DATABASE_URL is required" >&2
  exit 2
fi

sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
# NOTICE-level chatter (IF NOT EXISTS skips) hidden; warnings and errors still print.
q() { PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning" psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

record() { # record <filename> <sha256>
  printf "INSERT INTO public.schema_migrations (filename, sha256) VALUES (:'fn', :'sum') ON CONFLICT (filename) DO NOTHING;\n" |
    q -v fn="$1" -v sum="$2" >/dev/null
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
applied_file="$(mktemp)"
trap 'rm -f "$applied_file"' EXIT
if [[ "$ledger_exists" == "t" ]]; then
  q -At -F '|' -c "SELECT filename, sha256 FROM public.schema_migrations" > "$applied_file"
fi
applied_sum() { awk -F'|' -v n="$1" '$1 == n { print $2 }' "$applied_file"; }
applied_count="$(grep -c . "$applied_file" || true)"

files=()
while IFS= read -r f; do files+=("$f"); done < <(LC_ALL=C ls "$DIR" | grep -E '^[0-9]{3}_[a-z0-9_]+\.sql$' | grep -v '_down\.sql$')

# Refuse edited history before touching anything.
changed=()
for name in ${files[@]+"${files[@]}"}; do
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

pending=()
for name in ${files[@]+"${files[@]}"}; do [[ -z "$(applied_sum "$name")" ]] && pending+=("$name"); done
last_applied() { [[ "$ledger_exists" == "t" ]] && q -Atc "SELECT filename FROM public.schema_migrations ORDER BY filename DESC LIMIT 1" || true; }

case "$mode" in
  --status)
    echo "version: $(last_applied || true)"
    echo "applied: $applied_count"
    if [[ ${#pending[@]} -gt 0 ]]; then echo "pending: ${pending[*]}"; else echo "pending: none"; fi
    ;;
  --baseline)
    echo "migrate: --baseline records files WITHOUT running them; run the full psql loop first (see migrations/README.md)." >&2
    for name in ${pending[@]+"${pending[@]}"}; do record "$name" "$(sha "$DIR/$name")"; done
    echo "migrate: baselined ${#pending[@]} (version: $(last_applied))"
    ;;
  apply)
    n=0
    for name in ${pending[@]+"${pending[@]}"}; do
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
