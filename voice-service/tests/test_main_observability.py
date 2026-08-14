import unittest
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient

import main


class VoiceObservabilityEndpointTest(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(main.app)

    def test_health_and_metrics_do_not_load_the_model(self) -> None:
        original_tts = main._tts
        main._tts = None
        try:
            health = self.client.get("/health")
            metrics = self.client.get("/metrics")
        finally:
            main._tts = original_tts

        self.assertEqual(health.status_code, 200)
        self.assertFalse(health.json()["model_loaded"])
        self.assertEqual(metrics.status_code, 200)
        self.assertIn("text/plain", metrics.headers["content-type"])
        self.assertIn("voice_tts_model_loaded 0.0", metrics.text)
        self.assertIn("voice_tts_process_resident_memory_bytes", metrics.text)

    def test_postprocess_normalizes_and_trims_buffered_audio(self) -> None:
        waveform = np.array([0.0, 0.0, 0.2, -0.4, 0.0, 0.0], dtype=np.float32)

        processed = main._postprocess_waveform(waveform, sample_rate=20)

        self.assertEqual(processed.shape, (4,))
        self.assertAlmostEqual(float(np.max(np.abs(processed))), 10 ** (-1 / 20), places=6)

    def test_postprocess_keeps_stream_padding_and_supports_kill_switch(self) -> None:
        waveform = np.array([0.0, 0.2, -0.4, 0.0], dtype=np.float32)

        streamed = main._postprocess_waveform(waveform, 24_000, trim_silence=False)
        self.assertEqual(streamed.shape, waveform.shape)

        with patch.dict("os.environ", {"VOICE_POSTPROCESS_AUDIO": "false"}):
            disabled = main._postprocess_waveform(waveform, 24_000)
        self.assertIs(disabled, waveform)

    @patch("main._finish_request")
    def test_stream_is_completed_only_after_all_bytes_are_consumed(self, finish_request) -> None:
        stream = main._instrument_stream(iter((b"AUX1", b"audio")), "synthesize_stream", 1.0, [])

        self.assertEqual(next(stream), b"AUX1")
        finish_request.assert_not_called()
        self.assertEqual(list(stream), [b"audio"])

        finish_request.assert_called_once_with("synthesize_stream", "success", 200, 1.0)

    @patch("main._finish_request")
    def test_closed_stream_is_recorded_as_cancelled(self, finish_request) -> None:
        stream = main._instrument_stream(iter((b"AUX1", b"audio")), "synthesize_stream", 2.0, [])

        self.assertEqual(next(stream), b"AUX1")
        stream.close()

        finish_request.assert_called_once_with("synthesize_stream", "cancelled", 499, 2.0)
