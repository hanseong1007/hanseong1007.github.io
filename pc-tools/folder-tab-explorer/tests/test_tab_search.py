"""탭마다 따로 기억하는 검색어 · 방문 기록 · 정렬 · 단축키 · 상태 표시줄."""
from __future__ import annotations

from PySide6.QtCore import Qt

from folder_tab_explorer.store import TabStore


# ---------------------------------------------------------------------------
# 탭별 검색어
# ---------------------------------------------------------------------------
def test_search_query_is_kept_per_tab(window, tree, wait_search):
    tab_a = window.add_tab(name="작업", path=str(tree))
    tab_b = window.add_tab(name="축협", path=str(tree / "구례축협"))
    window.activate_tab(tab_a.id)
    window.search_box.setText("구례")
    assert wait_search(window)
    assert window.search_box.text() == "구례"
    assert set(window.visible_names()) == {"구례축협", "구례농협"}
    assert "검색 '구례'" in window.count_label.text()

    # B 탭으로 가면 A의 검색어가 따라오지 않는다
    window.activate_tab(tab_b.id)
    assert window.current_dir == tree / "구례축협"
    assert window.search_box.text() == ""
    assert window.search_text == ""
    assert window.visible_names() == ["납품"]
    assert "검색" not in window.count_label.text()

    # B 탭에서 따로 검색
    window.search_box.setText("없는파일")
    assert wait_search(window)
    assert window.visible_names() == []
    window.search_box.setText("납품")
    assert wait_search(window)
    assert window.visible_names() == ["납품"]

    # A 탭으로 돌아오면 A의 검색어가 그대로 복원된다
    window.activate_tab(tab_a.id)
    assert wait_search(window)
    assert window.search_box.text() == "구례"
    assert set(window.visible_names()) == {"구례축협", "구례농협"}

    # 저장소의 탭 상태도 서로 독립이다
    assert window.store.get(tab_a.id).search_query == "구례"
    assert window.store.get(tab_b.id).search_query == "납품"


def test_restoring_tab_search_does_not_write_to_other_tab(window, tree):
    tab_a = window.add_tab(name="작업", path=str(tree))
    tab_b = window.add_tab(name="축협", path=str(tree / "구례축협"))
    window.activate_tab(tab_a.id)
    window.search_box.setText("메모")
    window.activate_tab(tab_b.id)
    assert window.store.get(tab_a.id).search_query == "메모"
    assert window.store.get(tab_b.id).search_query == ""


def test_search_query_persists_in_store(config_home, tmp_path):
    st = TabStore()
    tab = st.add("작업", str(tmp_path))
    assert st.set_search_query(tab.id, "라벨") is True
    assert st.set_search_query("없는탭", "x") is False
    reloaded = TabStore()
    assert reloaded.get(tab.id).search_query == "라벨"


def test_tab_without_search_restores_empty_box(window, tree, wait_search):
    tab_a = window.add_tab(name="작업", path=str(tree))
    tab_b = window.add_tab(name="축협", path=str(tree / "구례축협"))
    window.activate_tab(tab_b.id)
    window.search_box.setText("납품")
    assert wait_search(window)
    window.activate_tab(tab_a.id)
    assert wait_search(window)
    assert window.search_box.text() == ""
    assert window.search_text == ""
    assert len(window.visible_names()) == 7


# ---------------------------------------------------------------------------
# 탭별 방문 기록 · 정렬
# ---------------------------------------------------------------------------
def test_history_is_kept_per_tab(window, tree):
    tab_a = window.add_tab(name="작업", path=str(tree))
    tab_b = window.add_tab(name="축협", path=str(tree / "구례축협"))
    window.activate_tab(tab_a.id)
    window.navigate_to(tree / "경덕농수산")
    window.activate_tab(tab_b.id)
    # B 탭에는 A 탭의 방문 기록이 보이지 않는다
    assert window.back_button.isEnabled() is False
    window.navigate_to(tree / "구례축협" / "납품")
    assert window.back_button.isEnabled() is True
    window.go_back()
    assert window.current_dir == tree / "구례축협"

    window.activate_tab(tab_a.id)
    assert window.current_dir == tree
    assert window.back_button.isEnabled() is True
    window.go_back()
    assert window.current_dir == tree / "경덕농수산"
    window.go_forward()
    assert window.current_dir == tree


def test_sort_order_is_kept_per_tab(window, tree):
    tab_a = window.add_tab(name="작업", path=str(tree))
    tab_b = window.add_tab(name="축협", path=str(tree / "구례축협"))
    window.activate_tab(tab_a.id)
    window.file_list.sortByColumn(3, Qt.SortOrder.DescendingOrder)
    assert window.visible_names()[0] == "큰파일.bin"
    window.activate_tab(tab_b.id)
    assert window.file_list.header().sortIndicatorSection() == 0
    window.activate_tab(tab_a.id)
    assert window.file_list.header().sortIndicatorSection() == 3
    assert window.visible_names()[0] == "큰파일.bin"


# ---------------------------------------------------------------------------
# 단축키 · 상태 표시줄 · 긴 이름
# ---------------------------------------------------------------------------
def test_explorer_shortcuts_registered(window):
    keys = [shortcut.key().toString() for shortcut in window._shortcuts]
    for expected in ("Ctrl+T", "Ctrl+W", "Ctrl+F", "F5", "F2", "Del", "Alt+Left", "Alt+Right"):
        assert expected in keys


def test_close_current_tab(window, store, tree):
    tab = window.add_tab(name="작업", path=str(tree))
    assert tab is not None
    assert window._highlighted_tab() == tab.id
    assert window.close_current_tab(confirm=True) is True
    assert window.store.get(tab.id) is None


def test_status_shows_total_and_search_result_count(window, tree, wait_search):
    window.set_search("구례")
    assert wait_search(window)
    text = window.count_label.text()
    assert text.startswith("7개 항목")
    assert "검색 '구례'" in text
    assert "결과 2개" in text
    window.select_name("구례축협")
    assert "1개 항목 선택됨" in window.count_label.text()
    assert "구례축협 (폴더)" in window.count_label.text()
    window.set_search("")
    assert "검색" not in window.count_label.text()


def test_long_filename_preview_title_has_tooltip(window, tree):
    long_name = "아주긴이름_" + "가" * 60 + ".txt"
    (tree / long_name).write_text("내용", encoding="utf-8")
    window.refresh()
    assert window.select_name(long_name) is True
    assert window.preview.title.text() == long_name
    assert long_name in window.preview.title.toolTip()


def test_search_from_untabbed_folder_is_independent_of_tabs(window, tree, wait_search):
    window.set_search("메모")
    assert wait_search(window)
    assert window.visible_names() == ["메모.txt"]
    tab = window.add_tab(name="작업", path=str(tree))
    window.activate_tab(tab.id)
    assert wait_search(window)
    assert window.search_box.text() == ""
    assert len(window.visible_names()) == 7
