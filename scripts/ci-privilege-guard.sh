#!/usr/bin/env bash
# Fail CI if migrations violate SERVICE_CI / GOVERNANCE privilege rules.
# No database required. Patterns documented in docs/SERVICE_CI.md.
#
# Override scan directory: PRIVILEGE_GUARD_MIG_DIR=/path/to/migrations
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIG="${PRIVILEGE_GUARD_MIG_DIR:-$ROOT/migrations}"
RESERVED='auth|aac|voice|assessment|personalization|analytics|crisis|mlplatform'
ADR002_MARKER='docs/adr/002-auth-schema-dual-write.md'
ADR003_MARKER='docs/adr/003-auth-service-verify-reader.md'
ADR007_MARKER='docs/adr/007-inference-service-reader.md'
ADR008_MARKER='docs/adr/008-aac-schema-dual-write.md'
ADR009_MARKER='docs/adr/009-assessment-schema-extraction.md'
FAILED=0

fail() {
  echo "privilege-guard FAIL: $*" >&2
  echo "  → add ${ADR002_MARKER} (auth dual-write), ${ADR003_MARKER} (auxel_auth_svc), ${ADR007_MARKER} (auxel_inf_svc), ${ADR008_MARKER} (aac dual-write / auxel_aac_svc), or ${ADR009_MARKER} (assessment extraction)." >&2
  FAILED=1
}

# A migration is covered by an ADR when the migration cites the ADR, or when the ADR names the migration
# by path (migrations/<file>). The second form is for a released migration: applied migrations are
# immutable, so a citation cannot be added to the file afterwards. Fixed-string matches throughout, so
# dots in paths are not regex wildcards.
adr_covers() {
  local adr="$1" file="$2"
  rg -F -q "$adr" "$file" && return 0
  [ -f "$ROOT/$adr" ] && rg -F -q "migrations/$(basename "$file")" "$ROOT/$adr"
}

has_adr002() { adr_covers "$ADR002_MARKER" "$1"; }
has_adr003() { adr_covers "$ADR003_MARKER" "$1"; }
has_adr007() { adr_covers "$ADR007_MARKER" "$1"; }
has_adr008() { adr_covers "$ADR008_MARKER" "$1"; }
has_adr009() { adr_covers "$ADR009_MARKER" "$1"; }

if ! command -v rg >/dev/null 2>&1; then
  echo "privilege-guard: ripgrep (rg) is required" >&2
  exit 1
fi

if [ ! -d "$MIG" ]; then
  echo "privilege-guard: migrations dir not found: $MIG" >&2
  exit 1
fi

# 1) Ban table moves into reserved schemas unless cited ADR-009 (assessment extraction)
while IFS=: read -r file line _content; do
  [ -z "${file:-}" ] && continue
  if has_adr009 "$file"; then
    echo "privilege-guard: allowing ADR-009 SET SCHEMA in $file:$line"
    continue
  fi
  fail "SET SCHEMA is banned until an extraction RFC ($file:$line)"
done < <(rg -n --ignore-case 'SET[[:space:]]+SCHEMA' "$MIG" --glob '*.sql' || true)

# 2) Every CREATE ROLE must sit near a pg_roles existence check (DO-block idempotency)
while IFS= read -r file; do
  [ -z "$file" ] && continue
  if ! rg -q 'pg_roles' "$file"; then
    fail "$file: CREATE ROLE without pg_roles guard (use DO \$\$ … IF NOT EXISTS (SELECT FROM pg_roles …))"
  fi
done < <(rg -l --ignore-case 'CREATE[[:space:]]+ROLE' "$MIG" --glob '*.sql' || true)

# Helper: allow grant to auxel_<schema>, or ADR-002 exception for auth only.
check_grant_target() {
  local file="$1" line="$2" form="$3" schema="$4" role="$5"
  schema=$(echo "$schema" | tr '[:upper:]' '[:lower:]')
  role=$(echo "$role" | tr '[:upper:]' '[:lower:]')
  local expected="auxel_${schema}"
  if [ "$role" = "$expected" ]; then
    return 0
  fi
  if [ "$schema" = "auth" ] && has_adr002 "$file"; then
    echo "privilege-guard: allowing ADR-002 dual-write $form on auth to '$role' in $file:$line"
    return 0
  fi
  if [ "$schema" = "auth" ] && [ "$role" = "auxel_auth_svc" ] && has_adr003 "$file"; then
    echo "privilege-guard: allowing ADR-003 verify-reader $form on auth to '$role' in $file:$line"
    return 0
  fi
  if [ "$schema" = "mlplatform" ] && [ "$role" = "auxel_inf_svc" ] && has_adr007 "$file"; then
    echo "privilege-guard: allowing ADR-007 inference-reader $form on mlplatform to '$role' in $file:$line"
    return 0
  fi
  if [ "$schema" = "aac" ] && has_adr008 "$file"; then
    echo "privilege-guard: allowing ADR-008 aac dual-write/service $form on aac to '$role' in $file:$line"
    return 0
  fi
  if [ "$schema" = "assessment" ] && has_adr009 "$file"; then
    echo "privilege-guard: allowing ADR-009 assessment extraction $form on assessment to '$role' in $file:$line"
    return 0
  fi
  fail "$file:$line: $form schema=$schema to role='$role' (expected '$expected' only, or cited ADR-002/003/007/008/009)"
}

