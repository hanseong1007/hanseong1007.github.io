"""테스트 공통 준비물 — 오프스크린 Qt, 임시 설정 폴더, 예제 폴더 나무."""
from __future__ import annotations

import os
import struct
import sys
import time
import zlib
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import pytest  # noqa: E402


@pytest.fixture(scope="session")
def qapp():
    from folder_tab_explorer.app import create_app

    app = create_app([])
    yield app


@pytest.fixture
def config_home(tmp_path, monkeypatch):
    """tabs.json 이 임시 폴더에 만들어지게 한다."""
    target = tmp_path / "config"
    monkeypatch.setenv("FOLDER_TAB_EXPLORER_HOME", str(target))
    monkeypatch.delenv("FOLDER_TAB_EXPLORER_CONFIG", raising=False)
    return target


@pytest.fixture
def store(config_home):
    from folder_tab_explorer.store import TabStore

    return TabStore()


def _write_png(path: Path, width: int = 240, height: int = 160, color=(92, 140, 200)) -> None:
    """QPixmap 없이 만들 수 있는 가장 단순한 PNG(단색)."""
    raw = b""
    row = bytes(color) * width
    for _ in range(height):
        raw += b"\x00" + row

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
    png += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


@pytest.fixture
def tree(tmp_path) -> Path:
    """바탕이 되는 작업 폴더: 하위 폴더 + 파일 몇 개."""
    base = tmp_path / "작업"
    (base / "구례축협").mkdir(parents=True)
    (base / "경덕농수산").mkdir()
    (base / "구례농협").mkdir()
    (base / "구례축협" / "납품").mkdir()
    (base / "메모.txt").write_text("구례축협 납품 수량 정리\n둘째 줄입니다.\n", encoding="utf-8")
    (base / "자료.csv").write_text("이름,수량\n배추,10\n", encoding="utf-8")
    _write_png(base / "사진.png")
    (base / "큰파일.bin").write_bytes(b"\x00\x01\x02" * 500)
    return base


@pytest.fixture
def window(qapp, store, tree):
    from folder_tab_explorer.main_window import MainWindow

    win = MainWindow(store=store, start_path=tree)
    win.show()
    yield win
    win.close()
    win.deleteLater()


@pytest.fixture
def wait_search(qapp):
    """배경(QThread) 검색이 끝나 결과가 목록에 반영될 때까지 QApplication 이벤트를 돌린다."""

    def _wait(window, timeout: float = 5.0) -> bool:
        deadline = time.time() + timeout
        while time.time() < deadline:
            qapp.processEvents()
            debounce = getattr(window, "_search_debounce", None)
            if debounce is not None and (debounce.isActive() or getattr(window, "_pending_search_text", None) is not None):
                time.sleep(0.01)
                continue
            if not getattr(window, "_search_in_progress", False):
                qapp.processEvents()
                return True
            time.sleep(0.01)
        return False

    return _wait
