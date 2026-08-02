#!/usr/bin/env bash
# Fail CI if migrations violate SERVICE_CI / GOVERNANCE privilege rules.
# No database required. Patterns documented in docs/SERVICE_CI.md.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIG="$ROOT/migrations"
RESERVED='auth|aac|voice|assessment|personalization|analytics|crisis|mlplatform'
ADR002_MARKER='docs/adr/002-auth-schema-dual-write.md'
FAILED=0

fail() {
  echo "privilege-guard FAIL: $*" >&2
  FAILED=1
}

if ! command -v rg >/dev/null 2>&1; then
  echo "privilege-guard: ripgrep (rg) is required" >&2
  exit 1
fi

# 1) Ban table moves into reserved schemas
if rg -n --ignore-case 'SET[[:space:]]+SCHEMA' "$MIG" --glob '*.sql'; then
  fail "SET SCHEMA is banned until an extraction RFC (migrations/**/*.sql)"
fi

# 2) Every CREATE ROLE must sit near a pg_roles existence check (DO-block idempotency)
while IFS= read -r file; do
  [ -z "$file" ] && continue
  if ! rg -q 'pg_roles' "$file"; then
    fail "$file: CREATE ROLE without pg_roles guard (use DO \$\$ … IF NOT EXISTS (SELECT FROM pg_roles …))"
  fi
done < <(rg -l --ignore-case 'CREATE[[:space:]]+ROLE' "$MIG" --glob '*.sql' || true)

# 3) GRANT … ON SCHEMA <reserved> must only target auxel_<schema> (same name)
# Exception: ADR 002 dual-write may grant on schema auth to the app owner role.
while IFS=: read -r file line content; do
  [ -z "${file:-}" ] && continue
  schema=$(echo "$content" | rg -o -i "ON[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" -r '$1' | tr '[:upper:]' '[:lower:]' || true)
  role=$(echo "$content" | rg -o -i "TO[[:space:]]+([a-zA-Z0-9_%]+)" -r '$1' | tr '[:upper:]' '[:lower:]' || true)
  if [ -n "$schema" ] && [ -n "$role" ]; then
    expected="auxel_${schema}"
    if [ "$role" = "$expected" ]; then
      continue
    fi
    if [ "$schema" = "auth" ] && rg -q "$ADR002_MARKER" "$file"; then
      echo "privilege-guard: allowing ADR-002 dual-write GRANT ON SCHEMA auth to '$role' in $file:$line"
      continue
    fi
    fail "$file:$line: GRANT ON SCHEMA $schema to '$role' (expected '$expected' only)"
  fi
done < <(rg -n --ignore-case "GRANT[[:space:]].*ON[[:space:]]+SCHEMA[[:space:]]+($RESERVED)" "$MIG" --glob '*.sql' || true)

if [ "$FAILED" -ne 0 ]; then
  echo "See docs/SERVICE_CI.md and docs/GOVERNANCE.md §G2/G4" >&2
  exit 1
fi

echo "privilege-guard OK"
