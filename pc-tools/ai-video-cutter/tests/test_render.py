"""컷 편집 타임라인 계산과 FFmpeg 필터 그래프/내보내기."""
from __future__ import annotations

import wave
from pathlib import Path

import pytest

from ai_video_cutter.model import CutItem, SubtitleLine, SubtitleStyle, VideoInfo
from ai_video_cutter.render import (
    QUALITY_PRESETS, TimeMap, build_render_graph, enabled_cut_ranges, kept_ranges,
    make_sfx_wav, map_lines_to_output, render_video, shift_events,
)
from ai_video_cutter.subtitles import to_ass


def _info(**kw) -> VideoInfo:
    base = dict(path="/v.mp4", duration=20.0, width=1280, height=720, fps=30.0,
                has_audio=True, audio_channels=2, audio_rate=48000)
    base.update(kw)
    return VideoInfo(**base)


# ----------------------------------------------------------------------------
# 타임라인 계산
# ----------------------------------------------------------------------------

def test_enabled_cut_ranges_merges_and_skips_disabled():
    cuts = [
        CutItem(start=5.0, end=6.0, enabled=True),
        CutItem(start=1.0, end=2.0, enabled=True),
        CutItem(start=1.9, end=2.5, enabled=True),
        CutItem(start=10.0, end=11.0, enabled=False),
    ]
    assert enabled_cut_ranges(cuts, 20.0) == [(1.0, 2.5), (5.0, 6.0)]


def test_enabled_cut_ranges_clamps_to_duration():
    assert enabled_cut_ranges([CutItem(start=8.0, end=12.0)], 10.0) == [(8.0, 10.0)]


def test_kept_ranges_without_cuts_keeps_whole_video():
    assert kept_ranges(20.0, []) == [(0.0, 20.0)]


def test_kept_ranges_subtracts_cuts():
    cuts = [CutItem(start=2.0, end=4.0), CutItem(start=8.0, end=10.0)]
    assert kept_ranges(12.0, cuts) == [(0.0, 2.0), (4.0, 8.0), (10.0, 12.0)]


def test_kept_ranges_edges():
    cuts = [CutItem(start=0.0, end=1.0), CutItem(start=9.0, end=10.0)]
    assert kept_ranges(10.0, cuts) == [(1.0, 9.0)]


def test_kept_ranges_all_cut_falls_back_to_whole():
    cuts = [CutItem(start=0.0, end=10.0)]
    # 남는 게 없으면 빈 결과 대신 원본 전체를 유지한다
    assert kept_ranges(10.0, cuts) == [(0.0, 10.0)]


def test_kept_ranges_zero_duration():
    assert kept_ranges(0.0, []) == []


# ----------------------------------------------------------------------------
# TimeMap
# ----------------------------------------------------------------------------

def test_timemap_maps_times_across_cuts():
    kept = [(0.0, 2.0), (4.0, 8.0), (10.0, 12.0)]     # 2 + 4 + 2 = 8초
    tm = TimeMap(12.0, kept)
    assert tm.total == 8.0
    assert tm.is_cut(2.5) is True and tm.is_cut(1.0) is False
    assert tm.map_time(1.0) == 1.0
    assert tm.map_time(5.0) == 3.0          # 앞의 컷 2초가 빠져 3초
    assert tm.map_time(11.0) == 7.0
    assert tm.map_time(3.0) is None         # 잘린 구간
    assert tm.join_times() == [2.0, 6.0]


def test_timemap_map_interval_splits_and_clips():
    tm = TimeMap(12.0, [(0.0, 2.0), (4.0, 8.0), (10.0, 12.0)])
    # 컷을 가로지르는 자막은 결과 타임라인에서 두 조각으로
    assert tm.map_interval(1.5, 5.0) == [(1.5, 2.0), (2.0, 3.0)]
    # 완전히 잘린 자막은 빈 목록
    assert tm.map_interval(2.2, 3.8) == []
    # 컷 구간을 크게 가로지르면 남는 조각 세 개로 나뉜다
    pieces = tm.map_interval(1.0, 11.0)
    assert len(pieces) == 3
    assert pieces[0] == pytest.approx((1.0, 2.0))
    assert pieces[1] == pytest.approx((2.0, 6.0))
    assert pieces[2] == pytest.approx((6.0, 7.0))


def test_timemap_join_times_empty_without_cuts():
    tm = TimeMap(10.0, [(0.0, 10.0)])
    assert tm.join_times() == []
    assert tm.map_time(10.0) == 10.0


def test_map_lines_to_output_filters_disabled_and_empty():
    tm = TimeMap(12.0, [(0.0, 2.0), (4.0, 8.0), (10.0, 12.0)])
    lines = [
        SubtitleLine(start=0.5, end=1.5, text="첫 자막", enabled=True),
        SubtitleLine(start=0.5, end=1.5, text="꺼진 자막", enabled=False),
        SubtitleLine(start=5.0, end=6.0, text="둘째 자막", enabled=True),
        SubtitleLine(start=2.2, end=3.8, text="잘린 자막", enabled=True),
        SubtitleLine(start=0.5, end=1.5, text="   ", enabled=True),
    ]
    events = map_lines_to_output(lines, tm)
    assert events == [(0.5, 1.5, "첫 자막"), (3.0, 4.0, "둘째 자막")]


