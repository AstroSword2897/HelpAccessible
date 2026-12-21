"""Which pretrained Qwen3-TTS checkpoint the worker loads.

One place for the choice, so the install step (prefetch_model.py) downloads exactly what qwen_main.py loads.
The checkpoints are used as published; nothing here or anywhere in the worker trains them.
"""

from __future__ import annotations

from collections.abc import Mapping

MLX_DEFAULT = "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit"
TORCH_GPU_DEFAULT = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"
TORCH_CPU_DEFAULT = "Qwen/Qwen3-TTS-12Hz-0.6B-Base"


def resolve_model_id(backend: str, *, cuda_available: bool, env: Mapping[str, str]) -> str:
    """QWEN_TTS_MODEL when set; otherwise the backend's default (PyTorch: 1.7B on a GPU, 0.6B on CPU)."""
    configured = env.get("QWEN_TTS_MODEL", "").strip()
    if configured:
        return configured
    if backend == "mlx":
        return MLX_DEFAULT
    if backend == "torch":
        return TORCH_GPU_DEFAULT if cuda_available else TORCH_CPU_DEFAULT
    raise ValueError(f"backend must be mlx or torch, got {backend!r}")
