import numpy as np
import pytest
from fastapi import HTTPException

import qwen_main


def test_reference_is_bounded_and_transcript_matches_selected_clips():
    sample_rate = qwen_main.TARGET_SAMPLE_RATE
    clips = [np.full(sample_rate * 4, 0.1, dtype=np.float32) for _ in range(3)]

    reference, transcript = qwen_main._build_reference(clips, ["first", "second", "third"])

    assert 8 < reference.size / sample_rate <= qwen_main.MAX_REFERENCE_SECONDS
    assert transcript == "first second"


def test_reference_rejects_less_than_three_seconds():
    clip = np.full(qwen_main.TARGET_SAMPLE_RATE * 2, 0.1, dtype=np.float32)

    with pytest.raises(HTTPException, match="three seconds"):
        qwen_main._build_reference([clip], ["too short"])


def test_enrollment_handles_are_single_use():
    enrollment_id = "a" * 64
    handle = qwen_main._issue_handle(enrollment_id)

    assert qwen_main._consume_handle(handle) == enrollment_id
    with pytest.raises(HTTPException) as error:
        qwen_main._consume_handle(handle)
    assert error.value.status_code == 404


def test_delete_removes_qwen_reference_and_metadata(tmp_path, monkeypatch):
    monkeypatch.setattr(qwen_main, "_cache_root", lambda: tmp_path)
    enrollment_id = "b" * 64
    directory = qwen_main._enrollment_dir(enrollment_id)
    directory.mkdir(parents=True)
    (directory / "reference.wav").write_bytes(b"reference")
    (directory / "metadata.json").write_text("{}", encoding="utf-8")

    result = qwen_main.delete_enrollments({"enrollment_ids": [enrollment_id]})

    assert result == {"deleted": 1, "missing": 0}
    assert not directory.exists()


def test_torch_synthesis_uses_transcript_conditioned_voice_clone(tmp_path, monkeypatch):
    class FakeTorchModel:
        def __init__(self):
            self.call = None

        def generate_voice_clone(self, **kwargs):
            self.call = kwargs
            return [np.full(2_400, 0.1, dtype=np.float32)], 24_000

    model = FakeTorchModel()
    reference = tmp_path / "reference.wav"
    reference.write_bytes(b"test reference")
    monkeypatch.setattr(qwen_main, "BACKEND", "torch")
    monkeypatch.setattr(qwen_main, "_get_model", lambda: model)

    result = qwen_main._synthesize_bytes(
        "Please put your shoes by the door.",
        reference,
        "My name is Alex and this is my voice.",
        mode="buffered",
    )

    assert result.startswith(b"RIFF")
    assert model.call["ref_audio"] == str(reference)
    assert model.call["ref_text"] == "My name is Alex and this is my voice."
    assert model.call["x_vector_only_mode"] is False