def test_shift_events_clips_and_zeroes():
    events = [(0.0, 2.0, "가"), (2.5, 5.0, "나"), (8.0, 9.0, "다")]
    shifted = shift_events(events, 2.0, 6.0)
    # 2.0에서 끝나는 "가"는 남는 길이가 없어 빠진다
    assert shifted == [(0.5, 3.0, "나")]
    # 일부만 겹치는 경우 자막이 잘리고 0초 기준으로 옮겨진다
    assert shift_events([(1.0, 4.0, "일부")], 2.0, 6.0) == [(0.0, 2.0, "일부")]


# ----------------------------------------------------------------------------
# 효과음
# ----------------------------------------------------------------------------

def test_make_sfx_wav_stereo_and_mono(tmp_path):
    stereo = tmp_path / "sfx.wav"
    make_sfx_wav(str(stereo), volume=35, channels=2)
    with wave.open(str(stereo)) as wf:
        assert wf.getnchannels() == 2
        assert wf.getframerate() == 48000
        assert wf.getsampwidth() == 2
        assert abs(wf.getnframes() / 48000 - 0.2) < 0.02
        assert wf.getnframes() > 0
    mono = tmp_path / "sfx_m.wav"
    make_sfx_wav(str(mono), volume=0, channels=1)
    with wave.open(str(mono)) as wf:
        assert wf.getnchannels() == 1
    # 볼륨 0 이면 거의 무음
    with wave.open(str(mono)) as wf:
        frames = wf.readframes(wf.getnframes())
    assert max(frames) <= 1


# ----------------------------------------------------------------------------
# 필터 그래프 문자열
# ----------------------------------------------------------------------------

def test_build_render_graph_with_audio_cuts_and_subtitles():
    info = _info()
    kept = [(0.0, 2.0), (4.0, 8.0)]
    graph, duration, sfx_count = build_render_graph(
        info, kept, subtitles_file="sub.ass", zoom_percent=0.0,
    )
    assert duration == 6.0 and sfx_count == 0
    assert "[0:v]trim=start=0.000:end=2.000,setpts=PTS-STARTPTS,format=yuv420p[v0]" in graph
    assert "[0:a]atrim=start=4.000:end=8.000,asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a1]" in graph
    assert "[v0][a0][v1][a1]concat=n=2:v=1:a=1[vcat][acat]" in graph
    assert "[vcat]ass=sub.ass[vsub]" in graph
    assert "[vsub]null[vout]" in graph
    assert "zoompan" not in graph


def test_build_render_graph_without_audio():
    info = _info(has_audio=False, audio_channels=0)
    graph, _duration, _sfx = build_render_graph(info, [(0.0, 5.0)], subtitles_file=None)
    assert "concat=n=1:v=1:a=0[vcat]" in graph
    assert "[0:a]" not in graph
    assert "[aout]" not in graph
    assert "ass=" not in graph


def test_build_render_graph_zoom_adds_zoompan_per_segment():
    info = _info(fps=30.0)
    graph, _d, _s = build_render_graph(info, [(0.0, 2.0), (4.0, 6.0)], subtitles_file=None, zoom_percent=4.0)
    assert graph.count("zoompan=") == 2
    assert "scale=2560:1440" in graph
    assert "z='min(1+" in graph


def test_build_render_graph_sfx_joins():
    info = _info()
    kept = [(0.0, 2.0), (4.0, 8.0), (10.0, 12.0)]   # 결과: 2, 6, 8 → 이어 붙는 곳 2.0, 6.0
    graph, _d, sfx_count = build_render_graph(info, kept, subtitles_file=None, sfx_joins=[2.0, 6.0])
    assert sfx_count == 2
    assert "[1:a]aresample=48000,adelay=2000:all=1[s0]" in graph
    assert "[2:a]aresample=48000,adelay=6000:all=1[s1]" in graph
    assert "amix=inputs=3:duration=first" in graph
    assert "normalize=0" in graph


def test_build_render_graph_out_range_trims_and_shifts_sfx():
    info = _info()
    kept = [(0.0, 5.0), (6.0, 11.0)]                  # 결과 5 + 5 = 10초, 이어붙는 곳 5.0
    graph, duration, sfx_count = build_render_graph(
        info, kept, subtitles_file=None, preview=True, out_range=(4.0, 7.0), sfx_joins=[5.0],
    )
    assert duration == 3.0
    assert "[vcat]trim=start=4.000:end=7.000,setpts=PTS-STARTPTS[vrange]" in graph
    assert "[acat]atrim=start=4.000:end=7.000,asetpts=PTS-STARTPTS[arange]" in graph
    # 효과음 지점 5.0 은 자른 구간 기준 1.0초로 옮겨진다
    assert sfx_count == 1
    assert "adelay=1000:all=1[s0]" in graph