# 3a) GRANT … ON SCHEMA <reserved>
while IFS=: read -r file line content; do
  [ -z "${file:-}" ] && continue
  schema=$(echo "$content" | rg -o -i "ON[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" -r '$1' || true)
  role=$(echo "$content" | rg -o -i "TO[[:space:]]+([a-zA-Z0-9_%]+)" -r '$1' || true)
  if [ -n "$schema" ] && [ -n "$role" ]; then
    check_grant_target "$file" "$line" "GRANT ON SCHEMA" "$schema" "$role"
  fi
done < <(rg -n --ignore-case "GRANT[[:space:]].*ON[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" "$MIG" --glob '*.sql' || true)

# 3b) GRANT … ON ALL TABLES IN SCHEMA <reserved>
while IFS=: read -r file line content; do
  [ -z "${file:-}" ] && continue
  schema=$(echo "$content" | rg -o -i "ALL[[:space:]]+TABLES[[:space:]]+IN[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" -r '$1' || true)
  role=$(echo "$content" | rg -o -i "TO[[:space:]]+([a-zA-Z0-9_%]+)" -r '$1' || true)
  if [ -n "$schema" ] && [ -n "$role" ]; then
    check_grant_target "$file" "$line" "GRANT ON ALL TABLES IN SCHEMA" "$schema" "$role"
  fi
done < <(rg -n --ignore-case "GRANT[[:space:]].*ALL[[:space:]]+TABLES[[:space:]]+IN[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" "$MIG" --glob '*.sql' || true)

# 3c) GRANT … ON ALL SEQUENCES IN SCHEMA <reserved>
while IFS=: read -r file line content; do
  [ -z "${file:-}" ] && continue
  schema=$(echo "$content" | rg -o -i "ALL[[:space:]]+SEQUENCES[[:space:]]+IN[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" -r '$1' || true)
  role=$(echo "$content" | rg -o -i "TO[[:space:]]+([a-zA-Z0-9_%]+)" -r '$1' || true)
  if [ -n "$schema" ] && [ -n "$role" ]; then
    check_grant_target "$file" "$line" "GRANT ON ALL SEQUENCES IN SCHEMA" "$schema" "$role"
  fi
done < <(rg -n --ignore-case "GRANT[[:space:]].*ALL[[:space:]]+SEQUENCES[[:space:]]+IN[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" "$MIG" --glob '*.sql' || true)

# 3d) GRANT … ON [TABLE|SEQUENCE] <reserved>.<object>  (also bare ON auth.users)
while IFS=: read -r file line content; do
  [ -z "${file:-}" ] && continue
  # Skip lines already covered by ALL TABLES / ALL SEQUENCES / ON SCHEMA
  if echo "$content" | rg -qi "ALL[[:space:]]+(TABLES|SEQUENCES)[[:space:]]+IN[[:space:]]+SCHEMA|ON[[:space:]]+SCHEMA[[:space:]]"; then
    continue
  fi
  schema=$(echo "$content" | rg -o -i "ON[[:space:]]+(TABLE[[:space:]]+|SEQUENCE[[:space:]]+)?($RESERVED)\.[a-zA-Z0-9_]+" -r '$2' || true)
  role=$(echo "$content" | rg -o -i "TO[[:space:]]+([a-zA-Z0-9_%]+)" -r '$1' || true)
  if [ -n "$schema" ] && [ -n "$role" ]; then
    check_grant_target "$file" "$line" "GRANT ON TABLE/SEQUENCE" "$schema" "$role"
  fi
done < <(rg -n --ignore-case "GRANT[[:space:]].*ON[[:space:]]+(TABLE[[:space:]]+|SEQUENCE[[:space:]]+)?($RESERVED)\.[a-zA-Z0-9_]+" "$MIG" --glob '*.sql' || true)

if [ "$FAILED" -ne 0 ]; then
  echo "See docs/SERVICE_CI.md and docs/GOVERNANCE.md §G2/G4" >&2
  exit 1
fi

echo "privilege-guard OK"
