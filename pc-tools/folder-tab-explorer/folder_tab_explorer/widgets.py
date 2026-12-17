"""탭 바 · 경로 표시줄 · 미리 보기 창 같은 화면 부품."""
from __future__ import annotations

from functools import cmp_to_key
from pathlib import Path

from PySide6.QtCore import QFileInfo, QPoint, QRect, QSize, Qt, QTimer, Signal
from PySide6.QtGui import QColor, QIcon, QImage, QImageReader, QPainter, QPixmap
from PySide6.QtWidgets import (
    QAbstractItemView,
    QCheckBox,
    QComboBox,
    QDialog,
    QDialogButtonBox,
    QFileIconProvider,
    QFrame,
    QGridLayout,
    QGroupBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListView,
    QListWidget,
    QListWidgetItem,
    QPlainTextEdit,
    QRadioButton,
    QScrollArea,
    QSizePolicy,
    QSpinBox,
    QStackedWidget,
    QToolButton,
    QTreeWidget,
    QTreeWidgetItem,
    QVBoxLayout,
    QWidget,
)

from . import fileops, win_preview, win_print
from .fileops import Entry
from .icons import make_icon
from .store import Tab

_ICON_PROVIDER = QFileIconProvider()

# 같은 확장자의 파일은 보통 같은 아이콘이라 한 번만 셸 아이콘 공급자에게 묻는다.
# (수백·수천 개 .btw·.pdf 항목을 채울 때 UI 스레드가 멈추지 않게)
_ICON_CACHE: dict[tuple[bool, str], QIcon] = {}
# 파일마다 아이콘이 따로인 종류는 캐시하지 않는다.
_UNIQUE_ICON_SUFFIXES = {".exe", ".lnk", ".ico"}


def icon_provider() -> QFileIconProvider:
    return _ICON_PROVIDER


def clear_icon_cache() -> None:
    _ICON_CACHE.clear()


def folder_icon(path: str | Path | None = None) -> QIcon:
    if path:
        info = QFileInfo(str(path))
        if info.exists():
            return _ICON_PROVIDER.icon(info)
    return _ICON_PROVIDER.icon(QFileIconProvider.IconType.Folder)


def entry_icon(entry: Entry) -> QIcon:
    suffix = "" if entry.is_dir else entry.path.suffix.lower()
    if suffix in _UNIQUE_ICON_SUFFIXES:
        return _ICON_PROVIDER.icon(QFileInfo(str(entry.path)))
    key = (bool(entry.is_dir), suffix)
    cached = _ICON_CACHE.get(key)
    if cached is None:
        cached = _ICON_PROVIDER.icon(QFileInfo(str(entry.path)))
        _ICON_CACHE[key] = cached
    return cached


LIST_ICON_SIZE = 20
# 보기 모드별 아이콘 크기와 칸(grid) 크기 — 윈도우 탐색기의 작은/보통/큰 아이콘에 맞춘다.
ICON_VIEW_SETTINGS: dict[str, dict[str, object]] = {
    "small_icons": {"icon": 24, "grid": (112, 52), "wrap": False},
    "medium_icons": {"icon": 48, "grid": (124, 78), "wrap": True},
    "large_icons": {"icon": 96, "grid": (140, 148), "wrap": True},
}
# 썸네일은 보통·큰 아이콘 보기에서만 쓴다. 생성 해상도는 표시 크기의 2배(고해상도 화면 대비).
THUMBNAIL_MODES = ("medium_icons", "large_icons")
THUMBNAIL_SIZES = {"medium_icons": 96, "large_icons": 192}
_SHELL_THUMBNAIL_SKIP_EXTS = fileops.TEXT_EXTS | {".exe", ".lnk", ".ico", ".url", ".sys", ".dll"}

# 썸네일 캐시: (경로, 수정시각, 크기) → QImage 또는 None(썸네일 없음)
_THUMB_CACHE: dict[tuple[str, float, int], QImage | None] = {}
_THUMB_CACHE_LIMIT = 1500


def thumbnail_cache_key(entry: Entry, size: int) -> tuple[str, float, int]:
    return (str(entry.path), float(entry.mtime), int(size))


def cached_thumbnail(entry: Entry, size: int) -> tuple[bool, QImage | None]:
    """(캐시에 있는지, 썸네일 이미지) — 캐시에 있으면 다시 만들지 않는다."""
    key = thumbnail_cache_key(entry, size)
    if key in _THUMB_CACHE:
        return True, _THUMB_CACHE[key]
    return False, None


def store_thumbnail(entry: Entry, size: int, image: QImage | None) -> None:
    if len(_THUMB_CACHE) >= _THUMB_CACHE_LIMIT:
        _THUMB_CACHE.clear()
    _THUMB_CACHE[thumbnail_cache_key(entry, size)] = image


def clear_thumbnail_cache() -> None:
    _THUMB_CACHE.clear()


def extract_thumbnail(entry: Entry, size: int) -> QImage | None:
    """보통·큰 아이콘 보기에 쓸 썸네일을 만든다. 없으면 None.

    * 일반 이미지 파일: QImageReader 로 줄여서 읽는다(원본을 다 펼치지 않음).
    * 그 밖의 파일: 윈도우에서는 셸 썸네일 공급자(win_preview.get_shell_thumbnail).
      결과는 캐시하므로 같은 파일을 다시 묻지 않는다. 배경 스레드에서만 부른다.
    """
    if entry.is_dir:
        return None
    if entry.is_image:
        if entry.size > fileops.MAX_IMAGE_BYTES:
            return None
        try:
            reader = QImageReader(str(entry.path))
            reader.setAutoTransform(True)
            source = reader.size()
            if source.isValid() and not source.isEmpty():
                reader.setScaledSize(
                    source.scaled(QSize(size, size), Qt.AspectRatioMode.KeepAspectRatio)
                )
            image = reader.read()
        except Exception:
            return None
        if image is not None and not image.isNull():
            return image
        return None
    suffix = entry.path.suffix.lower()
    if suffix in _SHELL_THUMBNAIL_SKIP_EXTS:
        return None
    if win_preview.is_windows():
        try:
            image = win_preview.get_shell_thumbnail(entry.path, size)
        except Exception:
            return None
        if image is not None and not image.isNull():
            return image
    return None


