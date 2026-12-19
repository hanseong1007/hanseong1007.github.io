"""오프스크린으로 앱 화면을 그려 PNG 로 저장한다(레이아웃 확인용).

사용법(리눅스 컨테이너):
    QT_QPA_PLATFORM=offscreen python tools/make_preview.py downloads/ai-video-cutter-preview.png [탭번호]
"""
from __future__ import annotations

import os
import sys
import tempfile
import wave
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def _write_demo_audio(path: Path, duration: float = 34.0, sample_rate: int = 16000) -> None:
    """말소리 흉내: 2~3초씩 소리, 1~2초씩 조용한 구간이 번갈아 나오는 WAV."""
    import numpy as np
    n = int(duration * sample_rate)
    t = np.arange(n) / sample_rate
    signal = np.zeros(n, dtype="float64")
    speech_spans = [(0.6, 3.2), (4.9, 7.6), (9.4, 11.8), (13.6, 16.4), (18.2, 20.6), (22.4, 25.0), (27.0, 29.2), (30.8, 33.2)]
    for start, end in speech_spans:
        i0, i1 = int(start * sample_rate), int(end * sample_rate)
        tt = t[i0:i1]
        # 여러 음높이를 섞어 말소리처럼 들리게
        carrier = (
            np.sin(2 * np.pi * 180 * tt)
            + 0.6 * np.sin(2 * np.pi * 260 * tt)
            + 0.35 * np.sin(2 * np.pi * 420 * tt)
        )
        wobble = 0.55 + 0.45 * np.abs(np.sin(2 * np.pi * 3.1 * tt))
        fade = np.minimum(1.0, np.minimum((tt - start) / 0.05, (end - tt) / 0.08))
        signal[i0:i1] = carrier * wobble * np.clip(fade, 0, 1) * 0.25
    pcm = np.clip(signal * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())


def _make_demo_video(scratch: Path) -> Path:
    from ai_video_cutter.ffmpeg_util import find_ffmpeg
    import subprocess

    ffmpeg = find_ffmpeg()
    audio = scratch / "tone.wav"
    _write_demo_audio(audio)
    video = scratch / "주말_브이로그_데모.mp4"
    subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
         "-f", "lavfi", "-i", "color=c=0x1d2b3a:size=1280x720:rate=30:duration=34",
         "-i", str(audio), "-shortest",
         "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", str(video)],
        check=True, capture_output=True,
    )
    return video


def _make_demo_frame(path: Path) -> str:
    """미리보기 캔버스에 띄울 그럴듯한 데모 장면(그라데이션 + 글자)."""
    from PIL import Image, ImageDraw, ImageFont

    width, height = 1280, 720
    image = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(image)
    for y in range(height):
        r = int(24 + 80 * y / height)
        g = int(60 + 95 * y / height)
        b = int(110 + 90 * y / height)
        draw.line([(0, y), (width, y)], fill=(r, g, b))
    # 호수 느낌의 타원 + 해
    draw.ellipse([(820, 70), (1120, 370)], fill=(255, 214, 150))
    draw.ellipse([(120, 430), (1160, 780)], fill=(36, 92, 130))
    draw.ellipse([(320, 500), (900, 760)], fill=(52, 118, 158))
    font = None
    for candidate in (
        "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf",
        r"C:\Windows\Fonts\malgun.ttf",
    ):
        if Path(candidate).is_file():
            font = ImageFont.truetype(candidate, 58)
            break
    if font is not None:
        draw.text((70, 80), "주말 브이로그 · 조례호수공원", font=font, fill=(255, 255, 255))
        small = ImageFont.truetype(str(font.path), 34)
        draw.text((74, 160), "AI 영상 자동 편집기 데모 장면", font=small, fill=(210, 230, 250))
    out = path / "demo_frame.png"
    image.save(out)
    return str(out)


def build_demo_window(scratch: Path):
    """데모 상태가 들어간 MainWindow 를 만든다."""
    from ai_video_cutter.app import create_app
    from ai_video_cutter.ffmpeg_util import detect_silences, extract_waveform, probe_video
    from ai_video_cutter.main_window import MainWindow
    from ai_video_cutter.model import Cue
    from ai_video_cutter.silence import build_silence_cuts

    os.environ["AI_VIDEO_CUTTER_HOME"] = str(scratch / "config")
    app = create_app([])
    video = _make_demo_video(scratch)
    window = MainWindow()
    window.resize(1480, 930)
    window.show()
    window.open_video(str(video))
    info = window.info
    silences = detect_silences(str(video), window.ffmpeg, -35.0, 0.6, info.duration)
    window.waveform = extract_waveform(str(video), window.ffmpeg)
    window.cuts = build_silence_cuts(silences, 0.15, info.duration)
    window.cues = [
        Cue(start=0.6, end=3.2, text="여러분 안녕하세요 오늘은 조례호수공원에 왔는데요"),
        Cue(start=4.9, end=7.6, text="여기 가을에 오면 진짜 좋거든요"),
        Cue(start=9.4, end=11.8, text="여기 가을에 오면 진짜 좋거든요 근데 주차가 조금 불편해요"),
        Cue(start=13.6, end=16.4, text="사람들이 별로 없어서 산책하기 정말 좋습니다"),
        Cue(start=18.2, end=20.6, text="그리고 근처에 카페도 많아요"),
        Cue(start=22.4, end=25.0, text="제가 추천하는 산책 코스는 호수 한 바퀴예요"),
        Cue(start=27.0, end=29.2, text="지금 소리 한번 들어보시면 바람 소리도 들리죠"),
        Cue(start=30.8, end=33.2, text="다음에 또 좋은 곳 데리고 올게요 감사합니다"),
    ]
    window.set_cues(window.cues)
    window.apply_repeated_sentences(auto=True)
    window.make_subtitles(auto=True)
    window._refresh_all()
    frame_path = _make_demo_frame(scratch)
    from PySide6.QtGui import QImage
    # 미리보기 장면: 잘리지 않는 말소리 구간(10.6초)에 놓는다
    window.playhead = 10.6
    window._seek_timer.stop()
    window._frame_token += 50   # 백그라운드 프레임 요청 결과는 버린다
    window.timeline.set_playhead(window.playhead)
    window._update_time_label()
    window.preview_canvas.set_frame(QImage(frame_path))
    window._update_canvas_overlay()
    app.processEvents()
    app.processEvents()
    return app, window


def main() -> int:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "downloads/ai-video-cutter-preview.png")
    tab = int(sys.argv[2]) if len(sys.argv) > 2 else 0
    out.parent.mkdir(parents=True, exist_ok=True)
    scratch = Path(tempfile.mkdtemp(prefix="aivc-preview-"))
    app, window = build_demo_window(scratch)
    window.tabs.setCurrentIndex(tab)
    app.processEvents()
    app.processEvents()
    grabbed = window.grab()
    grabbed.save(str(out))
    print(f"saved {out} ({grabbed.width()}x{grabbed.height()}) tab={tab}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
