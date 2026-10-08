"""Prometheus metrics for the standalone voice worker.

Metric labels are deliberately limited to small, predefined sets. Voice text,
speaker identifiers, enrollment identifiers, and filenames must never appear in
Prometheus because they are both sensitive and unbounded.
"""

from __future__ import annotations

import psutil
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    REGISTRY,
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
)

REQUEST_BUCKETS = (0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8, 15, 30, 60, 120, 300, 600, 900)
INFERENCE_BUCKETS = (0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8, 15, 30, 60, 120, 300)
QUEUE_BUCKETS = (0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10)
ENROLLMENT_OUTCOMES = ("success", "client_error", "server_error")
REAL_TIME_FACTOR_BUCKETS = (0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 20)


class VoiceMetrics:  # pylint: disable=too-many-instance-attributes
    """Owns the voice worker's bounded-cardinality Prometheus collectors."""

    def __init__(self, registry: CollectorRegistry = REGISTRY) -> None:
        self.registry = registry
        self.requests_total = Counter(
            "voice_tts_requests_total",
            "Completed voice worker requests.",
            ("endpoint", "outcome", "status_code"),
            registry=registry,
        )
        self.request_duration_seconds = Histogram(
            "voice_tts_request_duration_seconds",
            "End-to-end voice request latency, including streamed response generation.",
            ("endpoint", "outcome"),
            buckets=REQUEST_BUCKETS,
            registry=registry,
        )
        self.active_requests = Gauge(
            "voice_tts_active_requests",
            "Voice requests currently executing or streaming.",
            ("endpoint",),
            registry=registry,
        )
        self.inferences_total = Counter(
            "voice_tts_inferences_total",
            "Model operations by operation, mode, and outcome.",
            ("operation", "mode", "outcome"),
            registry=registry,
        )
        self.inference_duration_seconds = Histogram(
            "voice_tts_inference_duration_seconds",
            "Model operation latency in seconds.",
            ("operation", "mode", "outcome"),
            buckets=INFERENCE_BUCKETS,
            registry=registry,
        )
        self.inference_queue_wait_seconds = Histogram(
            "voice_tts_inference_queue_wait_seconds",
            "Time spent waiting for exclusive access to the model.",
            ("operation", "mode"),
            buckets=QUEUE_BUCKETS,
            registry=registry,
        )
        self.enrollment_duration_seconds = Histogram(
            "voice_tts_enrollment_duration_seconds",
            "End-to-end enrollment latency in seconds. outcome: success, client_error (4xx: the "
            "request or its audio was rejected), server_error (5xx or an unexpected exception).",
            ("outcome",),
            buckets=REQUEST_BUCKETS,
            registry=registry,
        )
        # Create every outcome at 0 now. A labelled series that first appears at 1 hides that
        # first enrollment from rate()/increase(), and enrollments are rare.
        for outcome in ENROLLMENT_OUTCOMES:
            self.enrollment_duration_seconds.labels(outcome=outcome)
        self.embedding_cache_total = Counter(
            "voice_tts_embedding_cache_total",
            "Speaker embedding cache lookups.",
            ("cache", "result"),
            registry=registry,
        )
        self.time_to_first_audio_seconds = Histogram(
            "voice_tts_time_to_first_audio_seconds",
            "Time from request start until the first complete audio chunk is ready.",
            ("mode",),
            buckets=REQUEST_BUCKETS,
            registry=registry,
        )
        self.generated_audio_seconds_total = Counter(
            "voice_tts_generated_audio_seconds_total",
            "Total duration of successfully generated audio.",
            ("mode",),
            registry=registry,
        )
        self.input_characters_total = Counter(
            "voice_tts_input_characters_total",
            "Total input characters sent to successful model inference.",
            ("mode",),
            registry=registry,
        )
        self.stream_chunks_total = Counter(
            "voice_tts_stream_chunks_total",
            "Complete audio chunks produced by streaming synthesis.",
            registry=registry,
        )
        self.real_time_factor = Histogram(
            "voice_tts_real_time_factor",
            "Inference seconds divided by generated audio seconds; lower is faster.",
            ("mode",),
            buckets=REAL_TIME_FACTOR_BUCKETS,
            registry=registry,
        )
        self.model_loads_total = Counter(
            "voice_tts_model_loads_total",
            "Voice model load attempts.",
            ("outcome",),
            registry=registry,
        )
        self.model_load_duration_seconds = Histogram(
            "voice_tts_model_load_duration_seconds",
            "Voice model cold-load latency.",
            ("outcome",),
            buckets=REQUEST_BUCKETS,
            registry=registry,
        )
        self.model_loaded = Gauge(
            "voice_tts_model_loaded",
            "Whether this worker currently has a model loaded.",
            registry=registry,
        )
        self.model_info = Gauge(
            "voice_tts_model_info",
            "Static information about the configured model and active device.",
            ("model", "device", "engine_version"),
            registry=registry,
        )
        self.model_parameters = Gauge(
            "voice_tts_model_parameters",
            "Number of parameters in the loaded voice model.",
            ("model",),
            registry=registry,
        )
        self.device_memory_bytes = Gauge(
            "voice_tts_device_memory_bytes",
            "Accelerator memory reported by PyTorch.",
            ("device", "kind"),
            registry=registry,
        )
        self.process_resident_memory_bytes = Gauge(
            "voice_tts_process_resident_memory_bytes",
            "Resident memory used by the voice worker process.",
            registry=registry,
        )
        self.process_cpu_seconds = Gauge(
            "voice_tts_process_cpu_seconds",
            "Cumulative user and system CPU seconds used by the voice worker.",
            registry=registry,
        )
        self.model_loaded.set(0)

    def request_started(self, endpoint: str) -> None:
        self.active_requests.labels(endpoint=endpoint).inc()

    def request_finished(
        self,
        endpoint: str,
        outcome: str,
        status_code: int,
        duration_seconds: float,
    ) -> None:
        self.active_requests.labels(endpoint=endpoint).dec()
        self.requests_total.labels(
            endpoint=endpoint,
            outcome=outcome,
            status_code=str(status_code),
        ).inc()
        self.request_duration_seconds.labels(endpoint=endpoint, outcome=outcome).observe(
            duration_seconds
        )

    def record_model_operation(
        self,
        operation: str,
        mode: str,
        outcome: str,
        duration_seconds: float,
        queue_wait_seconds: float,
    ) -> None:
        self.inferences_total.labels(operation=operation, mode=mode, outcome=outcome).inc()
        self.inference_duration_seconds.labels(
            operation=operation,
            mode=mode,
            outcome=outcome,
        ).observe(duration_seconds)
        self.inference_queue_wait_seconds.labels(operation=operation, mode=mode).observe(
            queue_wait_seconds
        )

    def record_generated_audio(
        self,
        *,
        mode: str,
        input_characters: int,
        audio_seconds: float,
        inference_seconds: float,
    ) -> None:
        self.input_characters_total.labels(mode=mode).inc(input_characters)
        self.generated_audio_seconds_total.labels(mode=mode).inc(audio_seconds)
        if audio_seconds > 0:
            self.real_time_factor.labels(mode=mode).observe(inference_seconds / audio_seconds)

    def set_model_loaded(
        self,
        *,
        model: str,
        device: str,
        loaded: bool,
        engine_version: str = "unknown",
        parameter_count: int | None = None,
    ) -> None:
        self.model_loaded.set(1 if loaded else 0)
        if loaded:
            self.model_info.labels(
                model=model,
                device=device,
                engine_version=engine_version,
            ).set(1)
            if parameter_count is not None:
                self.model_parameters.labels(model=model).set(parameter_count)

    def update_process_metrics(self) -> None:
        process = psutil.Process()
        cpu_times = process.cpu_times()
        self.process_resident_memory_bytes.set(process.memory_info().rss)
        self.process_cpu_seconds.set(cpu_times.user + cpu_times.system)

    def render(self) -> bytes:
        return generate_latest(self.registry)

    @staticmethod
    def content_type() -> str:
        return CONTENT_TYPE_LATEST


metrics = VoiceMetrics()


def render_metrics_text(instance: VoiceMetrics | None = None) -> str:
    return (instance or metrics).render().decode("utf-8")
