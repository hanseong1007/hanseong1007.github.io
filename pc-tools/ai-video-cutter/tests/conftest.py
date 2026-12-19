"""테스트 공통 준비물 — 오프스크린 Qt, 임시 설정 폴더, FFmpeg 로 만든 짧은 데모 영상."""
from __future__ import annotations

import os
import sys
import time
import wave
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def _ensure_fontconfig() -> None:
    """리눅스 컨테이너에 fontconfig 설정이 없으면 한국어 글꼴 별칭이 든 임시 설정을 만든다."""
    if os.name == "nt" or Path("/etc/fonts/fonts.conf").exists():
        return
    if os.environ.get("FONTCONFIG_FILE"):
        return
    kr_font = Path("/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf")
    if not kr_font.exists():
        return
    cache = Path("/tmp/aivc-test-fontcache")
    conf_path = Path("/tmp/aivc-test-fonts.conf")
    try:
        conf_path.write_text(
            '<?xml version="1.0"?>\n'
            '<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">\n'
            "<fontconfig>\n"
            "  <dir>/usr/share/fonts/pickle-hwp</dir>\n"
            "  <dir>/usr/share/fonts/truetype</dir>\n"
            "  <dir>/usr/share/fonts/opentype</dir>\n"
            f"  <cachedir>{cache}</cachedir>\n"
            "  <alias><family>Malgun Gothic</family><prefer><family>Noto Sans CJK KR</family></prefer></alias>\n"
            "  <alias><family>맑은 고딕</family><prefer><family>Noto Sans CJK KR</family></prefer></alias>\n"
            "  <alias><family>sans-serif</family><prefer><family>Noto Sans CJK KR</family></prefer></alias>\n"
            "</fontconfig>\n",
            encoding="utf-8",
        )
        os.environ["FONTCONFIG_FILE"] = str(conf_path)
    except OSError:
        pass


_ensure_fontconfig()

import pytest  # noqa: E402


# ----------------------------------------------------------------------------
# Qt
# ----------------------------------------------------------------------------

@pytest.fixture(scope="session")
def qapp():
    from ai_video_cutter.app import create_app

    app = create_app([])
    yield app


@pytest.fixture
def app_home(tmp_path, monkeypatch):
    """설정·라이브러리 폴더가 테스트마다 따로 생기게 한다."""
    target = tmp_path / "aivc_home"
    target.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("AI_VIDEO_CUTTER_HOME", str(target))
    return target


# ----------------------------------------------------------------------------
# FFmpeg · 데모 영상
# ----------------------------------------------------------------------------

def _write_speech_like_wav(path: Path, duration: float = 9.0, sample_rate: int = 16000) -> list[tuple[float, float]]:
    """말소리 흉내(사인 여러 겹)와 조용한 구간이 번갈아 있는 WAV.

    돌려주는 값: 소리가 있는 (시작, 끝) 구간 목록.
    """
    import numpy as np

    spans = [(0.3, 1.9), (2.9, 4.3), (5.3, 7.0)]
    n = int(duration * sample_rate)
    t = np.arange(n) / sample_rate
    signal = np.zeros(n, dtype="float64")
    for start, end in spans:
        i0, i1 = int(start * sample_rate), int(end * sample_rate)
        tt = t[i0:i1]
        carrier = (
            np.sin(2 * np.pi * 200 * tt)
            + 0.5 * np.sin(2 * np.pi * 300 * tt)
            + 0.3 * np.sin(2 * np.pi * 500 * tt)
        )
        envelope = 0.6 + 0.4 * np.abs(np.sin(2 * np.pi * 3.0 * tt))
        signal[i0:i1] = carrier * envelope * 0.3
    pcm = np.clip(signal * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())
    return spans


@pytest.fixture(scope="session")
def ffmpeg_exe():
    from ai_video_cutter.ffmpeg_util import find_ffmpeg

    return find_ffmpeg()


@pytest.fixture(scope="session")
def demo_video(tmp_path_factory, ffmpeg_exe):
    """9초짜리 640×360 · 25fps · 소리 있는 테스트 영상."""
    import subprocess

    base = tmp_path_factory.mktemp("aivc-media")
    wav = base / "speech.wav"
    _write_speech_like_wav(wav, 9.0)
    video = base / "데모_영상.mp4"
    subprocess.run(
        [ffmpeg_exe, "-hide_banner", "-loglevel", "error", "-y",
         "-f", "lavfi", "-i", "color=c=0x203040:size=640x360:rate=25:duration=9",
         "-i", str(wav), "-shortest",
         "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "96k", str(video)],
        check=True, capture_output=True, timeout=120,
    )
    return video


@pytest.fixture(scope="session")
def silent_video(tmp_path_factory, ffmpeg_exe):
    """오디오가 없는 3초 테스트 영상."""
    import subprocess

    base = tmp_path_factory.mktemp("aivc-silent")
    video = base / "무음영상.mp4"
    subprocess.run(
        [ffmpeg_exe, "-hide_banner", "-loglevel", "error", "-y",
         "-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=3",
         "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(video)],
        check=True, capture_output=True, timeout=120,
    )
    return video


# ----------------------------------------------------------------------------
# 대기 도우미
# ----------------------------------------------------------------------------

def wait_until(app, condition, timeout: float = 30.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        app.processEvents()
        if condition():
            app.processEvents()
            return True
        time.sleep(0.02)
    app.processEvents()
    return condition()


@pytest.fixture
def wait_for(qapp):
    def _wait(condition, timeout: float = 30.0) -> bool:
        return wait_until(qapp, condition, timeout)

    return _wait


# ----------------------------------------------------------------------------
# 창 fixture
# ----------------------------------------------------------------------------

@pytest.fixture
def window(qapp, app_home):
    from ai_video_cutter.main_window import MainWindow

    win = MainWindow()
    # UI 테스트에서는 프레임 꺼내기(FFmpeg 호출)를 끈다 — 실제 동작은 따로 테스트한다
    win._fetch_frame_now = lambda: None
    win.show()
    yield win
    win.close()
    win.deleteLater()
    qapp.processEvents()


@pytest.fixture
def opened_window(window, demo_video, qapp):
    assert window.open_video(str(demo_video)) is True
    qapp.processEvents()
    return window
