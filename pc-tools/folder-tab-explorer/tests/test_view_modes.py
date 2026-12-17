"""보기 모드(자세히 · 목록 · 작은/보통/큰 아이콘) — 전환·표시·선택·미리 보기·열기·검색·설정 저장."""
from __future__ import annotations

import threading
import time
from pathlib import Path

import pytest
from PySide6.QtCore import QPoint, Qt
from PySide6.QtGui import QColor, QImage
from PySide6.QtTest import QTest

from folder_tab_explorer import config, fileops, widgets, win_preview
from folder_tab_explorer.config import VIEW_MODES
from folder_tab_explorer.main_window import MainWindow
from folder_tab_explorer.store import TabStore
from folder_tab_explorer.widgets import clear_thumbnail_cache, entry_icon

ALL_MODES = ("details", "list", "small_icons", "medium_icons", "large_icons")
ICON_MODES = ("list", "small_icons", "medium_icons", "large_icons")
LABELS = {
    "details": "자세히",
    "list": "목록",
    "small_icons": "작은 아이콘",
    "medium_icons": "보통 아이콘",
    "large_icons": "큰 아이콘",
}


@pytest.fixture(autouse=True)
def _fresh_thumbnail_cache():
    clear_thumbnail_cache()
    yield
    clear_thumbnail_cache()


def _item_named(window, name: str):
    for item in window.items():
        entry = getattr(item, "entry", None)
        if entry is not None and entry.name == name:
            return item
    return None