def compare_entries(a: Entry, b: Entry, column: int = 0) -> int:
    """FileItem.__lt__(자세히 보기 정렬)와 같은 기준으로 두 항목을 비교한다."""
    if column == 1:
        return (a.mtime > b.mtime) - (a.mtime < b.mtime)
    if column == 2:
        left, right = a.type_name.lower(), b.type_name.lower()
        return (left > right) - (left < right)
    if column == 3:
        return (a.size > b.size) - (a.size < b.size)
    if column == 4:
        left = (a.rel_dir, a.name.lower())
        right = (b.rel_dir, b.name.lower())
        return (left > right) - (left < right)
    if a.is_dir != b.is_dir:
        return -1 if a.is_dir else 1
    left, right = a.name.lower(), b.name.lower()
    return (left > right) - (left < right)


def sorted_entries(entries: list[Entry], column: int = 0, order: int = 0) -> list[Entry]:
    """아이콘·목록 보기 항목을 현재 정렬 기준(열, 오름/내림차순)으로 늘어놓는다."""
    ordered = sorted(entries, key=cmp_to_key(lambda a, b: compare_entries(a, b, column)))
    if int(order) == int(Qt.SortOrder.DescendingOrder.value):
        ordered.reverse()
    return ordered


def color_dot(color: str, size: int = 8) -> QPixmap:
    pixmap = QPixmap(size, size)
    pixmap.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    painter.setBrush(QColor(color))
    painter.setPen(Qt.PenStyle.NoPen)
    painter.drawEllipse(QRect(0, 0, size, size))
    painter.end()
    return pixmap


