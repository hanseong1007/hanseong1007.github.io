"""탭 바 · 경로 표시줄 · 미리 보기 창 같은 화면 부품."""
from __future__ import annotations

from pathlib import Path

from PySide6.QtCore import QFileInfo, QPoint, QRect, QSize, Qt, Signal
from PySide6.QtGui import QColor, QIcon, QPainter, QPixmap
from PySide6.QtWidgets import (
    QFileIconProvider,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPlainTextEdit,
    QScrollArea,
    QSizePolicy,
    QStackedWidget,
    QToolButton,
    QTreeWidgetItem,
    QVBoxLayout,
    QWidget,
)

from . import fileops
from .fileops import Entry
from .icons import make_icon
from .store import Tab

_ICON_PROVIDER = QFileIconProvider()


def icon_provider() -> QFileIconProvider:
    return _ICON_PROVIDER


def folder_icon(path: str | Path | None = None) -> QIcon:
    if path:
        info = QFileInfo(str(path))
        if info.exists():
            return _ICON_PROVIDER.icon(info)
    return _ICON_PROVIDER.icon(QFileIconProvider.IconType.Folder)


def entry_icon(entry: Entry) -> QIcon:
    return _ICON_PROVIDER.icon(QFileInfo(str(entry.path)))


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
    """오른쪽 미리 보기 창(이미지/텍스트/정보)."""

    MODE_EMPTY = "empty"
    MODE_IMAGE = "image"
    MODE_TEXT = "text"
    MODE_INFO = "info"

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("previewPane")
        self.setMinimumWidth(240)
        self._entry: Entry | None = None
        self.mode = self.MODE_EMPTY

        layout = QVBoxLayout(self)
        layout.setContentsMargins(10, 8, 10, 10)
        layout.setSpacing(6)

        self.title = QLabel("미리 보기", self)
        self.title.setObjectName("previewTitle")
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

        self.stack.setCurrentIndex(0)

    # --- 표시 ---------------------------------------------------------
    def clear(self) -> None:
        self._entry = None
        self.mode = self.MODE_EMPTY
        self.title.setText("미리 보기")
        self.image_label.clear()
        self.text_view.clear()
        self.info_label.clear()
        self.stack.setCurrentIndex(0)

    def show_entry(self, entry: Entry | None) -> None:
        if entry is None:
            self.clear()
            return
        self._entry = entry
        self.title.setText(entry.name)
        if entry.is_image and entry.size <= fileops.MAX_IMAGE_BYTES:
            self.show_image(entry)
        elif entry.is_text or (not entry.is_dir and fileops.looks_textual(entry.path)):
            self.show_text(entry)
        else:
            self.show_info(entry)

    def show_image(self, entry: Entry) -> None:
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
        self.mode = self.MODE_TEXT
        text = fileops.read_text_preview(entry.path)
        lines = text.splitlines()
        if len(lines) > 2000:
            text = "\n".join(lines[:2000]) + "\n… (앞부분만 표시)"
        self.text_view.setPlainText(text)
        self.stack.setCurrentIndex(2)

    def show_info(self, entry: Entry) -> None:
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

    def entry(self) -> Entry | None:
        return self._entry


def _escape(text: str) -> str:
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


class FileItem(QTreeWidgetItem):
    """정렬이 자연스럽게 되도록 값을 따로 들고 있는 목록 줄."""

    def __init__(self, entry: Entry) -> None:
        super().__init__(
            [
                entry.name,
                fileops.format_datetime(entry.mtime),
                fileops.type_label(entry),
                fileops.format_size(entry.size, entry.is_dir),
            ]
        )
        self.entry = entry
        self.setIcon(0, entry_icon(entry))
        self.setToolTip(0, str(entry.path))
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
        if mine.is_dir != theirs.is_dir:
            return mine.is_dir
        return mine.name.lower() < theirs.name.lower()
