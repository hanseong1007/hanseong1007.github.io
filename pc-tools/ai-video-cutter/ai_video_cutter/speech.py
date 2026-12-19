"""말소리 받아쓰기 — ① 오프라인 로컬 Whisper(선택 설치) ② 무료 Groq Whisper API ③ 붙여넣기.

로컬 엔진은 앱에 기본 포함하지 않고, 사용자가 [로컬 엔진 설치]를 누르면
사용자 폴더(%LOCALAPPDATA%/AIVideoCutter/pylibs)에 설치해 sys.path 에 더한다.
"""
from __future__ import annotations

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from .ffmpeg_util import CREATE_NO_WINDOW, extract_audio
from .model import Cue, new_id


class SpeechError(RuntimeError):
    """사용자에게 그대로 보여 줄 수 있는 받아쓰기 오류."""


LANGUAGE_CHOICES = [
    ("한국어", "ko"),
    ("English", "en"),
    ("日本語", "ja"),
    ("中文", "zh"),
    ("자동 감지", ""),
]

LOCAL_ENGINES = {
    "faster_whisper": {
        "label": "faster-whisper (빠름·추천)",
        "pip": "faster-whisper",
        "module": "faster_whisper",
        "models": ["tiny", "base", "small", "medium", "large-v3"],
        "default_model": "small",
    },
    "openai_whisper": {
        "label": "openai-whisper (정확·느림, torch 필요)",
        "pip": "openai-whisper",
        "module": "whisper",
        "models": ["tiny", "base", "small", "medium", "large"],
        "default_model": "base",
    },
}

GROQ_MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"]
GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
GROQ_MAX_BYTES = 24 * 1024 * 1024          # Groq 무료 업로드 한도(25MB) 아래로
GROQ_CHUNK_SECONDS = 900                    # 길면 15분씩 나눠 보낸다


def app_data_dir() -> Path:
    """개인 설정·선택 설치 라이브러리 폴더."""
    override = os.environ.get("AI_VIDEO_CUTTER_HOME")
    if override:
        return Path(override)
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        return Path(base) / "AIVideoCutter"
    return Path.home() / ".ai-video-cutter"


def local_libs_dir() -> Path:
    return app_data_dir() / "pylibs"


def _ensure_libs_on_path() -> None:
    libs = str(local_libs_dir())
    if Path(libs).is_dir() and libs not in sys.path:
        sys.path.append(libs)


def local_engine_available(engine: str) -> bool:
    key = engine if engine in LOCAL_ENGINES else "faster_whisper"
    module = LOCAL_ENGINES[key]["module"]
    if importlib.util.find_spec(module) is not None:
        return True
    _ensure_libs_on_path()
    try:
        importlib.invalidate_caches()
        return importlib.util.find_spec(module) is not None
    except Exception:
        return False


def python_for_pip() -> str | None:
    """로컬 엔진 설치(pip)에 쓸 파이썬 실행 파일.

    .exe(묶인 실행 파일)에서는 시스템에 설치된 파이썬을 찾는다.
    """
    if not getattr(sys, "frozen", False):
        return sys.executable
    candidates = ["python", "python3", "py"]
    for name in candidates:
        found = shutil.which(name)
        if found:
            return found
    # 윈도우 흔한 설치 경로
    if os.name == "nt":
        local = os.environ.get("LOCALAPPDATA", "")
        for version in ("312", "311", "310", "313", "39"):
            p = Path(local) / "Programs" / "Python" / f"Python{version}" / "python.exe"
            if p.exists():
                return str(p)
            p = Path(f"C:/Python{version}/python.exe")
            if p.exists():
                return str(p)
    return None


def local_install_command(engine: str) -> list[str]:
    key = engine if engine in LOCAL_ENGINES else "faster_whisper"
    pkg = LOCAL_ENGINES[key]["pip"]
    python = python_for_pip()
    if not python:
        raise SpeechError(
            "로컬 Whisper 설치에는 파이썬(Python)이 필요합니다.\n"
            "https://www.python.org/downloads/ 에서 설치('Add python.exe to PATH' 체크)한 뒤 다시 눌러 주세요.\n"
            "또는 [② Groq 무료 API]를 쓰면 설치 없이 바로 받아쓸 수 있습니다."
        )
    target = str(local_libs_dir())
    return [python, "-m", "pip", "install", "--upgrade", "--target", target, pkg]