class TabButton(QFrame):
    """상단에 고정된 폴더 탭 하나."""

    clicked = Signal(str)
    doubleClicked = Signal(str)
    closeRequested = Signal(str)
    contextRequested = Signal(str, QPoint)

    def __init__(self, tab: Tab, active: bool = False, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.tab_id = tab.id
        self.setObjectName("folderTab")
        self.setProperty("active", bool(active))
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setFixedHeight(32)
        self.setSizePolicy(QSizePolicy.Policy.Maximum, QSizePolicy.Policy.Fixed)

        layout = QHBoxLayout(self)
        layout.setContentsMargins(9, 0, 5, 0)
        layout.setSpacing(6)

        self.dot = QLabel(self)
        self.dot.setFixedSize(8, 8)
        self.dot.setPixmap(color_dot(tab.color))
        layout.addWidget(self.dot, 0, Qt.AlignmentFlag.AlignVCenter)

        self.icon_label = QLabel(self)
        self.icon_label.setFixedSize(16, 16)
        self.icon_label.setPixmap(folder_icon(tab.path).pixmap(16, 16))
        layout.addWidget(self.icon_label, 0, Qt.AlignmentFlag.AlignVCenter)

        self.name_label = QLabel(tab.name, self)
        self.name_label.setObjectName("tabName")
        self.name_label.setToolTip(f"{tab.name}\n{tab.path}")
        layout.addWidget(self.name_label, 0, Qt.AlignmentFlag.AlignVCenter)

        self.close_button = QToolButton(self)
        self.close_button.setObjectName("tabClose")
        self.close_button.setText("✕")
        self.close_button.setFixedSize(16, 16)
        self.close_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.close_button.setToolTip("탭 닫기")
        self.close_button.clicked.connect(lambda: self.closeRequested.emit(self.tab_id))
        layout.addWidget(self.close_button, 0, Qt.AlignmentFlag.AlignVCenter)

        self.apply_style(active, tab.color)

    def apply_style(self, active: bool, color: str) -> None:
        self.setProperty("active", bool(active))
        border = color if active else "transparent"
        background = "#FFFFFF" if active else "transparent"
        self.setStyleSheet(
            "QFrame#folderTab {"
            f"background: {background};"
            f"border: 1px solid {'#E3E3E3' if active else 'transparent'};"
            f"border-bottom: 2px solid {border};"
            "border-radius: 7px;"
            "}"
        )
        self.style().unpolish(self)
        self.style().polish(self)
        self.update()

    def update_tab(self, tab: Tab, active: bool) -> None:
        self.tab_id = tab.id
        self.name_label.setText(tab.name)
        self.name_label.setToolTip(f"{tab.name}\n{tab.path}")
        self.dot.setPixmap(color_dot(tab.color))
        self.icon_label.setPixmap(folder_icon(tab.path).pixmap(16, 16))
        self.apply_style(active, tab.color)

    def mousePressEvent(self, event) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.LeftButton:
            self.clicked.emit(self.tab_id)
            event.accept()
            return
        if event.button() == Qt.MouseButton.RightButton:
            self.contextRequested.emit(self.tab_id, self.mapToGlobal(event.position().toPoint()))
            event.accept()
            return
        super().mousePressEvent(event)

    def mouseDoubleClickEvent(self, event) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.LeftButton:
            self.doubleClicked.emit(self.tab_id)
            event.accept()
            return
        super().mouseDoubleClickEvent(event)


class TabBar(QWidget):
    """탭들이 가로로 늘어서는 상단 바."""

    tabClicked = Signal(str)
    tabDoubleClicked = Signal(str)
    tabCloseRequested = Signal(str)
    tabContextRequested = Signal(str, QPoint)
    addRequested = Signal()
    pinRequested = Signal()

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("tabBarArea")
        self.setFixedHeight(46)
        self._buttons: dict[str, TabButton] = {}

        outer = QHBoxLayout(self)
        outer.setContentsMargins(8, 6, 8, 6)
        outer.setSpacing(8)

        self.scroll = QScrollArea(self)
        self.scroll.setObjectName("tabScroll")
        self.scroll.setWidgetResizable(True)
        self.scroll.setFixedHeight(34)
        self.scroll.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        self.scroll.setFrameShape(QFrame.Shape.NoFrame)

        self.container = QWidget(self.scroll)
        self.container.setObjectName("tabContainer")
        self.tabs_layout = QHBoxLayout(self.container)
        self.tabs_layout.setContentsMargins(0, 0, 0, 0)
        self.tabs_layout.setSpacing(4)
        self.tabs_layout.addStretch(1)
        self.scroll.setWidget(self.container)
        outer.addWidget(self.scroll, 1)

        self.add_button = QToolButton(self)
        self.add_button.setObjectName("tabAddBtn")
        self.add_button.setText("탭 추가")
        self.add_button.setIcon(make_icon("plus"))
        self.add_button.setIconSize(QSize(14, 14))
        self.add_button.setToolButtonStyle(Qt.ToolButtonStyle.ToolButtonTextBesideIcon)
        self.add_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.add_button.setToolTip("새 폴더를 탭으로 등록합니다")
        self.add_button.clicked.connect(self.addRequested.emit)
        outer.addWidget(self.add_button, 0)

        self.pin_button = QToolButton(self)
        self.pin_button.setObjectName("pinBtn")
        self.pin_button.setText("현재 폴더 등록")
        self.pin_button.setIcon(make_icon("pin", "#005A9E"))
        self.pin_button.setIconSize(QSize(14, 14))
        self.pin_button.setToolButtonStyle(Qt.ToolButtonStyle.ToolButtonTextBesideIcon)
        self.pin_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.pin_button.setToolTip("지금 보고 있는 폴더를 탭으로 등록합니다")
        self.pin_button.clicked.connect(self.pinRequested.emit)
        outer.addWidget(self.pin_button, 0)

    # --- 탭 그리기 ----------------------------------------------------
    def set_tabs(self, tabs: list[Tab], active_id: str | None = None) -> None:
        for button in self._buttons.values():
            button.hide()
            button.setParent(None)
            button.deleteLater()
        self._buttons.clear()
        while self.tabs_layout.count():
            item = self.tabs_layout.takeAt(0)
            widget = item.widget()
            if widget is not None:
                widget.hide()
                widget.setParent(None)
                widget.deleteLater()

        for tab in tabs:
            button = TabButton(tab, active=(tab.id == active_id), parent=self.container)
            button.clicked.connect(self.tabClicked.emit)
            button.doubleClicked.connect(self.tabDoubleClicked.emit)
            button.closeRequested.connect(self.tabCloseRequested.emit)
            button.contextRequested.connect(self.tabContextRequested.emit)
            self.tabs_layout.addWidget(button)
            self._buttons[tab.id] = button
        self.tabs_layout.addStretch(1)

    def button(self, tab_id: str) -> TabButton | None:
        return self._buttons.get(tab_id)

    def tab_ids(self) -> list[str]:
        return list(self._buttons.keys())

    def set_active(self, tab_id: str | None, tabs: list[Tab]) -> None:
        lookup = {tab.id: tab for tab in tabs}
        for key, button in self._buttons.items():
            tab = lookup.get(key, Tab(id=key, name=button.name_label.text(), path=""))
            button.update_tab(tab, key == tab_id)


class PathBar(QWidget):
    """클릭 가능한 경로(빵가루) + 직접 입력 전환."""

    navigate = Signal(str)

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._path = Path.home()
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)

        layout = QHBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(2)

        self.crumbs_host = QWidget(self)
        self.crumbs = QHBoxLayout(self.crumbs_host)
        self.crumbs.setContentsMargins(2, 0, 2, 0)
        self.crumbs.setSpacing(0)
        layout.addWidget(self.crumbs_host, 1)

        self.editor = QLineEdit(self)
        self.editor.setPlaceholderText("경로를 입력하고 Enter (예: C:\\경덕농수산)")
        self.editor.returnPressed.connect(self._commit_edit)
        self.editor.hide()
        layout.addWidget(self.editor, 1)

        self.edit_button = QToolButton(self)
        self.edit_button.setObjectName("navBtn")
        self.edit_button.setIcon(make_icon("pencil"))
        self.edit_button.setIconSize(QSize(17, 17))
        self.edit_button.setToolTip("경로 직접 입력 (Ctrl+L)")
        self.edit_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.edit_button.clicked.connect(self.begin_edit)
        layout.addWidget(self.edit_button, 0)

        self._segment_buttons: list[QToolButton] = []
        self.set_path(self._path)

    # --- 빵가루 -------------------------------------------------------
    def segments(self, path: Path) -> list[tuple[str, Path]]:
        """경로를 (표시 이름, 그 위치) 목록으로 나눈다."""
        parts = path.parts
        if not parts:
            return []
        result: list[tuple[str, Path]] = []
        current = Path(parts[0])
        first = str(parts[0]).replace("\\", "")
        if first:
            result.append((first, current))
        for part in parts[1:]:
            current = current / part
            result.append((part, current))
        return result

    def set_path(self, path: str | Path) -> None:
        self._path = Path(path)
        while self.crumbs.count():
            item = self.crumbs.takeAt(0)
            widget = item.widget()
            if widget is not None:
                widget.hide()
                widget.setParent(None)
                widget.deleteLater()
        self._segment_buttons.clear()
        for index, (label, target) in enumerate(self.segments(self._path)):
            if index:
                separator = QLabel("›", self.crumbs_host)
                separator.setStyleSheet("color:#9A9A9A; padding:0 2px;")
                self.crumbs.addWidget(separator)
            button = QToolButton(self.crumbs_host)
            button.setObjectName("navBtn")
            button.setText(label)
            button.setCursor(Qt.CursorShape.PointingHandCursor)
            button.setToolTip(str(target))
            button.clicked.connect(lambda _=False, p=str(target): self.navigate.emit(p))
            self.crumbs.addWidget(button)
            self._segment_buttons.append(button)
        self.crumbs.addStretch(1)
        self.editor.setText(str(self._path))

    def current_path(self) -> Path:
        return self._path

    # --- 직접 입력 ----------------------------------------------------
    def begin_edit(self) -> None:
        self.editor.setText(str(self._path))
        self.crumbs_host.hide()
        self.editor.show()
        self.editor.setFocus()
        self.editor.selectAll()

    def is_editing(self) -> bool:
        return self.editor.isVisible()

    def _commit_edit(self) -> None:
        text = self.editor.text().strip().strip('"')
        if text:
            self.navigate.emit(text)
        self.finish_edit()

    def finish_edit(self) -> None:
        self.editor.hide()
        self.crumbs_host.show()


