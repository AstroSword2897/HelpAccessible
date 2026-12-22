# Voice-cloning microservice (optional)

This directory is a **standalone Python service** that implements the stack described in **[docs/VOICE_COQUI_STACK.md](../docs/VOICE_COQUI_STACK.md)**:

- **Coqui TTS** with **XTTS v2** (pretrained multilingual voice cloning)
- **FastAPI** + **uvicorn**
- **`POST /synthesize`** — full `audio/wav`
- **`POST /synthesize/stream`** — `AUX1`-framed sentence WAVs (see **[docs/VOICE_ELITE.md](../docs/VOICE_ELITE.md)**)

Both match **`server/voiceTtsProxy.ts`**.

Two isolated runtimes implement that contract. Keep them in separate virtual environments because
their Transformers dependencies are incompatible:

- `main.py`: legacy Coqui XTTS runtime and rollback path.
- `qwen_main.py`: recommended cross-platform Qwen3-TTS runtime. It uses MLX on Apple Silicon and
  the official PyTorch runtime elsewhere, while keeping the same enrollment and synthesis API.

In development, the main AuXel server starts this Python worker in the background.
One command starts both services:

```bash
npm run dev
```

**Installing (2026-12-08):** `npm run voice:install` runs `scripts/start_qwen_voice_service.py --prepare`. It
creates the backend's virtual environment, installs its dependencies, downloads the pretrained model with
`huggingface_hub.snapshot_download` into the Hugging Face cache (`HF_HOME`, default `~/.cache/huggingface`), and exits.
It starts no server. The model is used as published: **nothing is trained or fine-tuned**, here or at runtime;
enrollment stores a voice embedding only. Running it again re-checks the cache and downloads only missing files.

Without that step, the first run creates the same environment, and the model downloads on the first synthesis
request, so it can take several minutes. The web app remains available during this work and
continues without cloned voice if setup fails. Later runs reuse that environment and model cache. An
already-running worker is reused only when its Qwen identity and service token both validate. Node stops
only workers it launches; an externally managed worker remains the developer's responsibility. Set
`VOICE_AUTO_START_QWEN=0` to manage the local worker manually.

Production never spawns a local model. Configure `VOICE_TTS_SERVICE_URL` with the private deployed
GPU-service URL and provide `VOICE_SERVICE_TOKEN` through the deployment secret manager.
The checked-in `voice-service/Dockerfile.qwen` packages that worker, and downloads the model while the image is
built (`QWEN_TTS_PREFETCH`, default the two PyTorch checkpoints the worker chooses between: 1.7B with a GPU, 0.6B
without) into `/opt/auxel-voice/models`, outside the `/var/lib/auxel-voice` data volume. A started container then
loads it from the image instead of downloading it. The Compose `app` profile starts
it as the private `voice` service and waits for its health check; on another hosting platform, deploy
that image as a separate GPU service and set the Node service URL to its private address.

## Recommended local runtime

Normally `npm run dev` selects the backend, handles startup, and generates an internal development
service token. For manual worker management on macOS, Linux, or Windows:

```bash
export VOICE_SERVICE_TOKEN='replace-with-a-local-secret-at-least-16-characters'
python scripts/start_qwen_voice_service.py
```

Backend selection:

| Host | Backend | Default checkpoint | Practical expectation |
|------|---------|--------------------|-----------------------|
| Apple Silicon macOS | MLX/Metal | 1.7B 8-bit | Recommended local experience |
| Linux/Windows with NVIDIA CUDA | PyTorch/CUDA | 1.7B | Recommended non-Apple experience |
| Intel macOS or CPU-only Linux/Windows | PyTorch/CPU | 0.6B | Functional but substantially slower |

The model does not run inside a phone, tablet browser, or low-memory device. Those clients use the
normal app while synthesis runs on the configured server or cloud GPU worker.

Set the same token and `VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080` on the Node app. Existing XTTS
enrollment IDs intentionally do not resolve in Qwen, so re-enroll once through Configuration. The
wizard sends every clip with the exact prompted phrase; Qwen stores one bounded reference WAV and
its matching transcript, not the generated speech or phrase requests.

Optional Qwen settings:

| Variable | Default | Purpose |
|----------|---------|---------|
| `QWEN_TTS_MODEL` | Backend-specific | Override the checkpoint. MLX uses the 1.7B 8-bit model; CUDA uses the official 1.7B model; CPU uses the official 0.6B model. |
| `QWEN_VOICE_VENV_DIR` | Backend-specific | Override the isolated environment path (`.venv-qwen-voice` for MLX, `.venv-qwen-voice-torch` otherwise). |
| `QWEN_TTS_BACKEND` | `auto` | `mlx` or `torch`; normally selected from the host platform |
| `VOICE_EMBED_CACHE_DIR` | `voice-service/cache/embeddings` | Enrollment reference/metadata storage |
| `VOICE_AUTO_START_QWEN` | `1` in development | Set `0` to prevent the Node app from starting or discovering the local worker |
| `VOICE_QWEN_STARTUP_TIMEOUT_MS` | `1800000` | Readiness timeout (1 second to 1 hour); progress is logged every 30 seconds |
| `QWEN_VOICE_LAUNCHER` | `<repo>/scripts/start_qwen_voice_service.py` | Override the launcher path for unusual monorepo or bundled layouts |
| `AUXEL_REPO_ROOT` | Auto-detected | Explicit repository root for IDEs that run the app from an isolated scratch directory |

Loopback-only auto-start uses a shared development credential so multiple IDE previews can reuse one
worker. It is never used in production. To call the worker directly from curl, bind beyond loopback, or
use another local tool, set `VOICE_SERVICE_TOKEN` explicitly and send that value in the
`X-Auxel-Service-Token` header.

## Quick start (GPU machine)

Coqui **TTS requires Python 3.11** (not 3.12+). From the repo root:

```bash
# 1. Python 3.11 (macOS Homebrew example)
brew install python@3.11

# 2. Virtualenv + dev tooling (ruff, mypy, pylint, radon, xenon)
/opt/homebrew/bin/python3.11 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -U pip setuptools wheel
pip install -r requirements-dev.txt

# 3. Voice runtime (torch, Coqui TTS, FastAPI — multi-GB download on first run)
pip install -r voice-service/requirements.txt

# 4. Start service
cd voice-service
uvicorn main:app --host 0.0.0.0 --port 8080
```

Static analysis (from repo root, with venv active):

```bash
ruff check voice-service --fix && ruff format voice-service && mypy . \
  && pylint voice-service/main.py && radon cc voice-service -s && xenon voice-service --max-absolute B
```

Legacy layout (venv inside `voice-service/` only):

```bash
cd voice-service
python3.11 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8080
```

First run may **download multi‑GB models** — ensure disk and network.

## Container runtime

The optional Compose profile builds a one-worker Qwen image, persists model/enrollment artifacts, and lets Prometheus scrape the worker over the private Compose network:

```bash
docker compose --profile voice build voice
docker compose --profile voice up -d voice prometheus grafana alertmanager
```

The Compose `app` profile sets `VOICE_TTS_SERVICE_URL=http://voice:8080` automatically and waits for
the worker. The image uses CUDA when PyTorch can see an NVIDIA GPU and otherwise uses the smaller,
slow CPU checkpoint. Expose a GPU to the container using the deployment platform's NVIDIA runtime,
retain one worker per GPU/model, and apply memory/CPU/GPU limits in production.

## Environment

| Variable | Default | Purpose |
|----------|---------|---------|
| `XTTS_MODEL` | `tts_models/multilingual/multi-dataset/xtts_v2` | Coqui model id |
| `TTS_LANGUAGE` | `en` | XTTS language code for generation |
| `VOICE_DEVICE` | `auto` | `auto` (CUDA → MPS → CPU), or force `cuda` / `mps` / `cpu` |
| `VOICE_EMBED_CACHE` | `1` | Set `0` to disable on-disk speaker latent cache |
| `VOICE_ENROLL_GPT_COND_SECONDS` | `30` | Seconds of combined prompted speech used for XTTS enrollment conditioning (clamped to 6–30) |
| `VOICE_EMBED_CACHE_DIR` | `cache/embeddings` | Cache directory (under `voice-service/`) |
| `VOICE_POSTPROCESS_AUDIO` | `1` | Set `0` to disable output peak normalization and buffered edge-silence trimming |
| `VOICE_SERVICE_TOKEN` | — | Required. Shared secret the Node app sends as `X-Auxel-Service-Token` on `/enroll`, `/enrollments/handle`, `/synthesize`, `/synthesize/stream` and `/warmup` (min 16 chars). Without it the service refuses to start, except locally with `AUXEL_ALLOW_UNAUTHENTICATED_SERVICES=1` on a loopback `LISTEN_HOST` outside production |
| `LISTEN_HOST` | `127.0.0.1` | Bind address the token policy checks; the start script sets it from `VOICE_BIND_HOST`, the image sets `0.0.0.0` |
| `VOICE_BIND_HOST` | `127.0.0.1` | Uvicorn bind address used by the start script |
| `VOICE_PORT` | `8080` | Uvicorn port used by the start script |
| `VOICE_SKIP_INSTALL` | `0` | Set `1` only in an immutable image to skip the startup dependency check |
| `PYTORCH_ENABLE_MPS_FALLBACK` | `1` (via start script) | On Apple Silicon, fall back to CPU for unsupported ops |

