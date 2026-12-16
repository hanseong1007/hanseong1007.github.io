"""경로 이동 — 목록·뒤로/앞으로/위로·빵가루·경로입력·검색·정렬·상태표시줄."""
from __future__ import annotations

from pathlib import Path

from PySide6.QtCore import Qt


def test_initial_folder_listed(window, tree):
    names = window.visible_names()
    assert names == ["경덕농수산", "구례농협", "구례축협", "메모.txt", "사진.png", "자료.csv", "큰파일.bin"] or set(
        ["경덕농수산", "구례농협", "구례축협", "메모.txt", "사진.png", "자료.csv", "큰파일.bin"]
    ) == set(names)
    # 폴더가 먼저, 그 다음 파일(이름순)
    assert names[:3] == ["경덕농수산", "구례농협", "구례축협"]
    assert window.file_list.columnCount() == 5
    assert window.file_list.headerItem().text(0) == "이름"
    assert window.file_list.headerItem().text(3) == "크기"
    assert window.file_list.isColumnHidden(4) is True


def test_double_click_folder_enters(window, tree):
    window.select_name("구례축협")
    item = window.file_list.currentItem()
    window._on_item_double_clicked(item)
    assert window.current_dir == tree / "구례축협"
    assert window.visible_names() == ["납품"]


def test_navigate_and_back_forward_up(window, tree):
    window.navigate_to(tree / "구례축협")
    window.navigate_to(tree / "구례축협" / "납품")
    assert window.current_dir == tree / "구례축협" / "납품"
    window.go_back()
    assert window.current_dir == tree / "구례축협"
    window.go_back()
    assert window.current_dir == tree
    window.go_forward()
    assert window.current_dir == tree / "구례축협"
    window.go_up()
    assert window.current_dir == tree
    assert window.up_button.isEnabled() is True


def test_back_button_disabled_at_start(window, tree):
    window.navigate_to(tree)
    assert window.back_button.isEnabled() is False
    window.navigate_to(tree / "구례축협")
    assert window.back_button.isEnabled() is True
    assert window.forward_button.isEnabled() is False


def test_breadcrumb_click_navigates(window, tree):
    window.navigate_to(tree / "구례축협" / "납품")
    buttons = window.path_bar._segment_buttons
    assert [button.text() for button in buttons][-1] == "납품"
    buttons[-2].click()
    assert window.current_dir == tree / "구례축협"


def test_path_edit_navigates(window, tree):
    window.path_bar.begin_edit()
    assert window.path_bar.is_editing() is True
    window.path_bar.editor.setText(str(tree / "경덕농수산"))
    window.path_bar.editor.returnPressed.emit()
    assert window.current_dir == tree / "경덕농수산"
    assert window.path_bar.is_editing() is False


def test_path_edit_to_file_opens_parent(window, tree):
    window.path_bar.begin_edit()
    window.path_bar.editor.setText(str(tree / "메모.txt"))
    window.path_bar.editor.returnPressed.emit()
    assert window.current_dir == tree


def test_search_filters_list(window, tree, wait_search):
    window.search_box.setText("구례")
    assert wait_search(window)
    names = window.visible_names()
    assert names
    assert all("구례" in name for name in names)
    assert "메모.txt" not in names
    assert "검색" in window.count_label.text()
    window.search_box.setText("")
    assert "메모.txt" in window.visible_names()


def test_search_matches_korean_partially(window, tree, wait_search):
    window.set_search("축협")
    assert wait_search(window)
    assert window.visible_names() == ["구례축협"]


def test_sort_by_size(window, tree):
    window.file_list.sortByColumn(3, Qt.SortOrder.DescendingOrder)
    names = window.visible_names()
    assert names[0] == "큰파일.bin"
    window.file_list.sortByColumn(0, Qt.SortOrder.AscendingOrder)
    assert window.visible_names()[:3] == ["경덕농수산", "구례농협", "구례축협"]


def test_sort_by_date(window, tree):
    (tree / "가장오래된.txt").write_text("old", encoding="utf-8")
    import os
    import time

    old = time.time() - 400 * 86400
    os.utime(tree / "가장오래된.txt", (old, old))
    window.refresh()
    window.file_list.sortByColumn(1, Qt.SortOrder.AscendingOrder)
    names = window.visible_names()
    assert names[0] == "가장오래된.txt"
    window.file_list.sortByColumn(1, Qt.SortOrder.DescendingOrder)
    assert window.visible_names()[-1] == "가장오래된.txt"


def test_status_bar_counts(window, tree):
    total = len(window.visible_names())
    assert window.count_label.text().startswith(f"{total}개 항목")
    window.select_name("메모.txt")
    assert "1개 항목 선택됨" in window.count_label.text()


def test_columns_show_size_and_type(window, tree):
    window.select_name("큰파일.bin")
    index = window.file_list.indexOfTopLevelItem(window.file_list.currentItem())
    item = window.file_list.topLevelItem(index)
    assert item.text(2) == "BIN 파일"
    assert item.text(3).endswith("B")


def test_folder_type_and_empty_size(window, tree):
    window.select_name("구례축협")
    item = window.file_list.currentItem()
    assert item.text(2) == "파일 폴더"
    assert item.text(3) == ""


def test_navigate_to_missing_folder_keeps_position(window, tree):
    window.navigate_to(tree / "구례축협")
    assert window.navigate_to(tree / "없는폴더") is False
    assert window.current_dir == tree / "구례축협"


def test_drive_list_click_navigates(window, tree):
    for row in range(window.drive_list.count()):
        item = window.drive_list.item(row)
        if item.text().strip() == "홈 폴더":
            window._on_drive_clicked(item)
            break
    assert window.current_dir == Path.home()


def test_history_skips_duplicate_entries(window, tree):
    window.navigate_to(tree / "구례축협")
    window.navigate_to(tree / "구례축협")
    window.go_back()
    assert window.current_dir == tree
