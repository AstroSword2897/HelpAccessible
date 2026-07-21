# Coqui XTTS voice microservice (optional)

This directory is a **standalone Python service** that implements the stack described in **[docs/VOICE_COQUI_STACK.md](../docs/VOICE_COQUI_STACK.md)**:

- **Coqui TTS** with **XTTS v2** (pretrained multilingual voice cloning)
- **FastAPI** + **uvicorn**
- **`POST /synthesize`** — full `audio/wav`
- **`POST /synthesize/stream`** — `AUX1`-framed sentence WAVs (see **[docs/VOICE_ELITE.md](../docs/VOICE_ELITE.md)**)

Both match **`server/voiceTtsProxy.ts`**.

The main AuXel server does **not** run Python. Set:

```bash
export VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080
```

Then start this service and use **Speak → Server** mode on the tablet (after consent + voice sample upload).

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

## Environment

| Variable | Default | Purpose |
|----------|---------|---------|
| `XTTS_MODEL` | `tts_models/multilingual/multi-dataset/xtts_v2` | Coqui model id |
| `TTS_LANGUAGE` | `en` | XTTS language code for generation |
| `VOICE_DEVICE` | `auto` | `auto` (CUDA → MPS → CPU), or force `cuda` / `mps` / `cpu` |
| `VOICE_EMBED_CACHE` | `1` | Set `0` to disable on-disk speaker latent cache |
| `VOICE_EMBED_CACHE_DIR` | `cache/embeddings` | Cache directory (under `voice-service/`) |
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

## Health

`GET /health` — returns `{ ok, cuda }` so you can verify GPU visibility from inside the container/VM.

## Production notes

- Run behind TLS; do not expose without auth — the main app’s `/api/voice/speak` already requires a session.
- Scale with multiple GPU workers and a queue (Redis, etc.) per [docs/VOICE_COQUI_STACK.md](../docs/VOICE_COQUI_STACK.md).