def _wait_thumbnails(window, qapp, timeout: float = 5.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        qapp.processEvents()
        if not getattr(window, "_thumb_in_progress", False):
            qapp.processEvents()
            return True
        time.sleep(0.01)
    return False


def _center_color(pixmap):
    image = pixmap.toImage() if hasattr(pixmap, "toImage") else pixmap
    return image.pixelColor(image.width() // 2, image.height() // 2).getRgb()[:3]


def _emit_double_click(view, item) -> None:
    """위젯의 두 번 클릭 신호를 직접 보낸다 — QTreeWidget 은 (항목, 열), QListWidget 은 (항목)."""
    if isinstance(view, widgets.FileTreeWidget):
        view.itemDoubleClicked.emit(item, 0)
    else:
        view.itemDoubleClicked.emit(item)


# ---------------------------------------------------------------------------
# 보기 모드 목록과 기본 상태
# ---------------------------------------------------------------------------
def test_view_mode_labels_match_windows_explorer():
    assert [label for _, label in VIEW_MODES] == [
        "자세히",
        "목록",
        "작은 아이콘",
        "보통 아이콘",
        "큰 아이콘",
    ]
    assert [key for key, _ in VIEW_MODES] == list(ALL_MODES)
    assert config.DEFAULT_VIEW_MODE == "details"
    assert config.normalize_view_mode("small_icons") == "small_icons"
    assert config.normalize_view_mode("없는보기") == "details"
    assert config.normalize_view_mode(None) == "details"
    assert config.view_mode_label("large_icons") == "큰 아이콘"


def test_default_view_is_details(window):
    assert window.view_mode == "details"
    assert window.active_view() is window.file_list
    assert window.view_stack.currentWidget() is window.file_list
    assert "보기" in window.view_button.text()
    assert "자세히" in window.view_button.text()
    assert "▾" in window.view_button.text()
    labels = [action.text() for action in window.view_menu.actions()]
    assert labels == [label for _, label in VIEW_MODES]
    checked = [a.text() for a in window.view_menu.actions() if a.isChecked()]
    assert checked == ["자세히"]


# ---------------------------------------------------------------------------
# 보기 전환
# ---------------------------------------------------------------------------
def test_switch_between_all_five_view_modes(window, qapp):
    expected = {
        "경덕농수산",
        "구례농협",
        "구례축협",
        "메모.txt",
        "사진.png",
        "자료.csv",
        "큰파일.bin",
    }
    for mode in ALL_MODES:
        assert window.set_view_mode(mode) is True
        qapp.processEvents()
        assert window.view_mode == mode
        assert set(window.visible_names()) == expected
        assert LABELS[mode] in window.view_button.text()
        checked = [a.text() for a in window.view_menu.actions() if a.isChecked()]
        assert checked == [LABELS[mode]]
        if mode == "details":
            assert window.view_stack.currentWidget() is window.file_list
            assert window.active_view() is window.file_list
        else:
            assert window.view_stack.currentWidget() is window.icon_view
            assert window.active_view() is window.icon_view
            assert window.icon_view.mode() == mode


def test_icon_layout_sizes_for_each_mode(window, qapp):
    from PySide6.QtWidgets import QListView

    expected_icons = {"small_icons": 24, "medium_icons": 48, "large_icons": 96}
    for mode, icon_size in expected_icons.items():
        window.set_view_mode(mode)
        qapp.processEvents()
        view = window.icon_view
        assert view.viewMode() == QListView.ViewMode.IconMode
        assert view.flow() == QListView.Flow.LeftToRight
        assert view.isWrapping() is True
        assert (view.iconSize().width(), view.iconSize().height()) == (icon_size, icon_size)

    window.set_view_mode("list")
    qapp.processEvents()
    view = window.icon_view
    # 목록 보기: 작은 아이콘 + 이름이 위에서 아래로, 넘치면 옆 칸으로 이어지는 다단 목록
    assert view.viewMode() == QListView.ViewMode.ListMode
    assert view.flow() == QListView.Flow.TopToBottom
    assert view.isWrapping() is True
    assert view.iconSize().width() <= 24


def test_unknown_view_mode_is_rejected(window, store):
    assert window.set_view_mode("huge_icons") is False
    assert window.view_mode == "details"
    assert store.get_setting("view_mode") in (None, "details")


def test_view_button_menu_switches_mode(window, qapp):
    for mode, label in LABELS.items():
        action = window._view_actions[mode]
        assert action.text() == label
        assert action.isCheckable()
        action.trigger()
        qapp.processEvents()
        assert window.view_mode == mode
        assert window._view_actions[mode].isChecked()
        assert window.view_button.text() == f"보기: {label} ▾"


# ---------------------------------------------------------------------------
# 우클릭 메뉴 (모든 보기 모드에서 같은 메뉴 + 보기 하위 메뉴)
# ---------------------------------------------------------------------------
def test_context_menu_has_view_submenu_in_every_mode(window, qapp):
    for mode in ALL_MODES:
        window.set_view_mode(mode)
        qapp.processEvents()
        assert window.select_name("메모.txt") is True

        menu = window._build_file_menu()
        texts = [action.text() for action in menu.actions()]
        assert "열기" in texts
        assert "복사 (Ctrl+C)" in texts
        assert "잘라내기 (Ctrl+X)" in texts
        assert "붙여넣기 (Ctrl+V)" in texts
        assert "이름 바꾸기 (F2)" in texts
        assert "삭제 (Del)" in texts
        assert "보기" in texts

        submenu = next(action.menu() for action in menu.actions() if action.text() == "보기")
        assert [action.text() for action in submenu.actions()] == [
            "자세히",
            "목록",
            "작은 아이콘",
            "보통 아이콘",
            "큰 아이콘",
        ]
        assert [a.text() for a in submenu.actions() if a.isChecked()] == [LABELS[mode]]

        # 하위 메뉴에서 다른 보기를 고르면 바로 바뀐다
        target = "list" if mode != "list" else "details"
        next(a for a in submenu.actions() if a.data() == target).trigger()
        qapp.processEvents()
        assert window.view_mode == target


def test_context_menu_without_selection_still_has_view_menu(window, qapp):
    window.set_view_mode("small_icons")
    window.icon_view.clearSelection()
    qapp.processEvents()
    menu = window._build_file_menu()
    texts = [action.text() for action in menu.actions()]
    assert "열기" not in texts
    assert "복사 (Ctrl+C)" in texts
    assert "붙여넣기 (Ctrl+V)" in texts
    assert "보기" in texts


def test_show_file_menu_pops_up_from_active_view(window, qapp):
    captured = []
    window._popup_menu = lambda menu, pos: captured.append((menu, pos))
    for mode in ("details", "list", "large_icons"):
        window.set_view_mode(mode)
        qapp.processEvents()
        window.select_name("메모.txt")
        captured.clear()
        pos = QPoint(7, 9)
        window.show_file_menu(pos)
        assert len(captured) == 1
        menu, global_pos = captured[0]
        assert global_pos == window.active_view().viewport().mapToGlobal(pos)
        assert "열기" in [action.text() for action in menu.actions()]


# ---------------------------------------------------------------------------
# 선택 · 미리 보기 · 열기
# ---------------------------------------------------------------------------
def test_selection_and_preview_carry_over_between_modes(window, qapp):
    window.select_name("메모.txt")
    qapp.processEvents()
    assert window.preview.mode == window.preview.MODE_TEXT

    for mode in ("list", "small_icons", "medium_icons", "large_icons", "details"):
        window.set_view_mode(mode)
        qapp.processEvents()
        assert [entry.name for entry in window.selected_entries()] == ["메모.txt"]
        current = window.active_view().currentItem()
        assert current is not None and current.entry.name == "메모.txt"
        assert window.preview.title.text() == "메모.txt"
        assert window.preview.mode == window.preview.MODE_TEXT
        assert "1개 항목 선택됨" in window.count_label.text()
        assert "메모.txt" in window.count_label.text()


def test_multiple_selection_carries_over(window, qapp):
    window.select_name("메모.txt")
    for item in window.items():
        if item.entry.name in ("자료.csv",):
            item.setSelected(True)
    qapp.processEvents()
    assert {entry.name for entry in window.selected_entries()} == {"메모.txt", "자료.csv"}

    window.set_view_mode("list")
    qapp.processEvents()
    assert {entry.name for entry in window.selected_entries()} == {"메모.txt", "자료.csv"}
    assert "2개 항목 선택됨" in window.count_label.text()


@pytest.mark.parametrize("mode", ICON_MODES)
def test_single_click_selects_and_previews_in_icon_views(window, qapp, mode):
    window.set_view_mode(mode)
    qapp.processEvents()
    view = window.active_view()
    item = _item_named(window, "메모.txt")
    rect = view.visualItemRect(item)
    assert rect.isValid(), f"{mode}: 항목 위치를 찾지 못함"
    QTest.mouseClick(
        view.viewport(), Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier, rect.center()
    )
    qapp.processEvents()
    assert [entry.name for entry in window.selected_entries()] == ["메모.txt"]
    assert window.preview.title.text() == "메모.txt"
    assert window.preview.mode == window.preview.MODE_TEXT
    assert "납품 수량" in window.preview.text_view.toPlainText()


@pytest.mark.parametrize("mode", ALL_MODES)
def test_double_click_opens_folder_and_file_in_every_mode(window, qapp, tree, monkeypatch, mode):
    window.set_view_mode(mode)
    qapp.processEvents()
    view = window.active_view()

    # 폴더 두 번 클릭 → 그 안으로 이동
    folder_item = _item_named(window, "구례축협")
    view.setCurrentItem(folder_item)
    qapp.processEvents()
    _emit_double_click(view, folder_item)
    qapp.processEvents()
    assert window.current_dir == tree / "구례축협"
    assert window.visible_names() == ["납품"]

    window.navigate_to(tree)
    qapp.processEvents()
    assert window.view_mode == mode  # 이동해도 보기 모드는 그대로

    # 파일 두 번 클릭 → open_path
    opened: list[Path] = []
    monkeypatch.setattr(window, "open_path", lambda path: opened.append(Path(path)))
    file_item = _item_named(window, "메모.txt")
    view.setCurrentItem(file_item)
    qapp.processEvents()
    _emit_double_click(view, file_item)
    qapp.processEvents()
    assert opened == [tree / "메모.txt"]


@pytest.mark.parametrize("mode", ALL_MODES)
def test_enter_key_opens_current_item_in_every_mode(window, qapp, tree, monkeypatch, mode):
    window.set_view_mode(mode)
    qapp.processEvents()
    view = window.active_view()

    opened: list[Path] = []
    monkeypatch.setattr(window, "open_path", lambda path: opened.append(Path(path)))
    file_item = _item_named(window, "메모.txt")
    view.setCurrentItem(file_item)
    qapp.processEvents()
    QTest.keyClick(view, Qt.Key.Key_Return)
    qapp.processEvents()
    assert opened == [tree / "메모.txt"]

    folder_item = _item_named(window, "구례축협")
    view.setCurrentItem(folder_item)
    qapp.processEvents()
    QTest.keyClick(view, Qt.Key.Key_Enter)
    qapp.processEvents()
    assert window.current_dir == tree / "구례축협"


@pytest.mark.parametrize("mode", ICON_MODES)
def test_file_operations_work_from_icon_view_selection(window, qapp, tree, mode):
    window.set_view_mode(mode)
    qapp.processEvents()

    # 복사 → 다른 폴더에 붙여넣기
    assert window.select_name("메모.txt") is True
    assert window.copy_selected() == 1
    window.navigate_to(tree / "구례축협")
    qapp.processEvents()
    made = window.paste()
    assert made and made[0].name == "메모.txt"
    assert (tree / "구례축협" / "메모.txt").is_file()
    window.navigate_to(tree)
    qapp.processEvents()

    # 이름 바꾸기
    assert window.select_name("자료.csv") is True
    renamed = window.rename_selected("바뀐자료.csv")
    assert renamed is not None and renamed.name == "바뀐자료.csv"
    assert (tree / "바뀐자료.csv").is_file()
    assert [entry.name for entry in window.selected_entries()] == ["바뀐자료.csv"]
    assert "바뀐자료.csv" in window.visible_names()

    # 잘라내기 → 옮기기
    assert window.select_name("바뀐자료.csv") is True
    assert window.cut_selected() == 1
    window.navigate_to(tree / "구례농협")
    qapp.processEvents()
    moved = window.paste()
    assert moved and moved[0].name == "바뀐자료.csv"
    assert (tree / "구례농협" / "바뀐자료.csv").is_file()
    assert not (tree / "바뀐자료.csv").exists()
    window.navigate_to(tree)
    qapp.processEvents()

    # 삭제
    assert window.select_name("큰파일.bin") is True
    assert window.delete_selected(confirm=True, to_trash=False) == 1
    assert not (tree / "큰파일.bin").exists()
    assert "큰파일.bin" not in window.visible_names()


def test_f2_and_delete_shortcuts_fire_in_icon_view(window, qapp):
    window.set_view_mode("medium_icons")
    window.select_name("메모.txt")
    window.show()
    window.activateWindow()
    qapp.processEvents()

    calls: list[str] = []
    window.rename_selected = lambda *args, **kwargs: calls.append("rename")
    window.delete_selected = lambda *args, **kwargs: calls.append("delete")

    view = window.active_view()
    QTest.keyClick(view, Qt.Key.Key_F2)
    qapp.processEvents()
    QTest.keyClick(view, Qt.Key.Key_Delete)
    qapp.processEvents()
    assert calls == ["rename", "delete"]


# ---------------------------------------------------------------------------
# 검색 결과 — 모든 보기 모드에서 같은 결과
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("mode", ALL_MODES)
def test_search_results_show_in_every_view_mode(window, qapp, tree, wait_search, mode):
    window.set_view_mode(mode)
    qapp.processEvents()
    window.search_box.setText("구례")
    assert wait_search(window)
    assert set(window.visible_names()) == {"구례축협", "구례농협"}
    assert "검색 '구례'" in window.count_label.text()
    assert "결과 2개" in window.count_label.text()

    # 검색 결과에서 폴더 열기
    window.select_name("구례축협")
    qapp.processEvents()
    assert window.preview.title.text() == "구례축협"

    window.search_box.setText("")
    assert wait_search(window)
    assert "메모.txt" in window.visible_names()
    assert "검색" not in window.count_label.text()


def test_search_results_survive_view_mode_switch(window, qapp, tree, wait_search):
    window.set_search("구례")
    assert wait_search(window)
    assert set(window.visible_names()) == {"구례축협", "구례농협"}

    for mode in ("list", "small_icons", "medium_icons", "large_icons", "details"):
        window.set_view_mode(mode)
        qapp.processEvents()
        assert set(window.visible_names()) == {"구례축협", "구례농협"}

    window.set_search("")
    assert "메모.txt" in window.visible_names()


def test_recursive_search_result_shows_location_and_opens_in_icon_view(
    window, qapp, tree, wait_search, monkeypatch
):
    deep = tree / "경덕농수산" / "거래처" / "라벨보관"
    deep.mkdir(parents=True)
    label = deep / "납품라벨.btw"
    label.write_bytes(b"BTW\x00binary")
    window.refresh()
    window.set_view_mode("list")
    window.set_search("라벨")
    assert wait_search(window)

    names = window.visible_names()
    assert "납품라벨.btw" in names
    assert "라벨보관" in names
    item = _item_named(window, "납품라벨.btw")
    assert item is not None
    rel_dir = str(Path("경덕농수산") / "거래처" / "라벨보관")
    assert rel_dir in item.toolTip()
    assert "검색 '라벨'" in window.count_label.text()

    opened: list[Path] = []
    monkeypatch.setattr(window, "open_path", lambda path: opened.append(Path(path)))
    view = window.active_view()
    view.setCurrentItem(item)
    view.itemDoubleClicked.emit(item)
    qapp.processEvents()
    assert opened == [label]


# ---------------------------------------------------------------------------
# 정렬
# ---------------------------------------------------------------------------
def test_sort_order_applies_to_icon_and_list_views(window, qapp, tree):
    window.file_list.sortByColumn(3, Qt.SortOrder.DescendingOrder)  # 크기 내림차순
    qapp.processEvents()
    window.set_view_mode("list")
    qapp.processEvents()
    assert window.visible_names()[0] == "큰파일.bin"

    window.set_view_mode("large_icons")
    qapp.processEvents()
    assert window.visible_names()[0] == "큰파일.bin"

    # 아이콘 보기에서도 정렬이 바뀌면 다시 늘어놓는다(폴더 먼저, 이름순)
    window.file_list.sortByColumn(0, Qt.SortOrder.AscendingOrder)
    qapp.processEvents()
    assert window.visible_names()[:3] == ["경덕농수산", "구례농협", "구례축협"]


def test_mode_switch_keeps_current_folder_and_history(window, qapp, tree):
    window.navigate_to(tree / "구례축협")
    window.set_view_mode("medium_icons")
    qapp.processEvents()
    assert window.current_dir == tree / "구례축협"
    assert window.visible_names() == ["납품"]
    window.go_back()
    assert window.current_dir == tree
    assert window.view_mode == "medium_icons"
    assert "메모.txt" in window.visible_names()


# ---------------------------------------------------------------------------
# 설정 저장 · 복원
# ---------------------------------------------------------------------------
def test_store_view_mode_default_save_and_fallback(config_home):
    st = TabStore()
    assert st.get_view_mode() == "details"
    assert st.set_view_mode("large_icons") == "large_icons"
    assert st.get_view_mode() == "large_icons"
    reloaded = TabStore()
    assert reloaded.get_setting("view_mode") == "large_icons"
    assert reloaded.get_view_mode() == "large_icons"

    # 모르는 값은 기본(자세히)으로 돌린다
    assert st.set_view_mode("monster_icons") == "details"
    assert TabStore().get_view_mode() == "details"
    st.set_setting("view_mode", "???")
    assert st.get_view_mode() == "details"


def test_view_mode_saved_and_restored_after_restart(qapp, store, tree):
    window = MainWindow(store=store, start_path=tree)
    window.show()
    window.set_view_mode("large_icons")
    qapp.processEvents()
    assert store.get_setting("view_mode") == "large_icons"
    window.close()

    restarted_store = TabStore()
    restarted = MainWindow(store=restarted_store, start_path=tree)
    restarted.show()
    qapp.processEvents()
    try:
        assert restarted.view_mode == "large_icons"
        assert restarted.view_stack.currentWidget() is restarted.icon_view
        assert restarted.icon_view.mode() == "large_icons"
        assert restarted.icon_view.iconSize().width() == 96
        assert restarted.view_button.text() == "보기: 큰 아이콘 ▾"
        assert restarted._view_actions["large_icons"].isChecked()
        assert "메모.txt" in restarted.visible_names()
    finally:
        restarted.close()


def test_invalid_saved_view_mode_falls_back_to_details(qapp, store, tree):
    store.set_setting("view_mode", "bogus_mode")
    window = MainWindow(store=store, start_path=tree)
    window.show()
    qapp.processEvents()
    try:
        assert window.view_mode == "details"
        assert window.view_stack.currentWidget() is window.file_list
        assert "메모.txt" in window.visible_names()
    finally:
        window.close()


# ---------------------------------------------------------------------------
# 썸네일 (보통 · 큰 아이콘)
# ---------------------------------------------------------------------------
def test_extract_thumbnail_reads_image_file(tree):
    path = tree / "사진.png"
    stat = path.stat()
    entry = fileops.Entry(
        name=path.name, path=path, is_dir=False, size=stat.st_size, mtime=stat.st_mtime
    )
    image = widgets.extract_thumbnail(entry, 192)
    assert image is not None and not image.isNull()
    assert image.width() <= 192 and image.height() <= 192
    assert _center_color(image) == (92, 140, 200)

    # 텍스트 파일은 썸네일이 없다(리눅스에서는 셸 썸네일도 시도하지 않는다)
    text_path = tree / "메모.txt"
    text_stat = text_path.stat()
    text_entry = fileops.Entry(
        name=text_path.name,
        path=text_path,
        is_dir=False,
        size=text_stat.st_size,
        mtime=text_stat.st_mtime,
    )
    if not win_preview.is_windows():
        assert widgets.extract_thumbnail(text_entry, 192) is None


def test_large_icons_show_image_thumbnail_and_keep_fallback_icon(window, qapp, tree):
    window.set_view_mode("large_icons")
    assert _wait_thumbnails(window, qapp)

    photo_item = _item_named(window, "사진.png")
    pixmap = photo_item.icon().pixmap(64, 64)
    assert not pixmap.isNull()
    assert _center_color(pixmap) == (92, 140, 200)

    # 썸네일이 없는 파일은 기존 확장자 캐시 아이콘 그대로
    memo = tree / "메모.txt"
    entry = fileops.Entry(
        name=memo.name, path=memo, is_dir=False, size=memo.stat().st_size, mtime=memo.stat().st_mtime
    )
    memo_item = _item_named(window, "메모.txt")
    assert memo_item.icon().cacheKey() == entry_icon(entry).cacheKey()


def test_medium_icons_also_use_thumbnails(window, qapp, tree):
    window.set_view_mode("medium_icons")
    assert _wait_thumbnails(window, qapp)
    photo_item = _item_named(window, "사진.png")
    pixmap = photo_item.icon().pixmap(48, 48)
    assert _center_color(pixmap) == (92, 140, 200)


def test_small_icons_and_list_do_not_start_thumbnail_worker(window, qapp, tree, monkeypatch):
    calls = []
    real_extract = widgets.extract_thumbnail
    monkeypatch.setattr(
        widgets, "extract_thumbnail", lambda entry, size: calls.append(entry.name) or real_extract(entry, size)
    )
    for mode in ("list", "small_icons", "details"):
        window.set_view_mode(mode)
        qapp.processEvents()
    time.sleep(0.05)
    qapp.processEvents()
    assert calls == []
    assert window._active_thumb is None
    assert window._thumb_in_progress is False


def test_shell_thumbnail_used_for_other_files_on_windows(window, qapp, tree, monkeypatch):
    label = tree / "라벨.btw"
    label.write_bytes(b"BarTender\x00\x01")
    window.refresh()

    image = QImage(32, 32, QImage.Format.Format_ARGB32)
    image.fill(QColor(200, 120, 40))
    calls: list[tuple[str, int]] = []

    def fake_shell_thumbnail(path, size=512):
        calls.append((str(path), int(size)))
        return image if str(path).endswith(".btw") else None

    monkeypatch.setattr(win_preview, "is_windows", lambda: True)
    monkeypatch.setattr(win_preview, "get_shell_thumbnail", fake_shell_thumbnail)

    window.set_view_mode("medium_icons")
    assert _wait_thumbnails(window, qapp)

    item = _item_named(window, "라벨.btw")
    assert _center_color(item.icon().pixmap(48, 48)) == (200, 120, 40)
    # 중간 아이콘 썸네일은 표시 크기의 2배(96px)로 요청한다
    assert (str(label), 96) in calls

    # 썸네일이 없는 파일은 기존 아이콘 유지
    big = tree / "큰파일.bin"
    entry = fileops.Entry(
        name=big.name, path=big, is_dir=False, size=big.stat().st_size, mtime=big.stat().st_mtime
    )
    assert _item_named(window, "큰파일.bin").icon().cacheKey() == entry_icon(entry).cacheKey()

    # 큰 아이콘은 2배(192px)로 요청한다
    calls.clear()
    window.set_view_mode("large_icons")
    assert _wait_thumbnails(window, qapp)
    assert all(size == 192 for _path, size in calls)


def test_thumbnails_are_not_recomputed_from_cache(window, qapp, tree, monkeypatch):
    calls: list[str] = []
    real_extract = widgets.extract_thumbnail

    def counting_extract(entry, size):
        calls.append(str(entry.path))
        return real_extract(entry, size)

    monkeypatch.setattr(widgets, "extract_thumbnail", counting_extract)

    window.set_view_mode("large_icons")
    assert _wait_thumbnails(window, qapp)
    first = list(calls)
    assert str(tree / "사진.png") in first

    window.set_view_mode("details")
    qapp.processEvents()
    window.set_view_mode("large_icons")
    assert _wait_thumbnails(window, qapp)
    assert calls == first  # 캐시에 있는 항목은 다시 만들지 않는다

    # 캐시에 이미 있으면 화면을 채울 때 곧바로 썸네일 아이콘이 붙는다
    photo_item = _item_named(window, "사진.png")
    assert _center_color(photo_item.icon().pixmap(64, 64)) == (92, 140, 200)


def test_thumbnail_generation_runs_in_background_not_during_mode_switch(window, qapp, tree, monkeypatch):
    started = threading.Event()
    release = threading.Event()

    def gated_extract(entry, size):
        started.set()
        release.wait(2.0)
        return None

    monkeypatch.setattr(widgets, "extract_thumbnail", gated_extract)

    try:
        begin = time.time()
        window.set_view_mode("large_icons")
        elapsed = time.time() - begin
        assert elapsed < 1.0, "큰 아이콘 보기로 바꿀 때 썸네일을 화면 스레드에서 기다리면 안 된다"
        assert window._thumb_in_progress is True
        assert started.wait(2.0), "썸네일 작업이 배경 스레드에서 시작되지 않음"
        # 배경 작업이 막혀 있어도 목록은 이미 표시돼 있다
        assert "메모.txt" in window.visible_names()
        assert _item_named(window, "사진.png") is not None
    finally:
        release.set()
    assert _wait_thumbnails(window, qapp)
