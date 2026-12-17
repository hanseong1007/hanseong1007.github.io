"""윈도우 11 라이트 느낌의 테마(QSS)와 한글 글꼴 준비."""
from __future__ import annotations

import sys
from pathlib import Path

from PySide6.QtGui import QFont, QFontDatabase

FONT_CANDIDATES = [
    # 윈도우 기본 한글 글꼴
    r"C:\Windows\Fonts\malgun.ttf",
    r"C:\Windows\Fonts\malgunbd.ttf",
    # 이모지(📌 🏠 🗔 등) 글꼴 — 윈도우와 리눅스 각각
    r"C:\Windows\Fonts\seguiemj.ttf",
    "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
    "/usr/share/fonts/opentype/noto/NotoColorEmoji.ttf",
    # 리눅스/컨테이너에서 미리보기를 만들 때 쓰는 글꼴
    "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJKkr-Regular.otf",
    "/usr/share/fonts/truetype/noto/NotoSansKR-Regular.ttf",
    str(Path.home() / "AppData/Local/Microsoft/Windows/Fonts/NanumGothic.ttf"),
]

FONT_FAMILIES = ["Malgun Gothic", "맑은 고딕", "Noto Sans CJK KR", "Noto Sans KR", "NanumGothic", "Segoe UI"]

ACCENT = "#0067C0"
TAB_BAR_BG = "#F3F3F3"
BORDER = "#E3E3E3"

