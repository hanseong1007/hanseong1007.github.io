"""무음 감지 결과 해석과 잘라낼 구간 계산."""
from __future__ import annotations

from ai_video_cutter.ffmpeg_util import parse_silencedetect
from ai_video_cutter.silence import build_silence_cuts, silence_to_cuts


SAMPLE_STDERR = """
[silencedetect @ 0x1] silence_start: 0
[silencedetect @ 0x1] silence_end: 0.604 | silence_duration: 0.604
[silencedetect @ 0x1] silence_start: 3.192
[silencedetect @ 0x1] silence_end: 4.904 | silence_duration: 1.712
[silencedetect @ 0x1] silence_start: 7.59
[silencedetect @ 0x1] silence_end: 9.404 | silence_duration: 1.814
"""


def test_parse_silencedetect_basic():
    out = parse_silencedetect(SAMPLE_STDERR)
    assert out == [(0.0, 0.604), (3.192, 4.904), (7.59, 9.404)]


def test_parse_silencedetect_open_end_uses_duration():
    text = "[silencedetect] silence_start: 8.2\n"
    assert parse_silencedetect(text, duration=10.0) == [(8.2, 10.0)]
    # 길이를 모르면 열린 무음은 버린다
    assert parse_silencedetect(text) == []


def test_parse_silencedetect_empty():
    assert parse_silencedetect("") == []
    assert parse_silencedetect(None or "") == []


def test_parse_silencedetect_negative_start_clamped():
    text = "silence_start: -0.02\nsilence_end: 0.5\n"
    assert parse_silencedetect(text) == [(0.0, 0.5)]


def test_silence_to_cuts_keeps_padding():
    # 2.0~4.0 무음, 앞뒤 0.2초는 말소리 여유로 남긴다 → 2.2~3.8 자름
    assert silence_to_cuts([(2.0, 4.0)], padding=0.2, duration=10.0) == [(2.2, 3.8)]


def test_silence_to_cuts_video_edges():
    # 맨 앞 무음은 0부터, 맨 뒤 무음은 끝까지 자른다
    cuts = silence_to_cuts([(0.0, 0.5), (8.0, 10.0)], padding=0.2, duration=10.0)
    assert cuts == [(0.0, 0.3), (8.2, 10.0)]


def test_silence_to_cuts_skips_too_short():
    # 0.3초 무음에 앞뒤 0.2초 여유를 빼면 남는 컷이 없다
    assert silence_to_cuts([(1.0, 1.3)], padding=0.2) == []
    assert silence_to_cuts([(1.0, 1.7)], padding=0.2) == [(1.2, 1.5)]


def test_silence_to_cuts_merges_overlap_and_sorts():
    silences = [(5.0, 6.4), (1.0, 2.2), (6.3, 7.0)]
    cuts = silence_to_cuts(silences, padding=0.1, duration=10.0)
    # 앞뒤 여유 0.1초씩 뺀 세 구간이 시간순으로 나온다
    assert cuts == [(1.1, 2.1), (5.1, 6.3), (6.4, 6.9)]
    # 겹치는 컷은 합쳐진다
    merged = silence_to_cuts([(1.0, 2.5), (2.4, 3.5)], padding=0.0)
    assert merged == [(1.0, 3.5)]


def test_build_silence_cuts_fields():
    items = build_silence_cuts([(3.0, 5.0)], padding=0.15, duration=10.0)
    assert len(items) == 1
    cut = items[0]
    assert cut.kind == "silence"
    assert cut.enabled is True
    assert abs(cut.start - 3.15) < 1e-6 and abs(cut.end - 4.85) < 1e-6
    assert "조용한 구간" in cut.label
    assert cut.kind_label == "무음"


def test_detect_silences_real_video(demo_video, ffmpeg_exe):
    from ai_video_cutter.ffmpeg_util import detect_silences

    silences = detect_silences(str(demo_video), ffmpeg_exe, noise_db=-35.0, min_duration=0.4, duration=9.0)
    assert len(silences) >= 3
    # 1.9~2.9, 4.3~5.3 사이에 무음이 있어야 한다
    assert any(s < 2.1 and e > 2.7 for s, e in silences)
    assert any(s < 4.5 and e > 5.1 for s, e in silences)
    for s, e in silences:
        assert e > s
