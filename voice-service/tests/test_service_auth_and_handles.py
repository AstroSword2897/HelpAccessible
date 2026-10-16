"""VERIFY-2: the voice service requires the service token on data routes, fails closed at boot, and
speak requests use single-use enrollment handles instead of enrollment ids."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import main
import service_auth

TOKEN = "voice-test-token-0123456789"
HEADER = "x-auxel-service-token"
VALID = "0123456789abcdef" * 4
PROTECTED = [("/warmup", {}), ("/enroll", {}), ("/synthesize", {"text": "hi"}), ("/synthesize/stream", {"text": "hi"})]


class ServiceTokenTest(unittest.TestCase):
    def setUp(self) -> None:
        env = patch.dict("os.environ", {"VOICE_SERVICE_TOKEN": TOKEN}, clear=False)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("AUXEL_ALLOW_UNAUTHENTICATED_SERVICES", None)
        self.client = TestClient(main.app, raise_server_exceptions=False)

    def test_data_routes_reject_missing_or_wrong_token(self) -> None:
        for path, data in PROTECTED + [("/enrollments/handle", None)]:
            for headers in ({}, {HEADER: "x" * len(TOKEN)}, {HEADER: ""}):
                with self.subTest(path=path, headers=headers):
                    if path == "/enrollments/handle":
                        res = self.client.post(path, json={"enrollment_id": VALID}, headers=headers)
                    else:
                        res = self.client.post(path, data=data, headers=headers)
                    self.assertEqual(res.status_code, 401)

    def test_probes_stay_open(self) -> None:
        self.assertEqual(self.client.get("/health").status_code, 200)
        self.assertEqual(self.client.get("/metrics").status_code, 200)

    def test_boot_policy_fails_closed(self) -> None:
        with self.assertRaises(RuntimeError):
            service_auth.assert_service_token_policy(None, "0.0.0.0", {})
        with self.assertRaises(RuntimeError):
            service_auth.assert_service_token_policy("short", "0.0.0.0", {})
        with self.assertRaises(RuntimeError):
            service_auth.assert_service_token_policy(
                None, "127.0.0.1", {"AUXEL_ALLOW_UNAUTHENTICATED_SERVICES": "1", "LISTEN_HOST": "127.0.0.1", "NODE_ENV": "production"}
            )
        self.assertEqual(
            service_auth.assert_service_token_policy(
                None, "127.0.0.1", {"AUXEL_ALLOW_UNAUTHENTICATED_SERVICES": "1", "LISTEN_HOST": "127.0.0.1"}
            ),
            "unauthenticated-dev",
        )
        self.assertEqual(service_auth.assert_service_token_policy(TOKEN, "0.0.0.0", {}), "token")


class EnrollmentHandleTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        env = patch.dict(
            "os.environ", {"VOICE_SERVICE_TOKEN": TOKEN, "VOICE_EMBED_CACHE_DIR": str(Path(self._tmp.name) / "cache")}
        )
        env.start()
        self.addCleanup(env.stop)
        main._handles.clear()
        self.client = TestClient(main.app, raise_server_exceptions=False, headers={HEADER: TOKEN})

    def _enroll(self, enrollment_id: str = VALID) -> None:
        main._enrollment_cache_path(enrollment_id).write_bytes(b"x")

    def test_issues_a_handle_only_for_a_known_enrollment(self) -> None:
        self.assertEqual(self.client.post("/enrollments/handle", json={"enrollment_id": VALID}).status_code, 404)
        self.assertEqual(self.client.post("/enrollments/handle", json={"enrollment_id": "../../etc/x"}).status_code, 404)
        self._enroll()
        res = self.client.post("/enrollments/handle", json={"enrollment_id": VALID})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertNotIn(VALID, res.text)
        self.assertGreaterEqual(len(body["handle"]), 40)
        self.assertEqual(body["expires_in"], 60)

    def test_handle_is_single_use_and_never_reused(self) -> None:
        self._enroll()
        handle = self.client.post("/enrollments/handle", json={"enrollment_id": VALID}).json()["handle"]
        other = self.client.post("/enrollments/handle", json={"enrollment_id": VALID}).json()["handle"]
        self.assertNotEqual(handle, other)
        self.assertEqual(main._consume_handle(handle), VALID)
        self.assertIsNone(main._consume_handle(handle))

    def test_expired_handle_is_rejected(self) -> None:
        self._enroll()
        handle = self.client.post("/enrollments/handle", json={"enrollment_id": VALID}).json()["handle"]
        with patch("main.time.monotonic", return_value=main.time.monotonic() + main.HANDLE_TTL_SECONDS + 1):
            self.assertIsNone(main._consume_handle(handle))

    def test_synthesis_refuses_raw_ids_and_unknown_handles(self) -> None:
        raw = self.client.post("/synthesize", data={"text": "hi", "enrollment_id": VALID})
        self.assertEqual(raw.status_code, 400)
        unknown = self.client.post("/synthesize", data={"text": "hi", "enrollment_handle": "not-a-real-handle"})
        self.assertEqual(unknown.status_code, 404)
        stream_raw = self.client.post("/synthesize/stream", data={"text": "hi", "enrollment_id": VALID})
        self.assertEqual(stream_raw.status_code, 400)

    def test_a_handle_is_consumed_even_when_synthesis_then_fails(self) -> None:
        self._enroll()
        handle = self.client.post("/enrollments/handle", json={"enrollment_id": VALID}).json()["handle"]
        with patch("main.get_tts", side_effect=RuntimeError("model failed to load")):
            self.client.post("/synthesize", data={"text": "hi", "enrollment_handle": handle})
        self.assertIsNone(main._consume_handle(handle))


if __name__ == "__main__":
    unittest.main()
