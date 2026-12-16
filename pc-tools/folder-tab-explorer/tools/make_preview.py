"""오프스크린으로 앱 화면을 그려 PNG 로 저장한다(레이아웃 확인용).

사용법(리눅스 컨테이너):
    QT_QPA_PLATFORM=offscreen python tools/make_preview.py downloads/folder-tab-explorer-preview.png
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from PySide6.QtCore import Qt  # noqa: E402


def build_demo_tree(base: Path) -> Path:
    """사용자 사진과 비슷한 경덕농수산 발주 폴더를 만든다."""
    work = base / "LABEL" / "구례축협"
    (base / "LABEL").mkdir(parents=True, exist_ok=True)
    folders = [
        "235255_견어면세_건포류",
        "235260_견어면세_새우류",
        "235274_견어면세_안주류",
        "238157_견어과세_건과류",
        "243624_수납식품류",
        "246908_견어과세_건포류",
        "260910_견어과세_안주류",
        "농산",
    ]
    now = time.time()
    work.mkdir(parents=True, exist_ok=True)
    for index, name in enumerate(folders):
        folder = work / name
        folder.mkdir(exist_ok=True)
        (folder / "납품내역.txt").write_text(f"{name} 납품 내역\n", encoding="utf-8")
        stamp = now - (index + 1) * 86400 * 9
        os.utime(folder, (stamp, stamp))

    files = [
        ("12월_발주서.xlsx", 184_320, now - 86400 * 2),
        ("거래명세서_구례축협.pdf", 402_311, now - 86400 * 5),
        ("단가표_2026.xlsx", 96_512, now - 86400 * 12),
        ("납품수량_정리.txt", 3_120, now - 3600),
        ("품목사진_건포류.png", 184_012, now - 86400 * 3),
    ]
    for name, size, stamp in files:
        path = work / name
        if name.endswith(".png"):
            path.write_bytes(_png_bytes(320, 200))
        elif name.endswith(".txt"):
            path.write_text("구례축협 12월 납품 수량\n건포류 120박스\n새우류 48박스\n", encoding="utf-8")
        else:
            path.write_bytes(bytes(range(256)) * (size // 256))
        os.utime(path, (stamp, stamp))
    return work


def _png_bytes(width: int = 320, height: int = 200) -> bytes:
    import struct
    import zlib

    raw = b""
    for row in range(height):
        shade = 40 + int(120 * row / height)
        raw += b"\x00" + bytes((shade, 120, 200 - shade // 3)) * width

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def main() -> int:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "downloads/folder-tab-explorer-preview.png")
    selected_name = sys.argv[2] if len(sys.argv) > 2 else "12월_발주서.xlsx"
    out.parent.mkdir(parents=True, exist_ok=True)

    import tempfile

    argv = [sys.argv[0]]
    scratch = Path(tempfile.mkdtemp(prefix="ftexplorer-preview-"))
    os.environ["FOLDER_TAB_EXPLORER_HOME"] = str(scratch / "config")

    from folder_tab_explorer.app import create_app
    from folder_tab_explorer.main_window import MainWindow
    from folder_tab_explorer.store import TabStore

    app = create_app(argv)
    work = build_demo_tree(scratch)

    store = TabStore()
    store.tabs.clear()
    for name, color in (
        ("구례축협", "#0067C0"),
        ("경덕농수산", "#107C10"),
        ("구례농협", "#C2610A"),
        ("바다로", "#7160E8"),
        ("MYBOX", "#0F7B7B"),
    ):
        folder = work if name == "구례축협" else (scratch / name)
        folder.mkdir(parents=True, exist_ok=True)
        store.tabs.append(store_module_tab(name, folder, color))
    store.save()

    window = MainWindow(store=store, start_path=work)
    window.resize(1400, 840)
    window.show()
    window.navigate_to(work)
    window.select_name(selected_name)
    app.processEvents()
    app.processEvents()

    grabbed = window.grab()
    grabbed.save(str(out))
    print(f"saved {out} ({grabbed.width()}x{grabbed.height()})")
    return 0


def store_module_tab(name: str, folder: Path, color: str):
    from folder_tab_explorer.store import Tab

    return Tab(name=name, path=str(folder), color=color, icon="📁", last_path=str(folder))


if __name__ == "__main__":
    raise SystemExit(main())