class PreviewPane(QWidget):
    """오른쪽 미리 보기 창(이미지/텍스트/정보/윈도우 셸 미리 보기)."""

    MODE_EMPTY = "empty"
    MODE_IMAGE = "image"
    MODE_TEXT = "text"
    MODE_INFO = "info"
    MODE_SHELL = "shell"
    MODE_THUMBNAIL = "thumbnail"

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("previewPane")
        self.setMinimumWidth(240)
        self._entry: Entry | None = None
        self._thumb_pixmap: QPixmap | None = None
        self.mode = self.MODE_EMPTY

        layout = QVBoxLayout(self)
        layout.setContentsMargins(10, 8, 10, 10)
        layout.setSpacing(6)

        self.title = QLabel("미리 보기", self)
        self.title.setObjectName("previewTitle")
        self.title.setWordWrap(True)
        layout.addWidget(self.title)

        self.stack = QStackedWidget(self)
        layout.addWidget(self.stack, 1)

        # 0: 비어 있음
        self.empty_label = QLabel("미리 볼 항목을 선택하세요.", self)
        self.empty_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.empty_label.setWordWrap(True)
        self.empty_label.setStyleSheet("color:#8A8A8A;")
        self.stack.addWidget(self.empty_label)

        # 1: 이미지
        self.image_scroll = QScrollArea(self)
        self.image_scroll.setWidgetResizable(True)
        self.image_scroll.setFrameShape(QFrame.Shape.NoFrame)
        self.image_scroll.setStyleSheet("background:#FBFBFB;")
        self.image_label = QLabel("", self)
        self.image_label.setObjectName("previewImage")
        self.image_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.image_label.setMinimumSize(120, 120)
        self.image_scroll.setWidget(self.image_label)
        self.stack.addWidget(self.image_scroll)

        # 2: 텍스트
        self.text_view = QPlainTextEdit(self)
        self.text_view.setObjectName("previewText")
        self.text_view.setReadOnly(True)
        self.text_view.setLineWrapMode(QPlainTextEdit.LineWrapMode.NoWrap)
        self.stack.addWidget(self.text_view)

        # 3: 정보
        self.info_label = QLabel("", self)
        self.info_label.setObjectName("previewInfo")
        self.info_label.setAlignment(Qt.AlignmentFlag.AlignTop | Qt.AlignmentFlag.AlignLeft)
        self.info_label.setWordWrap(True)
        self.info_label.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        info_scroll = QScrollArea(self)
        info_scroll.setWidgetResizable(True)
        info_scroll.setFrameShape(QFrame.Shape.NoFrame)
        info_scroll.setWidget(self.info_label)
        self.stack.addWidget(info_scroll)

        # 4: 윈도우 셸 미리 보기(살아 있는 미리 보기 처리기 또는 썸네일) + 파일 정보
        self.shell_page = QWidget(self)
        self.shell_page.setObjectName("previewShellPage")
        shell_layout = QVBoxLayout(self.shell_page)
        shell_layout.setContentsMargins(0, 0, 0, 0)
        shell_layout.setSpacing(6)

        self.shell_stack = QStackedWidget(self.shell_page)

        self.handler_host = win_preview.PreviewHandlerHost(self.shell_page)
        self.shell_stack.addWidget(self.handler_host)

        self.thumb_scroll = QScrollArea(self.shell_page)
        self.thumb_scroll.setWidgetResizable(True)
        self.thumb_scroll.setFrameShape(QFrame.Shape.NoFrame)
        self.thumb_scroll.setStyleSheet("background:#FBFBFB;")
        self.thumb_label = QLabel("", self.thumb_scroll)
        self.thumb_label.setObjectName("previewThumbnail")
        self.thumb_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.thumb_label.setMinimumSize(120, 120)
        self.thumb_scroll.setWidget(self.thumb_label)
        self.shell_stack.addWidget(self.thumb_scroll)

        shell_layout.addWidget(self.shell_stack, 1)

        self.shell_info_label = QLabel("", self.shell_page)
        self.shell_info_label.setObjectName("previewInfo")
        self.shell_info_label.setWordWrap(True)
        self.shell_info_label.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        shell_layout.addWidget(self.shell_info_label, 0)

        self.stack.addWidget(self.shell_page)

        self.stack.setCurrentIndex(0)

    # --- 표시 ---------------------------------------------------------
    def _stop_shell_preview(self) -> None:
        """미리 보기 처리기를 내리고 썸네일·정보를 비운다."""
        self.handler_host.unload()
        self.thumb_label.clear()
        self.shell_info_label.clear()
        self._thumb_pixmap = None
        if self.shell_stack.currentWidget() is not self.handler_host:
            self.shell_stack.setCurrentWidget(self.handler_host)

    def shutdown(self) -> None:
        """창을 닫을 때 미리 보기 처리기를 정리한다."""
        self.handler_host.unload()

    def clear(self) -> None:
        self._stop_shell_preview()
        self._entry = None
        self.mode = self.MODE_EMPTY
        self.title.setText("미리 보기")
        self.title.setToolTip("")
        self.image_label.clear()
        self.text_view.clear()
        self.info_label.clear()
        self.stack.setCurrentIndex(0)

    def show_entry(self, entry: Entry | None) -> None:
        if entry is None:
            self.clear()
            return
        self._stop_shell_preview()
        self._entry = entry
        self.title.setText(entry.name)
        self.title.setToolTip(f"{entry.name}\n{entry.path}")
        if entry.is_image and entry.size <= fileops.MAX_IMAGE_BYTES:
            self.show_image(entry)
        elif entry.is_text or (not entry.is_dir and fileops.looks_textual(entry.path)):
            self.show_text(entry)
        elif not self._try_shell_preview(entry):
            self.show_info(entry)

    def _try_shell_preview(self, entry: Entry) -> bool:
        """윈도우 탐색기처럼 셸 미리 보기 처리기 → 썸네일 순으로 시도한다."""
        if entry.is_dir or not win_preview.is_windows():
            return False
        path = str(entry.path)
        self.shell_info_label.setText(self._metadata_html(entry))
        self.shell_stack.setCurrentWidget(self.handler_host)
        self.stack.setCurrentIndex(4)

        # 1) 살아 있는 미리 보기 처리기 (IPreviewHandler)
        if self.handler_host.load(path):
            self.mode = self.MODE_SHELL
            return True

        # 2) 셸 썸네일 (IShellItemImageFactory) — BarTender .btw 라벨 등
        image = win_preview.get_shell_thumbnail(path, 512)
        if image is not None and not image.isNull():
            return self._show_thumbnail(image, entry)
        return False

    def _show_thumbnail(self, image: QImage, entry: Entry) -> bool:
        pixmap = QPixmap.fromImage(image)
        if pixmap.isNull():
            return False
        self.mode = self.MODE_THUMBNAIL
        self._thumb_pixmap = pixmap
        self.shell_stack.setCurrentWidget(self.thumb_scroll)
        self.shell_info_label.setText(self._metadata_html(entry))
        self._scale_thumbnail()
        self.stack.setCurrentIndex(4)
        return True

    def _scale_thumbnail(self) -> None:
        if self._thumb_pixmap is None:
            return
        target = QSize(max(180, self.width() - 48), max(200, self.height() - 160))
        self.thumb_label.setPixmap(
            self._thumb_pixmap.scaled(
                target, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation
            )
        )

    def resizeEvent(self, event) -> None:  # noqa: N802
        super().resizeEvent(event)
        if self.mode == self.MODE_THUMBNAIL:
            self._scale_thumbnail()

    def show_image(self, entry: Entry) -> None:
        self._stop_shell_preview()
        pixmap = QPixmap(str(entry.path))
        self.mode = self.MODE_IMAGE
        if pixmap.isNull():
            self.image_label.setText("이미지를 열 수 없습니다.")
        else:
            target = QSize(max(180, self.width() - 40), max(200, self.height() - 80))
            self.image_label.setPixmap(
                pixmap.scaled(target, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            )
            self.image_label.setText("")
        self.stack.setCurrentIndex(1)

    def show_text(self, entry: Entry) -> None:
        self._stop_shell_preview()
        self.mode = self.MODE_TEXT
        text = fileops.read_text_preview(entry.path)
        lines = text.splitlines()
        if len(lines) > 2000:
            text = "\n".join(lines[:2000]) + "\n… (앞부분만 표시)"
        self.text_view.setPlainText(text)
        self.stack.setCurrentIndex(2)

    def show_info(self, entry: Entry) -> None:
        self._stop_shell_preview()
        self.mode = self.MODE_INFO
        kind = fileops.type_label(entry)
        size = "폴더" if entry.is_dir else fileops.format_size(entry.size)
        self.info_label.setText(
            "<b>이름</b><br>"
            f"{_escape(entry.name)}<br><br>"
            "<b>종류</b><br>"
            f"{_escape(kind)}<br><br>"
            "<b>크기</b><br>"
            f"{_escape(size)}<br><br>"
            "<b>수정한 날짜</b><br>"
            f"{_escape(fileops.format_datetime(entry.mtime))}<br><br>"
            "<b>전체 경로</b><br>"
            f"{_escape(str(entry.path))}"
        )
        self.stack.setCurrentIndex(3)

    @staticmethod
    def _metadata_html(entry: Entry) -> str:
        """셸 미리 보기 아래에 늘 함께 보여 주는 파일 정보."""
        kind = fileops.type_label(entry)
        size = "폴더" if entry.is_dir else fileops.format_size(entry.size)
        return (
            f"<b>{_escape(entry.name)}</b><br>"
            f"{_escape(kind)} · {_escape(size)}<br>"
            f"수정한 날짜 {_escape(fileops.format_datetime(entry.mtime))}<br>"
            f"<span style='color:#777;'>{_escape(str(entry.path))}</span>"
        )

    def entry(self) -> Entry | None:
        return self._entry


def _escape(text: str) -> str:
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


class FileTreeWidget(QTreeWidget):
    """자세히 보기 표(QTreeWidget). Enter 를 누르면 현재 항목을 연다."""

    enterPressed = Signal(object)

    def keyPressEvent(self, event) -> None:  # noqa: N802
        if event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
            item = self.currentItem()
            if item is not None:
                self.enterPressed.emit(item)
                event.accept()
                return
        super().keyPressEvent(event)


class IconFileItem(QListWidgetItem):
    """목록·아이콘 보기의 한 칸. QTreeWidgetItem 처럼 .entry 를 들고 있다."""

    def __init__(self, entry: Entry, mode: str = "small_icons") -> None:
        super().__init__(entry.name)
        self.entry = entry
        self.setIcon(entry_icon(entry))
        tooltip = f"{entry.name}\n{entry.path}"
        if entry.rel_dir:
            tooltip += f"\n위치: {entry.rel_dir}"
        self.setToolTip(tooltip)
        conf = ICON_VIEW_SETTINGS.get(mode)
        if conf is not None:
            self.setSizeHint(QSize(*conf["grid"]))  # type: ignore[misc]
            self.setTextAlignment(Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignTop)
        else:
            self.setTextAlignment(Qt.AlignmentFlag.AlignLeft | Qt.AlignmentFlag.AlignVCenter)


class FileListView(QListWidget):
    """목록·작은/보통/큰 아이콘 보기를 모두 맡는 한 개의 목록 위젯."""

    enterPressed = Signal(object)

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("iconFileList")
        self.setSelectionMode(QAbstractItemView.SelectionMode.ExtendedSelection)
        self.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectItems)
        self.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.setMovement(QListView.Movement.Static)
        self.setDragDropMode(QAbstractItemView.DragDropMode.NoDragDrop)
        self.setWrapping(True)
        self.setResizeMode(QListView.ResizeMode.Adjust)
        self.setUniformItemSizes(True)
        self.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
        self.setTextElideMode(Qt.TextElideMode.ElideMiddle)
        self.setHorizontalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)
        self.setVerticalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)
        self._mode = "list"
        self.set_mode("list")

    def set_mode(self, mode: str) -> None:
        """목록·아이콘 보기의 배치를 맞춘다."""
        if mode not in ("list", "small_icons", "medium_icons", "large_icons"):
            mode = "list"
        self._mode = mode
        self.setUpdatesEnabled(False)
        try:
            if mode == "list":
                # 윈도우 탐색기 '목록' 처럼 작은 아이콘 + 이름이 위에서 아래로,
                # 한 칸이 차면 옆 칸으로 이어지는 다단 목록.
                self.setViewMode(QListView.ViewMode.ListMode)
                self.setFlow(QListView.Flow.TopToBottom)
                self.setGridSize(QSize())
                self.setIconSize(QSize(LIST_ICON_SIZE, LIST_ICON_SIZE))
                self.setWordWrap(False)
                self.setSpacing(2)
            else:
                conf = ICON_VIEW_SETTINGS[mode]
                self.setViewMode(QListView.ViewMode.IconMode)
                self.setFlow(QListView.Flow.LeftToRight)
                self.setGridSize(QSize(*conf["grid"]))  # type: ignore[misc]
                icon_size = int(conf["icon"])  # type: ignore[arg-type]
                self.setIconSize(QSize(icon_size, icon_size))
                self.setWordWrap(bool(conf["wrap"]))
                self.setSpacing(2)
            if hasattr(self, "doItemsLayout"):
                try:
                    self.doItemsLayout()
                except Exception:
                    pass
        finally:
            self.setUpdatesEnabled(True)

    def mode(self) -> str:
        return self._mode

    def keyPressEvent(self, event) -> None:  # noqa: N802
        if event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
            item = self.currentItem()
            if item is not None:
                self.enterPressed.emit(item)
                event.accept()
                return
        super().keyPressEvent(event)

    def items(self) -> list[IconFileItem]:
        return [self.item(index) for index in range(self.count())]

    def item_for_path(self, path: str | Path) -> IconFileItem | None:
        target = str(path)
        for index in range(self.count()):
            item = self.item(index)
            if str(item.entry.path) == target:
                return item
        return None