def pip_command_friendly() -> str:
    return "pip install faster-whisper"


def install_local_engine(engine: str, progress_cb=None, cancel_event=None) -> int:
    """로컬 Whisper 엔진을 사용자 폴더에 설치한다. (QThread 에서 실행)"""
    cmd = local_install_command(engine)
    Path(local_libs_dir()).mkdir(parents=True, exist_ok=True)
    creationflags = CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.Popen(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        encoding="utf-8", errors="replace", bufsize=1, creationflags=creationflags,
    )
    tail: list[str] = []
    assert proc.stdout is not None
    for line in proc.stdout:
        line = line.rstrip()
        if line:
            tail.append(line)
            tail = tail[-30:]
            if progress_cb:
                progress_cb(line)
        if cancel_event is not None and cancel_event.is_set():
            proc.terminate()
            break
    code = proc.wait()
    if code != 0:
        detail = "\n".join(tail[-6:])
        raise SpeechError(f"로컬 엔진 설치에 실패했습니다. (종료 코드 {code})\n{detail}")
    _ensure_libs_on_path()
    importlib.invalidate_caches()
    return code


# ----------------------------------------------------------------------------
# ① 로컬 Whisper
# ----------------------------------------------------------------------------

def _clean_text(text: str) -> str:
    return " ".join((text or "").split())


def transcribe_local(
    audio_path: str,
    engine: str = "faster_whisper",
    model: str = "small",
    language: str = "ko",
    progress_cb=None,
    cancel_event=None,
    audio_duration: float = 0.0,
) -> list[Cue]:
    """wav 오디오 파일을 로컬 Whisper 로 받아쓴다."""
    key = engine if engine in LOCAL_ENGINES else "faster_whisper"
    _ensure_libs_on_path()
    lang = language or None
    if not local_engine_available(key):
        pkg = LOCAL_ENGINES[key]["pip"]
        raise SpeechError(
            f"로컬 Whisper({key})가 아직 설치되지 않았습니다.\n"
            f"[로컬 엔진 설치] 버튼을 누르거나 명령 창에서  pip install {pkg}  를 실행해 주세요.\n"
            "또는 [② Groq 무료 API]를 쓰면 설치 없이 받아쓸 수 있습니다."
        )
    cues: list[Cue] = []
    if key == "faster_whisper":
        try:
            from faster_whisper import WhisperModel  # type: ignore
        except Exception as exc:  # pragma: no cover - 실제 환경 의존
            raise SpeechError(f"faster-whisper 를 불러오지 못했습니다: {exc}") from exc
        try:
            if progress_cb:
                progress_cb(2, f"로컬 모델 준비 중… ({model})")
            whisper_model = WhisperModel(model, device="cpu", compute_type="int8")
            segments, _info = whisper_model.transcribe(
                audio_path, language=lang, beam_size=5, vad_filter=False,
            )
            total = audio_duration or 0.0
            for seg in segments:
                if cancel_event is not None and cancel_event.is_set():
                    break
                text = _clean_text(getattr(seg, "text", ""))
                start = float(getattr(seg, "start", 0.0))
                end = float(getattr(seg, "end", start + 0.5))
                if text:
                    cues.append(Cue(id=new_id("cue"), start=start, end=max(end, start + 0.05),
                                    text=text, source="local"))
                if progress_cb and total > 0:
                    pct = min(99, int(100 * end / total))
                    progress_cb(pct, f"받아쓰는 중… {int(end)}초 / {int(total)}초")
        except SpeechError:
            raise
        except Exception as exc:
            raise SpeechError(
                f"로컬 받아쓰기에 실패했습니다: {exc}\n"
                "처음 실행 때는 모델을 인터넷에서 내려받습니다(잠시 기다려 주세요)."
            ) from exc
    else:
        try:
            import whisper  # type: ignore
        except Exception as exc:  # pragma: no cover - 실제 환경 의존
            raise SpeechError(f"openai-whisper 를 불러오지 못했습니다: {exc}") from exc
        try:
            if progress_cb:
                progress_cb(3, f"로컬 모델 준비 중… ({model})")
            whisper_model = whisper.load_model(model)
            if progress_cb:
                progress_cb(8, "받아쓰는 중… (openai-whisper)")
            result = whisper_model.transcribe(audio_path, language=lang, fp16=False, verbose=False)
            for seg in result.get("segments", []):
                if cancel_event is not None and cancel_event.is_set():
                    break
                text = _clean_text(seg.get("text", ""))
                start = float(seg.get("start", 0.0))
                end = float(seg.get("end", start + 0.5))
                if text:
                    cues.append(Cue(id=new_id("cue"), start=start, end=max(end, start + 0.05),
                                    text=text, source="local"))
        except SpeechError:
            raise
        except Exception as exc:
            raise SpeechError(
                f"로컬 받아쓰기에 실패했습니다: {exc}\n"
                "처음 실행 때는 모델을 인터넷에서 내려받습니다."
            ) from exc
    if progress_cb and not (cancel_event is not None and cancel_event.is_set()):
        progress_cb(100, "받아쓰기 완료")
    return cues


