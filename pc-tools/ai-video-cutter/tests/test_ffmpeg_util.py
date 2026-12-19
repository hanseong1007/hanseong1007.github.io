"""FFmpeg 도우미 — 영상 정보 읽기, 프레임/파형/오디오 꺼내기, 필터 확인."""
from __future__ import annotations

from pathlib import Path

from ai_video_cutter.ffmpeg_util import (
    extract_audio, extract_frame_jpeg, extract_waveform, filter_graph_args, find_ffmpeg,
    has_filter, list_filters, probe_video,
)


def test_find_ffmpeg_returns_existing_file():
    exe = find_ffmpeg()
    assert Path(exe).exists()


def test_probe_video_reads_metadata(demo_video, ffmpeg_exe):
    info = probe_video(str(demo_video), ffmpeg_exe)
    assert abs(info.duration - 9.0) < 0.3
    assert (info.width, info.height) == (640, 360)
    assert abs(info.fps - 25.0) < 0.1
    assert info.has_audio is True
    assert info.audio_codec == "aac"
    assert info.audio_channels == 1
    assert info.video_codec == "h264"
    assert info.size_bytes > 0


def test_probe_video_without_audio(silent_video, ffmpeg_exe):
    info = probe_video(str(silent_video), ffmpeg_exe)
    assert info.has_audio is False
    assert abs(info.duration - 3.0) < 0.3
    assert (info.width, info.height) == (320, 240)


def test_extract_frame_jpeg_returns_jpeg(demo_video, ffmpeg_exe):
    data = extract_frame_jpeg(str(demo_video), ffmpeg_exe, 1.0, scale_width=320)
    assert data[:2] == b"\xff\xd8"          # JPEG 시작
    assert len(data) > 500


def test_extract_waveform_shape(demo_video, ffmpeg_exe):
    wave = extract_waveform(str(demo_video), ffmpeg_exe)
    # 9초 × 50개/초 ≈ 450개
    assert 400 <= len(wave) <= 500
    assert max(wave) == 1.0
    assert all(0.0 <= v <= 1.0 for v in wave)
    # 소리가 있는 첫 구간(0.3~1.9) 근처는 값이 있고, 무음(1.9~2.9) 근처는 작다
    loud_start = int(0.8 * 50)
    quiet = int(2.3 * 50)
    assert max(wave[loud_start:loud_start + 10]) > 0.3
    assert max(wave[quiet:quiet + 10]) < 0.1


def test_extract_audio_wav_and_mp3(demo_video, ffmpeg_exe, tmp_path):
    wav = tmp_path / "a.wav"
    mp3 = tmp_path / "a.mp3"
    extract_audio(str(demo_video), ffmpeg_exe, str(wav), fmt="wav")
    extract_audio(str(demo_video), ffmpeg_exe, str(mp3), fmt="mp3")
    assert wav.exists() and wav.stat().st_size > 10000
    assert mp3.exists() and mp3.stat().st_size > 1000
    # 16k 모노 16비트 WAV: 9초 ≈ 288,000 바이트(+헤더)
    assert 250_000 < wav.stat().st_size < 320_000


def test_extract_audio_with_range(demo_video, ffmpeg_exe, tmp_path):
    part = tmp_path / "part.wav"
    extract_audio(str(demo_video), ffmpeg_exe, str(part), start=2.0, duration=2.0, fmt="wav")
    assert 50_000 < part.stat().st_size < 80_000


def test_filters_available(ffmpeg_exe):
    filters = list_filters(ffmpeg_exe)
    assert "silencedetect" in filters
    assert "concat" in filters
    assert has_filter(ffmpeg_exe, "trim")
    assert has_filter(ffmpeg_exe, "not-a-real-filter") is False


def test_filter_graph_args_uses_file(ffmpeg_exe, tmp_path):
    graph = tmp_path / "graph.txt"
    graph.write_text("[0:v]null[v]\n", encoding="utf-8")
    args = filter_graph_args(ffmpeg_exe, str(graph))
    assert args[0] in ("-/filter_complex", "-filter_complex_script", "-filter_complex")
    assert any("null" in a for a in args[1:])