class FileItem(QTreeWidgetItem):
    """정렬이 자연스럽게 되도록 값을 따로 들고 있는 목록 줄."""

    def __init__(self, entry: Entry) -> None:
        super().__init__(
            [
                entry.name,
                fileops.format_datetime(entry.mtime),
                fileops.type_label(entry),
                fileops.format_size(entry.size, entry.is_dir),
                entry.rel_dir or "",
            ]
        )
        self.entry = entry
        self.setIcon(0, entry_icon(entry))
        self.setToolTip(0, str(entry.path))
        if entry.rel_dir:
            self.setToolTip(4, entry.rel_dir)
        self.setTextAlignment(3, Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)

    def __lt__(self, other: "QTreeWidgetItem") -> bool:  # type: ignore[override]
        tree = self.treeWidget()
        column = tree.sortColumn() if tree is not None else 0
        mine: Entry | None = getattr(self, "entry", None)
        theirs: Entry | None = getattr(other, "entry", None)
        if mine is None or theirs is None:
            return super().__lt__(other)
        if column == 1:
            return mine.mtime < theirs.mtime
        if column == 2:
            return mine.type_name < theirs.type_name
        if column == 3:
            return mine.size < theirs.size
        if column == 4:
            return (mine.rel_dir, mine.name.lower()) < (theirs.rel_dir, theirs.name.lower())
        if mine.is_dir != theirs.is_dir:
            return mine.is_dir
        return mine.name.lower() < theirs.name.lower()