# ----------------------------------------------------------------------------
# ② Groq Whisper API (무료 티어 · 초고속)
# ----------------------------------------------------------------------------

def build_multipart(
    fields: list[tuple[str, str]],
    files: list[tuple[str, str, bytes, str]],
) -> tuple[bytes, str]:
    """multipart/form-data 본문과 boundary 문자열."""
    boundary = "----AIVideoCutter" + uuid.uuid4().hex
    parts: list[bytes] = []
    for name, value in fields:
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8")
            + str(value).encode("utf-8") + b"\r\n"
        )
    for name, filename, content, ctype in files:
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
            f"Content-Type: {ctype}\r\n\r\n".encode("utf-8") + content + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), boundary


def groq_error_message(code: int, detail: str = "") -> str:
    if code == 401:
        return "Groq API 키가 올바르지 않습니다. console.groq.com/keys 에서 키를 다시 확인해 주세요."
    if code == 403:
        return "Groq API 사용 권한이 없습니다. 키의 권한을 확인해 주세요."
    if code == 413:
        return "오디오 파일이 너무 큽니다. 영상을 짧게 나누거나 다시 시도해 주세요."
    if code == 429:
        return "Groq 무료 사용량/속도 제한에 걸렸습니다. 1~2분 뒤 다시 시도해 주세요."
    if code >= 500:
        return "Groq 서버가 잠시 바쁩니다. 잠시 뒤 다시 시도해 주세요."
    suffix = f" ({detail[:200]})" if detail else ""
    return f"Groq API 오류가 났습니다. (HTTP {code}){suffix}"


def parse_groq_payload(payload: dict, offset: float = 0.0) -> list[Cue]:
    """verbose_json 응답 → Cue 목록."""
    cues: list[Cue] = []
    for seg in payload.get("segments") or []:
        text = _clean_text(seg.get("text", ""))
        if not text:
            continue
        start = offset + float(seg.get("start", 0.0) or 0.0)
        end = offset + float(seg.get("end", 0.0) or 0.0)
        cues.append(Cue(id=new_id("cue"), start=start, end=max(end, start + 0.05),
                        text=text, source="groq"))
    if not cues and _clean_text(payload.get("text", "")):
        dur = float(payload.get("duration") or 0.0)
        start = offset
        end = offset + max(dur, 0.5)
        cues.append(Cue(id=new_id("cue"), start=start, end=end,
                        text=_clean_text(payload["text"]), source="groq", estimated=True))
    return cues


