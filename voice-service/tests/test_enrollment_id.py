"""VERIFY-2: an enrollment id is a 64-char lowercase hex digest and never becomes a path outside the cache."""
import os
import tempfile
import unittest
from pathlib import Path

import main

VALID = "0123456789abcdef" * 4


class EnrollmentIdPathTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.cache = self.root / "cache"
        self._old = os.environ.get("VOICE_EMBED_CACHE_DIR")
        os.environ["VOICE_EMBED_CACHE_DIR"] = str(self.cache)

    def tearDown(self) -> None:
        if self._old is None:
            os.environ.pop("VOICE_EMBED_CACHE_DIR", None)
        else:
            os.environ["VOICE_EMBED_CACHE_DIR"] = self._old
        self._tmp.cleanup()

    def test_valid_id_stays_inside_the_cache(self) -> None:
        path = main._enrollment_cache_path(VALID)
        self.assertTrue(path.resolve().is_relative_to(self.cache.resolve()))
        self.assertEqual(path.name, f"{VALID}.pt")

    def test_rejects_traversal_absolute_short_and_uppercase_ids_without_creating_directories(self) -> None:
        for bad in ["../../../../tmp/evil", "/etc/x", VALID[1:], VALID.upper(), f"{VALID}/../x", ""]:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    main._enrollment_cache_path(bad)
        created = [p for p in self.root.rglob("*") if p.is_dir() and "enrollments" in p.parts]
        self.assertEqual(created, [])

    def test_load_enrollment_treats_an_invalid_id_as_not_found(self) -> None:
        self.assertEqual(main._load_enrollment("../../../../tmp/evil", device="cpu"), (None, None))


if __name__ == "__main__":
    unittest.main()
