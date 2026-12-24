"""Download the pretrained voice model at install time (owner request 2026-12-08). Nothing is trained.

Run inside the worker's environment:
  - `npm run voice:install` (scripts/start_qwen_voice_service.py --prepare) downloads the checkpoint this machine's
    worker will load;
  - the production image (Dockerfile.qwen) runs it with QWEN_TTS_PREFETCH while building.
Files go to the Hugging Face cache (HF_HOME). Running it again downloads only what is missing.
"""

from __future__ import annotations

import os
import sys
from collections.abc import Callable, Iterable

from model_selection import TORCH_CPU_DEFAULT, TORCH_GPU_DEFAULT, resolve_model_id


def image_prefetch_ids(spec: str) -> list[str]:
    """QWEN_TTS_PREFETCH: "auto" = both PyTorch checkpoints the worker chooses between; else space-separated ids."""
    if spec.strip() == "auto":
        return [TORCH_GPU_DEFAULT, TORCH_CPU_DEFAULT]
    return spec.split()


def prefetch(model_ids: Iterable[str], *, download: Callable[[str], str]) -> dict[str, str]:
    """Download each model once; returns where each is stored. A failed download stops the install."""
    paths: dict[str, str] = {}
    for model_id in model_ids:
        if model_id in paths:
            continue
        try:
            paths[model_id] = download(model_id)
        except Exception as error:  # the install must say what failed, not continue without a model
            raise SystemExit(f"could not download the voice model {model_id}: {error}") from error
    return paths


def _cuda_available() -> bool:
    try:
        import torch
    except ImportError:
        return False
    return bool(torch.cuda.is_available())


def _models_for_this_machine() -> list[str]:
    spec = os.environ.get("QWEN_TTS_PREFETCH", "").strip()
    if spec:
        return image_prefetch_ids(spec)
    backend = os.environ.get("QWEN_TTS_BACKEND", "mlx").strip().lower()
    cuda = backend == "torch" and _cuda_available()
    return [resolve_model_id(backend, cuda_available=cuda, env=os.environ)]


def main() -> None:
    from huggingface_hub import snapshot_download

    for model_id, path in prefetch(_models_for_this_machine(), download=lambda repo_id: snapshot_download(repo_id=repo_id)).items():
        print(f"voice model ready: {model_id} ({path})", flush=True)


if __name__ == "__main__":
    sys.exit(main())
