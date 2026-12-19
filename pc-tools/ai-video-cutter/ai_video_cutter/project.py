"""프로젝트 파일(.json) 저장·불러오기."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from .model import (
    Cue, CutItem, EffectSettings, SilenceSettings, SubtitleLine, SubtitleStyle, VideoInfo,
)

PROJECT_VERSION = 1
PROJECT_SUFFIX = ".avc.json"


@dataclass
class ProjectData:
    video_path: str = ""
    info: VideoInfo | None = None
    cuts: list[CutItem] = field(default_factory=list)
    cues: list[Cue] = field(default_factory=list)
    sub_lines: list[SubtitleLine] = field(default_factory=list)
    style: SubtitleStyle = field(default_factory=SubtitleStyle)
    effects: EffectSettings = field(default_factory=EffectSettings)
    silence: SilenceSettings = field(default_factory=SilenceSettings)
    playhead: float = 0.0
    saved_at: str = ""

    def to_dict(self) -> dict:
        return {
            "app": "AI영상자동편집기",
            "version": PROJECT_VERSION,
            "saved_at": datetime.now().isoformat(timespec="seconds"),
            "video_path": self.video_path,
            "info": self.info.to_dict() if self.info else None,
            "cuts": [c.to_dict() for c in self.cuts],
            "cues": [c.to_dict() for c in self.cues],
            "subtitle_lines": [s.to_dict() for s in self.sub_lines],
            "style": self.style.to_dict(),
            "effects": self.effects.to_dict(),
            "silence": self.silence.to_dict(),
            "playhead": self.playhead,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "ProjectData":
        if not isinstance(d, dict):
            raise ValueError("프로젝트 파일 형식이 아닙니다.")
        info = VideoInfo.from_dict(d["info"]) if isinstance(d.get("info"), dict) else None
        return cls(
            video_path=str(d.get("video_path") or (info.path if info else "")),
            info=info,
            cuts=[CutItem.from_dict(x) for x in d.get("cuts", []) if isinstance(x, dict)],
            cues=[Cue.from_dict(x) for x in d.get("cues", []) if isinstance(x, dict)],
            sub_lines=[SubtitleLine.from_dict(x) for x in d.get("subtitle_lines", []) if isinstance(x, dict)],
            style=SubtitleStyle.from_dict(d.get("style", {}) if isinstance(d.get("style"), dict) else {}),
            effects=EffectSettings.from_dict(d.get("effects", {}) if isinstance(d.get("effects"), dict) else {}),
            silence=SilenceSettings.from_dict(d.get("silence", {}) if isinstance(d.get("silence"), dict) else {}),
            playhead=float(d.get("playhead", 0.0) or 0.0),
            saved_at=str(d.get("saved_at", "")),
        )


def save_project(path: str, data: ProjectData) -> str:
    path = str(path)
    if not path.lower().endswith(".json"):
        path += ".json"
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(
        json.dumps(data.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8",
    )
    return path


def load_project(path: str) -> ProjectData:
    raw = Path(path).read_text(encoding="utf-8-sig")
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(f"프로젝트 파일을 읽지 못했습니다: {exc}") from exc
    return ProjectData.from_dict(payload)
