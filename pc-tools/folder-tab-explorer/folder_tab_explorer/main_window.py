"""폴더 탭 탐색기의 메인 창."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from PySide6.QtCore import QPoint, QSize, Qt, QThread, QTimer, Signal
from PySide6.QtGui import QIcon, QKeySequence, QShortcut
from PySide6.QtWidgets import (
    QAbstractItemView,
    QApplication,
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
    QToolButton,
    QTreeWidget,
    QVBoxLayout,
    QWidget,
)

from . import fileops
from .fileops import Entry
from .icons import make_icon
from .store import COLOR_PRESETS, TabStore, Tab, color_name
from .widgets import FileItem, PathBar, PreviewPane, TabBar, color_dot, folder_icon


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

        self.file_list = QTreeWidget(self.splitter)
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
        self.splitter.addWidget(self.file_list)

        self.preview = PreviewPane(self.splitter)
        self.splitter.addWidget(self.preview)
        self.splitter.setStretchFactor(0, 0)
        self.splitter.setStretchFactor(1, 1)
        self.splitter.setStretchFactor(2, 0)
        self.splitter.setSizes([200, 720, 300])
        layout.addWidget(self.splitter, 1)

        self.setCentralWidget(central)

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
            ("Alt+Left", self.go_back),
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
            }
        )
        self.store.save()

    def closeEvent(self, event) -> None:  # noqa: N802
        try:
            self._cancel_search()
            self._wait_for_search_workers()
            self.preview.shutdown()
            self._persist_state()
        finally:
            super().closeEvent(event)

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
        self._all_items = items
        self._total_count = total
        self._visible_count = visible_count
        self._update_status()
        self.preview.clear()
        self._update_nav_buttons()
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

    def items(self) -> list[FileItem]:
        return list(getattr(self, "_all_items", []))

    def visible_names(self) -> list[str]:
        return [self.file_list.topLevelItem(index).entry.name for index in range(self.file_list.topLevelItemCount())]

    def select_name(self, name: str) -> bool:
        for index in range(self.file_list.topLevelItemCount()):
            item = self.file_list.topLevelItem(index)
            if item.entry.name == name:
                self.file_list.setCurrentItem(item)
                item.setSelected(True)
                return True
        return False

    def _on_sort_changed(self, column: int, order: Qt.SortOrder) -> None:
        pair = (column, int(order.value))
        self._saved_sort = pair
        self._sort_by_tab[self._state_key()] = pair
        self.store.set_setting("sort_column", column)
        self.store.set_setting("sort_order", int(order.value))

    def _on_item_double_clicked(self, item: FileItem, column: int = 0) -> None:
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
        selected = len(self.file_list.selectedItems())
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
        for item in self.file_list.selectedItems():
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

    def show_file_menu(self, pos: QPoint) -> None:
        menu = QMenu(self)
        selected = self.selected_entries()
        if selected:
            entry = selected[0]
            open_action = menu.addAction("열기")
            open_action.triggered.connect(lambda: self.open_path(entry.path))
            new_window = menu.addAction("새 창에서 열기")
            new_window.triggered.connect(lambda: self.open_new_window(entry.path if entry.is_dir else entry.path.parent))
            explorer = menu.addAction("윈도우 탐색기에서 열기")
            explorer.triggered.connect(lambda: self.open_in_explorer(entry.path))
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
        new_folder = menu.addAction("새 폴더 (Ctrl+Shift+N)")
        new_folder.triggered.connect(lambda: self.new_folder())
        reload_action = menu.addAction("새로고침 (F5)")
        reload_action.triggered.connect(self.refresh)
        menu.exec(self.file_list.viewport().mapToGlobal(pos))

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
