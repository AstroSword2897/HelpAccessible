import os
import tempfile
import unittest
from unittest.mock import Mock, patch

import torch
import numpy as np
import soundfile as sf
from fastapi import HTTPException

import main


class MultiReferenceEnrollmentTest(unittest.TestCase):
    def _wav(self, samples: np.ndarray, sample_rate: int = 24_000) -> str:
        handle = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
        handle.close()
        self.addCleanup(lambda: os.path.exists(handle.name) and os.unlink(handle.name))
        sf.write(handle.name, samples, sample_rate, subtype="FLOAT")
        return handle.name

    def test_conditions_all_phrases_together_with_xtts_safe_limits(self) -> None:
        model = Mock()
        model.get_conditioning_latents.return_value = (
            torch.ones((1, 4, 3)),
            torch.ones((1, 2, 1)),
        )
        paths = ["phrase-1.wav", "phrase-2.wav", "phrase-3.wav"]

        gpt, speaker = main._enrollment_conditioning_latents(model, paths, torch.device("cpu"))

        model.get_conditioning_latents.assert_called_once_with(
            audio_path=paths,
            max_ref_length=15,
            gpt_cond_len=30,
            gpt_cond_chunk_len=6,
            librosa_trim_db=None,
            sound_norm_refs=False,
        )
        self.assertEqual(tuple(gpt.shape), (1, 4, 3))
        self.assertEqual(tuple(speaker.shape), (1, 2, 1))

    def test_conditioning_window_is_clamped_to_xtts_supported_range(self) -> None:
        model = Mock()
        model.get_conditioning_latents.return_value = (torch.ones(1), torch.ones(1))

        with patch.dict(os.environ, {"VOICE_ENROLL_GPT_COND_SECONDS": "2"}):
            main._enrollment_conditioning_latents(model, ["phrase.wav"], torch.device("cpu"))
        self.assertEqual(model.get_conditioning_latents.call_args.kwargs["gpt_cond_len"], 6)

        model.reset_mock()
        with patch.dict(os.environ, {"VOICE_ENROLL_GPT_COND_SECONDS": "90"}):
            main._enrollment_conditioning_latents(model, ["phrase.wav"], torch.device("cpu"))
        self.assertEqual(model.get_conditioning_latents.call_args.kwargs["gpt_cond_len"], 30)

    def test_rejects_an_empty_reference_set(self) -> None:
        with self.assertRaisesRegex(ValueError, "At least one reference clip"):
            main._enrollment_conditioning_latents(Mock(), [], torch.device("cpu"))

    def test_accepts_a_clean_spoken_reference(self) -> None:
        t = np.arange(48_000, dtype=np.float32) / 24_000
        path = self._wav(0.2 * np.sin(2 * np.pi * 180 * t))

        main._validate_enrollment_reference(path)

    def test_rejects_quiet_and_clipped_references(self) -> None:
        with self.assertRaisesRegex(HTTPException, "too quiet"):
            main._validate_enrollment_reference(self._wav(np.zeros(48_000, dtype=np.float32)))

        clipped = np.ones(48_000, dtype=np.float32)
        with self.assertRaisesRegex(HTTPException, "distorted"):
            main._validate_enrollment_reference(self._wav(clipped))


if __name__ == "__main__":
    unittest.main()
