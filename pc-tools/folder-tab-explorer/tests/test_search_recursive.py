"""하위 폴더까지 찾는 검색 — 배경(QThread) 작업 · 위치 표시 · 두 번 클릭 · 탭 독립."""
from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from folder_tab_explorer import fileops


def _add_deep(tree: Path) -> Path:
    deep = tree / "경덕농수산" / "거래처" / "라벨보관"
    deep.mkdir(parents=True)
    label = deep / "납품라벨.btw"
    label.write_bytes(b"BTW\x00binary")
    (deep / "일반메모.txt").write_text("내용", encoding="utf-8")
    (deep / ".숨김라벨.txt").write_text("숨김", encoding="utf-8")
    return label


def _item_named(window, name: str):
    for index in range(window.file_list.topLevelItemCount()):
        item = window.file_list.topLevelItem(index)
        if item.entry.name == name:
            return item
    return None


# ---------------------------------------------------------------------------
# fileops.search_entries
# ---------------------------------------------------------------------------
def test_search_entries_recurses_subfolders(tree):
    label = _add_deep(tree)
    results = fileops.search_entries(tree, "라벨")
    by_name = {entry.name: entry for entry in results}
    assert "납품라벨.btw" in by_name
    assert "라벨보관" in by_name
    assert ".숨김라벨.txt" not in by_name
    assert by_name["납품라벨.btw"].path == label
    assert by_name["납품라벨.btw"].rel_dir == str(Path("경덕농수산") / "거래처" / "라벨보관")
    assert by_name["라벨보관"].rel_dir == str(Path("경덕농수산") / "거래처")
    assert by_name["라벨보관"].is_dir is True


def test_search_entries_cancel_limit_and_missing_folder(tree, tmp_path):
    calls: list[int] = []

    def cancel() -> bool:
        calls.append(1)
        return len(calls) >= 2

    assert fileops.search_entries(tree, "구례", cancel=cancel) == []
    assert fileops.search_entries(tree, "") == []
    limited = fileops.search_entries(tree, "구", max_results=1)
    assert len(limited) == 1
    assert fileops.search_entries(tmp_path / "없는폴더", "x") == []


def test_search_entries_does_not_follow_symlink_loop(tree):
    link = tree / "구례축협" / "loop"
    try:
        os.symlink(tree, link, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("심볼릭 링크를 만들 수 없는 환경")
    try:
        results = fileops.search_entries(tree, "메모")
        assert [entry.name for entry in results] == ["메모.txt"]
    finally:
        if link.is_symlink():
            link.unlink()


# ---------------------------------------------------------------------------
# MainWindow — 배경 검색, 위치 열, 두 번 클릭
# ---------------------------------------------------------------------------
def test_recursive_search_finds_nested_items_and_shows_location(window, tree, wait_search):
    label = _add_deep(tree)
    window.refresh()
    window.search_box.setText("라벨")
    assert wait_search(window)

    names = window.visible_names()
    assert "납품라벨.btw" in names
    assert "라벨보관" in names
    assert ".숨김라벨.txt" not in names
    assert window.file_list.isColumnHidden(4) is False

    item = _item_named(window, "납품라벨.btw")
    assert item is not None
    assert item.entry.path == label
    assert item.text(4) == str(Path("경덕농수산") / "거래처" / "라벨보관")
    assert "검색 '라벨'" in window.count_label.text()
    assert "결과" in window.count_label.text()

    window.search_box.setText("")
    assert window.file_list.isColumnHidden(4) is True
    assert "메모.txt" in window.visible_names()


def test_double_click_search_result_opens_file_or_enters_folder(
    window, tree, wait_search, monkeypatch
):
    label = _add_deep(tree)
    window.refresh()
    window.search_box.setText("라벨보관")
    assert wait_search(window)

    folder_item = _item_named(window, "라벨보관")
    assert folder_item is not None
    window._on_item_double_clicked(folder_item)
    assert window.current_dir == tree / "경덕농수산" / "거래처" / "라벨보관"
    assert wait_search(window)

    opened: list[Path] = []
    monkeypatch.setattr(window, "open_path", lambda path: opened.append(Path(path)))
    window.search_box.setText("납품라벨")
    assert wait_search(window)
    file_item = _item_named(window, "납품라벨.btw")
    assert file_item is not None
    window._on_item_double_clicked(file_item)
    assert opened == [label]


def test_recursive_results_are_independent_per_tab(window, tree, wait_search):
    _add_deep(tree)
    tab_a = window.add_tab(name="작업", path=str(tree))
    tab_b = window.add_tab(name="축협", path=str(tree / "구례축협"))
    window.activate_tab(tab_a.id)
    window.search_box.setText("라벨")
    assert wait_search(window)
    assert "납품라벨.btw" in window.visible_names()

    window.activate_tab(tab_b.id)
    assert wait_search(window)
    assert window.search_box.text() == ""
    assert window.visible_names() == ["납품"]

    window.search_box.setText("납품")
    assert wait_search(window)
    assert window.visible_names() == ["납품"]

    window.activate_tab(tab_a.id)
    assert wait_search(window)
    assert window.search_box.text() == "라벨"
    assert "납품라벨.btw" in window.visible_names()
    assert window.store.get(tab_a.id).search_query == "라벨"
    assert window.store.get(tab_b.id).search_query == "납품"


def test_changing_query_cancels_previous_search(window, tree, wait_search, monkeypatch):
    real_search = fileops.search_entries
    cancelled: list[bool] = []

    def slow_search(folder, query, cancel=None, max_results=2000):
        if query == "첫번째":
            deadline = time.time() + 3
            while time.time() < deadline:
                if cancel is not None and cancel():
                    cancelled.append(True)
                    return []
                time.sleep(0.005)
            return []
        return real_search(folder, query, cancel=cancel, max_results=max_results)

    monkeypatch.setattr(fileops, "search_entries", slow_search)
    window.set_search("첫번째")
    assert window._search_in_progress is True
    time.sleep(0.05)
    window.set_search("메모")
    assert wait_search(window)
    deadline = time.time() + 2
    while time.time() < deadline and not cancelled:
        time.sleep(0.01)
    assert cancelled
    assert window.visible_names() == ["메모.txt"]


def test_switching_tab_cancels_running_search(window, tree, wait_search, monkeypatch, qapp):
    real_search = fileops.search_entries
    cancelled: list[bool] = []

    def slow_search(folder, query, cancel=None, max_results=2000):
        if query == "느린검색":
            deadline = time.time() + 3
            while time.time() < deadline:
                if cancel is not None and cancel():
                    cancelled.append(True)
                    return []
                time.sleep(0.005)
            return []
        return real_search(folder, query, cancel=cancel, max_results=max_results)

    monkeypatch.setattr(fileops, "search_entries", slow_search)
    tab_a = window.add_tab(name="작업", path=str(tree))
    tab_b = window.add_tab(name="축협", path=str(tree / "구례축협"))
    window.activate_tab(tab_a.id)
    window.search_box.setText("느린검색")
    assert window._search_in_progress is True
    time.sleep(0.05)
    window.activate_tab(tab_b.id)
    assert wait_search(window)
    deadline = time.time() + 2
    while time.time() < deadline and not cancelled:
        qapp.processEvents()
        time.sleep(0.01)
    assert cancelled
    assert window.search_box.text() == ""
    assert window.visible_names() == ["납품"]
