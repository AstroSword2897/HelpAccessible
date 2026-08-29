#!/usr/bin/env bash
# Split AAC extraction into 8 stacked PRs. Requires stash "aac-extraction-wip".
set -euo pipefail
cd "$(dirname "$0")/.."

STASH="stash@{0}"
BASE="${BASE:-origin/feat/play-comm-dispatch-fast-support}"
export GH_TOKEN="${GH_TOKEN:-$(printf "protocol=https\nhost=github.com\n\n" | git credential fill 2>/dev/null | awk -F= '/^password=/{print substr($0,10)}')}"

apply() {
  git checkout "$STASH" -- "$@" 2>/dev/null || true
  # Untracked paths need stash -u checkout
  for p in "$@"; do
    if git cat-file -e "$STASH:$p" 2>/dev/null; then
      git checkout "$STASH" -- "$p"
    fi
  done
}

commit_pr() {
  local msg="$1"
  git add -A
  if git diff --cached --quiet; then
    echo "SKIP empty commit"
    return 1
  fi
  git commit -m "$msg"
}

# --- PR1 ---
git checkout -B feat/aac-pr1-contracts "$BASE"
apply \
  docs/adr/005-aac-inference-confidence.md \
  docs/adr/006-play-comm-compose-removal.md \
  shared/aac-service \
  mlplatform/training \
  mlplatform/tests/test_eval_tile_baseline.py \
  vitest.config.ts
commit_pr "feat(aac): ADRs, reorderTiles contracts, eval harness (PR1)

Confidence and play-comm compose-removal ADRs, pure reorderTilesWithinTiers,
and eval_tile_baseline promotion bars for the AAC extraction stack."

git push -u origin feat/aac-pr1-contracts --force-with-lease
gh pr create --base feat/play-comm-dispatch-fast-support --head feat/aac-pr1-contracts \
  --title "feat(aac): contracts, ADRs, eval harness (PR 1/8)" \
  --body "$(cat <<'EOF'
## Summary
- ADR 005 (inference confidence + promotion bars) and ADR 006 (compose removal, keep AAC shadow)
- Pure `reorderTilesWithinTiers` + tests in `shared/aac-service/`
- `mlplatform/training/eval_tile_baseline.py` + tests

## Test plan
- [ ] `npm run check`
- [ ] `npm test -- shared/aac-service`
- [ ] `python -m pytest mlplatform/tests/test_eval_tile_baseline.py`

Stack base: merge play-comm dispatch (#107) to main first, or merge this stack from `feat/play-comm-dispatch-fast-support`.
EOF
)" || true

# --- PR2 ---
git checkout -B feat/aac-pr2-ml-bootstrap feat/aac-pr1-contracts
apply \
  mlplatform/etl/child_hash.py \
  mlplatform/etl/feature_pipeline.py \
  mlplatform/etl/quality_checks.py \
  mlplatform/etl/__init__.py \
  mlplatform/feast_repo/features/communication.py \
  mlplatform/mlflow/registry.py \
  mlplatform/scripts/bootstrap_events_from_db.py \
  mlplatform/tests/test_feature_pipeline.py \
  mlplatform/README.md
commit_pr "feat(ml): time-decayed AAC features and eval-gated baseline (PR2)

Hierarchical backoff, HMAC child_id_hash, daily batch feature path, and
MLflow Staging gate tied to eval_tile_baseline promotion bars."

git push -u origin feat/aac-pr2-ml-bootstrap --force-with-lease
gh pr create --base feat/aac-pr1-contracts --head feat/aac-pr2-ml-bootstrap \
  --title "feat(ml): AAC feature pipeline + baseline training (PR 2/8)" \
  --body "$(cat <<'EOF'
## Summary
- Time-decayed unigram/bigram features with hierarchical backoff
- Bootstrap + quality checks; MLflow Staging only when eval bars pass

## Test plan
- [ ] `python -m pytest mlplatform/tests/test_feature_pipeline.py`
EOF
)" || true

# --- PR3 ---
git checkout -B feat/aac-pr3-inference-service feat/aac-pr2-ml-bootstrap
apply \
  inference-service \
  shared/inference-service \
  contracts/http/inference \
  migrations/051_inference_service_reader.sql \
  docs/adr/007-inference-service-reader.md \
  .github/workflows/inference-service-ci.yml
# Partial package.json / generate-contracts — apply full from stash then we'll rely on PR4 for aac parts
git checkout "$STASH" -- package.json scripts/generate-contracts.ts 2>/dev/null || true
commit_pr "feat(inference): inference-service on :4003 (PR3)

FastAPI predict/tiles + predict/symbols, model store, cache, reader migration,
OpenAPI contracts, and CI workflow."