### Apple Silicon (M3 Pro)

CUDA is not available. With `VOICE_DEVICE=auto`, the service uses **Metal (MPS)**:

```bash
./scripts/start-voice-service.sh
curl -s http://127.0.0.1:8080/health
# {"ok":true,"device":"mps","mps":true,"cuda":false,...}
```


## Contract

- **Request**: `multipart/form-data` with `text`, `speaker_wav`, and optional prosody fields: `speed`, `temperature`, `length_penalty`, `repetition_penalty`, `top_k`, `top_p`, `emotion` (`neutral` \| `happy` \| `serious`). The Node app forwards the enrolled sample from storage.
- **`POST /synthesize` response**: `audio/wav` body.
- **`POST /synthesize/stream` response**: `application/octet-stream` — magic `AUX1` + repeated length-prefixed WAV chunks.

The enrollment wizard records eight prompted phrases. `/enroll` validates every clip, then passes
all references to XTTS in one conditioning operation. XTTS averages speaker embeddings across the
references and builds chunked GPT conditioning from up to 30 seconds of their combined speech.
Re-record clips rejected as too quiet, clipped, shorter than 1.5 seconds, or longer than 15 seconds.

## Health

`GET /health` — reports reachability, selected device, service version, and whether the model is loaded. It does not cold-load the model.

`GET /metrics` — Prometheus exposition endpoint. It never includes input text, speaker filenames, child IDs, or enrollment IDs. The provisioned **AuXel Voice Service** Grafana dashboard covers:

- request rate, outcomes, active work, and end-to-end p50/p95/p99 latency;
- model load, conditioning, synthesis, and inference-queue latency;
- streaming time-to-first-audio and completed/cancelled streams;
- generated audio, input character volume, chunks, and real-time factor;
- reference/enrollment cache hit ratios;
- process CPU/RSS and CUDA/MPS memory when available.

## Manual observability test

Start the worker in terminal 1. The script now repairs an incomplete existing venv instead of assuming it is usable:

```bash
./scripts/start-voice-service.sh
```

In terminal 2, verify the lightweight endpoints before downloading/loading XTTS:

```bash
curl -fsS http://127.0.0.1:8080/health | python3 -m json.tool
curl -fsS http://127.0.0.1:8080/metrics | grep '^voice_tts_model_loaded'
```

Start the local observability stack, then check the Prometheus target and dashboard:

```bash
docker compose up -d prometheus grafana alertmanager
open http://127.0.0.1:9090/targets
open http://127.0.0.1:3001/d/auxel-voice/auxel-voice-service
```

The `voice-service` Prometheus target must be **UP**. On Linux, a host process bound to `127.0.0.1` may not be reachable from Docker; bind it to an explicitly firewalled interface with `VOICE_BIND_HOST=0.0.0.0` or deploy the worker and Prometheus on a private service network.

To test a real synthesis without the app proxy, use a consented, non-sensitive WAV reference:

```bash
curl -fS -o /tmp/auxel-test.wav \
  -F 'text=Hello, this is a voice observability test.' \
  -F 'speaker_wav=@/absolute/path/to/reference.wav;type=audio/wav' \
  http://127.0.0.1:8080/synthesize
```

Then refresh Grafana. **Requests / min**, **Request p95**, **Model loaded**, model-operation latency, audio volume, and real-time factor should populate. A second request with the same WAV should increase the `reference` embedding-cache hit ratio.

## Production notes

- Run behind TLS; do not expose without auth — the main app’s `/api/voice/speak` already requires a session.
- Keep `/metrics` on the private monitoring network; it is intentionally unauthenticated for Prometheus scraping.
- Run one Uvicorn worker per loaded model/accelerator. The process serializes model operations to protect Coqui state and exposes queue wait so capacity pressure is visible.
- Scale with multiple GPU workers and a queue (Redis, etc.) per [docs/VOICE_COQUI_STACK.md](../docs/VOICE_COQUI_STACK.md).

## Tests

Run them with pytest from this directory: `python -m pytest tests -v`. CI does the same
(`.github/workflows/voice-service-ci.yml`) with the CPU build of torch. `unittest discover` is not enough:
the Qwen tests are plain pytest functions (parametrize, `tmp_path`, `monkeypatch`) that unittest never
collects. Expected today: `43 passed, 26 subtests passed` (the 43 include the 11 Qwen tests; the 26 are
unittest subtests in the existing TestCase classes).
