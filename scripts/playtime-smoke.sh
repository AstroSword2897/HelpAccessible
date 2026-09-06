#!/usr/bin/env bash
# Playtime end-to-end smoke against a running environment (staging or prod canary).
#
#   PLAYTIME_BASE_URL=https://staging.example.com \
#   PLAYTIME_COOKIE='connect.sid=...' \
#   PLAYTIME_CHILD_ID=123 \
#   bash scripts/playtime-smoke.sh
#
# Verifies the caregiver contract real users depend on:
#   GET  theme-resolution      -> 200 + themeId in {train_station,dino_dig}
#   PUT  theme-preference      -> override applied, version bumped
#   GET  theme-resolution      -> reflects the override (source=override)
#   PUT  theme-preference      -> restore prior override, stale version -> 409
#   POST rum                   -> 200
#   POST theme-preference/kid  -> 404 (must stay dark while legal is unsigned)
set -uo pipefail

BASE_URL="${PLAYTIME_BASE_URL:-}"
COOKIE="${PLAYTIME_COOKIE:-}"
CHILD_ID="${PLAYTIME_CHILD_ID:-}"

if [[ -z "$BASE_URL" || -z "$COOKIE" || -z "$CHILD_ID" ]]; then
  cat >&2 <<'USAGE'
playtime-smoke: set PLAYTIME_BASE_URL, PLAYTIME_COOKIE and PLAYTIME_CHILD_ID.
Use a caregiver session cookie for a child that caregiver owns.
USAGE
  exit 2
fi

FAILED=0
API="${BASE_URL%/}/api/learn-and-play"

req() {
  local method="$1" path="$2" body="${3:-}"
  if [[ -n "$body" ]]; then
    curl -sS -o /tmp/playtime-smoke-body -w '%{http_code}' \
      -X "$method" "$path" \
      -H 'Content-Type: application/json' \
      -H "Cookie: $COOKIE" \
      --data "$body"
  else
    curl -sS -o /tmp/playtime-smoke-body -w '%{http_code}' \
      -X "$method" "$path" \
      -H "Cookie: $COOKIE"
  fi
}

body() { cat /tmp/playtime-smoke-body; }
json_field() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);const v=j[process.argv[1]];console.log(v===undefined?'':v)}catch{console.log('')}})" "$1" < /tmp/playtime-smoke-body; }

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1" >&2; FAILED=1; }

echo "== resolution (baseline) =="
code="$(req GET "${API}/theme-resolution?childId=${CHILD_ID}")"
if [[ "$code" != "200" ]]; then
  fail "GET theme-resolution -> $code $(body)"
  echo "smoke aborted"; exit 1
fi
BASE_THEME="$(json_field themeId)"
BASE_OVERRIDE="$(json_field override)"
BASE_VERSION="$(json_field version)"
BASE_ILLUSTRATED="$(json_field illustratedWorld)"
case "$BASE_THEME" in
  train_station|dino_dig) pass "themeId=$BASE_THEME source=$(json_field source) illustratedWorld=$BASE_ILLUSTRATED" ;;
  *) fail "unexpected themeId '$BASE_THEME' (only train_station|dino_dig are valid)" ;;
esac
if [[ "$(json_field kidPreference)" != "" && "$(json_field kidPreference)" != "null" ]]; then
  fail "kidPreference is populated while the legal gate is unsigned"
else
  pass "kidPreference null"
fi

echo "== caregiver override write =="
TARGET="dino_dig"
[[ "$BASE_OVERRIDE" == "dino_dig" ]] && TARGET="train_station"
code="$(req PUT "${API}/theme-preference" \
  "{\"childId\":${CHILD_ID},\"override\":\"${TARGET}\",\"version\":${BASE_VERSION}}")"
if [[ "$code" == "200" ]]; then
  NEW_VERSION="$(json_field version)"
  pass "PUT override=$TARGET version ${BASE_VERSION} -> ${NEW_VERSION}"
else
  fail "PUT theme-preference -> $code $(body)"
  NEW_VERSION="$BASE_VERSION"
fi

code="$(req GET "${API}/theme-resolution?childId=${CHILD_ID}")"
if [[ "$code" == "200" && "$(json_field themeId)" == "$TARGET" && "$(json_field source)" == "override" ]]; then
  pass "GET reflects override ($TARGET, source=override)"
else
  fail "GET after PUT -> $code themeId=$(json_field themeId) source=$(json_field source)"
fi

echo "== optimistic concurrency =="
code="$(req PUT "${API}/theme-preference" \
  "{\"childId\":${CHILD_ID},\"override\":\"train_station\",\"version\":${BASE_VERSION}}")"
if [[ "$code" == "409" ]]; then
  pass "stale version rejected with 409"
else
  fail "expected 409 for stale version, got $code"
fi

echo "== restore baseline =="
code="$(req PUT "${API}/theme-preference" \
  "{\"childId\":${CHILD_ID},\"override\":\"${BASE_OVERRIDE}\",\"version\":${NEW_VERSION}}")"
if [[ "$code" == "200" ]]; then
  pass "restored override=$BASE_OVERRIDE"
else
  fail "restore -> $code $(body) (MANUAL FIX REQUIRED for child ${CHILD_ID})"
fi

echo "== rum ingest =="
code="$(req POST "${API}/rum" \
  "{\"rumSessionId\":\"smoke-rum-session-1\",\"themeId\":\"train_station\",\"visualVariant\":\"css_fallback\",\"uaClass\":\"desktop\",\"viewport\":\"1024x768\",\"dpr\":2,\"trafficType\":\"household\",\"interactiveStatus\":\"ok\",\"fpsStatus\":\"ok\",\"interactiveMs\":1234,\"fps\":58}")"
if [[ "$code" == "200" ]]; then
  pass "POST rum accepted (check lap_activity_interactive_ms / lap_fps_sample_total moved)"
else
  fail "POST rum -> $code $(body)"
fi

echo "== kid route stays dark =="
code="$(req POST "${API}/theme-preference/kid" \
  "{\"childId\":${CHILD_ID},\"preference\":\"dino_dig\"}")"
if [[ "$code" == "404" ]]; then
  pass "kid POST 404"
else
  fail "kid POST returned $code - MUST be 404 while legal gate is unsigned"
fi

printf '\n== decision ==\n'
if [[ "$FAILED" -ne 0 ]]; then
  echo "SMOKE FAILED - do not roll out; keep LAP_ILLUSTRATED_WORLD_PERCENT=0."
  exit 1
fi
echo "SMOKE PASSED against ${BASE_URL}"