QSS = f"""
QWidget {{
    color: #1B1B1B;
    font-size: 13px;
}}
QMainWindow, QWidget#centralArea {{
    background: #FFFFFF;
}}
QWidget#tabBarArea {{
    background: {TAB_BAR_BG};
    border-bottom: 1px solid {BORDER};
}}
QFrame#folderTab {{
    border-radius: 7px;
}}
QFrame#folderTab[active="true"] {{
    background: #FFFFFF;
    border: 1px solid {BORDER};
    border-bottom: 2px solid {ACCENT};
}}
QFrame#folderTab[active="false"]:hover {{
    background: #E8E8E8;
}}
QFrame#folderTab[active="true"]:hover {{
    background: #FFFFFF;
}}
QLabel#tabName {{
    background: transparent;
    font-size: 13px;
}}
QToolButton#tabClose {{
    background: transparent;
    border: none;
    border-radius: 8px;
    color: #616161;
    font-size: 11px;
    padding: 0px;
}}
QToolButton#tabClose:hover {{
    background: #E1E1E1;
    color: #1B1B1B;
}}
QWidget#navBar {{
    background: #FFFFFF;
    border-bottom: 1px solid {BORDER};
}}
QToolButton#navBtn, QPushButton#navBtn {{
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 4px 8px;
    font-size: 15px;
    color: #333333;
}}
QToolButton#navBtn:hover, QPushButton#navBtn:hover {{
    background: #EFEFEF;
}}
QToolButton#navBtn:disabled, QPushButton#navBtn:disabled {{
    color: #BFBFBF;
}}
QToolButton#navBtn:checked {{
    background: #E5F1FB;
    border: 1px solid #B7DCF4;
    color: {ACCENT};
}}
QPushButton#tabAddBtn {{
    background: #FFFFFF;
    border: 1px solid #D7D7D7;
    border-radius: 6px;
    padding: 4px 10px;
    color: #1B1B1B;
}}
QPushButton#tabAddBtn:hover {{
    background: #F7F7F7;
    border-color: #B9B9B9;
}}
QPushButton#pinBtn {{
    background: #E5F1FB;
    border: 1px solid #B7DCF4;
    border-radius: 6px;
    padding: 4px 10px;
    color: #005A9E;
}}
QPushButton#pinBtn:hover {{
    background: #D3E8F9;
}}
QLineEdit {{
    background: #FBFBFB;
    border: 1px solid #DCDCDC;
    border-radius: 6px;
    padding: 5px 9px;
    selection-background-color: {ACCENT};
    selection-color: #FFFFFF;
}}
QLineEdit:focus {{
    background: #FFFFFF;
    border: 1px solid {ACCENT};
}}
QScrollArea#tabScroll, QScrollArea#tabScroll > QWidget > QWidget {{
    background: transparent;
    border: none;
}}
QWidget#sidebar {{
    background: #FBFBFB;
    border-right: 1px solid {BORDER};
}}
QLabel#sideHeader {{
    color: #6B6B6B;
    font-size: 11px;
    font-weight: 600;
    padding: 6px 8px 2px 8px;
}}
QListWidget#sideList {{
    background: transparent;
    border: none;
    outline: none;
}}
QListWidget#sideList::item {{
    padding: 5px 6px;
    border-radius: 6px;
    color: #1B1B1B;
}}
QListWidget#sideList::item:hover {{
    background: #EDEDED;
}}
QListWidget#sideList::item:selected {{
    background: #E5F1FB;
    color: #005A9E;
}}
QSplitter::handle {{
    background: {BORDER};
    width: 1px;
}}
QTreeWidget#fileList {{
    background: #FFFFFF;
    border: none;
    outline: none;
    show-decoration-selected: 1;
}}
QTreeWidget#fileList::item {{
    padding: 3px 2px;
    border: none;
}}
QTreeWidget#fileList::item:hover {{
    background: #F5F5F5;
}}
QTreeWidget#fileList::item:selected {{
    background: #E5F1FB;
    color: #005A9E;
}}
QToolButton#viewMenuBtn {{
    background: #FFFFFF;
    border: 1px solid #D7D7D7;
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 13px;
    color: #1B1B1B;
}}
QToolButton#viewMenuBtn:hover {{
    background: #F7F7F7;
    border-color: #B9B9B9;
}}
QToolButton#viewMenuBtn::menu-indicator {{
    image: none;
    width: 0px;
}}
QListWidget#iconFileList {{
    background: #FFFFFF;
    border: none;
    outline: none;
}}
QListWidget#iconFileList::item {{
    padding: 3px 2px;
    border: 1px solid transparent;
    border-radius: 5px;
}}
QListWidget#iconFileList::item:hover {{
    background: #F5F5F5;
}}
QListWidget#iconFileList::item:selected {{
    background: #E5F1FB;
    color: #005A9E;
    border: 1px solid #B7DCF4;
}}
QHeaderView::section {{
    background: #FFFFFF;
    border: none;
    border-bottom: 1px solid {BORDER};
    border-right: 1px solid #F0F0F0;
    padding: 6px 8px;
    color: #5C5C5C;
    font-weight: 600;
}}
QWidget#previewPane {{
    background: #FBFBFB;
    border-left: 1px solid {BORDER};
}}
QLabel#previewTitle {{
    color: #3B3B3B;
    font-weight: 600;
    padding: 2px;
}}
QLabel#previewImage {{
    background: #FFFFFF;
    border: 1px solid {BORDER};
    border-radius: 6px;
    color: #8A8A8A;
}}
QPlainTextEdit#previewText {{
    background: #FFFFFF;
    border: 1px solid {BORDER};
    border-radius: 6px;
    font-family: "Consolas", "D2Coding", monospace;
    font-size: 12px;
}}
QLabel#previewInfo {{
    background: #FFFFFF;
    border: 1px solid {BORDER};
    border-radius: 6px;
    padding: 8px;
    color: #3B3B3B;
}}
QStatusBar {{
    background: #FFFFFF;
    border-top: 1px solid {BORDER};
    color: #5C5C5C;
}}
QStatusBar::item {{ border: none; }}
QMenu {{
    background: #FFFFFF;
    border: 1px solid #DCDCDC;
    border-radius: 8px;
    padding: 4px;
}}
QMenu::item {{
    padding: 6px 22px 6px 22px;
    border-radius: 5px;
}}
QMenu::item:selected {{
    background: #E5F1FB;
}}
QMenu::separator {{
    height: 1px;
    background: #ECECEC;
    margin: 4px 8px;
}}
QScrollBar:vertical {{
    background: transparent;
    width: 12px;
    margin: 2px;
}}
QScrollBar::handle:vertical {{
    background: #C9C9C9;
    border-radius: 4px;
    min-height: 28px;
}}
QScrollBar::handle:vertical:hover {{ background: #A9A9A9; }}
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {{ height: 0px; }}
QScrollBar:horizontal {{
    background: transparent;
    height: 12px;
    margin: 2px;
}}
QScrollBar::handle:horizontal {{
    background: #C9C9C9;
    border-radius: 4px;
    min-width: 28px;
}}
QScrollBar::add-line:horizontal, QScrollBar::sub-line:horizontal {{ width: 0px; }}
"""


def load_fonts() -> str:
    """번들/시스템 한글 글꼴과 이모지 글꼴을 등록하고 기본 글꼴 패밀리를 돌려준다."""
    registered: list[str] = []
    for path in FONT_CANDIDATES:
        try:
            if not Path(path).is_file():
                continue
            font_id = QFontDatabase.addApplicationFont(path)
            if font_id >= 0:
                registered.extend(QFontDatabase.applicationFontFamilies(font_id))
        except Exception:
            continue

    available = set(QFontDatabase.families())

    def usable(family: str) -> bool:
        if "emoji" in family.lower():
            return False
        if not family:
            return False
        return family in available or any(name.startswith(family + " [") for name in available)

    # 1) 방금 등록한 글꼴 중 한글 글꼴
    for family in registered:
        if usable(family):
            return family
    # 2) 이미 설치된 글꼴
    for family in FONT_FAMILIES:
        if usable(family):
            for name in available:
                if name == family:
                    return name
            return family
    plain = [name for name in sorted(available) if "emoji" not in name.lower()]
    return plain[0] if plain else ""


def apply_theme(app, family: str = "") -> None:
    family = family or load_fonts()
    if family:
        font = QFont(family)
        if sys.platform.startswith("win"):
            font.setPointSizeF(9.0)
        else:
            font.setPointSizeF(10.0)
        app.setFont(font)
    app.setStyleSheet(QSS)
