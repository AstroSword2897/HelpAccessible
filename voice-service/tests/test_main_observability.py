import os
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


def _enrollment_count(client: TestClient, outcome: str) -> float:
    prefix = f'voice_tts_enrollment_duration_seconds_count{{outcome="{outcome}"}} '
    lines = [line for line in client.get("/metrics").text.splitlines() if line.startswith(prefix)]
    assert len(lines) == 1, f"expected one {outcome} series, got {lines}"
    return float(lines[0][len(prefix):])


class EnrollmentOutcomeTest(unittest.TestCase):
    """Rejected requests are client_error; anything that is the service's fault is server_error (AUX-60)."""

    def setUp(self) -> None:
        # /enroll requires the service token (VERIFY-2); these tests are about outcomes, not auth.
        token = "voice-test-token-0123456789"
        env = patch.dict("os.environ", {"VOICE_SERVICE_TOKEN": token})
        env.start()
        self.addCleanup(env.stop)
        self.client = TestClient(
            main.app, raise_server_exceptions=False, headers={"x-auxel-service-token": token}
        )

    def _counts(self) -> dict[str, float]:
        return {outcome: _enrollment_count(self.client, outcome) for outcome in ("client_error", "server_error")}

    def _clips(self, count: int) -> list[tuple[str, tuple[str, bytes, str]]]:
        return [("speaker_wav", (f"clip{i}.wav", os.urandom(2048), "audio/wav")) for i in range(count)]

    def test_too_many_clips_is_a_client_error(self) -> None:
        before = self._counts()

        response = self.client.post("/enroll", files=self._clips(13))

        self.assertEqual(response.status_code, 400)
        after = self._counts()
        self.assertEqual(after["client_error"] - before["client_error"], 1)
        self.assertEqual(after["server_error"], before["server_error"])

    @patch("main.is_xtts", return_value=False)
    @patch("main.get_tts", return_value=object())
    def test_a_model_that_cannot_enroll_is_a_server_error_though_the_api_says_422(self, _tts, _xtts) -> None:
        before = self._counts()

        response = self.client.post("/enroll", files=self._clips(1))

        self.assertEqual(response.status_code, 422)
        after = self._counts()
        self.assertEqual(after["server_error"] - before["server_error"], 1)
        self.assertEqual(after["client_error"], before["client_error"])

    @patch("main.get_tts", side_effect=RuntimeError("model failed to load"))
    def test_an_unexpected_exception_is_a_server_error(self, _tts) -> None:
        before = self._counts()

        response = self.client.post("/enroll", files=self._clips(1))

        self.assertEqual(response.status_code, 500)
        self.assertEqual(self._counts()["server_error"] - before["server_error"], 1)
