"""데이터 모델 — 영상 정보·컷 구간·받아쓰기 큐·자막·스타일·효과 설정."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Any

VIDEO_EXTENSIONS = {
    ".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v", ".wmv", ".flv",
    ".mpg", ".mpeg", ".ts", ".3gp",
}


def new_id(prefix: str = "id") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def _f(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _i(value: Any, default: int = 0) -> int:
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return default


@dataclass
class VideoInfo:
    path: str = ""
    duration: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 30.0
    has_audio: bool = False
    audio_channels: int = 0
    audio_rate: int = 0
    video_codec: str = ""
    audio_codec: str = ""
    rotation: int = 0
    size_bytes: int = 0

    def to_dict(self) -> dict:
        return {
            "path": self.path, "duration": self.duration, "width": self.width,
            "height": self.height, "fps": self.fps, "has_audio": self.has_audio,
            "audio_channels": self.audio_channels, "audio_rate": self.audio_rate,
            "video_codec": self.video_codec, "audio_codec": self.audio_codec,
            "rotation": self.rotation, "size_bytes": self.size_bytes,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "VideoInfo":
        return cls(
            path=str(d.get("path", "")),
            duration=_f(d.get("duration")),
            width=_i(d.get("width")),
            height=_i(d.get("height")),
            fps=_f(d.get("fps"), 30.0) or 30.0,
            has_audio=bool(d.get("has_audio", False)),
            audio_channels=_i(d.get("audio_channels")),
            audio_rate=_i(d.get("audio_rate")),
            video_codec=str(d.get("video_codec", "")),
            audio_codec=str(d.get("audio_codec", "")),
            rotation=_i(d.get("rotation")),
            size_bytes=_i(d.get("size_bytes")),
        )


@dataclass
class CutItem:
    """잘라낼 구간 후보. enabled=True 이면 결과 영상에서 빠진다."""
    id: str = field(default_factory=lambda: new_id("cut"))
    start: float = 0.0
    end: float = 0.0
    kind: str = "silence"          # silence | repeat
    label: str = ""
    enabled: bool = True

    def __post_init__(self) -> None:
        self.start = round(max(0.0, _f(self.start)), 3)
        self.end = round(max(self.start, _f(self.end)), 3)
        if self.kind not in ("silence", "repeat"):
            self.kind = "silence"

    @property
    def duration(self) -> float:
        return max(0.0, self.end - self.start)

    @property
    def kind_label(self) -> str:
        return "반복" if self.kind == "repeat" else "무음"

    def to_dict(self) -> dict:
        return {
            "id": self.id, "start": self.start, "end": self.end,
            "kind": self.kind, "label": self.label, "enabled": self.enabled,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "CutItem":
        return cls(
            id=str(d.get("id") or new_id("cut")),
            start=_f(d.get("start")), end=_f(d.get("end")),
            kind=str(d.get("kind", "silence")),
            label=str(d.get("label", "")),
            enabled=bool(d.get("enabled", True)),
        )


@dataclass
class Cue:
    """받아쓰기·대본 문장 하나 (원본 영상 시간 기준)."""
    id: str = field(default_factory=lambda: new_id("cue"))
    start: float = 0.0
    end: float = 0.0
    text: str = ""
    source: str = "local"          # local | groq | srt | script
    estimated: bool = False        # 시간이 추정치인지(대본 붙여넣기)

    def __post_init__(self) -> None:
        self.start = round(max(0.0, _f(self.start)), 3)
        self.end = round(max(self.start, _f(self.end)), 3)

    @property
    def duration(self) -> float:
        return max(0.0, self.end - self.start)

    def to_dict(self) -> dict:
        return {
            "id": self.id, "start": self.start, "end": self.end, "text": self.text,
            "source": self.source, "estimated": self.estimated,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "Cue":
        return cls(
            id=str(d.get("id") or new_id("cue")),
            start=_f(d.get("start")), end=_f(d.get("end")),
            text=str(d.get("text", "")),
            source=str(d.get("source", "local")),
            estimated=bool(d.get("estimated", False)),
        )


@dataclass
class SubtitleLine:
    """한 줄 자막 (원본 영상 시간 기준)."""
    id: str = field(default_factory=lambda: new_id("sub"))
    start: float = 0.0
    end: float = 0.0
    text: str = ""
    enabled: bool = True

    def __post_init__(self) -> None:
        self.start = round(max(0.0, _f(self.start)), 3)
        self.end = round(max(self.start, _f(self.end)), 3)

    @property
    def duration(self) -> float:
        return max(0.0, self.end - self.start)

    def to_dict(self) -> dict:
        return {
            "id": self.id, "start": self.start, "end": self.end,
            "text": self.text, "enabled": self.enabled,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "SubtitleLine":
        return cls(
            id=str(d.get("id") or new_id("sub")),
            start=_f(d.get("start")), end=_f(d.get("end")),
            text=str(d.get("text", "")),
            enabled=bool(d.get("enabled", True)),
        )


FONT_CHOICES = [
    ("맑은 고딕", "Malgun Gothic"),
    ("나눔고딕", "NanumGothic"),
    ("나눔바른고딕", "NanumBarunGothic"),
    ("본고딕(Noto Sans KR)", "Noto Sans KR"),
    ("굴림", "Gulim"),
    ("돋움", "Dotum"),
]

TEXT_COLORS = [
    ("흰색", "#FFFFFF"),
    ("노란색", "#FFE14D"),
    ("연두색", "#B9FF8A"),
    ("하늘색", "#8FD3FF"),
]

OUTLINE_COLORS = [
    ("검정", "#000000"),
    ("진회색", "#2B2B2B"),
    ("남색", "#0B1B3A"),
]


@dataclass
class SubtitleStyle:
    font: str = "Malgun Gothic"     # ASS Fontname (영문 글꼴 이름)
    size: int = 54                  # 1080p 기준 글자 크기(px)
    color: str = "#FFFFFF"
    outline_color: str = "#000000"
    outline_width: float = 4.0
    margin_bottom: int = 70         # 1080p 기준 아래 여백(px)
    bold: bool = True
    max_chars: int = 16             # 한 줄 최대 글자수 (넷플릭스 규칙)

    def to_dict(self) -> dict:
        return {
            "font": self.font, "size": self.size, "color": self.color,
            "outline_color": self.outline_color, "outline_width": self.outline_width,
            "margin_bottom": self.margin_bottom, "bold": self.bold,
            "max_chars": self.max_chars,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "SubtitleStyle":
        return cls(
            font=str(d.get("font", "Malgun Gothic")),
            size=_i(d.get("size"), 54),
            color=str(d.get("color", "#FFFFFF")),
            outline_color=str(d.get("outline_color", "#000000")),
            outline_width=_f(d.get("outline_width"), 4.0),
            margin_bottom=_i(d.get("margin_bottom"), 70),
            bold=bool(d.get("bold", True)),
            max_chars=_i(d.get("max_chars"), 16),
        )


@dataclass
class EffectSettings:
    zoom_enabled: bool = False
    zoom_percent: float = 3.0          # 장면마다 아주 천천히 줌인 (0.5~8%)
    sfx_mode: str = "none"             # none | transition
    sfx_volume: int = 35               # 0..100
    quality: str = "normal"            # high | normal | small

    def to_dict(self) -> dict:
        return {
            "zoom_enabled": self.zoom_enabled, "zoom_percent": self.zoom_percent,
            "sfx_mode": self.sfx_mode, "sfx_volume": self.sfx_volume,
            "quality": self.quality,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "EffectSettings":
        quality = str(d.get("quality", "normal"))
        if quality not in ("high", "normal", "small"):
            quality = "normal"
        sfx_mode = str(d.get("sfx_mode", "none"))
        if sfx_mode not in ("none", "transition"):
            sfx_mode = "none"
        return cls(
            zoom_enabled=bool(d.get("zoom_enabled", False)),
            zoom_percent=max(0.0, min(10.0, _f(d.get("zoom_percent"), 3.0))),
            sfx_mode=sfx_mode,
            sfx_volume=max(0, min(100, _i(d.get("sfx_volume"), 35))),
            quality=quality,
        )


@dataclass
class SilenceSettings:
    noise_db: float = -35.0            # 이 값보다 조용하면 무음으로 봄
    min_duration: float = 0.5          # 이 길이 이상 조용해야 무음 구간
    padding: float = 0.15              # 말소리 앞뒤로 남겨 둘 여유(초)

    def to_dict(self) -> dict:
        return {
            "noise_db": self.noise_db, "min_duration": self.min_duration,
            "padding": self.padding,
        }

    @classmethod
    def from_dict(cls, d: dict) -> "SilenceSettings":
        return cls(
            noise_db=max(-60.0, min(-10.0, _f(d.get("noise_db"), -35.0))),
            min_duration=max(0.05, min(10.0, _f(d.get("min_duration"), 0.5))),
            padding=max(0.0, min(2.0, _f(d.get("padding"), 0.15))),
        )
