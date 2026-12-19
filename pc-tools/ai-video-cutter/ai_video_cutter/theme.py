"""윈도우 11 라이트 느낌 테마(QSS)와 한글 글꼴 준비."""
from __future__ import annotations

import sys
from pathlib import Path

from PySide6.QtGui import QFont, QFontDatabase

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\malgun.ttf",
    r"C:\Windows\Fonts\malgunbd.ttf",
    r"C:\Windows\Fonts\seguiemj.ttf",
    "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
    "/usr/share/fonts/opentype/noto/NotoColorEmoji.ttf",
    "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJKkr-Regular.otf",
    "/usr/share/fonts/truetype/noto/NotoSansKR-Regular.ttf",
    str(Path.home() / "AppData/Local/Microsoft/Windows/Fonts/NanumGothic.ttf"),
]

FONT_FAMILIES = ["Malgun Gothic", "맑은 고딕", "Noto Sans CJK KR", "Noto Sans KR", "NanumGothic", "Segoe UI"]

ACCENT = "#0067C0"
ACCENT_DARK = "#00579F"
ACCENT_SOFT = "#E8F2FC"
BORDER = "#E1E6EC"
TEXT = "#1B1B1B"
MUTED = "#5E6B7A"
BG_SOFT = "#F6F8FB"

