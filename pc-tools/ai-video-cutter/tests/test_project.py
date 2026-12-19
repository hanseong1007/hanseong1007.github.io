"""프로젝트(.json) 저장·불러오기."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from ai_video_cutter.model import (
    Cue, CutItem, EffectSettings, SilenceSettings, SubtitleLine, SubtitleStyle, VideoInfo,
)
from ai_video_cutter.project import (
    PROJECT_VERSION, ProjectData, load_project, save_project,
)


def _sample_project() -> ProjectData:
    info = VideoInfo(path="/videos/테스트.mp4", duration=34.0, width=1280, height=720, fps=30.0,
                     has_audio=True, audio_channels=1, audio_rate=16000, video_codec="h264",
                     audio_codec="aac", size_bytes=164000)
    return ProjectData(
        video_path=info.path,
        info=info,
        cuts=[CutItem(start=0.0, end=0.5, kind="silence", label="조용한 구간 0.5초", enabled=True),
              CutItem(start=4.9, end=7.6, kind="repeat", label="반복 문장", enabled=False)],
        cues=[Cue(start=0.6, end=3.2, text="여러분 안녕하세요", source="groq")],
        sub_lines=[SubtitleLine(start=0.6, end=1.9, text="여러분 안녕하세요", enabled=True),
                   SubtitleLine(start=1.9, end=3.2, text="오늘은 공원에 왔어요", enabled=False)],
        style=SubtitleStyle(font="NanumGothic", size=60, color="#FFE14D", outline_color="#0B1B3A",
                            outline_width=3.5, margin_bottom=90, bold=False, max_chars=18),
        effects=EffectSettings(zoom_enabled=True, zoom_percent=5.0, sfx_mode="transition",
                               sfx_volume=40, quality="high"),
        silence=SilenceSettings(noise_db=-30.0, min_duration=0.7, padding=0.2),
        playhead=10.6,
    )


def test_save_and_load_roundtrip(tmp_path):
    data = _sample_project()
    saved = save_project(str(tmp_path / "프로젝트"), data)       # 확장자 자동 추가
    assert saved.endswith(".json")
    assert Path(saved).exists()
    payload = json.loads(Path(saved).read_text(encoding="utf-8"))
    assert payload["app"] == "AI영상자동편집기"
    assert payload["version"] == PROJECT_VERSION

    again = load_project(saved)
    assert again.video_path == data.video_path
    assert again.info == data.info
    assert len(again.cuts) == 2
    assert again.cuts[1].kind == "repeat" and again.cuts[1].enabled is False
    assert again.cues[0].text == "여러분 안녕하세요" and again.cues[0].source == "groq"
    assert [s.enabled for s in again.sub_lines] == [True, False]
    assert again.style == data.style
    assert again.effects == data.effects
    assert again.silence == data.silence
    assert again.playhead == 10.6


def test_save_adds_json_extension_only_when_missing(tmp_path):
    data = _sample_project()
    p1 = save_project(str(tmp_path / "a.avc.json"), data)
    assert p1.endswith("a.avc.json") and not p1.endswith(".json.json")


def test_load_project_with_utf8_bom(tmp_path):
    data = _sample_project()
    saved = save_project(str(tmp_path / "bom.json"), data)
    raw = Path(saved).read_text(encoding="utf-8")
    Path(saved).write_text("\ufeff" + raw, encoding="utf-8")
    again = load_project(saved)
    assert again.cues[0].text == "여러분 안녕하세요"


def test_load_invalid_project_raises(tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text("{ not json", encoding="utf-8")
    with pytest.raises(ValueError):
        load_project(str(bad))


def test_from_dict_lenient_with_missing_fields():
    data = ProjectData.from_dict({})
    assert data.video_path == "" and data.info is None
    assert data.cuts == [] and data.cues == [] and data.sub_lines == []
    assert data.style == SubtitleStyle()
    assert data.effects == EffectSettings()
    assert data.silence == SilenceSettings()


def test_from_dict_clamps_bad_effect_values():
    data = ProjectData.from_dict({
        "effects": {"zoom_percent": 999, "sfx_mode": "boom", "sfx_volume": 500, "quality": "ultra"},
    })
    assert data.effects.zoom_percent == 10.0
    assert data.effects.sfx_mode == "none"
    assert data.effects.sfx_volume == 100
    assert data.effects.quality == "normal"
