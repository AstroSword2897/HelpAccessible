import unittest

from prometheus_client import CollectorRegistry

from metrics import VoiceMetrics, render_metrics_text


class VoiceMetricsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.metrics = VoiceMetrics(registry=CollectorRegistry())

    def test_exposes_valid_request_and_model_metrics(self) -> None:
        self.metrics.request_started("synthesize")
        self.metrics.request_finished("synthesize", "success", 200, 3.0)
        self.metrics.record_model_operation(
            operation="synthesis",
            mode="buffered",
            outcome="success",
            duration_seconds=1.5,
            queue_wait_seconds=0.02,
        )
        self.metrics.record_generated_audio(
            mode="buffered",
            input_characters=12,
            audio_seconds=2.0,
            inference_seconds=1.5,
        )
        self.metrics.embedding_cache_total.labels(cache="reference", result="hit").inc()
        self.metrics.set_model_loaded(
            model="tts_models/multilingual/multi-dataset/xtts_v2",
            device="mps",
            loaded=True,
            engine_version="0.22.0",
            parameter_count=467_000_000,
        )
        self.metrics.update_process_metrics()

        text = render_metrics_text(self.metrics)

        self.assertIn(
            'voice_tts_requests_total{endpoint="synthesize",outcome="success",'
            'status_code="200"} 1.0',
            text,
        )
        self.assertIn("voice_tts_request_duration_seconds_bucket", text)
        self.assertIn('le="+Inf"', text)
        self.assertIn("voice_tts_inference_duration_seconds", text)
        self.assertIn("voice_tts_inference_queue_wait_seconds", text)
        self.assertIn("voice_tts_real_time_factor", text)
        self.assertIn("voice_tts_generated_audio_seconds_total", text)
        self.assertIn("voice_tts_embedding_cache_total", text)
        self.assertIn("voice_tts_model_info", text)
        self.assertIn("voice_tts_model_parameters", text)
        self.assertIn("voice_tts_process_resident_memory_bytes", text)

    def test_active_request_returns_to_zero_after_completion(self) -> None:
        self.metrics.request_started("synthesize_stream")
        self.metrics.request_finished("synthesize_stream", "cancelled", 499, 0.5)

        text = render_metrics_text(self.metrics)

        self.assertIn(
            'voice_tts_active_requests{endpoint="synthesize_stream"} 0.0',
            text,
        )
        self.assertIn('outcome="cancelled",status_code="499"', text)

    def test_metrics_do_not_accept_or_expose_voice_content(self) -> None:
        self.metrics.record_generated_audio(
            mode="stream",
            input_characters=len("private phrase"),
            audio_seconds=1.0,
            inference_seconds=0.5,
        )
        text = render_metrics_text(self.metrics)

        self.assertNotIn("private phrase", text)
        self.assertNotIn("enrollment_id", text.lower())