class LabelPrintDialog(QDialog):
    """라벨 인쇄 창 — 큰/작은 라벨프린터와 수량만 고르고 Enter 로 인쇄한다.

    창이 열리면 **수량 칸에 커서가 가고 숫자가 전체 선택**되어 있어, 숫자만 치고
    ``Enter`` 를 누르면 바로 인쇄된다. 라벨프린터 이름을 아직 저장하지 않았으면
    아래 '프린터 설정'에서 골라 두면 다음부터 그 프린터를 그대로 쓴다.
    """

    MAX_LISTED_FILES = 6

    def __init__(
        self,
        paths,
        large_printer: str = "",
        small_printer: str = "",
        printers=None,
        default_kind: str = win_print.LARGE,
        ultralite: bool = False,
        window_mode: bool = False,
        auto_click: bool = True,
        parent: QWidget | None = None,
    ) -> None:
        super().__init__(parent)
        self.paths = [Path(str(path)) for path in (paths or [])]
        self._printers: list[str] = [str(name) for name in (printers or []) if str(name).strip()]
        self.default_kind = win_print.normalize_kind(default_kind)
        self.ultralite_detected = bool(ultralite)
        self.setWindowTitle("라벨 인쇄")
        self.setModal(True)
        self.setMinimumWidth(460)
        self.setObjectName("labelPrintDialog")

        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 14, 16, 12)
        layout.setSpacing(10)

        title = QLabel("🖨  라벨 인쇄", self)
        title.setObjectName("labelPrintTitle")
        title.setStyleSheet("font-size: 15px; font-weight: 600;")
        layout.addWidget(title)

        self.files_label = QLabel(self._selection_text(), self)
        self.files_label.setObjectName("labelPrintFiles")
        self.files_label.setWordWrap(True)
        layout.addWidget(self.files_label)

        printer_box = QGroupBox("프린터", self)
        printer_box.setObjectName("labelPrinterGroup")
        printer_layout = QVBoxLayout(printer_box)
        printer_layout.setContentsMargins(12, 10, 12, 10)
        printer_layout.setSpacing(8)

        self.large_radio = QRadioButton(self)
        self.large_radio.setObjectName("largePrinterRadio")
        self.small_radio = QRadioButton(self)
        self.small_radio.setObjectName("smallPrinterRadio")
        printer_layout.addWidget(self.large_radio)
        printer_layout.addWidget(self.small_radio)

        settings = QGridLayout()
        settings.setContentsMargins(18, 2, 0, 0)
        settings.setHorizontalSpacing(8)
        settings.setVerticalSpacing(6)
        settings.addWidget(QLabel("큰 라벨프린터", self), 0, 0)
        self.large_combo = self._printer_combo(large_printer, "largePrinterCombo")
        settings.addWidget(self.large_combo, 0, 1)
        settings.addWidget(QLabel("작은 라벨프린터", self), 1, 0)
        self.small_combo = self._printer_combo(small_printer, "smallPrinterCombo")
        settings.addWidget(self.small_combo, 1, 1)
        self.refresh_button = QToolButton(self)
        self.refresh_button.setObjectName("printPrinterRefresh")
        self.refresh_button.setText("🔄 프린터 목록 새로 고침")
        self.refresh_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.refresh_button.setToolTip("윈도우에 설치된 프린터 목록을 다시 읽습니다")
        self.refresh_button.clicked.connect(self.reload_printers)
        settings.addWidget(self.refresh_button, 2, 0, 1, 2)
        settings.setColumnStretch(1, 1)
        printer_layout.addLayout(settings)

        self.printer_hint = QLabel(self._printer_hint_text(), self)
        self.printer_hint.setObjectName("labelPrinterHint")
        self.printer_hint.setWordWrap(True)
        self.printer_hint.setStyleSheet("color: #616161; font-size: 12px;")
        printer_layout.addWidget(self.printer_hint)
        layout.addWidget(printer_box)

        # 인쇄 방법 — UltraLite · TSC Special Edition 무료판은 명령줄 인쇄를 무시해서
        # BarTender 창을 열고 인쇄 창(Ctrl+P)을 자동으로 채워 준다.
        method_box = QGroupBox("인쇄 방법", self)
        method_box.setObjectName("labelPrintMethodGroup")
        method_layout = QVBoxLayout(method_box)
        method_layout.setContentsMargins(12, 10, 12, 10)
        method_layout.setSpacing(6)
        self.window_mode_check = QCheckBox("창 열어서 인쇄 (TSC 무료판·UltraLite용)", self)
        self.window_mode_check.setObjectName("labelWindowModeCheck")
        self.window_mode_check.setCursor(Qt.CursorShape.PointingHandCursor)
        self.window_mode_check.setToolTip(
            "BarTender 창으로 라벨을 열고 Ctrl+P 인쇄 창의 프린터·수량을 자동으로 채워 인쇄합니다. "
            "명령줄 인쇄(/P)가 안 되는 무료판에서 쓰세요."
        )
        self.window_mode_check.setChecked(bool(ultralite or window_mode))
        method_layout.addWidget(self.window_mode_check)
        self.fill_only_check = QCheckBox("프린터·수량만 채우고 인쇄 창 띄우기 (인쇄 버튼은 직접 누르기)", self)
        self.fill_only_check.setObjectName("labelFillOnlyCheck")
        self.fill_only_check.setCursor(Qt.CursorShape.PointingHandCursor)
        self.fill_only_check.setToolTip(
            "체크하면 인쇄 버튼을 누르지 않고, 프린터·수량이 채워진 BarTender 인쇄 창을 열어 둡니다."
        )
        self.fill_only_check.setChecked(not bool(auto_click))
        self.fill_only_check.setEnabled(self.window_mode_check.isChecked())
        method_layout.addWidget(self.fill_only_check)
        self.method_hint = QLabel(self._method_hint_text(), self)
        self.method_hint.setObjectName("labelMethodHint")
        self.method_hint.setWordWrap(True)
        self.method_hint.setStyleSheet("color: #616161; font-size: 12px;")
        method_layout.addWidget(self.method_hint)
        layout.addWidget(method_box)
        self.window_mode_check.toggled.connect(self.fill_only_check.setEnabled)

        copies_row = QHBoxLayout()
        copies_row.setSpacing(8)
        copies_label = QLabel("수량", self)
        copies_label.setObjectName("labelCopiesLabel")
        self.copies_spin = QSpinBox(self)
        self.copies_spin.setObjectName("labelCopiesSpin")
        self.copies_spin.setRange(1, 9999)
        self.copies_spin.setValue(1)
        self.copies_spin.setAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)
        self.copies_spin.setToolTip("인쇄할 매수 — 숫자만 치고 Enter 를 누르면 바로 인쇄합니다")
        self.copies_spin.setMinimumWidth(110)
        copies_row.addWidget(copies_label)
        copies_row.addWidget(self.copies_spin)
        copies_unit = QLabel("장", self)
        copies_row.addWidget(copies_unit)
        self.copies_hint = QLabel("숫자만 치고 Enter 를 누르면 바로 인쇄됩니다", self)
        self.copies_hint.setStyleSheet("color: #616161; font-size: 12px;")
        copies_row.addWidget(self.copies_hint)
        copies_row.addStretch(1)
        layout.addLayout(copies_row)

        self.error_label = QLabel("", self)
        self.error_label.setObjectName("labelPrintError")
        self.error_label.setWordWrap(True)
        self.error_label.setStyleSheet("color: #C42B1C; font-size: 12px;")
        self.error_label.setVisible(False)
        layout.addWidget(self.error_label)

        self.buttons = QDialogButtonBox(
            QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel, self
        )
        self.print_button = self.buttons.button(QDialogButtonBox.StandardButton.Ok)
        self.print_button.setText("인쇄 (Enter)")
        self.print_button.setDefault(True)
        self.cancel_button = self.buttons.button(QDialogButtonBox.StandardButton.Cancel)
        self.cancel_button.setText("취소")
        self.buttons.accepted.connect(self.accept_print)
        self.buttons.rejected.connect(self.reject)
        layout.addWidget(self.buttons)

        # 수량 칸에서 Enter → 바로 인쇄
        line_edit = self.copies_spin.lineEdit()
        if line_edit is not None:
            line_edit.returnPressed.connect(self.accept_print)

        self._select_default_kind()
        self.large_combo.currentTextChanged.connect(self._sync_printer_labels)
        self.small_combo.currentTextChanged.connect(self._sync_printer_labels)
        self._sync_printer_labels()

    # --- 만든 뒤 상태 ----------------------------------------------------
    def _selection_text(self) -> str:
        if not self.paths:
            return "인쇄할 파일이 없습니다."
        if len(self.paths) == 1:
            return f"파일: {self.paths[0].name}"
        listed = [f"· {path.name}" for path in self.paths[: self.MAX_LISTED_FILES]]
        rest = len(self.paths) - len(listed)
        if rest > 0:
            listed.append(f"· … 외 {rest}개")
        return f"{len(self.paths)}개 파일:\n" + "\n".join(listed)

    def _printer_hint_text(self) -> str:
        text = (
            "파일 이름에 '바코드'·'소형'이 들어 있으면 작은 라벨프린터로 자동 선택됩니다. "
            "인쇄한 파일은 그 프린터를 기억합니다."
        )
        if not self._printers:
            text += (
                "\n설치된 프린터 목록을 읽지 못했습니다. 칸에 프린터 이름을 직접 입력해도 됩니다."
            )
        return text

    def _method_hint_text(self) -> str:
        if self.ultralite_detected:
            return (
                "TSC Special Edition BarTender(무료판)이 감지되어 '창 열어서 인쇄'를 자동으로 골랐습니다. "
                "라벨을 BarTender로 열고 인쇄 창의 프린터·수량을 자동으로 채워 인쇄합니다."
            )
        return (
            "보통은 BarTender에 명령을 보내 바로 인쇄합니다. "
            "명령으로 인쇄가 안 되는 무료판(TSC Special Edition·UltraLite)은 '창 열어서 인쇄'를 체크하세요."
        )

    def _printer_combo(self, current: str, name: str) -> QComboBox:
        combo = QComboBox(self)
        combo.setObjectName(name)
        combo.setEditable(True)
        combo.setInsertPolicy(QComboBox.InsertPolicy.NoInsert)
        combo.addItems(self._printers)
        if current:
            index = combo.findText(current)
            if index >= 0:
                combo.setCurrentIndex(index)
            else:
                combo.setEditText(current)
        else:
            combo.setCurrentIndex(-1)
            combo.setEditText("")
        line_edit = combo.lineEdit()
        if line_edit is not None:
            line_edit.setPlaceholderText("프린터를 고르거나 이름을 입력")
        combo.setToolTip("인쇄에 쓸 프린터를 고르거나 이름을 직접 입력하세요")
        return combo

    def _select_default_kind(self) -> None:
        if self.default_kind == win_print.SMALL:
            self.small_radio.setChecked(True)
        else:
            self.large_radio.setChecked(True)

    def _sync_printer_labels(self) -> None:
        large = self.large_printer
        small = self.small_printer
        self.large_radio.setText(
            "큰 라벨프린터 — " + (large if large else "아래에서 고르세요(미지정)")
        )
        self.small_radio.setText(
            "작은 라벨프린터 — " + (small if small else "아래에서 고르세요(미지정)")
        )

    # --- 값 ---------------------------------------------------------------
    @property
    def large_printer(self) -> str:
        return self.large_combo.currentText().strip()

    @property
    def small_printer(self) -> str:
        return self.small_combo.currentText().strip()

    @property
    def copy_count(self) -> int:
        return int(self.copies_spin.value())

    def window_mode(self) -> bool:
        """창 열어서 인쇄(UltraLite·TSC Special Edition용)를 골랐는가."""
        return bool(self.window_mode_check.isChecked())

    def auto_click(self) -> bool:
        """창 모드에서 인쇄 버튼까지 자동으로 누를 것인가."""
        return not bool(self.fill_only_check.isChecked())


    def selected_kind(self) -> str:
        return win_print.SMALL if self.small_radio.isChecked() else win_print.LARGE

    def printer_for(self, kind: str) -> str:
        return self.small_printer if win_print.normalize_kind(kind) == win_print.SMALL else self.large_printer

    def chosen_printer(self) -> str:
        return self.printer_for(self.selected_kind())

    def set_printers(self, printers) -> None:
        """프린터 목록을 갈아 끼운다(지금 고른 이름은 그대로 둔다)."""
        self._printers = [str(name) for name in (printers or []) if str(name).strip()]
        for combo, current in ((self.large_combo, self.large_printer), (self.small_combo, self.small_printer)):
            blocked = combo.blockSignals(True)
            combo.clear()
            combo.addItems(self._printers)
            index = combo.findText(current)
            if index >= 0:
                combo.setCurrentIndex(index)
            else:
                combo.setCurrentIndex(-1)
                combo.setEditText(current)
            combo.blockSignals(blocked)
        self.printer_hint.setText(self._printer_hint_text())
        self._sync_printer_labels()

    def reload_printers(self) -> list[str]:
        """설치된 프린터 목록을 다시 읽는다(테스트에서 바꿔 끼울 수 있게 메서드로)."""
        self.set_printers(win_print.list_printers())
        return list(self._printers)

    def set_error(self, message: str) -> None:
        self.error_label.setText(message)
        self.error_label.setVisible(bool(message))

    # --- 인쇄 / focus -----------------------------------------------------
    def accept_print(self) -> None:
        printer = self.chosen_printer()
        kind = self.selected_kind()
        if not printer:
            self.set_error(
                f"{win_print.printer_kind_label(kind)}가 비어 있습니다. "
                "아래 '프린터 설정'에서 프린터를 고르거나 이름을 입력해 주세요."
            )
            if kind == win_print.LARGE:
                self.large_combo.setFocus()
            else:
                self.small_combo.setFocus()
            return
        self.set_error("")
        super().accept()

    def focus_copies(self) -> None:
        """수량 칸에 커서를 두고 숫자를 전체 선택한다(숫자만 치면 바로 인쇄)."""
        self.copies_spin.setFocus(Qt.FocusReason.OtherFocusReason)
        line_edit = self.copies_spin.lineEdit()
        if line_edit is not None:
            line_edit.selectAll()

    def showEvent(self, event) -> None:  # noqa: N802 - Qt 이름
        super().showEvent(event)
        QTimer.singleShot(0, self.focus_copies)