git push -u origin feat/aac-pr3-inference-service --force-with-lease
gh pr create --base feat/aac-pr2-ml-bootstrap --head feat/aac-pr3-inference-service \
  --title "feat(inference): inference-service microservice (PR 3/8)" \
  --body "$(cat <<'EOF'
## Summary
- `inference-service/` (:4003): multi-version models, cache, strict validation, `/ready`
- Migration `051`, ADR 007, shared Zod + HTTP contract freeze

## Test plan
- [ ] `pytest inference-service/tests`
- [ ] `npm run inference:openapi:lint`
- [ ] Apply migration 051 on staging Postgres
EOF
)" || true

# --- PR4 ---
git checkout -B feat/aac-pr4-aac-service feat/aac-pr3-inference-service
apply \
  aac-service/Dockerfile aac-service/openapi aac-service/package.json aac-service/package-lock.json \
  aac-service/src aac-service/tests aac-service/tsconfig.json aac-service/vitest.config.ts \
  contracts/http/aac \
  server/aacServiceClient.ts \
  server/routes/registerAacProxyRoutes.ts \
  server/routes.ts \
  .github/workflows/aac-service-ci.yml
git checkout "$STASH" -- package.json scripts/generate-contracts.ts 2>/dev/null || true
commit_pr "feat(aac): aac-service on :4002 + monolith proxy (PR4)

Boards dual-order GET, idempotent tablet-event ingest, OpenAPI, client module,
and Caddy-ready monolith proxy routes."

git push -u origin feat/aac-pr4-aac-service --force-with-lease
gh pr create --base feat/aac-pr3-inference-service --head feat/aac-pr4-aac-service \
  --title "feat(aac): aac-service microservice (PR 4/8)" \
  --body "$(cat <<'EOF'
## Summary
- `aac-service/` (:4002): GET /v1/boards, POST/GET /v1/tablet-events
- Monolith `aacServiceClient` + proxy registrar; contract freeze

## Test plan
- [ ] `npm test -- aac-service`
- [ ] `npm run aac:openapi:lint`
EOF
)" || true

# --- PR5 ---
git checkout -B feat/aac-pr5-schema-dual-write feat/aac-pr4-aac-service
apply \
  migrations/052_aac_schema_tables.sql \
  migrations/053_aac_schema_dual_write.sql \
  migrations/054_behavior_query_indexes.sql \
  server/storage/db/aacDualWrite.ts \
  server/storage/db/aacDualWrite.test.ts \
  server/storage/db/behavior.ts \
  server/storage/memory/behavior.ts \
  shared/schema.ts \
  server/routes/registerSessionTabletRoutes.ts \
  docs/adr/008-aac-schema-dual-write.md \
  scripts/check-aac-dual-write-consistency.ts \
  scripts/ci-privilege-guard.sh
git checkout "$STASH" -- package.json 2>/dev/null || true
commit_pr "feat(aac): schema dual-write + behavior storage hardening (PR5)

Partitioned aac.tablet_events, fail-closed shadow writes, transactional care-plan
replace, idempotent completions, list ordering, and query indexes."

git push -u origin feat/aac-pr5-schema-dual-write --force-with-lease
gh pr create --base feat/aac-pr4-aac-service --head feat/aac-pr5-schema-dual-write \
  --title "feat(aac): schema dual-write + behavior storage fixes (PR 5/8)" \
  --body "$(cat <<'EOF'
## Summary
- Migrations 052–054: aac schema, dual-write grants, behavior query indexes
- Fail-closed `aacDualWrite`; batched tablet ingest in one transaction
- `replaceCarePlanItems` transactional; completion idempotency via unique index

## Test plan
- [ ] `npm test -- server/storageParity.test.ts server/storage/db/aacDualWrite.test.ts`
- [ ] `npm run check:aac-dual-write-consistency` (with dual-write on)
- [ ] Apply 052–054 on staging Postgres
EOF
)" || true

# --- PR6 ---
git checkout -B feat/aac-pr6-inference-wiring feat/aac-pr5-schema-dual-write
apply \
  server/observability/metrics.ts \
  docs/AAC_CLIENT_FALLBACK.md
commit_pr "feat(aac): inference observability + client fallback spec (PR6)

AAC inference metrics, tier-integrity counters, and documented offline/failure
behavior for Child Tablet board loads."

git push -u origin feat/aac-pr6-inference-wiring --force-with-lease
gh pr create --base feat/aac-pr5-schema-dual-write --head feat/aac-pr6-inference-wiring \
  --title "feat(aac): inference wiring observability (PR 6/8)" \
  --body "$(cat <<'EOF'
## Summary
- Prometheus metrics for inference fallback, dual-write, tier integrity
- `docs/AAC_CLIENT_FALLBACK.md` offline/failure contract