QSS = f"""
QWidget {{
    color: {TEXT};
    font-size: 13px;
}}
QMainWindow, QWidget#centralArea {{
    background: #FFFFFF;
}}
QWidget#headerBar {{
    background: {BG_SOFT};
    border-bottom: 1px solid {BORDER};
}}
QLabel#appTitle {{
    font-size: 19px;
    font-weight: 700;
    color: #0F2A43;
}}
QLabel#appSubtitle {{
    font-size: 12px;
    color: {MUTED};
}}
QLabel#sectionTitle {{
    font-size: 13px;
    font-weight: 700;
    color: #24425C;
}}
QLabel#mutedLabel {{
    color: {MUTED};
    font-size: 12px;
}}
QLabel#infoChip {{
    background: {ACCENT_SOFT};
    color: #17456E;
    border-radius: 11px;
    padding: 4px 10px;
    font-size: 12px;
}}
QLabel#statusLabel {{
    color: {MUTED};
    font-size: 12px;
}}
QLabel#summaryLabel {{
    background: #F2F7FC;
    border: 1px solid #D5E4F3;
    border-radius: 7px;
    padding: 7px 10px;
    color: #17456E;
    font-size: 12px;
}}
QPushButton {{
    background: #FFFFFF;
    border: 1px solid #C8D2DC;
    border-radius: 6px;
    padding: 6px 12px;
    color: #1F2E3D;
}}
QPushButton:hover {{
    background: #F0F6FC;
    border-color: {ACCENT};
}}
QPushButton:pressed {{
    background: {ACCENT_SOFT};
}}
QPushButton:disabled {{
    color: #9AA6B2;
    background: #F5F7F9;
    border-color: #E1E6EC;
}}
QPushButton#primaryBtn {{
    background: {ACCENT};
    border: 1px solid {ACCENT};
    color: #FFFFFF;
    font-weight: 700;
    padding: 7px 16px;
}}
QPushButton#primaryBtn:hover {{
    background: {ACCENT_DARK};
}}
QPushButton#primaryBtn:disabled {{
    background: #A8C6E4;
    border-color: #A8C6E4;
    color: #FFFFFF;
}}
QPushButton#ghostBtn {{
    background: transparent;
    border: 1px solid transparent;
    color: #2B4A65;
    padding: 5px 8px;
}}
QPushButton#ghostBtn:hover {{
    background: {ACCENT_SOFT};
    border-color: #BBD7F2;
}}
QToolButton {{
    background: #FFFFFF;
    border: 1px solid #C8D2DC;
    border-radius: 6px;
    padding: 5px 9px;
}}
QToolButton:hover {{
    background: #F0F6FC;
    border-color: {ACCENT};
}}
QGroupBox {{
    border: 1px solid {BORDER};
    border-radius: 8px;
    margin-top: 18px;
    padding: 10px 10px 8px 10px;
    background: #FFFFFF;
    font-weight: 700;
    color: #24425C;
}}
QGroupBox::title {{
    subcontrol-origin: margin;
    left: 10px;
    padding: 0 4px;
    color: #24425C;
}}
QTabWidget::pane {{
    border: 1px solid {BORDER};
    border-radius: 8px;
    top: -1px;
    background: #FFFFFF;
}}
QTabBar::tab {{
    background: transparent;
    border: 1px solid transparent;
    border-bottom: none;
    padding: 7px 13px;
    margin-right: 2px;
    color: {MUTED};
    border-top-left-radius: 8px;
    border-top-right-radius: 8px;
}}
QTabBar::tab:selected {{
    background: #FFFFFF;
    border-color: {BORDER};
    color: {ACCENT};
    font-weight: 700;
}}
QTabBar::tab:hover:!selected {{
    color: #24425C;
    background: {BG_SOFT};
}}
QTableWidget, QTableView {{
    border: 1px solid {BORDER};
    border-radius: 7px;
    gridline-color: #EEF1F5;
    background: #FFFFFF;
    selection-background-color: #E3F0FC;
    selection-color: #102A43;
    alternate-background-color: #FAFBFD;
}}
QTableWidget::item, QTableView::item {{
    padding: 4px 6px;
}}
QHeaderView::section {{
    background: #F4F7FA;
    color: #44586B;
    border: none;
    border-bottom: 1px solid {BORDER};
    border-right: 1px solid #EDF1F5;
    padding: 6px 6px;
    font-weight: 700;
    font-size: 12px;
}}
QLineEdit, QPlainTextEdit, QTextEdit, QComboBox, QSpinBox, QDoubleSpinBox {{
    background: #FFFFFF;
    border: 1px solid #C8D2DC;
    border-radius: 6px;
    padding: 5px 8px;
    selection-background-color: #BFDCF7;
    selection-color: #102A43;
}}
QLineEdit:focus, QPlainTextEdit:focus, QComboBox:focus, QSpinBox:focus, QDoubleSpinBox:focus {{
    border: 1px solid {ACCENT};
}}
QComboBox::drop-down {{
    border: none;
    width: 22px;
}}
QComboBox QAbstractItemView {{
    background: #FFFFFF;
    border: 1px solid {BORDER};
    selection-background-color: {ACCENT_SOFT};
    selection-color: #102A43;
}}
QSlider::groove:horizontal {{
    height: 5px;
    background: #DCE4EC;
    border-radius: 3px;
}}
QSlider::sub-page:horizontal {{
    background: {ACCENT};
    border-radius: 3px;
}}
QSlider::handle:horizontal {{
    background: #FFFFFF;
    border: 2px solid {ACCENT};
    width: 14px;
    height: 14px;
    margin: -6px 0;
    border-radius: 8px;
}}
QSlider::handle:horizontal:hover {{
    background: {ACCENT_SOFT};
}}
QProgressBar {{
    border: 1px solid {BORDER};
    border-radius: 6px;
    background: #F2F5F8;
    height: 10px;
    text-align: center;
    font-size: 10px;
    color: transparent;
}}
QProgressBar::chunk {{
    background: {ACCENT};
    border-radius: 5px;
}}
QCheckBox {{
    spacing: 6px;
}}
QScrollBar:vertical {{
    width: 10px;
    background: transparent;
    margin: 2px;
}}
QScrollBar::handle:vertical {{
    background: #C6D0DA;
    border-radius: 4px;
    min-height: 30px;
}}
QScrollBar::handle:vertical:hover {{
    background: #9FB0C0;
}}
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {{
    height: 0;
}}
QScrollBar:horizontal {{
    height: 10px;
    background: transparent;
    margin: 2px;
}}
QScrollBar::handle:horizontal {{
    background: #C6D0DA;
    border-radius: 4px;
    min-width: 30px;
}}
QScrollBar::add-line:horizontal, QScrollBar::sub-line:horizontal {{
    width: 0;
}}
QStatusBar {{
    border-top: 1px solid {BORDER};
    background: {BG_SOFT};
}}
QStatusBar::item {{
    border: none;
}}
QSplitter::handle {{
    background: {BORDER};
}}
QSplitter::handle:horizontal {{
    width: 1px;
}}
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
        if "emoji" in family.lower() or not family:
            return False
        return family in available or any(name.startswith(family + " [") for name in available)

    for family in registered:
        if usable(family):
            return family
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
