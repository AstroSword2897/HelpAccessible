# syntax=docker/dockerfile:1
FROM python:3.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    VOICE_DEVICE=cpu \
    VOICE_EMBED_CACHE_DIR=/var/lib/auxel-voice/embeddings \
    COQUI_TOS_AGREED=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential \
        espeak-ng \
        ffmpeg \
        libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

COPY voice-service/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --upgrade pip setuptools wheel \
    && pip install --no-cache-dir \
        torch==2.11.0+cpu \
        torchaudio==2.11.0+cpu \
        --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r requirements.txt

COPY voice-service/main.py voice-service/metrics.py ./

RUN useradd --create-home --uid 10001 auxel \
    && mkdir -p /var/lib/auxel-voice/embeddings \
    && chown -R auxel:auxel /app /var/lib/auxel-voice

USER auxel
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=4)"]

# Keep one process per model/accelerator. Scale with separate containers so each
# worker has explicit resource ownership and Prometheus can observe saturation.
# The token policy (service_auth.py) reads LISTEN_HOST, so it must match the --host below.
ENV LISTEN_HOST=0.0.0.0
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1"]