def groq_request(
    audio_bytes: bytes,
    filename: str,
    api_key: str,
    model: str = "whisper-large-v3-turbo",
    language: str = "ko",
    timeout: int = 300,
) -> dict:
    """Groq Whisper 에 오디오 한 조각을 보내고 JSON 응답을 돌려준다."""
    fields = [
        ("model", model),
        ("response_format", "verbose_json"),
        ("temperature", "0"),
        ("timestamp_granularities[]", "segment"),
    ]
    if language:
        fields.append(("language", language))
    body, boundary = build_multipart(fields, [("file", filename, audio_bytes, "audio/mpeg")])
    req = urllib.request.Request(
        GROQ_URL, data=body, method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Accept": "application/json",
            "User-Agent": "AIVideoCutter/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = json.loads(exc.read().decode("utf-8", "replace")).get("error", {}).get("message", "")
        except Exception:
            pass
        raise SpeechError(groq_error_message(exc.code, detail)) from exc
    except urllib.error.URLError as exc:
        raise SpeechError(f"인터넷에 연결하지 못했습니다. 연결을 확인해 주세요. ({exc.reason})") from exc
    except TimeoutError as exc:
        raise SpeechError("Groq 응답이 너무 늦습니다. 잠시 뒤 다시 시도해 주세요.") from exc
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise SpeechError("Groq 응답을 이해하지 못했습니다. 다시 시도해 주세요.") from exc


def transcribe_groq(
    audio_path: str,
    api_key: str,
    model: str = "whisper-large-v3-turbo",
    language: str = "ko",
    ffmpeg: str | None = None,
    progress_cb=None,
    cancel_event=None,
    chunk_seconds: float = GROQ_CHUNK_SECONDS,
    audio_duration: float = 0.0,
) -> list[Cue]:
    """오디오(mp3 16k 모노)를 Groq Whisper 로 받아쓴다. 길면 나눠 보낸다."""
    api_key = (api_key or "").strip()
    if not api_key:
        raise SpeechError(
            "Groq API 키를 입력해 주세요.\n무료 키는 https://console.groq.com/keys 에서 1분이면 만들 수 있습니다."
        )
    path = Path(audio_path)
    if not path.exists():
        raise SpeechError("받아쓸 오디오 파일이 없습니다. 영상을 다시 불러와 주세요.")
    total_size = path.stat().st_size
    needs_split = total_size > GROQ_MAX_BYTES or (audio_duration and audio_duration > chunk_seconds)
    cues: list[Cue] = []
    if not needs_split:
        if progress_cb:
            progress_cb(10, "Groq Whisper 로 받아쓰는 중…")
        if cancel_event is not None and cancel_event.is_set():
            return []
        payload = groq_request(path.read_bytes(), path.name, api_key, model, language)
        cues = parse_groq_payload(payload, 0.0)
        if progress_cb:
            progress_cb(100, "받아쓰기 완료")
        return cues
    if not ffmpeg:
        raise SpeechError("오디오를 나누려면 FFmpeg 가 필요합니다.")
    duration = audio_duration or 0.0
    if duration <= 0:
        raise SpeechError("오디오 길이를 알 수 없어 나눠 보낼 수 없습니다.")
    count = int(duration // chunk_seconds) + (1 if duration % chunk_seconds > 0.1 else 0)
    chunk_dir = Path(tempfile.mkdtemp(prefix="aivc-groq-"))
    try:
        for index in range(count):
            if cancel_event is not None and cancel_event.is_set():
                break
            start = index * chunk_seconds
            length = min(chunk_seconds, duration - start)
            chunk_path = str(chunk_dir / f"chunk_{index:03d}.mp3")
            extract_audio(str(path), ffmpeg, chunk_path, start=start, duration=length, fmt="mp3")
            if progress_cb:
                progress_cb(int(5 + 90 * index / count), f"Groq Whisper 로 받아쓰는 중… ({index + 1}/{count})")
            payload = groq_request(Path(chunk_path).read_bytes(), f"chunk_{index:03d}.mp3",
                                   api_key, model, language)
            cues.extend(parse_groq_payload(payload, offset=start))
            try:
                Path(chunk_path).unlink()
            except OSError:
                pass
    finally:
        shutil.rmtree(chunk_dir, ignore_errors=True)
    if progress_cb and not (cancel_event is not None and cancel_event.is_set()):
        progress_cb(100, "받아쓰기 완료")
    return cues


def groq_key_from_env() -> str:
    return (os.environ.get("GROQ_API_KEY") or "").strip()
