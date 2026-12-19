"""FFmpeg 찾기·영상 정보 읽기·무음 감지·파형 추출·프레임/오디오 꺼내기."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from .model import VideoInfo

# 윈도우에서 검은 명령 창이 깜빡이지 않게
CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0


class FFmpegNotFound(RuntimeError):
    pass


def _bundled_ffmpeg() -> str | None:
    """imageio-ffmpeg 가 함께 넣어 준 ffmpeg (설치 불필요)."""
    try:
        import imageio_ffmpeg
        p = imageio_ffmpeg.get_ffmpeg_exe()
        if p and Path(p).exists():
            return str(p)
    except Exception:
        pass
    # PyInstaller(.exe) 안에 묶인 경우 직접 찾아본다
    bases = []
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        bases.append(Path(meipass))
    exe_dir = Path(sys.executable).resolve().parent
    bases.extend([exe_dir, exe_dir / "_internal"])
    for base in bases:
        for sub in (base / "imageio_ffmpeg" / "binaries", base / "binaries", base):
            if not sub.exists():
                continue
            for name in ("ffmpeg.exe", "ffmpeg"):
                candidate = sub / name
                if candidate.exists():
                    return str(candidate)
            hits = sorted(p for p in sub.glob("ffmpeg*") if p.is_file())
            if hits:
                return str(hits[0])
    return None


def find_ffmpeg() -> str:
    """번들 FFmpeg → PATH 순서로 찾는다."""
    env = os.environ.get("AI_VIDEO_CUTTER_FFMPEG")
    if env and Path(env).exists():
        return env
    bundled = _bundled_ffmpeg()
    if bundled:
        return bundled
    which = shutil.which("ffmpeg")
    if which:
        return which
    raise FFmpegNotFound(
        "FFmpeg를 찾을 수 없습니다. imageio-ffmpeg 가 설치되어 있는지 확인해 주세요."
    )


def ffmpeg_label(ffmpeg: str) -> str:
    """'내장 FFmpeg (v9.0.2)' 처럼 보여 줄 짧은 설명."""
    try:
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-version"], capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=15, creationflags=CREATE_NO_WINDOW,
        )
        first = (proc.stdout or "").splitlines()[0] if proc.stdout else ""
        m = re.search(r"version\s+(\S+)", first)
        ver = m.group(1) if m else ""
        return f"내장 FFmpeg {ver}".strip()
    except Exception:
        return "FFmpeg"


def probe_video(path: str, ffmpeg: str | None = None) -> VideoInfo:
    """ffmpeg -i 출력에서 해상도·길이·오디오 정보를 읽는다(ffprobe 없이도 동작)."""
    ffmpeg = ffmpeg or find_ffmpeg()
    path = str(path)
    info = VideoInfo(path=path)
    try:
        info.size_bytes = os.path.getsize(path)
    except OSError:
        pass
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-i", path],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=60, creationflags=CREATE_NO_WINDOW,
    )
    text = proc.stderr or ""
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if m:
        info.duration = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    for line in text.splitlines():
        stripped = line.strip()
        if "Stream #" in stripped and "Video:" in stripped and not info.video_codec:
            m = re.search(r"(\d{2,5})x(\d{2,5})", stripped)
            if m:
                info.width, info.height = int(m.group(1)), int(m.group(2))
            m = re.search(r"([\d.]+)\s*fps", stripped)
            if m:
                try:
                    info.fps = float(m.group(1))
                except ValueError:
                    pass
            m = re.search(r"Video:\s*([A-Za-z0-9_]+)", stripped)
            if m:
                info.video_codec = m.group(1)
        elif "Stream #" in stripped and "Audio:" in stripped:
            info.has_audio = True
            if not info.audio_codec:
                m = re.search(r"Audio:\s*([A-Za-z0-9_]+)", stripped)
                if m:
                    info.audio_codec = m.group(1)
            m = re.search(r"(\d+)\s*Hz", stripped)
            if m and not info.audio_rate:
                info.audio_rate = int(m.group(1))
            low = stripped.lower()
            if not info.audio_channels:
                if "stereo" in low:
                    info.audio_channels = 2
                elif "mono" in low:
                    info.audio_channels = 1
                elif "5.1" in low:
                    info.audio_channels = 6
                else:
                    mch = re.search(r",\s*(\d+)\s*channels", low)
                    if mch:
                        info.audio_channels = int(mch.group(1))
    # 휴대폰 세로 영상 회전 정보
    m = re.search(r"rotation of\s*(-?[\d.]+)\s*degrees", text)
    if m:
        try:
            rot = int(round(float(m.group(1))))
        except ValueError:
            rot = 0
        info.rotation = rot
        if abs(rot) % 180 == 90 and info.width and info.height:
            info.width, info.height = info.height, info.width
    if not info.fps or info.fps <= 0:
        info.fps = 30.0
    if info.width < 0:
        info.width = 0
    if info.height < 0:
        info.height = 0
    return info


def parse_silencedetect(stderr: str, duration: float | None = None) -> list[tuple[float, float]]:
    """silencedetect 로그에서 (시작, 끝) 무음 구간 목록."""
    out: list[tuple[float, float]] = []
    pending: list[float] = []
    for line in (stderr or "").splitlines():
        m = re.search(r"silence_start:\s*(-?[\d.]+)", line)
        if m:
            try:
                pending.append(max(0.0, float(m.group(1))))
            except ValueError:
                pass
            continue
        m = re.search(r"silence_end:\s*(-?[\d.]+)", line)
        if m and pending:
            start = pending.pop(0)
            try:
                end = float(m.group(1))
            except ValueError:
                continue
            if end > start:
                out.append((round(start, 3), round(end, 3)))
    if pending:
        for start in pending:
            if duration and duration > start:
                out.append((round(start, 3), round(float(duration), 3)))
    return out


def detect_silences(
    path: str,
    ffmpeg: str | None = None,
    noise_db: float = -35.0,
    min_duration: float = 0.5,
    duration: float | None = None,
) -> list[tuple[float, float]]:
    """FFmpeg silencedetect 로 조용한 구간을 찾는다."""
    ffmpeg = ffmpeg or find_ffmpeg()
    filter_str = f"silencedetect=noise={float(noise_db):g}dB:d={float(min_duration):g}"
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-nostats", "-i", str(path), "-vn", "-af", filter_str, "-f", "null", "-"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=3600, creationflags=CREATE_NO_WINDOW,
    )
    return parse_silencedetect(proc.stderr or "", duration)


def extract_waveform(
    path: str,
    ffmpeg: str | None = None,
    buckets_per_second: int = 50,
    sample_rate: int = 8000,
) -> list[float]:
    """타임라인에 그릴 오디오 파형(0~1 막대 높이 목록)."""
    ffmpeg = ffmpeg or find_ffmpeg()
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-i", str(path), "-vn",
         "-ac", "1", "-ar", str(sample_rate), "-f", "s16le", "-"],
        capture_output=True, timeout=1800, creationflags=CREATE_NO_WINDOW,
    )
    raw = proc.stdout or b""
    if not raw:
        return []
    try:
        import numpy as np
    except Exception:
        return []
    samples = np.frombuffer(raw[: len(raw) // 2 * 2], dtype="<i2").astype("float32") / 32768.0
    bucket = max(1, sample_rate // buckets_per_second)
    n = len(samples) // bucket
    if n <= 0:
        return []
    arr = np.abs(samples[: n * bucket]).reshape(n, bucket).max(axis=1)
    peak = float(arr.max()) if arr.size else 0.0
    if peak > 0:
        arr = arr / peak
    return [round(float(x), 4) for x in arr]


def extract_audio(
    path: str,
    ffmpeg: str,
    out_path: str,
    *,
    start: float | None = None,
    duration: float | None = None,
    fmt: str = "wav",
) -> str:
    """받아쓰기용 오디오만 꺼낸다. wav=16k 모노 PCM, mp3=16k 모노 32kbps."""
    cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y"]
    if start is not None:
        cmd += ["-ss", f"{max(0.0, start):.3f}"]
    if duration is not None:
        cmd += ["-t", f"{max(0.05, duration):.3f}"]
    cmd += ["-i", str(path), "-vn"]
    if fmt == "mp3":
        cmd += ["-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "32k", out_path]
    else:
        cmd += ["-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", out_path]
    proc = subprocess.run(cmd, capture_output=True, timeout=3600, creationflags=CREATE_NO_WINDOW)
    if proc.returncode != 0 or not Path(out_path).exists():
        err = (proc.stderr or b"").decode("utf-8", "replace")[-500:]
        raise RuntimeError(f"오디오를 꺼내지 못했습니다: {err}")
    return out_path


def extract_frame_jpeg(
    path: str,
    ffmpeg: str,
    t: float,
    *,
    scale_width: int | None = None,
    quality: int = 4,
) -> bytes:
    """지정한 시각의 프레임 하나를 JPEG 바이트로."""
    cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-ss", f"{max(0.0, t):.3f}",
           "-i", str(path), "-frames:v", "1"]
    if scale_width:
        cmd += ["-vf", f"scale={int(scale_width)}:-2"]
    cmd += ["-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", str(int(quality)), "-"]
    proc = subprocess.run(cmd, capture_output=True, timeout=120, creationflags=CREATE_NO_WINDOW)
    return proc.stdout or b""


_FILTER_CACHE: dict[str, set[str]] = {}
_GRAPH_MODE: dict[str, str] = {}


def list_filters(ffmpeg: str) -> set[str]:
    """ffmpeg -filters 로 사용 가능한 필터 이름 집합(캐시)."""
    if ffmpeg in _FILTER_CACHE:
        return _FILTER_CACHE[ffmpeg]
    names: set[str] = set()
    try:
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-filters"], capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=20, creationflags=CREATE_NO_WINDOW,
        )
        for line in (proc.stdout or "").splitlines():
            m = re.match(r"^\s*[T.S.|\s]{2,}\s+([a-zA-Z0-9_]+)\s+\S+->\S+", line)
            if m:
                names.add(m.group(1))
    except Exception:
        pass
    _FILTER_CACHE[ffmpeg] = names
    return names


def has_filter(ffmpeg: str, name: str) -> bool:
    return name in list_filters(ffmpeg)


def filter_graph_args(ffmpeg: str, graph_path: str) -> list[str]:
    """FFmpeg 버전에 맞게 필터 그래프 파일을 넘기는 인자.

    FFmpeg 7+ 는 `-/filter_complex 파일`, 이전 버전은 `-filter_complex_script 파일`.
    """
    if ffmpeg not in _GRAPH_MODE:
        mode = "dash"
        try:
            proc = subprocess.run(
                [ffmpeg, "-hide_banner", "-h", "full"], capture_output=True, text=True,
                encoding="utf-8", errors="replace", timeout=25, creationflags=CREATE_NO_WINDOW,
            )
            help_text = (proc.stdout or "") + (proc.stderr or "")
            if "-/filter_complex" in help_text:
                mode = "dash"
            elif "-filter_complex_script" in help_text:
                mode = "script"
            else:
                mode = "arg"
        except Exception:
            mode = "script"
        _GRAPH_MODE[ffmpeg] = mode
    mode = _GRAPH_MODE[ffmpeg]
    if mode == "dash":
        return ["-/filter_complex", graph_path]
    if mode == "script":
        return ["-filter_complex_script", graph_path]
    return ["-filter_complex", Path(graph_path).read_text(encoding="utf-8")]


def make_workdir(prefix: str = "aivc-") -> Path:
    return Path(tempfile.mkdtemp(prefix=prefix))
