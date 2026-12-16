"""상단 탭 바 — 등록·이름변경·경로변경·색상·순서·삭제·재시작 복원."""
from __future__ import annotations

from PySide6.QtCore import Qt
from PySide6.QtTest import QTest

from folder_tab_explorer.main_window import MainWindow
from folder_tab_explorer.store import TabStore


def test_window_shows_registered_tabs(window, store):
    assert window.tab_bar.tab_ids() == [tab.id for tab in store.tabs]
    first = store.tabs[0]
    button = window.tab_bar.button(first.id)
    assert button is not None
    assert button.name_label.text() == first.name
    assert button.toolTip().endswith(first.path) or first.path in button.name_label.toolTip()


def test_sidebar_lists_tabs_and_drives(window, store, tree):
    assert window.tab_list.count() == len(store.tabs)
    assert window.tab_list.item(0).text().strip() == store.tabs[0].name
    assert window.drive_list.count() >= 1


def test_add_tab_registers_and_moves(window, store, tree):
    before = len(store.tabs)
    tab = window.add_tab(name="경덕농수산", path=str(tree / "경덕농수산"), color="#107C10")
    assert tab is not None
    assert len(store.tabs) == before + 1
    assert window.tab_bar.button(tab.id) is not None
    assert window.current_dir == tree / "경덕농수산"
    assert window.tab_list.count() == len(store.tabs)
    saved = TabStore()
    assert saved.tabs[-1].name == "경덕농수산"


def test_add_tab_rejects_missing_folder(window, store, tree):
    before = len(store.tabs)
    assert window.add_tab(name="없는폴더", path=str(tree / "없는폴더")) is None
    assert len(store.tabs) == before


def test_tab_click_returns_to_registered_folder(window, tree):
    tab = window.add_tab(name="구례축협", path=str(tree / "구례축협"))
    window.navigate_to(tree / "구례축협" / "납품")
    assert window.current_dir == tree / "구례축협" / "납품"

    button = window.tab_bar.button(tab.id)
    QTest.mouseClick(button, Qt.MouseButton.LeftButton)
    assert window.current_dir == tree / "구례축협"


def test_tab_double_click_returns_to_root(window, tree):
    tab = window.add_tab(name="구례축협", path=str(tree / "구례축협"))
    window.navigate_to(tree / "구례축협" / "납품")
    QTest.mouseDClick(window.tab_bar.button(tab.id), Qt.MouseButton.LeftButton)
    assert window.current_dir == tree / "구례축협"


def test_tab_button_click_does_not_open_close(window, tree):
    tab = window.add_tab(name="구례농협", path=str(tree))
    window.navigate_to(tree / "구례농협")
    window.tab_bar.button(tab.id).clicked.emit(tab.id)
    assert window.store.get(tab.id) is not None


def test_home_button_returns_to_tab_root(window, tree):
    window.add_tab(name="구례축협", path=str(tree / "구례축협"))
    window.navigate_to(tree / "구례축협" / "납품")
    window.home_button.click()
    assert window.current_dir == tree / "구례축협"


def test_rename_tab(window, store):
    tab = store.tabs[0]
    assert window.rename_tab(tab.id, "새 이름") is True
    assert window.tab_bar.button(tab.id).name_label.text() == "새 이름"
    assert TabStore().get(tab.id).name == "새 이름"
    assert window.rename_tab(tab.id, "   ") is False


def test_change_tab_path(window, store, tree):
    tab = store.tabs[0]
    assert window.change_tab_path(tab.id, str(tree / "구례농협")) is True
    assert TabStore().get(tab.id).path == str(tree / "구례농협")
    assert window.change_tab_path(tab.id, str(tree / "없음")) is False


def test_change_tab_color(window, store):
    tab = store.tabs[0]
    assert window.change_tab_color(tab.id, "#7160E8") is True
    assert TabStore().get(tab.id).color == "#7160E8"


def test_move_tab_reorders_bar_and_sidebar(window, store):
    ids = [tab.id for tab in store.tabs]
    assert window.move_tab(ids[2], -1) is True
    assert window.tab_bar.tab_ids() == [ids[0], ids[2], ids[1]]
    assert window.tab_list.item(1).text().strip() == store.tabs[1].name
    assert window.move_tab(ids[0], -1) is False


def test_delete_tab_needs_confirmation(window, store):
    tab = store.tabs[1]
    assert window.delete_tab(tab.id, confirm=False) is False
    assert len(store.tabs) == 3
    assert window.delete_tab(tab.id, confirm=True) is True
    assert len(store.tabs) == 2
    assert window.tab_bar.button(tab.id) is None
    assert TabStore().get(tab.id) is None


def test_restart_restores_tabs_and_last_folder(qapp, store, tree):
    window = MainWindow(store=store, start_path=tree)
    window.show()
    tab = window.add_tab(name="경덕농수산", path=str(tree / "경덕농수산"))
    window.navigate_to(tree / "경덕농수산")
    window.close()

    restarted_store = TabStore()
    restarted = MainWindow(store=restarted_store)
    try:
        assert [t.name for t in restarted_store.tabs][-1] == "경덕농수산"
        assert restarted_store.get(tab.id) is not None
        assert restarted.current_dir == tree / "경덕농수산"
        assert restarted.tab_bar.button(tab.id) is not None
    finally:
        restarted.close()


def test_preview_setting_restored(qapp, store, tree):
    window = MainWindow(store=store, start_path=tree)
    window.show()
    window.preview_button.setChecked(False)
    window.close()
    restarted_store = TabStore()
    restarted = MainWindow(store=restarted_store, start_path=tree)
    try:
        assert restarted.preview_button.isChecked() is False
    finally:
        restarted.close()


def test_active_tab_highlight_matches_current_folder(window, store, tree):
    tab = window.add_tab(name="구례축협", path=str(tree / "구례축협"))
    window.navigate_to(tree / "구례축협" / "납품")
    assert window._highlighted_tab() == tab.id
