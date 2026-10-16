"""S3-4: account deletion removes a child's voice embeddings (enrollment and reference latents)."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import main

TOKEN = "voice-test-token-0123456789"
HEADER = "x-auxel-service-token"
ENROLLMENT = "0123456789abcdef" * 4
REFERENCE = "fedcba9876543210" * 4
OTHER = "a" * 64


class EmbeddingDeleteTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.cache = Path(self._tmp.name) / "cache"
        env = patch.dict(
            "os.environ", {"VOICE_SERVICE_TOKEN": TOKEN, "VOICE_EMBED_CACHE_DIR": str(self.cache)}
        )
        env.start()
        self.addCleanup(env.stop)
        self.client = TestClient(main.app, raise_server_exceptions=False, headers={HEADER: TOKEN})

    def _write(self) -> tuple[Path, Path, Path]:
        enrollment = main._enrollment_cache_path(ENROLLMENT)
        reference = main._cache_path(REFERENCE)
        other = main._enrollment_cache_path(OTHER)
        for path in (enrollment, reference, other):
            path.write_bytes(b"latents")
        return enrollment, reference, other

    def test_deletes_the_named_enrollment_and_reference_and_nothing_else(self) -> None:
        enrollment, reference, other = self._write()
        res = self.client.post(
            "/embeddings/delete",
            json={"enrollment_ids": [ENROLLMENT], "reference_hashes": [REFERENCE]},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"deleted": 2, "missing": 0})
        self.assertFalse(enrollment.exists())
        self.assertFalse(reference.exists())
        self.assertTrue(other.exists())

    def test_missing_files_are_success_so_a_retry_is_safe(self) -> None:
        res = self.client.post(
            "/embeddings/delete",
            json={"enrollment_ids": [ENROLLMENT], "reference_hashes": [REFERENCE]},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"deleted": 0, "missing": 2})

    def test_rejects_ids_that_are_not_64_lowercase_hex(self) -> None:
        for bad in ["../../etc/passwd", ENROLLMENT.upper(), "abc", ENROLLMENT + "0", ""]:
            with self.subTest(bad=bad):
                for field in ("enrollment_ids", "reference_hashes"):
                    res = self.client.post("/embeddings/delete", json={field: [bad]})
                    self.assertEqual(res.status_code, 422)

    def test_rejects_more_than_fifty_of_either(self) -> None:
        ids = [f"{i:064x}" for i in range(51)]
        self.assertEqual(
            self.client.post("/embeddings/delete", json={"enrollment_ids": ids}).status_code, 422
        )
        self.assertEqual(
            self.client.post("/embeddings/delete", json={"reference_hashes": ids}).status_code, 422
        )

    def test_requires_the_service_token(self) -> None:
        enrollment, _, _ = self._write()
        anonymous = TestClient(main.app, raise_server_exceptions=False)
        res = anonymous.post("/embeddings/delete", json={"enrollment_ids": [ENROLLMENT]})
        self.assertEqual(res.status_code, 401)
        self.assertTrue(enrollment.exists())


if __name__ == "__main__":
    unittest.main()
