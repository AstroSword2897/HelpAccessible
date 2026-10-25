# AuXel ML Systems Review

This document covers every machine-learning and AI component in AuXel (HelpAccessible):

- what each component is and where it lives;
- how the end-to-end pipeline runs today, and who or what triggers each step;
- the fifteen areas that decide whether the ML system works, each with its evidence;
- the other AI systems, and how CI protects them;
- the target pipeline and the order of work.

**Baseline:** `main` @ `71d4b6f`. The instructional safety gate is also described as it stands on the open AUX-90 branch.

**Evidence:** every statement was read from the code, `docker-compose.yml`, the Dockerfiles, `.github/workflows` and `deploy/observability`. Where something could not be verified here, it is labelled as such.

**Companion docs:**
- [ML_TARGET_PLAN.md](ML_TARGET_PLAN.md): the target architecture and the phased plan (authoritative for sections 10 and 12 below).
- [ML_PLATFORM.md](ML_PLATFORM.md): platform design.
- [INSTRUCTIONAL_SAFETY_LAYER.md](INSTRUCTIONAL_SAFETY_LAYER.md): the gate.

---

## Contents

1. [Verdict](#1-verdict)
2. [Scorecard](#2-scorecard)
3. [Component inventory](#3-component-inventory)
4. [The full pipeline, as it exists](#4-the-full-pipeline-as-it-exists)
5. [Who runs each step](#5-who-runs-each-step)
6. [Stage-by-stage detail](#6-stage-by-stage-detail)
7. [Area detail](#7-area-detail)
8. [Other AI systems](#8-other-ai-systems)
9. [ML in CI](#9-ml-in-ci)
10. [Target pipeline](#10-target-pipeline)
11. [Fine-tuning](#11-fine-tuning)
12. [Order of work](#12-order-of-work)
13. [Evidence index](#13-evidence-index)

---

## 1. Verdict

**The ML system is not production-ready.** The model concept is sound, but the lifecycle around it cannot complete on real data. Three blockers stop it, each confirmed in code.

**Blocker 1: evaluation can never pass on production data.**
- No tablet event records which tiles were on screen when the child tapped.
- So every held-out tap is evaluated with `candidates = [actual tile]`.
- The model and the catalog baseline then both rank that tile first, so the top-1 and top-3 lift are exactly 0.
- The +5 pp and +2 pp promotion bars therefore always fail. Only the `--synthetic` fixture passes.

**Blocker 2: registration is a no-op.**
- `promote()` transitions a model version that was never logged or created.
- `mlflow` is in no requirements file, so the call throws.
- Every run ends as a `local_staging` log line.

**Blocker 3: no path delivers a model to serving.**
- The inference container sets `INFERENCE_MODEL_PATH`, but it mounts no volume.
- No artifact is committed or baked into the image.
- In every shipped configuration, inference-service answers `503 model_not_loaded`, and aac-service falls back to catalog order.

**Two further findings:**
- **Privacy:** the training export file contains raw child ids.
- **Monitoring:** inference metrics are not scraped.

---

## 2. Scorecard

| Area | Status | Why | Fix lands in |
|---|---|---|---|
| [Model concept](#71-model-concept) | 🟢 Reasonable | Deterministic, count-based next-tile ranking with safety-tier constraints | — |
| [Data capture](#72-data-capture) | 🔴 Blocked | The candidate set actually shown is never recorded | New ticket: capture contract |
| [Offline evaluation](#73-offline-evaluation) | 🔴 Invalid | `[actual]` candidates make hit rate and lift meaningless | Capture contract, then the evaluation fix |
| [Safety evaluation](#74-safety-evaluation) | 🔴 Invalid | `tier_violations = 0` is hard-coded | Evaluation fix |
| [Dataset lineage](#75-dataset-lineage) | 🔴 Missing | No immutable dataset version or content hash | New ticket: dataset versions |
| [Privacy](#76-privacy) | 🔴 Finding | Raw `child_id` enters the training export | Dataset versions |
| [Reproducibility](#77-reproducibility) | 🟠 Weak | Unpinned dependencies, two Python versions, parameters not captured | Training job |
| [Registry](#78-registry) | 🔴 Broken | MLflow is not installed and no model version is ever created | AUX-75 |
| [Delivery](#79-delivery) | 🔴 Broken | The container has no model artifact and no volume | AUX-75 |
| [Inference](#710-inference) | 🔴 Broken by default | Answers `503 model_not_loaded` | AUX-75 |
| [Online validation](#711-online-validation) | 🔴 Missing | No shadow or canary evidence | New ticket: shadow ranking |
| [Monitoring](#712-monitoring) | 🔴 Incomplete | Inference metrics are not scraped | New ticket: inference observability |
| [Retraining](#713-retraining) | 🔴 Missing | No automated lifecycle | After shadow ranking |
| [CI](#714-ci) | 🟠 Incomplete | Training and ML tests are not protected by CI | New ticket: ML CI |
| [Governance](#715-governance) | 🔴 Missing | Child-level behavioural artifacts need retention, access and deletion policy | Privacy review (G6) |

---

## 3. Component inventory

| Component | Kind of ML | Trained here? | Owning service | Turned on by | Status |
|---|---|---|---|---|---|
| **AAC next-tile ranking** | Smoothed unigram/bigram counts with backoff; composite confidence | Yes | inference-service, mlplatform | `AAC_VIA_SERVICE` + `AAC_INFERENCE_ENABLED` + `INFERENCE_MODEL_PATH(S)` | Behind flags, off; cannot load a model (blocker 3) |
| **Rasch PCM shadow scoring** | Partial-credit model, EAP ability estimate on a θ grid −4..4 | No (item bank parameters) | Monolith (`server/assessment`) | `ASSESSMENT_RASCH_SHADOW` | Shadow only |
| **CAT replay** | Next item by maximum expected information; stop at SE ≤ 0.35 | No | Monolith | `ASSESSMENT_CAT_SHADOW` (runs only inside the Rasch branch) | Shadow only |
| **Adaptive scoring for a cohort** | Uses the psychometric estimate for real | No | Monolith | `ASSESSMENT_ADAPTIVE_SCORING` + `ASSESSMENT_ADAPTIVE_COHORT_USER_IDS` + a VERIFIED gate | Blocked: gate is NOT_VERIFIED |
| **Instructional safety gate** | Not ML; the only path through which ML may change what a child sees | — | `shared/instructional-safety` | Always on | Fix pending on AUX-90 |
| **OpenAI assessment summary** | `gpt-4o-mini`, temperature 0.3 | No (third party) | Monolith | `OPENAI_API_KEY` | On when a key is set |
| **XTTS v2 voice cloning** | Pretrained Coqui TTS | No (pretrained) | voice-service | `VOICE_TTS_SERVICE_URL`; compose profile `voice` | Opt-in |
| **Event warehouse + Feast view** | Event store and feature definitions | n/a | mlplatform | Started by hand only | Offline; not deployed |
| **Advisory LLM schema** | Output shape only | n/a | `shared/adaptive/llm.ts` | Nothing imports it | Unused |

**Nothing ML runs by default.** Voice, aac, inference and the app itself are each behind an opt-in compose profile (`profiles: ["voice"]`, `["aac"]`, `["inference"]`, `["app"]`).

### Runtime and infrastructure

| Service | Stack | Compute | How it starts | ML configuration |
|---|---|---|---|---|
| Monolith | Express, TypeScript | Not documented | Main app | `AAC_VIA_SERVICE`, `ASSESSMENT_*`, `OPENAI_API_KEY`, `VOICE_TTS_SERVICE_URL` |
| aac-service | TypeScript | Not documented | Compose profile `aac` | `AAC_INFERENCE_ENABLED`, `INFERENCE_SERVICE_TOKEN` (≥ 16 chars), `INFERENCE_CONFIDENCE_THRESHOLD` (0.55) |
| inference-service | Python 3.12, FastAPI | CPU (count tables, no neural network) | Compose profile `inference`; `/health`, `/ready`, `/metrics` | `INFERENCE_MODEL_PATH(S)`, `TELEMETRY_HASH_SECRET`, `INFERENCE_SERVICE_TOKEN`, `LISTEN_HOST` |
| voice-service | Python, Coqui XTTS v2 | CUDA, MPS or CPU (`resolve_device`); compose default `VOICE_DEVICE=cpu` | Compose profile `voice` | Embedding cache in volume `auxel_voice_cache` |
| mlplatform consumer | Python 3.11 | Not documented | Image in `mlplatform/Dockerfile`; **not in compose** | Redis stream `auxel:events`, Postgres |
| MLflow | — | — | **No service in compose; `mlflow` installed nowhere** | — |
| Postgres | Database | — | Shared | `mlplatform.*`, `assessment.*` schemas |
| Redis | Stream | — | Compose, `--appendonly yes` | `auxel:events`; consumer group created at `$` |

---

## 4. The full pipeline, as it exists

How to read the diagram:
- Solid arrows run automatically; dashed arrows are run by hand.
- Labelled dashed arrows mark steps that never happen.
- Red nodes are broken.

```mermaid
flowchart LR
  subgraph TAB["Tablet"]
    T1["Child taps a tile"]
    T9["Board shown<br/>catalog or ranked order"]
  end
  subgraph MON["Monolith"]
    M1["Store tap<br/>tablet_events + outbox row"]
    M2["outboxRelay<br/>XADD auxel:events"]
    M8["/api/aac proxy<br/>AAC_VIA_SERVICE"]
  end
  subgraph WH["mlplatform warehouse"]
    W1["EventConsumer<br/>not deployed"]
    W2[("events_raw")]
  end
  subgraph TRN["mlplatform training (by hand)"]
    B1["bootstrap_events_from_db<br/>raw child_id in file"]
    B2["Split: last 20 % by time"]
    B3["Decayed counts<br/>in memory"]
    B4["build_tables<br/>4 backoff levels"]
    B5["Evaluate<br/>candidates = actual"]
    B6{"PromotionBars"}
    B7["tile-baseline.json<br/>local folder"]
    B8["MLflow promote<br/>local_staging log"]
  end
  subgraph SRV["Serving"]
    S1["inference-service<br/>ModelStore, no artifact"]
    S2["aac-service<br/>tier-preserving reorder"]
  end
  O1["/metrics: 2 gauges<br/>not scraped"]
  T1 --> M1 --> M2 --> W1 --> W2
  M1 -.->|"by hand"| B1
  B1 -.-> B2 -.-> B3 -.-> B4 -.-> B5 -.-> B6
  B6 -.-> B7
  B6 -.->|"pass"| B8
  B7 -.->|"no delivery step"| S1
  T9 --> M8 --> S2 --> S1
  S1 -->|"503"| S2 -->|"catalog order"| T9
  S1 --- O1
  W2 -.->|"never read by training"| B1
  classDef broken fill:#fbe3e3,stroke:#b23838,color:#4a1010;
  class W1,B1,B5,B8,S1,O1 broken
```

**Two edges tell the whole story:**
- The warehouse (`events_raw`) is never read by training.
- The artifact never reaches serving.

Between the two, every child sees catalog order.

---

## 5. Who runs each step

| Step | Trigger today | Runs in | Writes | Code |
|---|---|---|---|---|
| Tap stored | Automatic | Monolith request | `public.tablet_events` + outbox row | `server/storage/db/behavior.ts`, `server/events/outboxEnvelopes.ts` |
| Event published | Automatic | Monolith process (`REDIS_URL` required in production) | Redis stream `auxel:events` | `server/events/outboxRelay.ts` |
| Event warehoused | **Never** | mlplatform image exists; not in compose | `mlplatform.events_raw`, `event_id_registry`, `event_dedup_log` | `mlplatform/etl/event_consumer.py` |
| Training export | By hand | Developer machine | An unnamed taps JSON file | `mlplatform/scripts/bootstrap_events_from_db.py` |
| Train, evaluate, gate | By hand | Developer machine | `mlplatform/.artifacts/*.json` | `mlplatform/training/train_tile_baseline.py` |
| Register | **No-op** | Same script | A log line | `mlplatform/mlflow/registry.py` |
| Deliver artifact | **Never** | — | — | `docker-compose.yml` (no volume) |
| Load model | Automatic at start | inference-service | In-memory `ModelStore` | `inference-service/model_store.py` |
| Rank tiles | Flag-gated | aac-service → inference-service | Response only | `aac-service/src/routes/boards.ts`, `inference-service/main.py` |
| Monitor | **Never scraped** | — | — | `deploy/observability/prometheus.yml` |
| Retrain | **Never** | — | — | — |

---

## 6. Stage-by-stage detail

The tile model's lifecycle in fifteen stages, with every defect found.

| # | Stage | What runs | Input → output | Defects |
|---|---|---|---|---|
| 1 | **Capture** | Tap stored in `public.tablet_events` with an outbox row, in one transaction | Child, board, tile, time, catalog version | **No candidate set, order shown, ranking-applied flag, `modelVersion` or confidence is recorded.** This is the root cause of blocker 1. |
| 2 | **Export** | `bootstrap_events_from_db.py --json-out taps.json`, run by hand | `SELECT … FROM public.tablet_events WHERE event_type = 'communication_tap'` (optional `--since`) → JSON taps | Reads Postgres directly, not `events_raw`. **`tablet_row_to_tap` writes the raw `child_id`** next to `child_id_hash`. The file has no id, checksum or storage location. |
| 3 | **Split** | `train_tile_baseline.main` | Taps sorted by `occurred_at`; first 80 % train, last 20 % held out (`--holdout-frac 0.2`) | Time-based, which is right, but global rather than per child. With tiny data the held-out set falls back to the last tap, which is also in training (leakage). |
| 4 | **Features** | `FeaturePipeline.materialize_from_taps(train)` | Time-decayed counts (half-life 90 days, `INFERENCE_HALF_LIFE_DAYS`, measured from *now*): unigrams per child hash + board + tile; bigrams per child hash + board + previous tile → tile | In memory only, never written to `feature_values_raw`. `snapshot_hash(features)` goes into the artifact, but nothing links it to a dataset. Decay is measured from training time, not from the end of the data window. |
| 5 | **Train** | `build_tables` → `TileBaselineModel` | Each count copied into four backoff levels: child+board → child → board → global. `min_support` 5. Version `tile-baseline-YYYYMMDD` | Nothing is optimised; the model counts. **Two runs on one day share a version.** Hyperparameters come from environment variables and are not stored in the artifact. |
| 6 | **Evaluate** | `taps_to_eval_rows` → `evaluate_rows` | Top-1 and top-3 hit rate for model and catalog order, MRR, ECE over 10 bins, fallback rate, share of children with enough support, tier violations | **Candidates are `[actual]`** (blocker 1). **`tier_violations` is hard-coded 0.** The previous-tile context resets at the split. No slices. |
| 7 | **Gate** | `gate()` with `PromotionBars` (ADR 005) | Top-3 lift ≥ +5 pp · top-1 lift ≥ +2 pp · MRR ≥ 0.45 · ECE < 0.12 · fallback < 40 % · children with enough support ≥ 30 % · tier violations ≤ 0 · non-empty | Fails on every real dataset because both lifts are 0. |
| 8 | **Write** | Same script | `mlplatform/.artifacts/tile-baseline.json`, `tile-baseline-eval.json` | Written even when the gate fails. The folder is local and not committed. |
| 9 | **Register** | `MLflowRegistryService.register_if_eval_passes` | Pass → `promote(…, "Staging")`; fail → `rejected_eval`; Production refused in code | **Blocker 2.** `MLflowTrackingService` and `LineageService` are never called. |
| 10 | **Deploy** | None | — | **Blocker 3.** No per-environment version pin, canary or rollback. |
| 11 | **Load** | `ModelStore.load_from_env()` at start | `INFERENCE_MODEL_PATHS` (comma list) or `INFERENCE_MODEL_PATH`; the last file loaded becomes the default | Retried on a request only while nothing is loaded. **No hot reload.** aac-service never sends `modelVersion`. |
| 12 | **Infer** | `POST /v1/predict/tiles` | Hash the child id, check `TtlCache`, use the first backoff level with support ≥ 5, rank by weight; confidence = min(support ratio, peakedness, coverage) | Serving image is Python 3.12; training image is 3.11. Dependencies are `>=` with no lockfile. |
| 13 | **Apply** | aac-service `predictTiles` → `reorderTilesWithinTiers` | 2 s timeout; circuit breaker (5 failures / 30 s); reorder only at confidence ≥ 0.55 and only within tiers; otherwise catalog order with `fallbackReason` | `fallbackReason` is returned and counted nowhere; aac-service emits no metrics. |
| 14 | **Monitor** | `GET /metrics` | `aac_inference_cache_hit_rate`, `aac_inference_models_loaded` | **Not scraped by Prometheus.** No dashboard, no alert, no log of predictions against the tile actually tapped. |
| 15 | **Retrain** | None | — | No schedule, no drift trigger, no incremental update. |

### Model settings

| Setting | Default | Defined in |
|---|---|---|
| `INFERENCE_HALF_LIFE_DAYS` | 90 | `mlplatform/training/confidence.py` |
| `INFERENCE_MIN_SUPPORT` | 5 | `mlplatform/training/confidence.py` |
| `INFERENCE_CONFIDENCE_THRESHOLD` | 0.55 | `confidence.py` and `aac-service/src/routes/boards.ts` |
| `INFERENCE_CALIBRATION_BINS` | 10 | `mlplatform/training/confidence.py` |
| `--holdout-frac` | 0.2 | `mlplatform/training/train_tile_baseline.py` |

---

## 7. Area detail

### 7.1 Model concept

🟢 **Reasonable**

- **Exists:**
  - **Counts:** time-decayed unigram (tile) and bigram (previous tile → tile) counts per child hash and board.
  - **Backoff:** the counts are copied into four levels: child+board, child, board, global.
  - **Ranking:** `predict` uses the first level with support ≥ 5 and ranks candidates by weight.
  - **Confidence:** `composite_confidence` takes the minimum of support ratio, peakedness and coverage.
  - **Applying it:** aac-service applies a ranking only at confidence ≥ 0.55, and only within safety tiers (`reorderTilesWithinTiers`).
- **Strengths:**
  - It is interpretable, cheap (CPU, milliseconds) and personal per child.
  - It cannot move a core or safety tile across tiers.
  - Every failure falls back to catalog order with a reason.
- **Limits:** no context beyond the previous tile (time of day, activity, board page). A new child has only board and global counts.
- **Done:** already acceptable as a first model. Change it only when a valid evaluation shows a ceiling.

### 7.2 Data capture

🔴 **Blocked**

- **Exists:** a tap stores child, board, tile, time and catalog version, atomically with its outbox row.
- **Wrong:**
  - Nothing records which tiles were on screen, their order, whether a ranking was applied, by which `modelVersion`, or at what confidence.
  - aac-service sends `candidateTileIds` to inference but does not persist them with the tap.
- **Why it matters:** without the candidate set and the order shown, no evaluation can tell whether the model would have placed the chosen tile higher than the catalog did. Every downstream area depends on this.
- **Done:** every tap carries the candidates in shown order, the catalog version, whether ranking was applied, the `modelVersion` and the confidence. A schema test fails if any is missing.

### 7.3 Offline evaluation

🔴 **Invalid**

- **Exists:**
  - **Metrics (`evaluate_rows`):** top-1 and top-3 hit rate for model and catalog, MRR, ECE over 10 bins, fallback rate, share of children with enough support.
  - **Gate (`gate`):** applies the ADR 005 promotion bars.
- **Wrong:**
  - **One candidate per tap.** `taps_to_eval_rows` uses `tap.get("candidate_tile_ids") or [actual]`, and taps never carry candidates. With one candidate, the model and the catalog both rank it first, so both lifts are 0.
  - **The split is global** rather than per child, and with tiny data the held-out set reuses the last training tap.
- **Done:**
  - Evaluation reads candidates from the capture contract and splits per child by time.
  - It reports slices by board, age band, support level and data volume, none below catalog order.
  - The report is stored with the model.

### 7.4 Safety evaluation

🔴 **Invalid**

- **Exists:** a tier-integrity bar (violations ≤ 0) in the gate; tier enforcement at serving time in `reorderTilesWithinTiers`.
- **Wrong:** training writes `"tier_violations": 0` for every row, so the bar proves nothing offline. Serving-side enforcement is the only real protection.
- **Done:** evaluation applies the real tier map to each predicted order and counts violations. A fixture with a deliberate cross-tier ranking fails the gate.

### 7.5 Dataset lineage

🔴 **Missing**

- **Exists:**
  - `dataset_versions` and the MLflow metadata tables (migration 038);
  - `LineageService.build`;
  - `snapshot_hash(features)` written into the artifact.
- **Wrong:**
  - Training input is an unnamed file.
  - Nothing writes a `dataset_versions` row or calls `LineageService`.
  - The feature hash cannot be traced back to data.
  - Two runs on one day share version `tile-baseline-YYYYMMDD`.
- **Done:** a training run takes a dataset version id (window, row count, content hash), and the model version includes the dataset hash and git SHA.

### 7.6 Privacy

🔴 **Finding**

- **Exists:** HMAC pseudonyms (`hash_child_id`, `TELEMETRY_HASH_SECRET`) that refuse the public default key outside dev/test. Serving and the warehouse use only hashes.
- **Wrong:**
  - `tablet_row_to_tap` writes the raw `child_id` beside the hash, and `--json-out` dumps it to disk.
  - Training and serving must share the same secret, but nothing checks that they do.
- **Done:**
  - Training data comes from `events_raw`, which holds hashes only.
  - A test fails if any training file contains a raw id.
  - A parity test proves training and serving hash the same id identically.

### 7.7 Reproducibility

🟠 **Weak**

- **Exists:** the model is deterministic, so no seed is needed.
- **Wrong:**
  - The `requirements.txt` files use `>=` with no lockfile.
  - Training uses Python 3.11 (`mlplatform/Dockerfile`); serving uses 3.12 (`inference-service/Dockerfile`).
  - Half-life, minimum support, threshold and bins come from environment variables and are not stored in the artifact.
  - Decay is measured from training time, not from the end of the data window.
- **Done:**
  - One pinned image serves both training and serving.
  - Every parameter is stored in the artifact.
  - Re-running a given commit with a given dataset id yields the same artifact hash.

### 7.8 Registry

🔴 **Broken**

- **Exists:** `MLflowRegistryService` (`register_if_eval_passes`, `promote`, `get_production_version`; Production is refused in code) and `MLflowTrackingService`.
- **Wrong:**
  - `promote` calls `transition_model_version_stage` on a version that was never logged or created.
  - `mlflow` is in no requirements file, so the call throws and the run reports `local_staging`.
  - No MLflow server exists in compose.
  - Tracking is never called.
- **Done:** each run logs the artifact, metrics, parameters and lineage, creates a model version and transitions it. `get_production_version` returns the promoted version.

### 7.9 Delivery

🔴 **Broken**

- **Exists:** `ModelStore.load_from_env` reads `INFERENCE_MODEL_PATHS` or `INFERENCE_MODEL_PATH`, can hold several versions, and picks one by `modelVersion`.
- **Wrong:**
  - The compose service passes the path variable but mounts no volume.
  - The image copies source code only, and no artifact is committed.
  - There is no per-environment version pin, no canary and no rollback.
- **Done:** serving loads a pinned registry version (or a read-only artifact volume). Changing the pin changes the served version without a restart, and rollback means re-pinning.

### 7.10 Inference

🔴 **Broken by default**

- **Exists:**
  - **inference-service, `POST /v1/predict/tiles`:**
    - a service token (≥ 16 characters, fail-closed);
    - a hash-secret check at startup;
    - a per-child `TtlCache`;
    - unknown-tile rejection;
    - `modelVersion` and `featureSnapshotHash` in every response.
  - **aac-service:** 2 s timeout, circuit breaker (5 failures / 30 s), and a fallback that always carries a reason.
- **Wrong:**
  - With no artifact, it answers `503 model_not_loaded`.
  - There is no hot reload.
  - aac-service never sends `modelVersion`, so the default (last loaded) model always answers.
  - `/v1/predict/symbols` is a pass-through.
- **Done:** a pinned model loads in every environment and reloads on change, and every response's version matches the pin.

### 7.11 Online validation

🔴 **Missing**

- **Exists:** responses already carry `confidence`, `modelVersion` and `fallbackReason`.
- **Wrong:** no shadow mode, no canary cohort, and no logging of predictions against the tile actually tapped.
- **Done:**
  - **Shadow first:** rank, but serve catalog order, and log both against the tap.
  - **Then a canary:** a hashed cohort compared with a control group on time-to-tap and hit@1.
  - No child sees a ranking until shadow shows lift with zero tier violations.

### 7.12 Monitoring

🔴 **Incomplete**

- **Exists:**
  - `/metrics` on inference-service: `aac_inference_cache_hit_rate`, `aac_inference_models_loaded`.
  - Warehouse metric names catalogued in `mlplatform/monitoring/metrics.py`.
- **Wrong:**
  - Prometheus scrapes alertmanager, the OTel collector and voice-service only.
  - There is no inference dashboard or alert.
  - aac-service emits no metrics, so `fallbackReason` is counted nowhere.
  - There is no drift signal.
- **Done:**
  - **Scraped metrics:** request, latency and error counts; a confidence histogram; fallback reasons by type; model version; per-board tap drift.
  - **Alerts:** fallback spikes, errors, model not loaded, and drift, each proven in a drill.

### 7.13 Retraining

🔴 **Missing**

- **Exists:** nothing is scheduled. Within a single run, the 90-day half-life favours recent behaviour.
- **Wrong:** no schedule, no drift trigger and no incremental update.
- **Done:**
  - Weekly runs, plus a drift trigger, pass validation, registration and shadow with no hand steps.
  - Optionally, the consumer adds new taps to per-child counts between runs, guarded by the same online checks.

### 7.14 CI

🟠 **Incomplete**

- **Exists:** `inference-service-ci.yml` runs 3 test files (hash secret, predict, service auth), builds the image, and checks the image refuses to start without a token or a hash secret.
- **Wrong:**
  - That workflow triggers on `mlplatform/**` changes but never runs `mlplatform/tests` (4 files).
  - `voice-service/tests` (2 files) run in no workflow.
  - No test covers training end to end, the registry or the bootstrap export.
  - There is no training-serving parity test.
- **Done:** both suites run in CI, plus a smoke test: train on a fixture, evaluate, write an artifact, load it, predict.

### 7.15 Governance

🔴 **Missing**

- **Exists:** the ADR 005 promotion bars, the hash-secret policy, GOVERNANCE G6 (privacy review), and the instructional ML policy (ADR-004).
- **Wrong:**
  - A model artifact holds per-child behaviour keyed by pseudonym, which makes it personal data.
  - Nothing defines who may read artifacts, how long they live, or how a child's rows are deleted when their account is deleted.
  - No G6 review covers training data, artifacts or a future shadow log.
- **Done:** a recorded G6 review; access control and retention for artifacts; deletion of a child's counts on account deletion, with a test.

---

## 8. Other AI systems

### 8.1 Instructional safety gate

This is the only path through which ML may change what a child sees:

`evaluate()` → `filterEvaluationByDecisions` → `canAutoApply` → `instructional_decisions` (every decision is persisted, rejects included).

**On `main`:**
- The gate is deny-list only, so an unknown label passes.
- An ML candidate that reuses a Break/Stop or safety-critical action id is approved before its label is checked.

These defects are latent: nothing produces ML candidates yet.

**On branch `fix/aux-90-ml-gate-allowlist`:**
1. **Permitted targets are checked first.** A label must be one of `observable_independent_accuracy`, `observable_prompt_level` or `observable_self_latency_change`; missing, banned and unknown labels are rejected.
2. **No borrowed approvals.** ML gets none of the learner-support, safety-critical allowlist, choice-floor or display-only shortcuts.
3. **The safety-critical halt applies to ML too.** It stops every candidate with a safety-critical action id, whatever its source.
4. **Rules win.** Deterministic decisions claim each target (landscape, choices, …) before any ML decision can.
5. **ML is advisory-only.** `canAutoApply` applies an ML decision only after reviewer approval, whatever `evaluate()` returns.
6. **Wider CI guard.** The guard against code emitting ML candidates now also scans `client/` and the gate itself.

**Open:** DR-05, which observable target (if any) a landscape bandit may use under ADR-004. Auto-landscape stays off until a consented pilot plus registry approval.

| Function | File | What it does |
|---|---|---|
| `evaluate` | `shared/instructional-safety/evaluate.ts` | Decides eligibility and review for one candidate, in a fixed step order |
| `isPermittedInstructionalMlTargetClass` / `isBannedInstructionalMlTarget` | `shared/instructional-safety/mlTargetLabels.ts` | The allowlist and the ban list (engagement, anxiety, motivation, cognitive_load, frustration, attention, intent, …) |
| `collectAdaptiveCandidates` / `landscapeHeuristicCandidates` | `shared/instructional-safety/gate.ts` | Turn applied policy rules and state heuristics into candidates |
| `filterEvaluationByDecisions` | `shared/instructional-safety/gate.ts` | Resolves competing decisions per target |
| `resolveGatedAdaptiveView` | `shared/instructional-safety/gate.ts` | Evaluate, apply, map to a landscape, derive the UI contract |
| `canAutoApply` / `commit` | `shared/instructional-safety/commit.ts` | The only place a decision becomes applied; persists every decision |
| `applyAdaptiveEvent` | `server/adaptiveEngine.ts` | Reducer → policies → gate → persistence: the deterministic authority |

### 8.2 Rasch / CAT psychometrics (shadow)

Item-response scoring runs beside the caregiver questionnaire. Its results are stored and never shown.

**Flow:**
1. A skill assessment is submitted and written to `assessment.skill_assessments`.
2. If `ASSESSMENT_RASCH_SHADOW` is on and item responses exist, `runShadowScoringAfterCommit` scores the form:
   - `estimateRaschTheta`: partial-credit model, EAP estimate on a θ grid −4..4 in steps of 0.25 (`rasch-pcm-eap-v1`);
   - `classifyWithBank`: support-level cutpoints from the test characteristic curve (TCC);
   - the result is written to `assessment.shadow_scores` with model `rasch_pcm`.
3. If `ASSESSMENT_CAT_SHADOW` is also on, `replayCatOnFixedForm` replays a CAT over the fixed-form answers and stores model `rasch_pcm_cat`. **CAT shadow runs only inside the Rasch branch.**
4. Offline reports run separately: `assessment:cat-sim`, `assessment:shadow-report`, `assessment:validation-report`.
5. `ASSESSMENT_ADAPTIVE_SCORING` is ignored unless `GATE_VERDICT.json` is VERIFIED. It is NOT_VERIFIED today, and AUX-119 needs a parity streak plus a named reviewer.

| Function | File | What it does |
|---|---|---|
| `runShadowScoringAfterCommit` | `server/assessment/shadowScoring.ts` | Scores a submitted form; returns the row to store |
| `estimateRaschTheta` / `buildThetaGrid` | `shared/assessment/psychometrics/estimateRaschTheta.ts` | EAP ability estimate |
| `categoryProbabilities`, `expectedScore`, `itemInformation`, `logLikelihood` | `shared/assessment/psychometrics/pcm.ts` | Partial-credit model maths |
| `computeTccCutpoints`, `classifyWithBank`, `classifyShadowSupportLevel` | `shared/assessment/psychometrics/shadowClassification.ts` | Support-level cutpoints from the TCC |
| `createCatSession`, `nextItem`, `applyResponse`, `sessionEstimate` | `shared/assessment/psychometrics/cat/catSession.ts` | CAT session state |
| `selectItem`, `expectedPosteriorInformation` | `shared/assessment/psychometrics/cat/` | Most informative next item |
| `createPriorPosterior`, `updatePosterior`, `posteriorMoments` | `shared/assessment/psychometrics/cat/posterior.ts` | Bayesian posterior over the ability grid |
| `cronbachAlpha`, `itemTotalCorrelations`, `alphaIfDeleted` | `shared/assessment/psychometrics/` | Reliability |
| `testRetestCorrelation`, `concurrentValidityCorrelation`, `evaluateAcceptance` | `shared/assessment/psychometrics/` | Validity; the thresholds are engineering defaults that need reviewer ratification |

### 8.3 OpenAI assessment summary

- **Route:** `POST /api/assessment/analyze` (`server/routes/registerAssessmentRoutes.ts`) checks child access (write).
- **With `OPENAI_API_KEY` set:**
  - The route sends the scale answers **and the caregiver's free-text responses** to `api.openai.com` (`gpt-4o-mini`, temperature 0.3).
  - It asks for a summary, suggested domain scores and a suggested support level.
- **Without a key:** `computeSupportLevelFromScaleAnswers` (`shared/assessment/deterministicScoring.ts`) produces a deterministic support tier and template text.
- **Open issues:**
  - personal data leaves the platform with no recorded G6 review;
  - there is no evaluation set;
  - cost, latency and errors are not monitored.

### 8.4 XTTS v2 voice cloning

- **Where it runs:** voice-service (`voice-service/main.py`).
  - `get_tts` loads Coqui XTTS v2 once, on CUDA, MPS or CPU.
  - `/enroll` computes and caches a speaker embedding (`.pt`).
  - `/synthesize` and `/synthesize/stream` speak in the enrolled voice, with an emotion label mapped to sampling temperature.
- **How the app reaches it:** the monolith proxies through `server/voiceTtsProxy.ts` (`VOICE_TTS_SERVICE_URL`). The tablet falls back to browser speech (`speakBrowserText`) when server speech fails.
- **Open issues:**
  - there is no retention policy for embeddings (volume `auxel_voice_cache`);
  - the browser fallback is not reported, so AUX-60's fallback rate cannot be measured;
  - the tests run in no CI job;
  - there is no GPU plan for production.

### 8.5 Event warehouse and features

- **Code:**
  - `EventConsumer` reads `auxel:events` with a consumer group created at `$`, so there is no replay of history.
  - Each event is registered in `event_id_registry`, then written to `events_raw`; duplicates go to `event_dedup_log`.
  - The Feast view `communication_events_daily` is defined.
- **Not deployed:** the consumer isn't in compose, and the Feast view is referenced only by its own files.
- **Target:** this becomes the training source in the target pipeline.

---

## 9. ML in CI

| Code | Tests | Workflow | Runs on a PR? |
|---|---|---|---|
| inference-service | 3 files | `inference-service-ci.yml` (pytest, image, refuses-to-start checks) | Only when `inference-service/**`, `mlplatform/training/**` or `mlplatform/etl/**` change |
| mlplatform (ETL, training, evaluation) | 4 files | none | **No** |
| voice-service | 2 files | none | **No** |
| aac-service (inference client, tier reorder) | vitest | `aac-service-ci.yml` | Only when `aac-service/**` or `shared/aac-service/**` change |
| Instructional safety gate | evaluate, gate and commit tests (ML sweep on the AUX-90 branch) | `ci.yml` check-and-test (`npm test`) and instructional-safety (`check:instructional-all`, ML target guard) | Yes, every PR |
| Psychometrics | 6 files plus routes and flags | `ci.yml` check-and-test and behavior-gates | Yes, every PR |
| Crisis alert delivery metrics (AUX-95 branch) | unit, Postgres system test, promtool | `ci.yml`, `ci-deep.yml`, `observability-rules.yml` | Yes |
| Training-serving parity | none | — | **No** |

### The pull-request pipeline in full

Every PR runs these 19 jobs, plus the path-filtered service workflows when their paths change.

| Workflow | Jobs |
|---|---|
| `ci.yml` | `check-and-test` (typecheck, Drizzle push + migrations, `npm test`); `lint-changed`; `schema-drift`; `contracts`; `privilege-guard`; `instructional-safety`; `lap-mock-import-guard`; `edge-boundary`; `behavior-gates`; `migration-validate`; `assessment-image` |
| `ci-deep.yml` | `system-test` (Postgres + Redis, `test:system`, `verify:blm`); `test-inbox-boundary-probe`; `backup-restore-drill`; `auth-dual-write-integration`; `deploy-rollback-drill` |
| `security.yml` | `secret-scan` (gitleaks); `dependency-audit`; `sast` (semgrep) |

---

## 10. Target pipeline

> The authoritative target architecture, phased plan and decision list are in [ML_TARGET_PLAN.md](ML_TARGET_PLAN.md). This section is the short version.

The same components, closed into a loop. Every arrow runs automatically, and no child sees a ranking before there is shadow evidence.

```mermaid
flowchart LR
  C1["Tap with capture contract<br/>candidates, order, version, confidence"] --> C2["Outbox → Redis"]
  C2 --> C3["EventConsumer deployed<br/>events_raw"]
  C3 --> D1["Dataset version<br/>window, count, content hash"]
  D1 --> F1["Features<br/>feature_values_raw, quality gate"]
  F1 --> T1["Training job<br/>pinned image, params recorded"]
  T1 --> V1{"Validation<br/>per-child split, slices, real tiers"}
  V1 -->|"fail"| X1["Rejected, report kept"]
  V1 -->|"pass"| R1["MLflow<br/>artifact, metrics, lineage, version"]
  R1 --> S1["Shadow<br/>rank, serve catalog, log both"]
  S1 --> K1["Canary cohort"]
  K1 --> P1["Pinned version in serving<br/>hot reload, rollback by re-pin"]
  P1 --> M1["Scraped metrics, drift, alerts"]
  M1 -->|"weekly or drift"| D1
```

| # | Stage | Builds on | Adds | Done when |
|---|---|---|---|---|
| 1 | Capture contract | aac-service already sends `candidateTileIds` to inference | Candidates in shown order, catalog version, ranking applied, `modelVersion`, confidence on every tap | A schema test fails without them |
| 2 | Dataset version | `events_raw`, `dataset_versions`, `LineageService` | A windowed build from `events_raw` with a `dataset_versions` row (window, count, content hash); hashed ids only | Same window, same hash; no raw id in any file |
| 3 | Features | `FeaturePipeline`, `DataQualityService`, `feature_values_raw` | Persisted features keyed to the dataset version; decay measured from the window end; quality checks block training | Rebuilt features are byte-identical |
| 4 | Training job | `train_tile_baseline.py` | Dataset id input; one pinned image (lockfile, one Python version); every parameter recorded; version `tile-baseline-<dataset hash>-<git sha>` | Same commit + dataset id → same artifact hash |
| 5 | Validation | `evaluate_rows`, `gate`, `PromotionBars` | Per-child time split; real tier violations; slices; calibration; a fixed golden set | Report stored; the gate reads only real data |
| 6 | Registry | `MLflowRegistryService`, `MLflowTrackingService` | `mlflow` installed; `log_artifact`, `log_metrics`, `log_params`, `create_model_version`, transition; lineage attached | `get_production_version` returns the promoted version; Production needs stage 8 and a named approver (ADR 005) |
| 7 | Delivery | `ModelStore` | Load by registry version (AUX-75) or a pinned read-only volume; reload on signal or poll | Re-pin changes the served version without a restart |
| 8 | Online validation | `confidence`, `modelVersion`, `fallbackReason` | Shadow, then a hashed canary vs control | Lift on live data with zero tier violations |
| 9 | Monitoring | `/metrics`, Prometheus, Grafana | Scrape; request, latency, error, confidence, fallback, version, drift; alerts | Dashboard exists; an alert fires in a drill |
| 10 | Retraining | Training job | Weekly schedule plus a drift trigger through stages 2–8 | Two scheduled runs with no hand steps |
| 11 | CI | `inference-service-ci.yml` | mlplatform and voice suites; train → evaluate → load → predict smoke test | Breaking training, artifact format or hashing fails CI |
| 12 | Governance | ADR 005, hash-secret policy | Artifacts treated as personal data: access control, retention, per-child deletion | G6 review recorded |

---

## 11. Fine-tuning

The tile model has no weights to fine-tune; it has counts to keep current.

- **Scheduled retrain with decay (stage 10).** The 90-day half-life already favours recent behaviour, and a weekly retrain keeps every backoff level current.
- **Incremental per-child updates.** The event consumer adds each new tap to the child+board and child counts between full retrains, personalising within hours. This changes what a child sees without a gate run, so it needs the stage 8 guardrails: shadow logging, plus fallback-rate and tier alerts.
- **A future neural model** (for example, a sequence model for next-tile prediction):
  - It follows the same twelve stages, plus fine-tuning from a base model on a dataset version.
  - It stays limited to reordering within tiers.
  - Any ML that changes instructional content enters only through the instructional safety gate, as `source: "ml"`, with a permitted observable target and reviewer approval.

---

## 12. Order of work

> Superseded by the phased plan (Phases 0–4) and decisions D-1 to D-7 in [ML_TARGET_PLAN.md](ML_TARGET_PLAN.md). Kept here as the area-by-area view.

| Step | Work | Closes | Done when |
|---|---|---|---|
| 1 | Capture contract on every tap | Data capture | The schema test fails without candidates, order, version and confidence |
| 2 | Deploy the consumer; dataset versions from `events_raw`; no raw ids | Lineage, Privacy | Same window, same hash; no raw id in any training file |
| 3 | Evaluation reads real candidates and tiers; per-child split; slices | Offline and safety evaluation | A deliberate cross-tier fixture fails the gate |
| 4 | Pinned training image; parameters in the artifact | Reproducibility | Same commit and dataset id give the same artifact hash |
| 5 | Real MLflow registration and delivery by version (AUX-75) | Registry, Delivery, Inference | Re-pinning changes the served version without a restart |
| 6 | Scrape inference and aac metrics; dashboard and alerts | Monitoring | An alert fires in a drill |
| 7 | mlplatform and voice tests in CI; parity smoke test | CI | A PR that breaks training or hashing fails CI |
| 8 | Shadow ranking, then a canary | Online validation | Lift on live data with zero tier violations |
| 9 | Weekly retraining with a drift trigger | Retraining | Two scheduled runs complete with no hand steps |
| 10 | G6 privacy review; artifact access, retention and deletion | Governance | Review recorded; deletion test green |

---

## 13. Evidence index

| Finding | Evidence |
|---|---|
| No candidate set captured | `mlplatform/scripts/bootstrap_events_from_db.py` `tablet_row_to_tap` (fields: `child_id`, `child_id_hash`, `board_id`, `tile_id`, `occurred_at`, `client_event_id`, `catalog_version`); `aac-service/src/inferenceClient.ts` sends `candidateTileIds` only to inference |
| Evaluation with one candidate | `mlplatform/training/train_tile_baseline.py` `taps_to_eval_rows`: `candidates = list(tap.get("candidate_tile_ids") or [actual])` |
| Tier violations hard-coded | `train_tile_baseline.py` `taps_to_eval_rows`: `"tier_violations": 0` |
| Raw child id in the export | `bootstrap_events_from_db.py` `tablet_row_to_tap` returns `"child_id"`; `--json-out` dumps taps as-is |
| Registration is a no-op | `mlplatform/mlflow/registry.py` `promote` (try → `transition_model_version_stage`; except → `local_staging`); no `mlflow` in `mlplatform/requirements.txt`, `pyproject.toml` or `inference-service/requirements.txt` |
| No artifact in the container | `docker-compose.yml` service `inference` (environment only, no volumes); `inference-service/Dockerfile` copies source only; no committed artifacts |
| No reload, no version pin | `inference-service/main.py` `_startup` → `store.load_from_env()`; the `aac-service/src/inferenceClient.ts` request body has no `modelVersion` |
| Not scraped; two gauges | `deploy/observability/prometheus.yml` jobs (alertmanager, otel-collector, otel-collector-internal, voice-service); `inference-service/main.py` `/metrics` |
| Python and dependency drift | `inference-service/Dockerfile` (`python:3.12-slim`), `mlplatform/Dockerfile` (`python:3.11-slim`), requirements with `>=` |
| Tests outside CI | `.github/workflows/inference-service-ci.yml` runs `inference-service/tests` only; `mlplatform/tests` (4) and `voice-service/tests` (2) are in no workflow |
| Gate defects and fixes | `shared/instructional-safety/evaluate.ts`, `gate.ts`, `commit.ts` on `main` and on `fix/aux-90-ml-gate-allowlist` |
| Evaluation bars | `mlplatform/training/eval_tile_baseline.py` `PromotionBars` and `gate` |
| Backoff and confidence | `mlplatform/training/baseline_model.py` (`BACKOFF_CHAIN`, `TileBaselineModel.predict`); `mlplatform/training/confidence.py` (`composite_confidence`) |
| Tier-preserving reorder | `shared/aac-service/reorderTiles.ts` `reorderTilesWithinTiers`; `aac-service/src/routes/boards.ts` (`INFERENCE_CONFIDENCE_THRESHOLD`, default 0.55) |
| OpenAI data flow | `server/routes/registerAssessmentRoutes.ts` (`POST /api/assessment/analyze`: prompt includes scale answers and free-text responses) |
