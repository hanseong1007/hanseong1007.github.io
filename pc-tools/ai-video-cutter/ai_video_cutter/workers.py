"""배경 작업(QThread) — 무음·파형 분석, 받아쓰기, 로컬 엔진 설치, 미리보기/내보내기 렌더."""
from __future__ import annotations

import shutil
import threading
from pathlib import Path

from PySide6.QtCore import QThread, Signal

from .ffmpeg_util import detect_silences, extract_audio, extract_waveform
from .render import RenderCancelled, render_video
from .speech import (
    SpeechError, install_local_engine, transcribe_groq, transcribe_local,
)


class AnalyzeWorker(QThread):
    """무음 구간 + 타임라인 파형을 한 번에 뽑는다."""
    done = Signal(object)      # {"silences": [...], "waveform": [...]}
    failed = Signal(str)

    def __init__(self, path: str, ffmpeg: str, noise_db: float, min_duration: float,
                 duration: float, want_waveform: bool = True, parent=None):
        super().__init__(parent)
        self.path = path
        self.ffmpeg = ffmpeg
        self.noise_db = noise_db
        self.min_duration = min_duration
        self.duration = duration
        self.want_waveform = want_waveform

    def run(self) -> None:  # noqa: D401
        try:
            silences = detect_silences(
                self.path, self.ffmpeg, self.noise_db, self.min_duration, self.duration,
            )
            waveform: list[float] = []
            if self.want_waveform:
                try:
                    waveform = extract_waveform(self.path, self.ffmpeg)
                except Exception:
                    waveform = []
            self.done.emit({"silences": silences, "waveform": waveform})
        except Exception as exc:  # pragma: no cover - 환경 의존
            self.failed.emit(str(exc))


class TranscribeWorker(QThread):
    """오디오를 꺼내 로컬 Whisper / Groq Whisper 로 받아쓴다."""
    progress = Signal(int, str)
    done = Signal(object)       # list[Cue]
    failed = Signal(str)

    def __init__(self, video_path: str, ffmpeg: str, *, mode: str,
                 local_engine: str = "faster_whisper", model: str = "small",
                 language: str = "ko", api_key: str = "", duration: float = 0.0, parent=None):
        super().__init__(parent)
        self.video_path = video_path
        self.ffmpeg = ffmpeg
        self.mode = mode            # local | groq
        self.local_engine = local_engine
        self.model = model
        self.language = language
        self.api_key = api_key
        self.duration = duration
        self._cancel = threading.Event()

    def cancel(self) -> None:
        self._cancel.set()

    def _emit_progress(self, pct: int, msg: str = "") -> None:
        if not self._cancel.is_set():
            self.progress.emit(int(pct), msg)

    def run(self) -> None:  # noqa: D401
        work = Path(__import__("tempfile").mkdtemp(prefix="aivc-speech-"))
        try:
            self._emit_progress(1, "오디오를 꺼내는 중…")
            fmt = "mp3" if self.mode == "groq" else "wav"
            audio_path = str(work / f"audio.{fmt}")
            extract_audio(self.video_path, self.ffmpeg, audio_path, fmt=fmt)
            if self._cancel.is_set():
                self.done.emit([])
                return
            if self.mode == "groq":
                cues = transcribe_groq(
                    audio_path, self.api_key, model=self.model, language=self.language,
                    ffmpeg=self.ffmpeg, progress_cb=self._emit_progress,
                    cancel_event=self._cancel, audio_duration=self.duration,
                )
            else:
                cues = transcribe_local(
                    audio_path, engine=self.local_engine, model=self.model,
                    language=self.language, progress_cb=self._emit_progress,
                    cancel_event=self._cancel, audio_duration=self.duration,
                )
            self.done.emit(cues if not self._cancel.is_set() else [])
        except SpeechError as exc:
            self.failed.emit(str(exc))
        except Exception as exc:  # noqa: BLE001
            self.failed.emit(f"받아쓰기에 실패했습니다: {exc}")
        finally:
            shutil.rmtree(work, ignore_errors=True)


class InstallWorker(QThread):
    """로컬 Whisper 엔진(pip)을 사용자 폴더에 설치한다."""
    progress = Signal(str)
    done = Signal(str)
    failed = Signal(str)

    def __init__(self, engine: str, parent=None):
        super().__init__(parent)
        self.engine = engine
        self._cancel = threading.Event()

    def cancel(self) -> None:
        self._cancel.set()

    def run(self) -> None:  # noqa: D401
        try:
            install_local_engine(
                self.engine,
                progress_cb=lambda line: self.progress.emit(line),
                cancel_event=self._cancel,
            )
            self.done.emit("로컬 엔진 설치가 끝났습니다.")
        except SpeechError as exc:
            self.failed.emit(str(exc))
        except Exception as exc:  # noqa: BLE001
            self.failed.emit(f"로컬 엔진 설치에 실패했습니다: {exc}")


class RenderWorker(QThread):
    """FFmpeg 내보내기(최종 mp4 또는 미리보기 mp4)."""
    progress = Signal(int)
    done = Signal(str)
    failed = Signal(str)

    def __init__(self, source_path: str, info, kept, out_path: str, *, ffmpeg: str,
                 subtitles_ass: str | None = None, zoom_percent: float = 0.0,
                 sfx_joins: list[float] | None = None, sfx_volume: int = 35,
                 preview: bool = False, crf: int = 20, preset: str = "medium",
                 audio_bitrate: str = "192k", out_range: tuple[float, float] | None = None,
                 parent=None):
        super().__init__(parent)
        self.source_path = source_path
        self.info = info
        self.kept = list(kept)
        self.out_path = out_path
        self.ffmpeg = ffmpeg
        self.subtitles_ass = subtitles_ass
        self.zoom_percent = zoom_percent
        self.sfx_joins = sfx_joins
        self.sfx_volume = sfx_volume
        self.preview = preview
        self.crf = crf
        self.preset = preset
        self.audio_bitrate = audio_bitrate
        self.out_range = out_range
        self._cancel = threading.Event()

    def cancel(self) -> None:
        self._cancel.set()

    def run(self) -> None:  # noqa: D401
        try:
            out = render_video(
                self.source_path, self.info, self.kept, self.out_path,
                subtitles_ass=self.subtitles_ass, zoom_percent=self.zoom_percent,
                sfx_joins=self.sfx_joins, sfx_volume=self.sfx_volume,
                preview=self.preview, crf=self.crf, preset=self.preset,
                audio_bitrate=self.audio_bitrate, out_range=self.out_range,
                ffmpeg=self.ffmpeg, progress_cb=self.progress.emit,
                cancel_event=self._cancel,
            )
            self.done.emit(out)
        except RenderCancelled as exc:
            self.failed.emit(str(exc))
        except Exception as exc:  # noqa: BLE001
            self.failed.emit(str(exc))


class FrameWorker(QThread):
    """지정한 시각의 프레임 한 장을 JPEG 바이트로 뽑는다."""
    done = Signal(int, bytes)     # token, jpeg bytes

    def __init__(self, path: str, ffmpeg: str, t: float, token: int,
                 scale_width: int | None = None, parent=None):
        super().__init__(parent)
        from .ffmpeg_util import extract_frame_jpeg
        self._extract = extract_frame_jpeg
        self.path = path
        self.ffmpeg = ffmpeg
        self.t = t
        self.token = token
        self.scale_width = scale_width

    def run(self) -> None:  # noqa: D401
        try:
            data = self._extract(self.path, self.ffmpeg, self.t, scale_width=self.scale_width)
        except Exception:
            data = b""
        self.done.emit(self.token, data or b"")
