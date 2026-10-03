#!/usr/bin/env bash
# Migration file hygiene. Every runner (ci.yml, ci-deep.yml, verify-prodlike.sh) applies
# migrations/*.sql in lexical order with no tracking table, so a reused number does not break a
# run today; it does make ordering and "which migration is 0NN?" ambiguous. This gate:
#   - requires NNN_snake_name.sql names (README.md is the only other file allowed);
#   - forbids two up-migrations sharing a number (one historical pair is allowlisted below);
#   - requires every NNN_x_down.sql to have its NNN_x.sql.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/migrations"

# Historical duplicate, merged before this gate existed (#158 and #159 both took 069). Both files
# are additive and idempotent. Exact file names, so a third 069 still fails.
ALLOWED_DUPLICATES="069_playtime_world_activity_ledger.sql
069_screen_time_override.sql"

errors=0
err() { echo "ci-migration-numbers: $1" >&2; errors=$((errors + 1)); }

up_files=""
for path in "$DIR"/*; do
  name="$(basename "$path")"
  [[ "$name" == "README.md" ]] && continue
  if [[ ! "$name" =~ ^[0-9]{3}_[a-z0-9_]+\.sql$ ]]; then
    err "bad migration file name: $name (expected NNN_snake_name.sql)"
    continue
  fi
  if [[ "$name" == *_down.sql ]]; then
    up="${name%_down.sql}.sql"
    [[ -f "$DIR/$up" ]] || err "$name has no matching up migration $up"
    continue
  fi
  up_files="$up_files$name"$'\n'
done

dup_numbers="$(printf '%s' "$up_files" | sed -E 's/^([0-9]{3})_.*/\1/' | sort | uniq -d)"
for n in $dup_numbers; do
  files="$(printf '%s' "$up_files" | grep "^${n}_" | sort)"
  if [[ "$files" != "$(printf '%s\n' "$ALLOWED_DUPLICATES" | grep "^${n}_" | sort)" ]]; then
    err "migration number $n is used more than once: $(echo "$files" | tr '\n' ' ')"
  fi
done

if [[ "$errors" -gt 0 ]]; then
  echo "ci-migration-numbers: $errors problem(s). Use the next free number (see migrations/README.md)." >&2
  exit 1
fi
next=$(( 10#$(printf '%s' "$up_files" | sed -E 's/^([0-9]{3})_.*/\1/' | sort | tail -1) + 1 ))
printf 'ci-migration-numbers: OK (next free number: %03d)\n' "$next"