def test_build_render_graph_preview_scales_down_large_video():
    info = _info(width=1920, height=1080)
    graph, _d, _s = build_render_graph(info, [(0.0, 3.0)], subtitles_file=None, preview=True)
    assert "scale=852:480" in graph
    small = _info(width=640, height=360)
    graph_small, _d, _s = build_render_graph(small, [(0.0, 3.0)], subtitles_file=None, preview=True)
    assert "scale=" not in graph_small


def test_build_render_graph_no_kept_raises():
    with pytest.raises(ValueError):
        build_render_graph(_info(), [])


def test_build_render_graph_empty_out_range_raises():
    with pytest.raises(ValueError):
        build_render_graph(_info(), [(0.0, 2.0)], out_range=(5.0, 6.0))


# ----------------------------------------------------------------------------
# 실제 FFmpeg 내보내기
# ----------------------------------------------------------------------------

def test_render_video_cut_and_subtitle(demo_video, ffmpeg_exe, tmp_path):
    from ai_video_cutter.ffmpeg_util import probe_video

    info = probe_video(str(demo_video), ffmpeg_exe)
    cuts = [CutItem(start=1.9, end=2.9), CutItem(start=4.3, end=5.3)]   # 2초 삭제 → 7초
    kept = kept_ranges(info.duration, cuts)
    tm = TimeMap(info.duration, kept)
    lines = [SubtitleLine(start=0.4, end=1.8, text="첫 번째 자막입니다"),
             SubtitleLine(start=5.4, end=6.9, text="두 번째 자막입니다")]
    events = map_lines_to_output(lines, tm)
    ass = to_ass(events, SubtitleStyle(size=40), info.width, info.height)
    out = tmp_path / "결과.mp4"
    progress = []
    render_video(
        str(demo_video), info, kept, str(out), subtitles_ass=ass, zoom_percent=0.0,
        sfx_joins=tm.join_times(), sfx_volume=30, crf=30, preset="ultrafast",
        ffmpeg=ffmpeg_exe, progress_cb=progress.append,
    )
    assert out.exists() and out.stat().st_size > 5000
    assert progress and progress[-1] == 100
    out_info = probe_video(str(out), ffmpeg_exe)
    assert abs(out_info.duration - tm.total) < 0.5
    assert out_info.has_audio is True
    assert (out_info.width, out_info.height) == (640, 360)


def test_render_video_with_zoom_and_subtitle(demo_video, ffmpeg_exe, tmp_path):
    from ai_video_cutter.ffmpeg_util import probe_video

    info = probe_video(str(demo_video), ffmpeg_exe)
    kept = kept_ranges(info.duration, [CutItem(start=1.9, end=2.9)])     # 8초
    ass = to_ass([(0.0, 1.0, "줌 테스트")], SubtitleStyle(size=36), info.width, info.height)
    out = tmp_path / "zoom.mp4"
    render_video(str(demo_video), info, kept, str(out), subtitles_ass=ass, zoom_percent=3.0,
                 crf=32, preset="ultrafast", ffmpeg=ffmpeg_exe)
    out_info = probe_video(str(out), ffmpeg_exe)
    assert abs(out_info.duration - 8.0) < 0.6
    assert out.exists() and out.stat().st_size > 3000


def test_render_video_preview_range(demo_video, ffmpeg_exe, tmp_path):
    from ai_video_cutter.ffmpeg_util import probe_video

    info = probe_video(str(demo_video), ffmpeg_exe)
    kept = kept_ranges(info.duration, [])
    out = tmp_path / "preview.mp4"
    render_video(str(demo_video), info, kept, str(out), preview=True, out_range=(2.0, 4.5),
                 ffmpeg=ffmpeg_exe)
    out_info = probe_video(str(out), ffmpeg_exe)
    assert abs(out_info.duration - 2.5) < 0.4


def test_render_video_without_audio(silent_video, ffmpeg_exe, tmp_path):
    from ai_video_cutter.ffmpeg_util import probe_video

    info = probe_video(str(silent_video), ffmpeg_exe)
    kept = kept_ranges(info.duration, [CutItem(start=1.0, end=1.5)])
    out = tmp_path / "무음.mp4"
    render_video(str(silent_video), info, kept, str(out), crf=30, preset="ultrafast", ffmpeg=ffmpeg_exe)
    out_info = probe_video(str(out), ffmpeg_exe)
    assert out_info.has_audio is False
    assert abs(out_info.duration - 2.5) < 0.4


def test_quality_presets_exist():
    assert set(QUALITY_PRESETS) == {"high", "normal", "small"}
    assert QUALITY_PRESETS["high"][0] < QUALITY_PRESETS["small"][0]
