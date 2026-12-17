"""폴더 탭 탐색기의 메인 창."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from PySide6.QtCore import QPoint, QSize, Qt, QThread, QTimer, Signal
from PySide6.QtGui import QAction, QActionGroup, QIcon, QKeySequence, QPixmap, QShortcut
from PySide6.QtWidgets import (
    QAbstractItemView,
    QApplication,
    QDialog,
    QFileDialog,
    QHBoxLayout,
    QHeaderView,
    QInputDialog,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMenu,
    QMessageBox,
    QSplitter,
    QStackedWidget,
    QToolButton,
    QVBoxLayout,
    QWidget,
)

from . import fileops
from . import widgets
from . import win_print
from .config import (
    DEFAULT_VIEW_MODE,
    VIEW_DETAILS,
    VIEW_MODE_SETTING,
    VIEW_MODES,
    normalize_view_mode,
    view_mode_label,
)
from .fileops import Entry
from .icons import make_icon
from .store import COLOR_PRESETS, TabStore, Tab, color_name
from .widgets import (
    THUMBNAIL_MODES,
    THUMBNAIL_SIZES,
    FileItem,
    FileListView,
    FileTreeWidget,
    IconFileItem,
    PathBar,
    PreviewPane,
    TabBar,
    color_dot,
    folder_icon,
)


# 검색어를 어느 탭에 기억할지 — 생략하면 지금 보고 있는 탭.
_AUTO_TAB = object()


class SearchWorker(QThread):
    """하위 폴더까지 이름으로 찾는 배경 작업(UI 가 멈추지 않게 QThread)."""

    completed = Signal(int, str, str, str, object)  # token, key, folder, query, entries
    failed = Signal(int, str, str, str, str)

    def __init__(
        self,
        token: int,
        state_key: str,
        folder: str | Path,
        query: str,
        parent: QWidget | None = None,
    ) -> None:
        super().__init__(parent)
        self.token = token
        self.state_key = state_key
        self.folder = str(folder)
        self.query = query
        self._cancelled = False

    def cancel(self) -> None:
        self._cancelled = True

    def is_cancelled(self) -> bool:
        return self._cancelled

    def run(self) -> None:  # noqa: D401
        try:
            entries = fileops.search_entries(self.folder, self.query, cancel=self.is_cancelled)
        except Exception as exc:  # pragma: no cover - 방어
            if not self.is_cancelled():
                self.failed.emit(self.token, self.state_key, self.folder, self.query, str(exc))
            return
        if not self.is_cancelled():
            self.completed.emit(self.token, self.state_key, self.folder, self.query, entries)


# 창을 닫을 때 3초 안에 끝나지 않은 검색 스레드(끊긴 네트워크 드라이브 등)를
# 부모 위젯보다 오래 살려 두기 위한 보관함.
_ORPHAN_SEARCH_WORKERS: set[SearchWorker] = set()

# 인쇄 스레드도 창을 닫을 때 끝나지 않았으면 여기에 옮겨 살려 둔다.
_ORPHAN_PRINT_WORKERS: set["LabelPrintWorker"] = set()


class LabelPrintWorker(QThread):
    """고른 라벨 파일들을 배경에서 하나씩 인쇄한다(인쇄하는 동안 화면이 안 멈추게)."""

    done = Signal(object)  # list[win_print.PrintResult]

    def __init__(
        self,
        paths: list[str | Path],
        printer: str,
        copies: int = 1,
        show_dialog: bool = False,
        window_mode: bool = False,
        auto_click: bool = True,
        parent: QWidget | None = None,
    ) -> None:
        super().__init__(parent)
        self.paths = [Path(str(path)) for path in paths]
        self.printer = str(printer or "")
        self.copies = max(1, int(copies or 1))
        self.show_dialog = bool(show_dialog)
        self.window_mode = bool(window_mode)
        self.auto_click = bool(auto_click)

    def run(self) -> None:  # noqa: D401
        results: list[win_print.PrintResult] = []
        for path in self.paths:
            try:
                results.append(
                    win_print.print_path(
                        path,
                        self.printer,
                        self.copies,
                        show_dialog=self.show_dialog,
                        window_mode=self.window_mode,
                        auto_click=self.auto_click,
                    )
                )
            except Exception as exc:  # pragma: no cover - 방어
                results.append(
                    win_print.PrintResult(
                        path=str(path),
                        printer=self.printer,
                        copies=self.copies,
                        reason="error",
                        detail=str(exc),
                    )
                )
        self.done.emit(results)


class ThumbnailWorker(QThread):
    """보통·큰 아이콘 보기의 썸네일을 배경에서 만든다(폴더 이동이 느려지지 않게).

    캐시에 이미 있는 항목은 건너뛰고, 없을 때만 이미지·셸 썸네일을 꺼낸다.
    결과는 항목 하나가 준비될 때마다 ready 신호로 알려 화면에 바로 반영한다.
    """

    ready = Signal(int, str, object)  # token, 경로, QImage
    done = Signal(int)

    def __init__(
        self,
        token: int,
        entries: list[Entry],
        size: int,
        parent: QWidget | None = None,
    ) -> None:
        super().__init__(parent)
        self.token = token
        self.entries = list(entries)
        self.size = int(size)
        self._cancelled = False

    def cancel(self) -> None:
        self._cancelled = True

    def is_cancelled(self) -> bool:
        return self._cancelled

    def run(self) -> None:  # noqa: D401
        try:
            for entry in self.entries:
                if self._cancelled:
                    break
                hit, image = widgets.cached_thumbnail(entry, self.size)
                if hit:
                    if image is not None and not image.isNull():
                        self.ready.emit(self.token, str(entry.path), image)
                    continue
                try:
                    image = widgets.extract_thumbnail(entry, self.size)
                except Exception:  # pragma: no cover - 방어
                    image = None
                if self._cancelled:
                    break
                widgets.store_thumbnail(entry, self.size, image)
                if image is not None and not image.isNull():
                    self.ready.emit(self.token, str(entry.path), image)
        finally:
            self.done.emit(self.token)


_ORPHAN_THUMB_WORKERS: set[ThumbnailWorker] = set()


class MainWindow(QMainWindow):
    """상단 탭으로 여러 폴더를 오가는 탐색기."""

    searchFinished = Signal(str)

    # 열 폭: 이름 열이 찌그러지지 않게 Interactive 로 두고 최소 폭을 지킨다.
    COLUMN_WIDTHS = ((0, 280), (1, 155), (2, 95), (3, 85), (4, 180))
    NAME_COLUMN = 0
    NAME_COLUMN_MIN_WIDTH = 220
    LOCATION_COLUMN = 4
    SEARCH_DEBOUNCE_MS = 180

    def __init__(self, store: TabStore | None = None, start_path: str | Path | None = None, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.store = store if store is not None else TabStore()
        self.setWindowTitle("폴더 탭 탐색기")
        self.setWindowIcon(QIcon(folder_icon(Path.home())))
        self.resize(1280, 800)

        self.current_dir: Path = Path.home()
        self.active_tab_id: str | None = None
        self.search_text: str = ""
        self._untabbed_search: str = ""
        self.clipboard_mode: str | None = None
        self.clipboard_paths: list[Path] = []
        self._histories: dict[str, list[str]] = {}
        self._history_indices: dict[str, int] = {}
        self._windows: list["MainWindow"] = []
        self._sort_by_tab: dict[str, tuple[int, int]] = {}
        self._default_sort = (0, int(Qt.SortOrder.AscendingOrder.value))
        self._saved_sort = self._default_sort
        self._visible_count: int = 0
        self._search_token = 0
        self._active_search: SearchWorker | None = None
        self._retired_searches: set[SearchWorker] = set()
        self._search_cache: dict[str, tuple[str, str, list[Entry]]] = {}
        self._search_in_progress = False
        self._search_error = ""
        self._pending_search_text: str | None = None
        self._pending_search_tab: str | None = None
        self._clamping_name_column = False
        self._search_debounce = QTimer(self)
        self._search_debounce.setSingleShot(True)
        self._search_debounce.setInterval(self.SEARCH_DEBOUNCE_MS)
        self._search_debounce.timeout.connect(self._run_pending_search)

        # 보기 모드(자세히·목록·작은/보통/큰 아이콘) 상태
        self.view_mode: str = DEFAULT_VIEW_MODE
        self._current_entries: list[Entry] = []
        self._thumb_token = 0
        self._active_thumb: ThumbnailWorker | None = None
        self._retired_thumbs: set[ThumbnailWorker] = set()
        self._thumb_in_progress = False
        self._sorting_refresh = False

        # 라벨 인쇄(큰/작은 라벨프린터 · 수량 · 파일별 기억)
        self._print_worker: LabelPrintWorker | None = None
        self._print_workers: list[LabelPrintWorker] = []
        self.last_print_request: dict = {}
        self.last_print_results: list = []
        self.last_print_failures: list = []
        self.last_print_dialog = None
        self._print_meta: dict = {}

        self._build_ui()
        self._restore_state()

        self.refresh_tabs()
        self.refresh_sidebar()

        start = self._initial_path(start_path)
        self.navigate_to(start, record=True)

    # ------------------------------------------------------------------
    # 화면 구성
    # ------------------------------------------------------------------
    def _build_ui(self) -> None:
        central = QWidget(self)
        central.setObjectName("centralArea")
        layout = QVBoxLayout(central)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        # 1) 상단 탭 바
        self.tab_bar = TabBar(central)
        self.tab_bar.tabClicked.connect(self.activate_tab)
        self.tab_bar.tabDoubleClicked.connect(self.activate_tab)
        self.tab_bar.tabCloseRequested.connect(self.delete_tab)
        self.tab_bar.tabContextRequested.connect(self.show_tab_menu)
        self.tab_bar.addRequested.connect(lambda: self.add_tab())
        self.tab_bar.pinRequested.connect(lambda: self.add_tab(path=str(self.current_dir)))
        layout.addWidget(self.tab_bar)

        # 2) 내비게이션 바
        nav = QWidget(central)
        nav.setObjectName("navBar")
        nav_layout = QHBoxLayout(nav)
        nav_layout.setContentsMargins(8, 5, 8, 5)
        nav_layout.setSpacing(4)

        self.back_button = self._nav_button("left", "뒤로 (Alt+←)", self.go_back)
        self.forward_button = self._nav_button("right", "앞으로 (Alt+→)", self.go_forward)
        self.up_button = self._nav_button("up", "상위 폴더 (Backspace)", self.go_up)
        self.refresh_button = self._nav_button("refresh", "새로고침 (F5)", self.refresh)
        self.home_button = self._nav_button("home", "등록한 폴더로 (탭 더블클릭)", self.go_tab_root)
        for button in (self.back_button, self.forward_button, self.up_button, self.refresh_button, self.home_button):
            nav_layout.addWidget(button)
        nav_layout.addSpacing(4)

        self.path_bar = PathBar(nav)
        self.path_bar.navigate.connect(self._on_path_typed)
        nav_layout.addWidget(self.path_bar, 1)

        self.search_box = QLineEdit(nav)
        self.search_box.setPlaceholderText("현재 탭 폴더 검색")
        self.search_box.setToolTip("이 탭의 폴더에서 파일 이름으로 검색 (Ctrl+F)")
        self.search_box.setClearButtonEnabled(True)
        self.search_box.setFixedWidth(200)
        self.search_box.textChanged.connect(self._on_search_text_changed)
        self.search_box.returnPressed.connect(self._flush_search_now)
        nav_layout.addWidget(self.search_box, 0)

        # 보기 메뉴 버튼 — 지금 고른 보기 방식을 함께 보여 준다(보기: 자세히 ▾).
        self.view_button = QToolButton(nav)
        self.view_button.setObjectName("viewMenuBtn")
        self.view_button.setToolButtonStyle(Qt.ToolButtonStyle.ToolButtonTextOnly)
        self.view_button.setPopupMode(QToolButton.ToolButtonPopupMode.InstantPopup)
        self.view_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.view_button.setToolTip("파일 보기 방식 (자세히 · 목록 · 작은/보통/큰 아이콘)")
        self.view_menu = QMenu(self.view_button)
        self._view_action_group = QActionGroup(self.view_menu)
        self._view_action_group.setExclusive(True)
        self._view_actions: dict[str, QAction] = {}
        for key, label in VIEW_MODES:
            action = QAction(label, self.view_menu)
            action.setCheckable(True)
            action.setData(key)
            action.triggered.connect(lambda _checked=False, mode=key: self.set_view_mode(mode))
            self._view_action_group.addAction(action)
            self.view_menu.addAction(action)
            self._view_actions[key] = action
        self.view_button.setMenu(self.view_menu)
        nav_layout.addWidget(self.view_button, 0)

        self.preview_button = QToolButton(nav)
        self.preview_button.setObjectName("navBtn")
        self.preview_button.setText("미리 보기")
        self.preview_button.setIcon(make_icon("preview", "#2B2B2B"))
        self.preview_button.setToolButtonStyle(Qt.ToolButtonStyle.ToolButtonTextBesideIcon)
        self.preview_button.setCheckable(True)
        self.preview_button.setChecked(True)
        self.preview_button.setToolTip("오른쪽 미리 보기 창 켜기/끄기")
        self.preview_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.preview_button.toggled.connect(self.toggle_preview)
        nav_layout.addWidget(self.preview_button, 0)

        # 라벨 인쇄 — 고른 파일을 큰/작은 라벨프린터로 바로 인쇄한다(Ctrl+P).
        self.print_button = QToolButton(nav)
        self.print_button.setObjectName("printLabelBtn")
        self.print_button.setText("🖨 라벨 인쇄")
        self.print_button.setToolButtonStyle(Qt.ToolButtonStyle.ToolButtonTextOnly)
        self.print_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.print_button.setToolTip("고른 라벨 파일을 수량만 넣고 바로 인쇄 (Ctrl+P)")
        self.print_button.clicked.connect(lambda: self.print_selected_labels())
        nav_layout.addWidget(self.print_button, 0)
        layout.addWidget(nav)

        # 3) 본문 (사이드바 | 파일 목록 | 미리 보기)
        self.splitter = QSplitter(Qt.Orientation.Horizontal, central)
        self.splitter.setChildrenCollapsible(False)
        self.splitter.setHandleWidth(1)

        self.sidebar = QWidget(self.splitter)
        self.sidebar.setObjectName("sidebar")
        side_layout = QVBoxLayout(self.sidebar)
        side_layout.setContentsMargins(4, 4, 4, 8)
        side_layout.setSpacing(0)

        side_layout.addWidget(self._side_header("📌 고정 탭"))
        self.tab_list = QListWidget(self.sidebar)
        self.tab_list.setObjectName("sideList")
        self.tab_list.setIconSize(QSize(16, 16))
        self.tab_list.itemClicked.connect(self._on_sidebar_tab_clicked)
        side_layout.addWidget(self.tab_list, 1)

        side_layout.addWidget(self._side_header("💻 내 PC"))
        self.drive_list = QListWidget(self.sidebar)
        self.drive_list.setObjectName("sideList")
        self.drive_list.setIconSize(QSize(16, 16))
        self.drive_list.itemClicked.connect(self._on_drive_clicked)
        side_layout.addWidget(self.drive_list, 1)
        self.sidebar.setMinimumWidth(160)
        self.sidebar.setMaximumWidth(320)
        self.splitter.addWidget(self.sidebar)

        self.file_list = FileTreeWidget(self.splitter)
        self.file_list.setObjectName("fileList")
        self.file_list.setColumnCount(5)
        self.file_list.setHeaderLabels(["이름", "수정한 날짜", "유형", "크기", "위치"])
        self.file_list.setRootIsDecorated(False)
        self.file_list.setUniformRowHeights(True)
        self.file_list.setAlternatingRowColors(False)
        self.file_list.setSelectionMode(QAbstractItemView.SelectionMode.ExtendedSelection)
        self.file_list.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
        self.file_list.setSortingEnabled(True)
        self.file_list.setIconSize(QSize(18, 18))
        self.file_list.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
        self.file_list.customContextMenuRequested.connect(self.show_file_menu)
        self.file_list.itemDoubleClicked.connect(self._on_item_double_clicked)
        self.file_list.itemSelectionChanged.connect(self._on_selection_changed)
        self.file_list.enterPressed.connect(self._on_item_double_clicked)
        header = self.file_list.header()
        header.setMinimumSectionSize(60)
        header.setStretchLastSection(False)
        for column, width in self.COLUMN_WIDTHS:
            header.setSectionResizeMode(column, QHeaderView.ResizeMode.Interactive)
            self.file_list.setColumnWidth(column, width)
        self.file_list.setColumnHidden(self.LOCATION_COLUMN, True)
        header.sectionResized.connect(self._on_section_resized)
        header.setSortIndicator(0, Qt.SortOrder.AscendingOrder)
        header.setSortIndicatorShown(True)
        header.sortIndicatorChanged.connect(self._on_sort_changed)

        # 목록·아이콘 보기(한 위젯을 모드에 맞춰 바꿔 쓴다)와 자세히 보기 표를 겹쳐 놓는 자리
        self.icon_view = FileListView(self.splitter)
        self.icon_view.customContextMenuRequested.connect(self.show_file_menu)
        self.icon_view.itemDoubleClicked.connect(self._on_item_double_clicked)
        self.icon_view.itemSelectionChanged.connect(self._on_selection_changed)
        self.icon_view.enterPressed.connect(self._on_item_double_clicked)
        self.view_stack = QStackedWidget(self.splitter)
        self.view_stack.setObjectName("fileViewStack")
        self.view_stack.addWidget(self.file_list)
        self.view_stack.addWidget(self.icon_view)
        self.view_stack.setCurrentWidget(self.file_list)
        self.splitter.addWidget(self.view_stack)

        self.preview = PreviewPane(self.splitter)
        self.splitter.addWidget(self.preview)
        self.splitter.setStretchFactor(0, 0)
        self.splitter.setStretchFactor(1, 1)
        self.splitter.setStretchFactor(2, 0)
        self.splitter.setSizes([200, 720, 300])
        layout.addWidget(self.splitter, 1)

        self.setCentralWidget(central)
        self._apply_view_mode_ui()

        # 4) 상태 표시줄
        self.count_label = QLabel("", self)
        self.statusBar().addWidget(self.count_label)
        self.statusBar().setSizeGripEnabled(True)

        self._install_shortcuts()

    def _nav_button(self, icon_name: str, tooltip: str, callback) -> QToolButton:
        button = QToolButton(self)
        button.setObjectName("navBtn")
        button.setIcon(make_icon(icon_name))
        button.setIconSize(QSize(17, 17))
        button.setToolTip(tooltip)
        button.setCursor(Qt.CursorShape.PointingHandCursor)
        button.setFixedSize(30, 28)
        button.clicked.connect(callback)
        return button

    def _side_header(self, text: str) -> QLabel:
        label = QLabel(text, self)
        label.setObjectName("sideHeader")
        return label

    def _install_shortcuts(self) -> None:
        table = [
            ("F2", self.rename_selected),
            ("Delete", lambda: self.delete_selected()),
            ("Ctrl+C", self.copy_selected),
            ("Ctrl+X", self.cut_selected),
            ("Ctrl+V", self.paste),
            ("Ctrl+Shift+N", lambda: self.new_folder()),
            ("Ctrl+Shift+C", self.copy_selected_path),
            ("F5", self.refresh),
            ("Ctrl+F", lambda: self._focus_search()),
            ("Ctrl+L", lambda: self.path_bar.begin_edit()),
            ("Ctrl+T", lambda: self.add_tab()),
            ("Ctrl+W", lambda: self.close_current_tab()),
            ("Ctrl+P", lambda: self.print_selected_labels()),            ("Alt+Left", self.go_back),
            ("Alt+Right", self.go_forward),
            ("Alt+Up", self.go_up),
            ("Backspace", self.go_up),
        ]
        self._shortcuts = []
        for keys, slot in table:
            shortcut = QShortcut(QKeySequence(keys), self)
            shortcut.setContext(Qt.ShortcutContext.WindowShortcut)
            shortcut.activated.connect(slot)
            self._shortcuts.append(shortcut)

    # ------------------------------------------------------------------
    # 상태 복원/저장
    # ------------------------------------------------------------------
    def _initial_path(self, start_path: str | Path | None) -> Path:
        if start_path:
            candidate = Path(str(start_path)).expanduser()
            if candidate.exists():
                self.active_tab_id = self._tab_id_for(candidate)
                return candidate
        active_id = self.store.get_setting("active_tab_id")
        active = self.store.get(active_id) if active_id else None
        if active is None and self.store.tabs:
            active = self.store.tabs[0]
        if active is not None:
            self.active_tab_id = active.id
            for candidate in (active.last_path, active.path):
                if candidate and Path(candidate).is_dir():
                    return Path(candidate)
        return Path.home()

    def _restore_state(self) -> None:
        settings = self.store.settings
        width = int(settings.get("window_width") or 0)
        height = int(settings.get("window_height") or 0)
        if width > 600 and height > 400:
            self.resize(width, height)
        preview_visible = bool(settings.get("preview_visible", True))
        self.preview_button.setChecked(preview_visible)
        self.preview.setVisible(preview_visible)
        sidebar_visible = bool(settings.get("sidebar_visible", True))
        self.sidebar.setVisible(sidebar_visible)
        sizes = settings.get("splitter_sizes")
        if isinstance(sizes, list) and len(sizes) == 3:
            try:
                self.splitter.setSizes([int(value) for value in sizes])
            except (TypeError, ValueError):
                pass
        column = int(settings.get("sort_column", 0))
        order = int(settings.get("sort_order", Qt.SortOrder.AscendingOrder.value))
        self._default_sort = (column, order)
        self._saved_sort = (column, order)
        self.file_list.sortByColumn(column, Qt.SortOrder(order))
        # 마지막에 고른 보기 방식(자세히·목록·작은/보통/큰 아이콘)을 그대로 되살린다.
        self.view_mode = normalize_view_mode(settings.get(VIEW_MODE_SETTING, DEFAULT_VIEW_MODE))
        self._apply_view_mode_ui()

    def _persist_state(self) -> None:
        sizes = self.splitter.sizes()
        self.store.settings.update(
            {
                "window_width": self.width(),
                "window_height": self.height(),
                "preview_visible": self.preview_button.isChecked(),
                "sidebar_visible": self.sidebar.isVisible(),
                "splitter_sizes": sizes,
                "sort_column": self.file_list.header().sortIndicatorSection(),
                "sort_order": int(self.file_list.header().sortIndicatorOrder().value),
                "active_tab_id": self.active_tab_id,
                "view_mode": self.view_mode,
            }
        )
        self.store.save()

    def closeEvent(self, event) -> None:  # noqa: N802
        try:
            self._cancel_search()
            self._wait_for_search_workers()
            self._cancel_thumbnails()
            self._wait_for_thumbnail_workers()
            self._wait_for_print_worker()
            self.preview.shutdown()
            self._persist_state()
        finally:
            super().closeEvent(event)

    # ------------------------------------------------------------------
    # 보기 모드 (자세히 · 목록 · 작은/보통/큰 아이콘)
    # ------------------------------------------------------------------
    def active_view(self):
        """지금 보기에 쓰이는 항목 위젯(QTreeWidget 또는 QListWidget)."""
        if getattr(self, "view_mode", VIEW_DETAILS) == VIEW_DETAILS:
            return self.file_list
        return self.icon_view

    def _apply_view_mode_ui(self) -> None:
        """보기 모드에 맞게 스택 위젯·목록 배치·버튼 글자를 맞춘다."""
        if self.view_mode == VIEW_DETAILS:
            self.view_stack.setCurrentWidget(self.file_list)
        else:
            self.icon_view.set_mode(self.view_mode)
            self.view_stack.setCurrentWidget(self.icon_view)
        self._sync_view_controls()

    def _sync_view_controls(self) -> None:
        label = view_mode_label(self.view_mode)
        self.view_button.setText(f"보기: {label} ▾")
        self.view_button.setToolTip(f"지금 보기: {label} — 눌러서 보기 방식 바꾸기")
        for key, action in self._view_actions.items():
            action.setChecked(key == self.view_mode)

    def set_view_mode(self, mode: str, persist: bool = True) -> bool:
        """보기 방식을 바꾼다. 고른 항목·미리 보기·검색 결과는 그대로 이어진다."""
        key = str(mode or "").strip().lower()
        if key not in self._view_actions:
            return False
        if key == self.view_mode:
            self._sync_view_controls()
            return True
        selected_paths, current_path = self._selected_paths_snapshot()
        self.view_mode = key
        self._apply_view_mode_ui()
        if persist:
            self.store.set_view_mode(key)
        self._repopulate_active_view(selected_paths, current_path)
        return True

    def _selected_paths_snapshot(self) -> tuple[set[str], str | None]:
        view = self.active_view()
        selected = {
            str(item.entry.path)
            for item in view.selectedItems()
            if getattr(item, "entry", None) is not None
        }
        current = view.currentItem()
        entry = getattr(current, "entry", None) if current is not None else None
        return selected, (str(entry.path) if entry is not None else None)

    def _repopulate_active_view(
        self, selected_paths: set[str] | None = None, current_path: str | None = None
    ) -> None:
        """같은 항목 목록으로 지금 보기 위젯만 다시 채운다(보기 전환·정렬 변경 때)."""
        self._populate_active_view(selected_paths, current_path)
        self._all_items = self.items()
        self._refresh_thumbnails()
        self._update_status()
        self._on_selection_changed()

    def _populate_active_view(
        self, selected_paths: set[str] | None = None, current_path: str | None = None
    ) -> None:
        """현재 항목 목록(_current_entries)을 지금 보기 위젯에 채운다."""
        view = self.active_view()
        view.blockSignals(True)
        try:
            if view is self.file_list:
                self._populate_details_items(self._current_entries)
            else:
                self._populate_icon_items(self._current_entries)
            if selected_paths:
                self._restore_selection(view, selected_paths, current_path)
        finally:
            view.blockSignals(False)

    def _restore_selection(self, view, selected_paths: set[str], current_path: str | None) -> None:
        current_item = None
        for item in self._view_items(view):
            entry = getattr(item, "entry", None)
            if entry is None:
                continue
            if str(entry.path) in selected_paths:
                item.setSelected(True)
            if current_path is not None and str(entry.path) == current_path:
                current_item = item
        if current_item is not None:
            view.setCurrentItem(current_item)
            # setCurrentItem 이 다른 선택을 풀어 버리는 경우를 대비해 한 번 더 선택한다.
            for item in self._view_items(view):
                entry = getattr(item, "entry", None)
                if entry is not None and str(entry.path) in selected_paths:
                    item.setSelected(True)
            view.scrollToItem(current_item)

    @staticmethod
    def _view_items(view) -> list:
        if isinstance(view, FileTreeWidget):
            return [view.topLevelItem(index) for index in range(view.topLevelItemCount())]
        return [view.item(index) for index in range(view.count())]

    def _populate_details_items(self, entries: list[Entry]) -> list:
        self.file_list.setSortingEnabled(False)
        self.file_list.clear()
        items: list[FileItem] = []
        for entry in entries:
            item = FileItem(entry)
            self.file_list.addTopLevelItem(item)
            items.append(item)
        self.file_list.setSortingEnabled(True)
        column, order = self._saved_sort
        self.file_list.sortByColumn(column, Qt.SortOrder(order))
        return items

    def _populate_icon_items(self, entries: list[Entry]) -> list[IconFileItem]:
        view = self.icon_view
        view.setUpdatesEnabled(False)
        items: list[IconFileItem] = []
        try:
            view.clear()
            column, order = self._saved_sort
            ordered = widgets.sorted_entries(entries, column, order)
            thumb_mode = self.view_mode in THUMBNAIL_MODES
            thumb_size = THUMBNAIL_SIZES.get(self.view_mode, 0)
            # 목록 보기는 이름이 덜 잘리도록 칸 너비를 가장 긴 이름에 맞춘다(탐색기처럼).
            list_cell = None
            if self.view_mode == "list":
                metrics = view.fontMetrics()
                longest = max((metrics.horizontalAdvance(e.name) for e in ordered), default=0)
                cell_width = max(120, min(longest + widgets.LIST_ICON_SIZE + 26, 340))
                row_height = max(metrics.height() + 10, 24)
                list_cell = QSize(cell_width, row_height)
            for entry in ordered:
                item = IconFileItem(entry, self.view_mode)
                if list_cell is not None:
                    item.setSizeHint(list_cell)
                if thumb_mode:
                    # 이미 만들어 둔 썸네일만 곧바로 쓴다. 나머지는 배경(ThumbnailWorker)이 채운다.
                    hit, image = widgets.cached_thumbnail(entry, thumb_size)
                    if hit and image is not None and not image.isNull():
                        item.setIcon(QIcon(QPixmap.fromImage(image)))
                view.addItem(item)
                items.append(item)
        finally:
            view.setUpdatesEnabled(True)
        return items

    # --- 배경 썸네일 작업 --------------------------------------------
    def _refresh_thumbnails(self) -> None:
        """보통·큰 아이콘 보기에서만, 아직 썸네일이 없는 항목을 배경에서 만든다."""
        self._cancel_thumbnails()
        if self.view_mode not in THUMBNAIL_MODES:
            return
        size = THUMBNAIL_SIZES.get(self.view_mode, 0)
        if not size:
            return
        pending: list[Entry] = []
        for entry in self._current_entries:
            if entry.is_dir:
                continue
            hit, _image = widgets.cached_thumbnail(entry, size)
            if not hit:
                pending.append(entry)
        if not pending:
            return
        self._thumb_token += 1
        token = self._thumb_token
        worker = ThumbnailWorker(token, pending, size, parent=self)
        worker.ready.connect(self._apply_thumbnail)
        worker.done.connect(self._on_thumbnails_done)
        worker.finished.connect(lambda w=worker: self._on_thumb_worker_finished(w))
        self._active_thumb = worker
        self._thumb_in_progress = True
        worker.start()

    def _cancel_thumbnails(self) -> None:
        self._thumb_token += 1
        worker = self._active_thumb
        self._active_thumb = None
        self._thumb_in_progress = False
        if worker is not None:
            worker.cancel()
            if worker.isRunning():
                self._retired_thumbs.add(worker)

    def _apply_thumbnail(self, token: int, path: str, image: object) -> None:
        if token != self._thumb_token or self.view_mode not in THUMBNAIL_MODES:
            return
        if image is None or (hasattr(image, "isNull") and image.isNull()):
            return
        item = self.icon_view.item_for_path(path)
        if item is None:
            return
        pixmap = QPixmap.fromImage(image)
        if not pixmap.isNull():
            item.setIcon(QIcon(pixmap))

    def _on_thumbnails_done(self, token: int) -> None:
        if token == self._thumb_token:
            self._thumb_in_progress = False

    def _on_thumb_worker_finished(self, worker: ThumbnailWorker) -> None:
        self._retired_thumbs.discard(worker)
        _ORPHAN_THUMB_WORKERS.discard(worker)
        if self._active_thumb is worker:
            self._active_thumb = None
            self._thumb_in_progress = False
        worker.deleteLater()

    def _wait_for_thumbnail_workers(self) -> None:
        workers = list(self._retired_thumbs)
        if self._active_thumb is not None:
            workers.append(self._active_thumb)
            self._active_thumb = None
            self._thumb_in_progress = False
        for worker in workers:
            worker.cancel()
            try:
                finished = worker.wait(3000)
            except Exception:
                finished = True
            if not finished:
                self._retired_thumbs.discard(worker)
                worker.setParent(None)
                _ORPHAN_THUMB_WORKERS.add(worker)
                worker.finished.connect(
                    lambda w=worker: (_ORPHAN_THUMB_WORKERS.discard(w), w.deleteLater())
                )

    def _wait_for_print_worker(self) -> None:
        """창을 닫을 때 인쇄 중인 스레드가 있으면 잠시 기다린다(끝나면 보관)."""
        worker = self._print_worker
        if worker is None:
            return
        try:
            finished = worker.wait(5000)
        except Exception:
            finished = True
        self._print_worker = None
        if not finished:
            worker.setParent(None)
            _ORPHAN_PRINT_WORKERS.add(worker)
            worker.finished.connect(lambda w=worker: _ORPHAN_PRINT_WORKERS.discard(w))

    # ------------------------------------------------------------------
    # 탭
    # ------------------------------------------------------------------
    def refresh_tabs(self) -> None:
        highlight = self._highlighted_tab()
        self.tab_bar.set_tabs(self.store.tabs, highlight)
        self.refresh_sidebar()

    def _tab_id_for(self, path: Path) -> str | None:
        try:
            target = Path(path).resolve()
        except OSError:
            target = Path(path)
        best: tuple[int, str] | None = None
        for tab in self.store.tabs:
            try:
                root = Path(tab.path).resolve()
            except OSError:
                continue
            try:
                target.relative_to(root)
            except ValueError:
                continue
            length = len(root.parts)
            if best is None or length > best[0]:
                best = (length, tab.id)
        return best[1] if best else None

    def _highlighted_tab(self) -> str | None:
        found = self._tab_id_for(self.current_dir)
        if found:
            return found
        if self.active_tab_id and self.store.get(self.active_tab_id):
            return self.active_tab_id
        return None

    def refresh_sidebar(self) -> None:
        self.tab_list.clear()
        for tab in self.store.tabs:
            item = QListWidgetItem(QIcon(color_dot(tab.color, 10).scaled(10, 10)), f"  {tab.name}")
            item.setData(Qt.ItemDataRole.UserRole, tab.id)
            item.setToolTip(tab.path)
            item.setIcon(QIcon(folder_icon(tab.path)))
            self.tab_list.addItem(item)

        self.drive_list.clear()
        from PySide6.QtCore import QDir, QStorageInfo

        for drive in QDir.drives():
            path = drive.absolutePath()
            storage = QStorageInfo(path)
            name = storage.displayName().strip()
            if not name or name == path:
                label = path
            elif name.rstrip(":") in path.rstrip(":") or len(name) <= 2:
                label = f"{path}  {name}"
            else:
                label = f"{name}  ({path})"
            item = QListWidgetItem(folder_icon(path), f"  {label}")
            item.setData(Qt.ItemDataRole.UserRole, path)
            item.setToolTip(path)
            self.drive_list.addItem(item)
        home_item = QListWidgetItem(folder_icon(Path.home()), "  홈 폴더")
        home_item.setData(Qt.ItemDataRole.UserRole, str(Path.home()))
        self.drive_list.addItem(home_item)

    def activate_tab(self, tab_id: str) -> None:
        tab = self.store.get(tab_id)
        if tab is None:
            return
        self._commit_pending_to_origin()
        self.active_tab_id = tab_id
        target = tab.path
        if not Path(target).is_dir():
            message = f"폴더를 찾을 수 없습니다: {target}"
            self.statusBar().showMessage(message, 4000)
            target = str(Path.home())
        self._apply_tab_search(tab_id)
        self.refresh_tabs()
        self.navigate_to(target, record=True)

    def add_tab(self, name: str | None = None, path: str | None = None, color: str | None = None) -> Tab | None:
        if path is None:
            chosen = QFileDialog.getExistingDirectory(self, "탭으로 등록할 폴더 선택", str(self.current_dir))
            if not chosen:
                return None
            path = chosen
        target = Path(str(path)).expanduser()
        if not target.is_dir():
            self._warn(f"폴더가 아닙니다: {target}")
            return None
        if name is None:
            default_name = target.name or str(target)
            name, ok = QInputDialog.getText(self, "탭 이름", "탭에 표시할 이름:", text=default_name)
            if not ok or not name.strip():
                return None
        color = color or COLOR_PRESETS[len(self.store.tabs) % len(COLOR_PRESETS)][1]
        tab = self.store.add(name.strip(), str(target), color=color)
        self.active_tab_id = tab.id
        self.refresh_tabs()
        self.navigate_to(target, record=True)
        self.statusBar().showMessage(f"'{tab.name}' 탭을 등록했습니다.", 3000)
        return tab

    def rename_tab(self, tab_id: str, new_name: str | None = None) -> bool:
        tab = self.store.get(tab_id)
        if tab is None:
            return False
        if new_name is None:
            new_name, ok = QInputDialog.getText(self, "탭 이름 바꾸기", "새 이름:", text=tab.name)
            if not ok:
                return False
        if not str(new_name).strip():
            return False
        changed = self.store.rename(tab_id, str(new_name).strip())
        self.refresh_tabs()
        return changed

    def change_tab_path(self, tab_id: str, new_path: str | None = None) -> bool:
        tab = self.store.get(tab_id)
        if tab is None:
            return False
        if new_path is None:
            chosen = QFileDialog.getExistingDirectory(self, "탭 폴더 변경", tab.path or str(self.current_dir))
            if not chosen:
                return False
            new_path = chosen
        target = Path(str(new_path)).expanduser()
        if not target.is_dir():
            self._warn(f"폴더가 아닙니다: {target}")
            return False
        changed = self.store.set_path(tab_id, str(target))
        self.refresh_tabs()
        if tab_id == self.active_tab_id:
            self.navigate_to(target, record=True)
        return changed

    def change_tab_color(self, tab_id: str, color: str | None = None) -> bool:
        if color is None:
            names = [f"{name} ({value})" for name, value in COLOR_PRESETS]
            tab = self.store.get(tab_id)
            current = color_name(tab.color) if tab else ""
            choice, ok = QInputDialog.getItem(self, "탭 색상", "색상을 고르세요:", names, 0, False)
            if not ok:
                return False
            color = COLOR_PRESETS[names.index(choice)][1]
            _ = current
        changed = self.store.set_color(tab_id, color)
        self.refresh_tabs()
        return changed

    def move_tab(self, tab_id: str, delta: int) -> bool:
        moved = self.store.move(tab_id, delta)
        self.refresh_tabs()
        return moved

    def delete_tab(self, tab_id: str, confirm: bool | None = None) -> bool:
        tab = self.store.get(tab_id)
        if tab is None:
            return False
        if confirm is None:
            answer = QMessageBox.question(
                self,
                "탭 삭제",
                f"'{tab.name}' 탭을 삭제할까요?\n폴더와 파일은 그대로 남습니다.",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No,
                QMessageBox.StandardButton.No,
            )
            confirm = answer == QMessageBox.StandardButton.Yes
        if not confirm:
            return False
        removed = self.store.remove(tab_id)
        self._search_cache.pop(tab_id, None)
        self._histories.pop(tab_id, None)
        self._history_indices.pop(tab_id, None)
        self._sort_by_tab.pop(tab_id, None)
        if self._active_search is not None and self._active_search.state_key == tab_id:
            self._cancel_search()
        if tab_id == self.active_tab_id:
            self.active_tab_id = self.store.tabs[0].id if self.store.tabs else None
        self.refresh_tabs()
        return removed

    def close_current_tab(self, confirm: bool | None = None) -> bool:
        """Ctrl+W — 지금 보고 있는 탭을 닫는다(폴더와 파일은 그대로)."""
        tab_id = self._highlighted_tab()
        if not tab_id:
            self.statusBar().showMessage("닫을 탭이 없습니다.", 2500)
            return False
        return self.delete_tab(tab_id, confirm=confirm)

    def show_tab_menu(self, tab_id: str, global_pos: QPoint) -> None:
        tab = self.store.get(tab_id)
        if tab is None:
            return
        menu = QMenu(self)
        open_action = menu.addAction(f"🏠  '{tab.name}' 폴더로 이동")
        open_action.triggered.connect(lambda: self.activate_tab(tab_id))
        menu.addSeparator()
        rename_action = menu.addAction("✏️  이름 바꾸기")
        rename_action.triggered.connect(lambda: self.rename_tab(tab_id))
        path_action = menu.addAction("📁  폴더 경로 변경…")
        path_action.triggered.connect(lambda: self.change_tab_path(tab_id))

        color_menu = menu.addMenu("🎨  색상 변경")
        for name, value in COLOR_PRESETS:
            action = color_menu.addAction(QIcon(color_dot(value, 12)), name)
            action.triggered.connect(lambda _=False, c=value: self.change_tab_color(tab_id, c))

        menu.addSeparator()
        left_action = menu.addAction("◀  왼쪽으로 이동")
        left_action.triggered.connect(lambda: self.move_tab(tab_id, -1))
        right_action = menu.addAction("▶  오른쪽으로 이동")
        right_action.triggered.connect(lambda: self.move_tab(tab_id, 1))
        menu.addSeparator()
        new_window_action = menu.addAction("🖥️  새 창에서 열기")
        new_window_action.triggered.connect(lambda: self.open_new_window(tab.path))
        explorer_action = menu.addAction("📂  윈도우 탐색기에서 열기")
        explorer_action.triggered.connect(lambda: self.open_in_explorer(tab.path))
        menu.addSeparator()
        delete_action = menu.addAction("🗑️  탭 삭제")
        delete_action.triggered.connect(lambda: self.delete_tab(tab_id))
        menu.exec(global_pos)

    # ------------------------------------------------------------------
    # 이동
    # ------------------------------------------------------------------
    def navigate_to(self, path: str | Path, record: bool = True, remember: bool = True) -> bool:
        target = Path(str(path)).expanduser()
        if target.is_file():
            target = target.parent
        if not target.is_dir():
            self.statusBar().showMessage(f"폴더를 열 수 없습니다: {path}", 5000)
            return False
        self.current_dir = target
        self._commit_pending_to_origin()
        self.path_bar.set_path(target)
        self.setWindowTitle(f"{target}  —  폴더 탭 탐색기")
        tab_id = self._highlighted_tab()
        if remember and tab_id:
            self.active_tab_id = tab_id
        # 탭마다 따로 기억하는 검색어·정렬 순서·방문 기록을 쓴다.
        self._apply_tab_search(tab_id)
        self._apply_tab_sort(tab_id)
        if record:
            self._push_history(str(target))
        self.load_dir()
        if remember and tab_id:
            tab = self.store.get(tab_id)
            if tab is not None and tab.last_path != str(target):
                self.store.set_last_path(tab_id, str(target))
        self.refresh_tabs()
        return True

    # --- 탭별 검색어 · 정렬 -------------------------------------------
    def _state_key(self, tab_id: str | None = None) -> str:
        if tab_id is None:
            tab_id = self.active_tab_id
        return tab_id or ""

    def _search_query_for(self, tab_id: str | None) -> str:
        if tab_id:
            tab = self.store.get(tab_id)
            if tab is not None:
                return tab.search_query
        return self._untabbed_search

    def _apply_tab_search(self, tab_id: str | None) -> None:
        self._search_debounce.stop()
        self._pending_search_text = None
        self._pending_search_tab = None
        query = self._search_query_for(tab_id)
        self.search_text = query
        if self.search_box.text() != query:
            self.search_box.blockSignals(True)
            try:
                self.search_box.setText(query)
            finally:
                self.search_box.blockSignals(False)

    def _focus_search(self) -> None:
        self.search_box.setFocus()
        self.search_box.selectAll()

    def _apply_tab_sort(self, tab_id: str | None) -> None:
        pair = self._sort_by_tab.get(self._state_key(tab_id), self._default_sort)
        self._saved_sort = pair
        column, order = pair
        header = self.file_list.header()
        if header.sortIndicatorSection() != column or int(header.sortIndicatorOrder().value) != order:
            header.blockSignals(True)
            try:
                header.setSortIndicator(column, Qt.SortOrder(order))
            finally:
                header.blockSignals(False)

    # --- 탭별 방문 기록 ------------------------------------------------
    def _history_for_current(self) -> tuple[list[str], int]:
        key = self._state_key()
        return self._histories.setdefault(key, []), self._history_indices.get(key, -1)

    def _push_history(self, path: str) -> None:
        history, index = self._history_for_current()
        if 0 <= index < len(history) and history[index] == path:
            self._update_nav_buttons()
            return
        del history[index + 1:]
        history.append(path)
        self._history_indices[self._state_key()] = len(history) - 1
        self._update_nav_buttons()

    def _update_nav_buttons(self) -> None:
        history, index = self._history_for_current()
        self.back_button.setEnabled(index > 0)
        self.forward_button.setEnabled(0 <= index and index + 1 < len(history))
        self.up_button.setEnabled(self.current_dir.parent != self.current_dir)

    def go_back(self) -> None:
        history, index = self._history_for_current()
        if index > 0:
            self._history_indices[self._state_key()] = index - 1
            self.navigate_to(history[index - 1], record=False)

    def go_forward(self) -> None:
        history, index = self._history_for_current()
        if 0 <= index and index + 1 < len(history):
            self._history_indices[self._state_key()] = index + 1
            self.navigate_to(history[index + 1], record=False)

    def go_up(self) -> None:
        parent = self.current_dir.parent
        if parent != self.current_dir:
            self.navigate_to(parent)

    def go_tab_root(self) -> None:
        tab_id = self._highlighted_tab()
        tab = self.store.get(tab_id) if tab_id else None
        if tab is not None:
            self.navigate_to(tab.path)
        else:
            self.navigate_to(Path.home())

    def refresh(self) -> None:
        self._commit_pending_to_origin()
        self._search_cache.clear()
        self.load_dir()
        self.refresh_sidebar()

    def _on_path_typed(self, text: str) -> None:
        self.navigate_to(text)
        self.path_bar.finish_edit()

    def _on_sidebar_tab_clicked(self, item: QListWidgetItem) -> None:
        tab_id = item.data(Qt.ItemDataRole.UserRole)
        if tab_id:
            self.activate_tab(str(tab_id))

    def _on_drive_clicked(self, item: QListWidgetItem) -> None:
        path = item.data(Qt.ItemDataRole.UserRole)
        if path:
            self.navigate_to(str(path))

    # ------------------------------------------------------------------
    # 목록
    # ------------------------------------------------------------------
    def load_dir(self) -> None:
        self._cancel_search()
        self._search_error = ""
        query = self.search_text.strip()
        entries = fileops.list_entries(self.current_dir)
        total = len(entries)
        if query:
            self._set_location_column_visible(True)
            key = self._state_key()
            cached = self._search_cache.get(key)
            if (
                cached is not None
                and cached[0] == str(self.current_dir)
                and cached[1].strip().lower() == query.lower()
            ):
                self._populate_list(cached[2], total=total, visible_count=len(cached[2]))
            else:
                self._populate_list([], total=total, visible_count=0)
                self._start_recursive_search(self.current_dir, self.search_text)
                self._update_status()
            return
        self._set_location_column_visible(False)
        self._populate_list(entries, total=total, visible_count=total)

    def _set_location_column_visible(self, visible: bool) -> None:
        self.file_list.setColumnHidden(self.LOCATION_COLUMN, not visible)
        self._ensure_name_column_width()

    def _ensure_name_column_width(self) -> None:
        """검색으로 '위치' 열을 켜도 '이름' 열이 찌그러지지 않게 최소 폭을 지킨다."""
        if self._clamping_name_column or not hasattr(self, "file_list"):
            return
        if self.file_list.columnWidth(self.NAME_COLUMN) < self.NAME_COLUMN_MIN_WIDTH:
            self._clamping_name_column = True
            try:
                self.file_list.setColumnWidth(self.NAME_COLUMN, self.NAME_COLUMN_MIN_WIDTH)
            finally:
                self._clamping_name_column = False

    def _on_section_resized(self, logical_index: int, old_size: int, new_size: int) -> None:
        if logical_index == self.NAME_COLUMN and new_size < self.NAME_COLUMN_MIN_WIDTH:
            self._ensure_name_column_width()

    def resizeEvent(self, event) -> None:  # noqa: N802
        super().resizeEvent(event)
        self._ensure_name_column_width()

    def _populate_list(self, entries: list[Entry], total: int, visible_count: int) -> None:
        self._current_entries = list(entries)
        self._total_count = total
        self._visible_count = visible_count
        self._populate_active_view()
        self._all_items = self.items()
        self._update_status()
        self.preview.clear()
        self._update_nav_buttons()
        self._refresh_thumbnails()
        if not self.current_dir.is_dir():
            self.statusBar().showMessage("폴더를 찾을 수 없습니다.", 4000)

    # --- 하위 폴더까지 찾는 배경 검색 ----------------------------------
    def _cancel_search(self) -> None:
        self._search_token += 1
        worker = self._active_search
        self._active_search = None
        self._search_in_progress = False
        if worker is not None:
            worker.cancel()
            self._retired_searches.add(worker)

    def _start_recursive_search(self, folder: Path, query: str) -> None:
        self._search_token += 1
        token = self._search_token
        worker = SearchWorker(token, self._state_key(), folder, query, parent=self)
        worker.completed.connect(self._on_search_completed)
        worker.failed.connect(self._on_search_failed)
        worker.finished.connect(lambda w=worker: self._on_search_thread_finished(w))
        self._active_search = worker
        self._search_in_progress = True
        worker.start()

    def _matches_current_search(self, key: str, folder: str, query: str) -> bool:
        return (
            key == self._state_key()
            and str(self.current_dir) == folder
            and self.search_text.strip().lower() == query.strip().lower()
        )

    def _on_search_completed(
        self, token: int, key: str, folder: str, query: str, entries: object
    ) -> None:
        if token != self._search_token:
            return
        self._active_search = None
        self._search_in_progress = False
        found = list(entries) if isinstance(entries, list) else []
        self._search_cache[key] = (folder, query, found)
        if self._matches_current_search(key, folder, query):
            total = getattr(self, "_total_count", len(found))
            self._populate_list(found, total=total, visible_count=len(found))
            self.searchFinished.emit(query)

    def _on_search_failed(
        self, token: int, key: str, folder: str, query: str, message: str
    ) -> None:
        if token != self._search_token:
            return
        self._active_search = None
        self._search_in_progress = False
        self._search_error = message
        if self._matches_current_search(key, folder, query):
            self._populate_list([], total=getattr(self, "_total_count", 0), visible_count=0)
            self.searchFinished.emit(query)

    def _on_search_thread_finished(self, worker: SearchWorker) -> None:
        self._retired_searches.discard(worker)
        _ORPHAN_SEARCH_WORKERS.discard(worker)
        if self._active_search is worker:
            self._active_search = None
            self._search_in_progress = False
            self._update_status()
        worker.deleteLater()

    def _wait_for_search_workers(self) -> None:
        for worker in list(self._retired_searches):
            worker.cancel()
            try:
                finished = worker.wait(3000)
            except Exception:
                finished = True
            if not finished:
                self._retired_searches.discard(worker)
                worker.setParent(None)
                _ORPHAN_SEARCH_WORKERS.add(worker)
                worker.finished.connect(
                    lambda w=worker: (_ORPHAN_SEARCH_WORKERS.discard(w), w.deleteLater())
                )

    def _on_search_text_changed(self, text: str) -> None:
        """타이핑 중에는 잠시 기다렸다가(디바운스) 한 번만 검색한다."""
        if not text.strip():
            self._search_debounce.stop()
            self._pending_search_text = None
            self._pending_search_tab = None
            self.set_search("")
            return
        self._pending_search_text = text
        self._pending_search_tab = self._highlighted_tab()
        self._search_debounce.start()

    def _take_pending_search(self) -> tuple[str | None, str | None]:
        if self._pending_search_text is None:
            return None, None
        self._search_debounce.stop()
        text = self._pending_search_text
        tab_id = self._pending_search_tab
        self._pending_search_text = None
        self._pending_search_tab = None
        return text, tab_id

    def _commit_pending_to_origin(self) -> None:
        """아직 기다리던 검색어를 입력하던 탭에 먼저 기억시킨다(탭 바꿈·이동 전)."""
        text, tab_id = self._take_pending_search()
        if text is not None:
            self._remember_search(text, tab_id)

    def _run_pending_search(self) -> None:
        text, tab_id = self._take_pending_search()
        if text is not None:
            self.set_search(text, tab_id)

    def _flush_search_now(self) -> None:
        """Enter 를 누르면 기다리지 않고 바로 검색한다."""
        self._run_pending_search()

    def _remember_search(self, text: str, tab_id: object = _AUTO_TAB) -> None:
        self.search_text = text or ""
        if tab_id is _AUTO_TAB:
            tab_id = self._highlighted_tab()
        if tab_id:
            self.store.set_search_query(str(tab_id), self.search_text)
        else:
            self._untabbed_search = self.search_text

    def set_search(self, text: str, tab_id: object = _AUTO_TAB) -> None:
        self._search_debounce.stop()
        self._pending_search_text = None
        self._pending_search_tab = None
        self._remember_search(text, tab_id)
        self.load_dir()

    def items(self) -> list:
        """지금 보기 위젯의 항목들(QTreeWidgetItem 또는 IconFileItem)."""
        return self._view_items(self.active_view())

    def visible_names(self) -> list[str]:
        return [
            item.entry.name
            for item in self._view_items(self.active_view())
            if getattr(item, "entry", None) is not None
        ]

    def select_name(self, name: str) -> bool:
        view = self.active_view()
        for item in self._view_items(view):
            entry = getattr(item, "entry", None)
            if entry is not None and entry.name == name:
                view.setCurrentItem(item)
                item.setSelected(True)
                if hasattr(view, "scrollToItem"):
                    view.scrollToItem(item)
                return True
        return False

    def _on_sort_changed(self, column: int, order: Qt.SortOrder) -> None:
        pair = (column, int(order.value))
        self._saved_sort = pair
        self._sort_by_tab[self._state_key()] = pair
        self.store.set_setting("sort_column", column)
        self.store.set_setting("sort_order", int(order.value))
        # 아이콘·목록 보기에서는 QTreeWidget 머리글을 누를 수 없으므로
        # 정렬이 바뀌면(예: 다른 탭에서 바뀐 정렬을 되살릴 때) 직접 다시 늘어놓는다.
        if (
            getattr(self, "view_mode", VIEW_DETAILS) != VIEW_DETAILS
            and not self._sorting_refresh
            and hasattr(self, "icon_view")
        ):
            self._sorting_refresh = True
            try:
                selected_paths, current_path = self._selected_paths_snapshot()
                self._repopulate_active_view(selected_paths, current_path)
            finally:
                self._sorting_refresh = False

    def _on_item_double_clicked(self, item, column: int = 0) -> None:
        entry = getattr(item, "entry", None)
        if entry is None:
            return
        if entry.is_dir:
            self.navigate_to(entry.path)
        else:
            self.open_path(entry.path)

    def _on_selection_changed(self) -> None:
        self._update_status()
        selected = self.selected_entries()
        if self.preview.isVisible():
            self.preview.show_entry(selected[0] if selected else None)

    def _update_status(self) -> None:
        total = getattr(self, "_total_count", 0)
        selected = len(self.active_view().selectedItems())
        parts = [f"{total}개 항목"]
        if self.search_text.strip():
            query = self.search_text.strip()
            if self._search_in_progress:
                parts.append(f"검색 '{query}' 찾는 중…")
            else:
                visible = getattr(self, "_visible_count", total)
                parts.append(f"검색 '{query}' 결과 {visible}개")
                if self._search_error:
                    parts.append(f"검색 오류: {self._search_error}")
        if selected:
            parts.append(f"{selected}개 항목 선택됨")
            chosen = self.selected_entries()
            if len(chosen) == 1:
                only = chosen[0]
                detail = "폴더" if only.is_dir else fileops.format_size(only.size)
                parts.append(f"{only.name} ({detail})")
        self.count_label.setText("    ".join(parts))

    def selected_entries(self) -> list[Entry]:
        entries: list[Entry] = []
        for item in self.active_view().selectedItems():
            entry = getattr(item, "entry", None)
            if entry is not None:
                entries.append(entry)
        return entries

    def toggle_preview(self, checked: bool) -> None:
        self.preview.setVisible(bool(checked))
        self.store.set_setting("preview_visible", bool(checked))
        if checked:
            selected = self.selected_entries()
            self.preview.show_entry(selected[0] if selected else None)
        else:
            self.preview.clear()

    def toggle_sidebar(self, checked: bool) -> None:
        self.sidebar.setVisible(bool(checked))
        self.store.set_setting("sidebar_visible", bool(checked))

    # ------------------------------------------------------------------
    # 파일 작업
    # ------------------------------------------------------------------
    def open_path(self, path: str | Path) -> None:
        target = Path(path)
        if target.is_dir():
            self.navigate_to(target)
            return
        try:
            if sys.platform.startswith("win"):
                os.startfile(str(target))  # type: ignore[attr-defined]
            elif sys.platform == "darwin":
                subprocess.Popen(["open", str(target)])
            else:
                subprocess.Popen(["xdg-open", str(target)])
        except OSError as exc:
            self._warn(f"파일을 열 수 없습니다.\n{exc}")

    def open_in_explorer(self, path: str | Path) -> None:
        target = Path(path)
        try:
            if sys.platform.startswith("win"):
                if target.is_file():
                    subprocess.Popen(f'explorer /select,"{target}"')
                else:
                    subprocess.Popen(["explorer", str(target)])
            elif sys.platform == "darwin":
                subprocess.Popen(["open", str(target)])
            else:
                subprocess.Popen(["xdg-open", str(target if target.is_dir() else target.parent)])
        except OSError as exc:
            self._warn(f"탐색기로 열 수 없습니다.\n{exc}")

    def open_new_window(self, path: str | Path | None = None) -> "MainWindow":
        window = MainWindow(store=self.store, start_path=path or self.current_dir)
        window.show()
        self._windows.append(window)
        return window

    def new_folder(self, name: str | None = None, select: bool = True) -> Path | None:
        if name is None:
            default = fileops.new_folder_name(self.current_dir)
            text, ok = QInputDialog.getText(self, "새 폴더", "폴더 이름:", text=default)
            if not ok:
                return None
            name = text
        try:
            created = fileops.create_folder(self.current_dir, name)
        except OSError as exc:
            self._warn(f"폴더를 만들 수 없습니다.\n{exc}")
            return None
        self.load_dir()
        if select:
            self.select_name(created.name)
        self.statusBar().showMessage(f"'{created.name}' 폴더를 만들었습니다.", 3000)
        return created

    def rename_selected(self, new_name: str | None = None) -> Path | None:
        selected = self.selected_entries()
        if not selected:
            return None
        entry = selected[0]
        if new_name is None:
            text, ok = QInputDialog.getText(self, "이름 바꾸기", "새 이름:", text=entry.name)
            if not ok or not text.strip():
                return None
            new_name = text
        try:
            renamed = fileops.rename_path(entry.path, new_name)
        except (OSError, FileExistsError) as exc:
            self._warn(f"이름을 바꿀 수 없습니다.\n{exc}")
            return None
        self.load_dir()
        self.select_name(renamed.name)
        return renamed

    def copy_selected(self) -> int:
        selected = self.selected_entries()
        if not selected:
            return 0
        self.clipboard_mode = "copy"
        self.clipboard_paths = [entry.path for entry in selected]
        QApplication.clipboard().setText("\n".join(str(path) for path in self.clipboard_paths))
        self.statusBar().showMessage(f"{len(self.clipboard_paths)}개 항목을 복사했습니다.", 3000)
        return len(self.clipboard_paths)

    def cut_selected(self) -> int:
        selected = self.selected_entries()
        if not selected:
            return 0
        self.clipboard_mode = "cut"
        self.clipboard_paths = [entry.path for entry in selected]
        QApplication.clipboard().setText("\n".join(str(path) for path in self.clipboard_paths))
        self.statusBar().showMessage(f"{len(self.clipboard_paths)}개 항목을 잘라냈습니다.", 3000)
        return len(self.clipboard_paths)

    def paste(self) -> list[Path]:
        if not self.clipboard_paths:
            text = QApplication.clipboard().text().strip()
            candidates = [Path(line.strip().strip('"')) for line in text.splitlines() if line.strip()]
            existing = [path for path in candidates if path.exists()]
            if not existing:
                return []
            self.clipboard_paths = existing
            self.clipboard_mode = self.clipboard_mode or "copy"
        made: list[Path] = []
        errors: list[str] = []
        for source in list(self.clipboard_paths):
            try:
                if not source.exists():
                    continue
                if self.clipboard_mode == "cut":
                    made.append(fileops.move_path(source, self.current_dir))
                else:
                    made.append(fileops.copy_path(source, self.current_dir))
            except OSError as exc:
                errors.append(f"{source.name}: {exc}")
        if self.clipboard_mode == "cut":
            self.clipboard_paths = []
            self.clipboard_mode = None
        self.load_dir()
        if made:
            self.statusBar().showMessage(f"{len(made)}개 항목을 붙여넣었습니다.", 3000)
        if errors:
            self._warn("일부 항목을 붙여넣지 못했습니다.\n" + "\n".join(errors[:5]))
        return made

    def delete_selected(self, confirm: bool | None = None, to_trash: bool = True) -> int:
        selected = self.selected_entries()
        if not selected:
            return 0
        if confirm is None:
            names = ", ".join(entry.name for entry in selected[:3])
            if len(selected) > 3:
                names += f" 외 {len(selected) - 3}개"
            answer = QMessageBox.question(
                self,
                "삭제",
                f"{names}을(를) 휴지통으로 보낼까요?",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No,
                QMessageBox.StandardButton.No,
            )
            confirm = answer == QMessageBox.StandardButton.Yes
        if not confirm:
            return 0
        removed = 0
        failed: list[str] = []
        for entry in selected:
            ok, reason = fileops.delete_path(entry.path, to_trash=to_trash)
            if ok:
                removed += 1
            else:
                failed.append(f"{entry.name}: {reason}")
        self.load_dir()
        self.statusBar().showMessage(f"{removed}개 항목을 삭제했습니다.", 3000)
        if failed:
            self._warn("일부 항목을 삭제하지 못했습니다.\n" + "\n".join(failed[:5]))
        return removed

    def copy_selected_path(self) -> str:
        selected = self.selected_entries()
        if not selected:
            QApplication.clipboard().setText(str(self.current_dir))
            return str(self.current_dir)
        text = "\n".join(str(entry.path) for entry in selected)
        QApplication.clipboard().setText(text)
        self.statusBar().showMessage("경로를 복사했습니다.", 2500)
        return text

    # ------------------------------------------------------------------
    # 라벨 인쇄 (큰/작은 라벨프린터 · 수량 · 파일별 기억)
    # ------------------------------------------------------------------
    def printable_paths(self) -> list[Path]:
        """지금 고른 항목 중 인쇄할 수 있는 파일들(폴더는 뺀다)."""
        return [Path(str(entry.path)) for entry in self.selected_entries() if not entry.is_dir]

    def _default_print_kind(self, paths: list[Path]) -> str:
        """고른 파일들에 기억된 프린터가 많으면 그것으로, 아니면 이름 규칙으로."""
        prefs = self.store.file_printer_prefs()
        kinds = [win_print.choose_printer_kind(path, prefs) for path in paths]
        if not kinds:
            return win_print.LARGE
        small = kinds.count(win_print.SMALL)
        if small > len(kinds) / 2:
            return win_print.SMALL
        if small * 2 == len(kinds):
            return kinds[0]
        return win_print.LARGE

    def print_selected_labels(self) -> bool:
        """Ctrl+P·툴바·우클릭 — 라벨 인쇄 창을 열고 고른 파일을 인쇄한다."""
        paths = self.printable_paths()
        if not paths:
            self._warn("라벨로 인쇄할 파일을 먼저 고르세요.\n폴더는 인쇄할 수 없습니다.")
            return False
        if self._print_worker is not None:
            self.statusBar().showMessage("이미 인쇄 중입니다. 끝난 뒤에 다시 눌러 주세요.", 4000)
            return False
        dialog = widgets.LabelPrintDialog(
            paths,
            large_printer=self.store.get_label_printer(win_print.LARGE),
            small_printer=self.store.get_label_printer(win_print.SMALL),
            printers=win_print.list_printers(),
            default_kind=self._default_print_kind(paths),
            ultralite=bool(win_print.detect_bartender_edition()),
            window_mode=self.store.get_label_window_mode(),
            auto_click=self.store.get_label_window_auto_click(),
            parent=self,
        )
        self.last_print_dialog = dialog
        if dialog.exec() != QDialog.DialogCode.Accepted:
            return False
        self.store.set_label_printer(win_print.LARGE, dialog.large_printer)
        self.store.set_label_printer(win_print.SMALL, dialog.small_printer)
        kind = dialog.selected_kind()
        printer = dialog.chosen_printer()
        copies = dialog.copy_count
        window_mode = dialog.window_mode()
        auto_click = dialog.auto_click()
        self.store.set_label_window_mode(window_mode)
        self.store.set_label_window_auto_click(auto_click)
        self.last_print_request = {
            "paths": [str(path) for path in paths],
            "kind": kind,
            "printer": printer,
            "copies": copies,
            "window_mode": window_mode,
            "auto_click": auto_click,
        }
        return self.start_label_print(
            paths, printer, copies, kind, window_mode=window_mode, auto_click=auto_click
        )

    def start_label_print(
        self,
        paths: list[str | Path],
        printer: str,
        copies: int = 1,
        kind: str = win_print.LARGE,
        show_dialog: bool = False,
        window_mode: bool = False,
        auto_click: bool = True,
    ) -> bool:
        """인쇄를 배경 스레드로 넘긴다(끝나면 상태줄·실패 안내)."""
        if self._print_worker is not None:
            return False
        files = [Path(str(path)) for path in paths]
        if not files:
            return False
        worker = LabelPrintWorker(
            files,
            printer,
            copies,
            show_dialog=show_dialog,
            window_mode=window_mode,
            auto_click=auto_click,
            parent=self,
        )
        self._print_meta = {
            "kind": kind,
            "printer": printer,
            "copies": copies,
            "window_mode": window_mode,
            "auto_click": auto_click,
        }
        worker.done.connect(self._on_label_print_done)
        worker.finished.connect(self._on_print_worker_finished)
        self._print_worker = worker
        self._print_workers.append(worker)
        # 끝난 스레드는 참조만 놓아 준다(스레드가 완전히 끝나기 전에 객체가 지워지지 않게 최근 것만 남긴다).
        if len(self._print_workers) > 20:
            self._print_workers = self._print_workers[-20:]
        self.statusBar().showMessage(
            f"{len(files)}개 라벨을 '{printer}'로 {max(1, int(copies or 1))}장씩 인쇄 중…", 0
        )
        worker.start()
        return True

    def _on_label_print_done(self, results: list) -> None:
        """인쇄 스레드가 끝나면(메인 스레드에서) 결과를 받는다."""
        meta = getattr(self, "_print_meta", {}) or {}
        self._on_label_print_finished(
            results,
            meta.get("kind", win_print.LARGE),
            meta.get("printer", ""),
            meta.get("copies", 1),
        )

    def _on_print_worker_finished(self) -> None:
        """인쇄 스레드가 끝나면 다시 Ctrl+P 를 받을 수 있게 표시를 지운다."""
        worker = self._print_worker
        if worker is not None and not worker.isRunning():
            self._print_worker = None

    def _on_label_print_finished(
        self, results: list, kind: str = win_print.LARGE, printer: str = "", copies: int = 1
    ) -> None:
        """인쇄 결과 — 성공한 파일만 프린터를 기억하고, 실패는 안내 창으로."""
        self._print_worker = None
        self.last_print_results = list(results or [])
        printed = [result for result in self.last_print_results if result.ok]
        for result in printed:
            self.store.set_file_printer(result.path, kind)
        if printed:
            where = printer or printed[0].printer
            if all(result.extra.get("needs_confirm") for result in printed):
                self.statusBar().showMessage(
                    f"라벨 {len(printed)}개의 인쇄 창을 '{where}'로 열었습니다. 인쇄 버튼을 눌러 주세요.",
                    8000,
                )
            else:
                self.statusBar().showMessage(
                    f"라벨 {len(printed)}개를 '{where}'로 {max(1, int(copies or 1))}장씩 인쇄했습니다.",
                    6000,
                )
        else:
            self.statusBar().showMessage("라벨을 인쇄하지 못했습니다.", 6000)
        failed = [result for result in self.last_print_results if not result.ok]
        if failed:
            self._show_print_failure(failed, printer, copies)

    def _show_print_failure(self, failures: list, printer: str = "", copies: int = 1) -> None:
        """인쇄 실패 안내 — 인쇄 창 열기(/PD) · BarTender로 열기 버튼을 함께 보여 준다."""
        self.last_print_failures = list(failures)
        lines = [f"• {result.name}: {result.message}" for result in failures[:8]]
        if len(failures) > 8:
            lines.append(f"• … 외 {len(failures) - 8}개")
        hint = win_print.failure_hint(failures)
        informative = "\n".join(lines)
        if hint:
            informative += "\n\n" + hint
        box = QMessageBox(self)
        box.setIcon(QMessageBox.Icon.Warning)
        box.setWindowTitle("라벨 인쇄")
        box.setText(f"{len(failures)}개 파일을 인쇄하지 못했습니다.")
        box.setInformativeText(informative)
        retry_button = None
        # BarTender 를 아예 못 찾았으면 인쇄 창(/PD)도 열 수 없으니 버튼을 내지 않는다.
        can_retry = any(
            win_print.is_label_file(result.path) and result.reason != "no_bartender"
            for result in failures
        )
        retry_window = self._retry_should_use_window_mode(failures)
        if can_retry:
            retry_button = box.addButton(
                "창 열어서 다시 인쇄" if retry_window else "인쇄 창 열기", QMessageBox.ButtonRole.ActionRole
            )
            retry_button.setToolTip(
                "BarTender 창을 열고 프린터·수량을 채워 인쇄합니다"
                if retry_window
                else "프린터·수량이 채워진 BarTender 인쇄 창을 열어 인쇄 버튼만 누르면 됩니다"
            )
            retry_button.clicked.connect(lambda: self.retry_print_with_dialog())
        open_button = box.addButton("BarTender로 열기", QMessageBox.ButtonRole.ActionRole)
        open_button.setToolTip("BarTender 프로그램에서 이 라벨을 열어 직접 인쇄합니다")
        open_button.clicked.connect(lambda: self.open_failed_in_bartender())
        box.addButton("닫기", QMessageBox.ButtonRole.RejectRole)
        box.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose, True)
        box.open()
        self._last_message_box = box
        self._last_print_failure_box = box
        self._print_failure_buttons = {"retry": retry_button, "open": open_button}

    #: 창 열어서 인쇄 모드로 다시 해 볼 만한 실패 사유.
    WINDOW_RETRY_REASONS = frozenset(
        {
            "command_ignored",
            "window_not_found",
            "print_dialog_not_found",
            "printer_not_found",
            "copies_failed",
            "print_not_started",
            "ui_error",
            "open_failed",
        }
    )

    def _retry_should_use_window_mode(self, failures: list) -> bool:
        """다시 시도할 때 UltraLite 창 모드로 갈지 고른다."""
        reasons = {getattr(result, "reason", "") for result in failures or []}
        if reasons & self.WINDOW_RETRY_REASONS:
            return True
        request = self.last_print_request or {}
        return bool(request.get("window_mode"))

    def retry_print_with_dialog(self) -> bool:
        """실패한 라벨을 다시 인쇄한다.

        명령이 무시됐거나 무료판(UltraLite)이면 **창 열어서 인쇄** 모드로,
        그 밖에는 프린터·수량이 채워진 인쇄 창(/PD)으로 다시 연다.
        """
        failures = list(self.last_print_failures)
        files = [result.path for result in failures if win_print.is_label_file(result.path)]
        if not files:
            return False
        request = self.last_print_request or {}
        printer = request.get("printer") or (failures[0].printer if failures else "")
        copies = request.get("copies") or (failures[0].copies if failures else 1)
        kind = request.get("kind") or win_print.LARGE
        if self._retry_should_use_window_mode(failures):
            auto_click = request.get("auto_click", True) is not False
            return self.start_label_print(
                [Path(path) for path in files], printer, copies, kind, window_mode=True, auto_click=auto_click
            )
        return self.start_label_print([Path(path) for path in files], printer, copies, kind, show_dialog=True)

    def open_failed_in_bartender(self) -> bool:
        """실패한 라벨을 BarTender(또는 기본 프로그램)로 열어 직접 인쇄하게 한다."""
        failures = list(self.last_print_failures)
        if not failures:
            return False
        targets = [result.path for result in failures if win_print.is_label_file(result.path)]
        if not targets:
            targets = [result.path for result in failures]
        target = targets[0]
        if win_print.is_label_file(target):
            opened = win_print.open_in_bartender(target)
        else:
            opened = win_print.open_in_default_app(target)
        if not opened:
            self._warn(f"파일을 열지 못했습니다.\n{Path(target).name}")
            return False
        return True

    def _build_file_menu(self) -> QMenu:
        """파일 목록 우클릭 메뉴를 만든다(모든 보기 모드에서 같은 메뉴)."""
        menu = QMenu(self)
        menu.setObjectName("fileContextMenu")
        selected = self.selected_entries()
        if selected:
            entry = selected[0]
            open_action = menu.addAction("열기")
            open_action.triggered.connect(lambda: self.open_path(entry.path))
            new_window = menu.addAction("새 창에서 열기")
            new_window.triggered.connect(lambda: self.open_new_window(entry.path if entry.is_dir else entry.path.parent))
            explorer = menu.addAction("윈도우 탐색기에서 열기")
            explorer.triggered.connect(lambda: self.open_in_explorer(entry.path))
            print_action = menu.addAction("🖨  라벨 인쇄 (Ctrl+P)")
            print_action.triggered.connect(lambda: self.print_selected_labels())
            copy_path = menu.addAction("경로 복사")
            copy_path.triggered.connect(self.copy_selected_path)
            menu.addSeparator()
            rename = menu.addAction("이름 바꾸기 (F2)")
            rename.triggered.connect(lambda: self.rename_selected())
        menu.addSeparator()
        copy_action = menu.addAction("복사 (Ctrl+C)")
        copy_action.triggered.connect(self.copy_selected)
        cut_action = menu.addAction("잘라내기 (Ctrl+X)")
        cut_action.triggered.connect(self.cut_selected)
        paste_action = menu.addAction("붙여넣기 (Ctrl+V)")
        paste_action.triggered.connect(self.paste)
        if selected:
            menu.addSeparator()
            delete_action = menu.addAction("삭제 (Del)")
            delete_action.triggered.connect(lambda: self.delete_selected())
        menu.addSeparator()
        view_menu = menu.addMenu("보기")
        view_menu.setObjectName("viewModeSubMenu")
        for key, label in VIEW_MODES:
            action = QAction(label, view_menu)
            action.setCheckable(True)
            action.setChecked(key == self.view_mode)
            action.setData(key)
            action.triggered.connect(lambda _checked=False, mode=key: self.set_view_mode(mode))
            view_menu.addAction(action)
        menu.addSeparator()
        new_folder = menu.addAction("새 폴더 (Ctrl+Shift+N)")
        new_folder.triggered.connect(lambda: self.new_folder())
        reload_action = menu.addAction("새로고침 (F5)")
        reload_action.triggered.connect(self.refresh)
        return menu

    def _popup_menu(self, menu: QMenu, global_pos: QPoint) -> None:
        """메뉴를 띄운다(테스트에서는 이 메서드를 바꿔 끼워 modal 을 피한다)."""
        menu.exec(global_pos)

    def show_file_menu(self, pos: QPoint) -> None:
        menu = self._build_file_menu()
        view = self.active_view()
        self._popup_menu(menu, view.viewport().mapToGlobal(pos))

    # ------------------------------------------------------------------
    def _warn(self, message: str) -> None:
        """경고를 띄운다. 모달 exec 대신 open() 을 써서 자동화/테스트가 막히지 않게 한다."""
        self.statusBar().showMessage(message.replace("\n", " "), 6000)
        box = QMessageBox(QMessageBox.Icon.Warning, "폴더 탭 탐색기", message, QMessageBox.StandardButton.Ok, self)
        box.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose, True)
        box.open()
        self._last_message_box = box

    def tab_names(self) -> list[str]:
        return [tab.name for tab in self.store.tabs]
