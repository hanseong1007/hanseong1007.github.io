"""컷 자르기·자막 굽기·부드러운 줌·전환 효과음을 FFmpeg 필터 그래프로 만들어 mp4 내보내기."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import threading
import wave
from pathlib import Path

from .ffmpeg_util import CREATE_NO_WINDOW, filter_graph_args, find_ffmpeg, make_workdir
from .model import CutItem, SubtitleLine, VideoInfo


class RenderCancelled(RuntimeError):
    pass


# 품질 프리셋: (crf, preset, audio_bitrate)
QUALITY_PRESETS = {
    "high": (18, "medium", "192k"),
    "normal": (20, "medium", "192k"),
    "small": (24, "fast", "128k"),
}


# ----------------------------------------------------------------------------
# 타임라인 계산
# ----------------------------------------------------------------------------

def enabled_cut_ranges(cuts: list[CutItem], duration: float) -> list[tuple[float, float]]:
    """켜진 컷 구간을 정렬·병합."""
    ranges: list[tuple[float, float]] = []
    for cut in cuts:
        if not cut.enabled:
            continue
        s = max(0.0, min(float(cut.start), duration))
        e = max(0.0, min(float(cut.end), duration))
        if e - s >= 0.03:
            ranges.append((s, e))
    ranges.sort()
    merged: list[tuple[float, float]] = []
    for s, e in ranges:
        if merged and s <= merged[-1][1] + 1e-6:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))
        else:
            merged.append((s, e))
    return merged


def kept_ranges(duration: float, cuts: list[CutItem], min_len: float = 0.05) -> list[tuple[float, float]]:
    """잘라낼 구간을 뺀 나머지(결과 영상에 남는 구간) — 원본 시간 기준."""
    if duration <= 0:
        return []
    cursor = 0.0
    kept: list[tuple[float, float]] = []
    for s, e in enabled_cut_ranges(cuts, duration):
        if s - cursor >= min_len:
            kept.append((round(cursor, 6), round(s, 6)))
        cursor = max(cursor, e)
    if duration - cursor >= min_len:
        kept.append((round(cursor, 6), round(duration, 6)))
    if not kept:
        kept = [(0.0, round(duration, 6))]
    return kept


class TimeMap:
    """원본 타임라인 ↔ 결과 타임라인 변환."""

    def __init__(self, duration: float, kept: list[tuple[float, float]]):
        self.duration = float(duration)
        self.kept = list(kept)
        self.total = sum(max(0.0, e - s) for s, e in self.kept)
        self._offsets: list[float] = []
        acc = 0.0
        for s, e in self.kept:
            self._offsets.append(acc)
            acc += max(0.0, e - s)

    def is_cut(self, t: float) -> bool:
        return not any(s <= t < e for s, e in self.kept)

    def map_time(self, t: float) -> float | None:
        for (s, e), off in zip(self.kept, self._offsets):
            if s <= t < e:
                return off + (t - s)
        if self.kept and abs(t - self.kept[-1][1]) < 1e-6:
            return self.total
        return None

    def map_interval(self, start: float, end: float) -> list[tuple[float, float]]:
        """원본 구간 → 결과 타임라인 구간들(잘린 곳은 빼고 이어 붙임)."""
        out: list[tuple[float, float]] = []
        for (s, e), off in zip(self.kept, self._offsets):
            a = max(start, s)
            b = min(end, e)
            if b - a > 1e-4:
                out.append((off + (a - s), off + (b - s)))
        return out

    def join_times(self) -> list[float]:
        """컷으로 인해 장면이 이어 붙는 결과 타임라인 시각들."""
        return self._offsets[1:] if len(self.kept) > 1 else []


def map_lines_to_output(lines: list[SubtitleLine], time_map: TimeMap) -> list[tuple[float, float, str]]:
    """자막(원본 시간) → 결과 타임라인 이벤트 목록."""
    events: list[tuple[float, float, str]] = []
    for line in lines:
        if not line.enabled:
            continue
        text = (line.text or "").strip()
        if not text:
            continue
        for a, b in time_map.map_interval(line.start, line.end):
            if b - a >= 0.05:
                events.append((round(a, 3), round(b, 3), text))
    events.sort(key=lambda e: (e[0], e[1]))
    return events


def shift_events(
    events: list[tuple[float, float, str]], start: float, end: float
) -> list[tuple[float, float, str]]:
    """결과 타임라인 이벤트를 [start, end] 구간만 남기고 0초 기준으로 옮긴다(미리보기용)."""
    out: list[tuple[float, float, str]] = []
    for a, b, text in events:
        ca = max(a, start)
        cb = min(b, end)
        if cb - ca >= 0.05:
            out.append((round(ca - start, 3), round(cb - start, 3), text))
    return out


# ----------------------------------------------------------------------------
# 효과음 (장면 전환 시 아주 약하게)
# ----------------------------------------------------------------------------

def make_sfx_wav(path: str, volume: int = 35, channels: int = 2, sample_rate: int = 48000) -> str:
    """부드러운 '톡' 소리(약 0.2초) WAV 를 만든다. volume 0~100."""
    import numpy as np
    duration = 0.2
    n = int(sample_rate * duration)
    t = np.arange(n, dtype="float64") / sample_rate
    # 520Hz → 260Hz 로 살짝 내려가는 사인 + 빠른 감쇠
    freq = 520.0 - 260.0 * (t / duration)
    phase = 2 * np.pi * np.cumsum(freq) / sample_rate
    env = np.exp(-t * 28.0) * np.minimum(1.0, t / 0.006)
    amp = 0.28 * max(0.0, min(1.0, float(volume) / 100.0))
    mono = np.sin(phase) * env * amp
    pcm = np.clip(mono * 32767.0, -32768, 32767).astype("<i2")
    if channels >= 2:
        interleaved = np.repeat(pcm, channels).reshape(-1, channels)
    else:
        interleaved = pcm.reshape(-1, 1)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(channels if channels >= 1 else 1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(interleaved.tobytes())
    return str(path)


# ----------------------------------------------------------------------------
# 필터 그래프
# ----------------------------------------------------------------------------

def _even(v: int) -> int:
    v = int(round(v))
    return max(2, v - (v % 2))


def build_render_graph(
    info: VideoInfo,
    kept: list[tuple[float, float]],
    *,
    subtitles_file: str | None = "sub.ass",
    zoom_percent: float = 0.0,
    sfx_joins: list[float] | None = None,
    preview: bool = False,
    out_range: tuple[float, float] | None = None,
) -> tuple[str, float, int]:
    """필터 그래프 문자열, 결과 길이(초), 효과음 입력 개수를 돌려준다.

    - subtitles_file: 작업 폴더 기준 ASS 파일 이름(없으면 자막 안 굽음)
    - sfx_joins: 결과 타임라인에서 효과음을 넣을 시각(장면이 이어 붙는 지점)
    - out_range: 결과 타임라인의 (시작, 끝)만 잘라 미리보기 만들 때
    """
    fps = info.fps if info.fps and 0 < info.fps <= 120 else 30.0
    w, h = int(info.width or 0), int(info.height or 0)
    if w <= 0 or h <= 0:
        w, h = 1920, 1080
    w, h = _even(w), _even(h)
    has_audio = bool(info.has_audio)
    kept = [(max(0.0, s), max(s, e)) for s, e in kept if e - s > 0.01]
    if not kept:
        raise ValueError("남길 구간이 없습니다. 컷 구간을 모두 해제해 주세요.")
    total_kept = sum(e - s for s, e in kept)
    a, b = (0.0, total_kept) if out_range is None else (max(0.0, out_range[0]), min(total_kept, out_range[1]))
    if b - a <= 0.05:
        raise ValueError("미리보기 구간이 너무 짧습니다.")

    chains: list[str] = []
    n = len(kept)
    use_zoom = bool(zoom_percent and zoom_percent > 0)
    for i, (s, e) in enumerate(kept):
        dur = max(0.05, e - s)
        vchain = f"[0:v]trim=start={s:.3f}:end={e:.3f},setpts=PTS-STARTPTS"
        if use_zoom:
            zmax = 1.0 + min(10.0, max(0.1, zoom_percent)) / 100.0
            rate = (zmax - 1.0) / max(1e-6, dur * fps)
            vchain += (
                f",fps={fps:.3f},scale={w * 2}:{h * 2}:flags=bicubic,"
                f"zoompan=z='min(1+{rate:.8f}*on,{zmax:.4f})':"
                f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={w}x{h}:fps={fps:.3f}"
            )
        vchain += f",format=yuv420p[v{i}]"
        chains.append(vchain)
        if has_audio:
            chains.append(
                f"[0:a]atrim=start={s:.3f}:end={e:.3f},asetpts=PTS-STARTPTS,"
                f"aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a{i}]"
            )
    if has_audio:
        pairs = "".join(f"[v{i}][a{i}]" for i in range(n))
        chains.append(f"{pairs}concat=n={n}:v=1:a=1[vcat][acat]")
    else:
        pairs = "".join(f"[v{i}]" for i in range(n))
        chains.append(f"{pairs}concat=n={n}:v=1:a=0[vcat]")

    vcur, acur = "[vcat]", "[acat]" if has_audio else None
    # 미리보기 구간만 잘라내기
    if out_range is not None and (a > 0.001 or b < total_kept - 0.001):
        chains.append(f"[vcat]trim=start={a:.3f}:end={b:.3f},setpts=PTS-STARTPTS[vrange]")
        vcur = "[vrange]"
        if has_audio:
            chains.append(f"[acat]atrim=start={a:.3f}:end={b:.3f},asetpts=PTS-STARTPTS[arange]")
            acur = "[arange]"
    # 자막 굽기
    if subtitles_file:
        chains.append(f"{vcur}ass={subtitles_file}[vsub]")
        vcur = "[vsub]"
    # 미리보기는 작게 인코딩
    if preview:
        factor = 480.0 / min(w, h)
        if factor < 1.0:
            pw, ph = _even(w * factor), _even(h * factor)
            chains.append(f"{vcur}scale={pw}:{ph}:flags=bilinear[vscaled]")
            vcur = "[vscaled]"
    chains.append(f"{vcur}null[vout]")

    # 효과음: 결과 타임라인의 장면 이어 붙는 지점에만
    joins: list[float] = []
    if has_audio and sfx_joins:
        joins = [round(t - a, 3) for t in sfx_joins if (a - 1e-6) <= t < (b - 1e-6) and t - a > 0.02]
    if has_audio:
        if joins:
            mix_inputs = acur or "[acat]"
            for k, t in enumerate(joins):
                ms = int(round(t * 1000))
                chains.append(f"[{k + 1}:a]aresample=48000,adelay={ms}:all=1[s{k}]")
                mix_inputs += f"[s{k}]"
            chains.append(
                f"{mix_inputs}amix=inputs={len(joins) + 1}:duration=first:dropout_transition=0:normalize=0[aout]"
            )
        else:
            chains.append(f"{acur or '[acat]'}anull[aout]")
    graph = ";\n".join(chains)
    return graph, round(b - a, 3), len(joins)


# ----------------------------------------------------------------------------
# 내보내기 실행
# ----------------------------------------------------------------------------

_HMS_RE = re.compile(r"(\d+):(\d+):(\d+(?:\.\d+)?)")


def _parse_progress_time(value: str) -> float | None:
    value = (value or "").strip()
    m = _HMS_RE.match(value)
    if m:
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    try:
        # out_time_ms / out_time_us 는 마이크로초
        return float(value) / 1_000_000.0
    except ValueError:
        return None


def render_video(
    source_path: str,
    info: VideoInfo,
    kept: list[tuple[float, float]],
    out_path: str,
    *,
    subtitles_ass: str | None = None,
    zoom_percent: float = 0.0,
    sfx_joins: list[float] | None = None,
    sfx_volume: int = 35,
    preview: bool = False,
    crf: int = 20,
    preset: str = "medium",
    audio_bitrate: str = "192k",
    out_range: tuple[float, float] | None = None,
    ffmpeg: str | None = None,
    progress_cb=None,
    cancel_event: threading.Event | None = None,
    workdir: str | None = None,
) -> str:
    """FFmpeg 로 최종 mp4(또는 미리보기)를 만든다. 성공하면 out_path 반환."""
    ffmpeg = ffmpeg or find_ffmpeg()
    out_path = str(Path(out_path).resolve())
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    work = Path(workdir).resolve() if workdir else make_workdir("aivc-render-")
    own_work = workdir is None
    try:
        work.mkdir(parents=True, exist_ok=True)
        sub_name: str | None = None
        if subtitles_ass:
            sub_name = "sub.ass"
            (work / sub_name).write_text(subtitles_ass, encoding="utf-8")
        if sfx_joins and info.has_audio and not workdir:
            make_sfx_wav(str(work / "sfx.wav"), sfx_volume, channels=2)
        elif sfx_joins and info.has_audio and not (work / "sfx.wav").exists():
            make_sfx_wav(str(work / "sfx.wav"), sfx_volume, channels=2)

        graph, out_duration, sfx_count = build_render_graph(
            info, kept, subtitles_file=sub_name, zoom_percent=zoom_percent,
            sfx_joins=sfx_joins, preview=preview, out_range=out_range,
        )
        graph_path = work / "graph.txt"
        graph_path.write_text(graph, encoding="utf-8")

        cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
               "-progress", "pipe:1", "-nostats",
               "-i", str(Path(source_path).resolve())]
        for _ in range(sfx_count):
            cmd += ["-i", "sfx.wav"]
        cmd += filter_graph_args(ffmpeg, str(graph_path))
        cmd += ["-map", "[vout]"]
        if info.has_audio:
            cmd += ["-map", "[aout]"]
        cmd += ["-c:v", "libx264", "-preset", preset, "-crf", str(int(crf)),
                "-pix_fmt", "yuv420p"]
        if info.has_audio:
            cmd += ["-c:a", "aac", "-b:a", audio_bitrate]
        cmd += ["-movflags", "+faststart", out_path]

        proc = subprocess.Popen(
            cmd, cwd=str(work), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", bufsize=1,
            creationflags=CREATE_NO_WINDOW,
        )
        errors: list[str] = []
        cancelled = False
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            if line.startswith("out_time="):
                t = _parse_progress_time(line.split("=", 1)[1])
                if t is not None and out_duration > 0 and progress_cb:
                    progress_cb(max(0, min(99, int(100 * t / out_duration))))
            elif line.startswith("progress=end"):
                if progress_cb:
                    progress_cb(100)
            elif "=" not in line:
                errors.append(line)
                errors = errors[-10:]
            if cancel_event is not None and cancel_event.is_set() and not cancelled:
                cancelled = True
                try:
                    proc.terminate()
                except Exception:
                    pass
        code = proc.wait()
        if cancelled:
            try:
                Path(out_path).unlink(missing_ok=True)
            except OSError:
                pass
            raise RenderCancelled("내보내기를 취소했습니다.")
        if code != 0:
            detail = "\n".join(errors[-5:]) or f"FFmpeg 종료 코드 {code}"
            try:
                Path(out_path).unlink(missing_ok=True)
            except OSError:
                pass
            raise RuntimeError(f"영상 내보내기에 실패했습니다.\n{detail}")
        if not Path(out_path).exists() or Path(out_path).stat().st_size == 0:
            raise RuntimeError("영상 파일이 만들어지지 않았습니다. FFmpeg 오류를 확인해 주세요.")
        if progress_cb:
            progress_cb(100)
        return out_path
    finally:
        if own_work:
            shutil.rmtree(work, ignore_errors=True)
