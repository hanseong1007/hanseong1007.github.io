"""받아쓰기 — Groq 요청 본문/응답 해석, 로컬 엔진 안내, 오류 메시지."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from ai_video_cutter import speech
from ai_video_cutter.speech import (
    GROQ_MODELS, SpeechError, build_multipart, groq_error_message, groq_key_from_env,
    groq_request, local_engine_available, local_install_command, parse_groq_payload,
    transcribe_groq, transcribe_local,
)


def test_build_multipart_contains_fields_and_file():
    body, boundary = build_multipart(
        [("model", "whisper-large-v3-turbo"), ("language", "ko")],
        [("file", "audio.mp3", b"ID3FAKE", "audio/mpeg")],
    )
    assert boundary.encode() in body
    assert b'name="model"\r\n\r\nwhisper-large-v3-turbo\r\n' in body
    assert b'name="language"\r\n\r\nko\r\n' in body
    assert b'name="file"; filename="audio.mp3"' in body
    assert b"Content-Type: audio/mpeg\r\n\r\nID3FAKE\r\n" in body
    assert body.rstrip().endswith(f"--{boundary}--".encode())


def test_parse_groq_payload_segments_with_offset():
    payload = {
        "text": "전체 글",
        "duration": 5.0,
        "segments": [
            {"start": 0.0, "end": 1.5, "text": " 안녕하세요 "},
            {"start": 1.6, "end": 3.0, "text": "오늘은 좋은 날이에요"},
            {"start": 3.0, "end": 3.5, "text": "   "},
        ],
    }
    cues = parse_groq_payload(payload, offset=10.0)
    assert len(cues) == 2
    assert cues[0].start == 10.0 and cues[0].end == 11.5
    assert cues[0].text == "안녕하세요"
    assert cues[1].start == 11.6 and cues[1].end == 13.0
    assert all(c.source == "groq" for c in cues)
    assert cues[1].duration == pytest.approx(1.4)


def test_parse_groq_payload_text_only_fallback():
    cues = parse_groq_payload({"text": " 대본만 있는 응답 ", "duration": 4.0})
    assert len(cues) == 1
    assert cues[0].text == "대본만 있는 응답"
    assert cues[0].start == 0.0 and cues[0].end == 4.0
    assert cues[0].estimated is True


def test_parse_groq_payload_empty():
    assert parse_groq_payload({}) == []
    assert parse_groq_payload({"text": "   "}) == []


def test_groq_error_messages():
    assert "키" in groq_error_message(401)
    assert "키" in groq_error_message(403)
    assert "큰" in groq_error_message(413) or "너무" in groq_error_message(413)
    assert "제한" in groq_error_message(429) or "한도" in groq_error_message(429)
    assert "바쁩" in groq_error_message(503)
    msg = groq_error_message(400, "bad param")
    assert "HTTP 400" in msg and "bad param" in msg


def test_transcribe_groq_requires_key(tmp_path):
    audio = tmp_path / "a.mp3"
    audio.write_bytes(b"x")
    with pytest.raises(SpeechError) as exc:
        transcribe_groq(str(audio), api_key="  ")
    assert "키" in str(exc.value)


def test_transcribe_groq_missing_audio(tmp_path):
    with pytest.raises(SpeechError):
        transcribe_groq(str(tmp_path / "none.mp3"), api_key="gsk_test")


def test_transcribe_groq_single_chunk(monkeypatch, tmp_path):
    audio = tmp_path / "a.mp3"
    audio.write_bytes(b"ID3" + b"0" * 100)
    calls = []

    def fake_request(audio_bytes, filename, api_key, model, language, timeout=300):
        calls.append((filename, api_key, model, language, len(audio_bytes)))
        return {"segments": [{"start": 0.0, "end": 2.0, "text": "안녕하세요"}]}

    monkeypatch.setattr(speech, "groq_request", fake_request)
    progress = []
    cues = transcribe_groq(str(audio), "gsk_key", model=GROQ_MODELS[0], language="ko",
                           progress_cb=lambda p, m="": progress.append(p))
    assert len(cues) == 1 and cues[0].text == "안녕하세요"
    assert calls[0][0] == "a.mp3" and calls[0][1] == "gsk_key"
    assert calls[0][2] == "whisper-large-v3-turbo" and calls[0][3] == "ko"
    assert progress[-1] == 100


def test_transcribe_groq_splits_long_audio(monkeypatch, tmp_path):
    audio = tmp_path / "long.mp3"
    audio.write_bytes(b"x")
    chunks = []

    def fake_extract(path, ffmpeg, out_path, *, start=None, duration=None, fmt="mp3"):
        Path(out_path).write_bytes(b"chunk")
        chunks.append((round(start, 1), round(duration, 1)))
        return out_path

    def fake_request(audio_bytes, filename, api_key, model, language, timeout=300):
        # filename chunk_000.mp3 → 0초 기준 1.0초 구간
        return {"segments": [{"start": 0.0, "end": 1.0, "text": filename}]}

    monkeypatch.setattr(speech, "extract_audio", fake_extract)
    monkeypatch.setattr(speech, "groq_request", fake_request)
    cues = transcribe_groq(str(audio), "gsk_key", ffmpeg="ffmpeg", chunk_seconds=4.0, audio_duration=9.0)
    assert chunks == [(0.0, 4.0), (4.0, 4.0), (8.0, 1.0)]
    assert [c.text for c in cues] == ["chunk_000.mp3", "chunk_001.mp3", "chunk_002.mp3"]
    assert [round(c.start, 1) for c in cues] == [0.0, 4.0, 8.0]


def test_transcribe_groq_requires_ffmpeg_for_split(tmp_path, monkeypatch):
    audio = tmp_path / "long.mp3"
    audio.write_bytes(b"x")
    with pytest.raises(SpeechError):
        transcribe_groq(str(audio), "gsk_key", ffmpeg=None, chunk_seconds=4.0, audio_duration=9.0)


def test_groq_request_raises_speech_error_on_http_error(monkeypatch):
    import io
    import urllib.error

    def fake_urlopen(req, timeout=300):
        body = io.BytesIO(json.dumps({"error": {"message": "Invalid API Key"}}).encode())
        raise urllib.error.HTTPError(req.full_url, 401, "Unauthorized", {}, body)

    monkeypatch.setattr(speech.urllib.request, "urlopen", fake_urlopen)
    with pytest.raises(SpeechError) as exc:
        groq_request(b"abc", "a.mp3", "gsk_bad")
    assert "키" in str(exc.value)


def test_groq_request_success(monkeypatch):
    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return json.dumps({"segments": [{"start": 0, "end": 1, "text": "ok"}]}).encode()

    captured = {}

    def fake_urlopen(req, timeout=300):
        captured["url"] = req.full_url
        captured["headers"] = dict(req.header_items())
        captured["data"] = req.data
        return FakeResponse()

    monkeypatch.setattr(speech.urllib.request, "urlopen", fake_urlopen)
    payload = groq_request(b"abc", "a.mp3", "gsk_ok", model="whisper-large-v3", language="ko")
    assert payload["segments"][0]["text"] == "ok"
    assert captured["url"].startswith("https://api.groq.com/")
    assert captured["headers"]["Authorization"] == "Bearer gsk_ok"
    assert b"whisper-large-v3" in captured["data"]


def test_local_engine_available_returns_bool():
    assert isinstance(local_engine_available("faster_whisper"), bool)
    assert isinstance(local_engine_available("openai_whisper"), bool)
    assert isinstance(local_engine_available("unknown-engine"), bool)


def test_local_install_command_points_to_user_libs(monkeypatch, tmp_path):
    import sys

    monkeypatch.setenv("AI_VIDEO_CUTTER_HOME", str(tmp_path / "home"))
    cmd = local_install_command("faster_whisper")
    assert cmd[0] == sys.executable
    assert "-m" in cmd and "pip" in cmd and "faster-whisper" in cmd
    assert "--target" in cmd
    assert str(tmp_path / "home" / "pylibs") in cmd


def test_transcribe_local_without_engine_raises():
    if local_engine_available("faster_whisper"):
        pytest.skip("faster-whisper 가 설치된 환경")
    with pytest.raises(SpeechError) as exc:
        transcribe_local("/tmp/없는파일.wav", "faster_whisper", "small")
    assert "설치" in str(exc.value)


def test_groq_key_from_env(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", " gsk_env ")
    assert groq_key_from_env() == "gsk_env"
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    assert groq_key_from_env() == ""