## Test plan
- [ ] Verify metrics register without throw at boot
EOF
)" || true

# --- PR7 ---
git checkout -B feat/aac-pr7-client-cutover feat/aac-pr6-inference-wiring
apply \
  client/src/hooks/use-aac-boards.ts \
  client/src/lib/aac \
  client/src/hooks/use-tablet-events-list.ts \
  client/src/hooks/use-tablet-events.ts \
  client/src/pages/child/ChildTablet.tsx \
  client/src/pages/child/tablet/MyWorldPanel.test.tsx \
  client/src/pages/child/tablet/MyWorldPanel.tsx \
  client/src/components/learn-and-play/PlayLayout.test.tsx \
  client/src/components/learn-and-play/PlayLayout.tsx \
  client/src/components/learn-and-play/play-comm \
  client/src/hooks/learn-and-play/usePlayCommChrome.ts \
  shared/learn-and-play/play-comm/aac-shadow \
  shared/learn-and-play/play-comm/apiContracts.ts \
  shared/learn-and-play/play-comm/index.ts \
  server/play-comm/shadowRank.ts
# Handle deletions from stash
git checkout "$STASH" -- \
  client/src/components/learn-and-play/play-comm/ContinueDraftChip.test.tsx \
  client/src/components/learn-and-play/play-comm/ContinueDraftChip.tsx \
  client/src/components/learn-and-play/play-comm/Core40Drawer.test.tsx \
  client/src/components/learn-and-play/play-comm/Core40Drawer.tsx \
  shared/learn-and-play/play-comm/core40 2>/dev/null || true
git rm -rf shared/learn-and-play/play-comm/core40 2>/dev/null || true
git rm -f client/src/components/learn-and-play/play-comm/ContinueDraftChip.test.tsx \
  client/src/components/learn-and-play/play-comm/ContinueDraftChip.tsx \
  client/src/components/learn-and-play/play-comm/Core40Drawer.test.tsx \
  client/src/components/learn-and-play/play-comm/Core40Drawer.tsx 2>/dev/null || true
commit_pr "feat(aac): client cutover + compose tile-picker removal (PR7)

VITE_AAC_VIA_SERVICE hooks, static catalog fallback, rename core40→aac-shadow,
remove Core40Drawer/ContinueDraftChip compose UX; keep rankAacShadowSlots."

git push -u origin feat/aac-pr7-client-cutover --force-with-lease
gh pr create --base feat/aac-pr6-inference-wiring --head feat/aac-pr7-client-cutover \
  --title "feat(aac): client cutover + compose removal (PR 7/8)" \
  --body "$(cat <<'EOF'
## Summary
- `use-aac-boards`, via-service tablet hooks, offline static catalog fallback
- Remove compose tile-picker (ADR 006); keep AAC shadow row + golden tests
- Rename `core40/` → `aac-shadow/`

## Test plan
- [ ] `npm test -- shared/learn-and-play/play-comm/aac-shadow`
- [ ] Manual Child Tablet with `VITE_AAC_VIA_SERVICE=0` and `=1`
EOF
)" || true

# --- PR8 ---
git checkout -B feat/aac-pr8-dual-run feat/aac-pr7-client-cutover
apply \
  docs/AAC_DUAL_RUN.md \
  docs/SERVICE_BOUNDARIES.md \
  .env.example \
  deploy/caddy/Caddyfile \
  deploy/caddy/Caddyfile.host \
  docker-compose.yml \
  ARCHITECTURE.md \
  ARCHITECTURE_NOTES.md
git checkout "$STASH" -- package.json 2>/dev/null || true
commit_pr "docs(aac): dual-run runbook, compose routing, architecture (PR8)

Dual-run exit criteria, Caddy/docker service wiring, env flags, and
ARCHITECTURE.md / ARCHITECTURE_NOTES.md updates. Does not drop public.tablet_events."

git push -u origin feat/aac-pr8-dual-run --force-with-lease
gh pr create --base feat/aac-pr7-client-cutover --head feat/aac-pr8-dual-run \
  --title "docs(aac): dual-run runbook + architecture (PR 8/8)" \
  --body "$(cat <<'EOF'
## Summary
- `docs/AAC_DUAL_RUN.md` exit criteria and cutover flags
- Docker/Caddy routes for aac-service + inference-service
- ARCHITECTURE.md / ARCHITECTURE_NOTES.md reflect AAC extraction

## Test plan
- [ ] `docker compose config`
- [ ] Rollback: flags off, monolith tablet routes still work
- [ ] Do **not** drop `public.tablet_events` until soak completes
EOF
)" || true

echo "Done. Restore WIP: git stash pop"
