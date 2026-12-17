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
    window.set_search("느린검색")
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


# ---------------------------------------------------------------------------
# 속도 — 일치하지 않는 파일은 stat 하지 않는다 · 아이콘 캐시 · 검색 디바운스
# ---------------------------------------------------------------------------
class _CountingDirEntry:
    def __init__(self, inner, stats: list[str], dir_calls: list[str]) -> None:
        self._inner = inner
        self._stats = stats
        self._dir_calls = dir_calls

    def __getattr__(self, name):
        return getattr(self._inner, name)

    def stat(self, *args, **kwargs):
        self._stats.append(self._inner.name)
        return self._inner.stat(*args, **kwargs)

    def is_dir(self, *args, **kwargs):
        self._dir_calls.append(self._inner.name)
        return self._inner.is_dir(*args, **kwargs)


class _ScandirProxy:
    def __init__(self, inner, stats: list[str], dir_calls: list[str]) -> None:
        self._inner = inner
        self._stats = stats
        self._dir_calls = dir_calls

    def __iter__(self):
        for item in self._inner:
            yield _CountingDirEntry(item, self._stats, self._dir_calls)

    def __enter__(self):
        self._inner.__enter__()
        return self

    def __exit__(self, *exc):
        return self._inner.__exit__(*exc)


def test_search_entries_only_stats_matching_files(tree, monkeypatch):
    _add_deep(tree)
    for index in range(40):
        (tree / f"일반파일{index:02d}.txt").write_text("x", encoding="utf-8")
    real_scandir = os.scandir
    stats: list[str] = []
    dir_calls: list[str] = []

    def counting_scandir(path):
        return _ScandirProxy(real_scandir(path), stats, dir_calls)

    monkeypatch.setattr(fileops.os, "scandir", counting_scandir)
    results = fileops.search_entries(tree, "라벨")
    names = {entry.name for entry in results}
    assert {"납품라벨.btw", "라벨보관"} <= names
    # 일치한 항목만 stat 한다(빗나간 40개 파일은 stat 0회)
    assert set(stats) == names
    assert "일반파일00.txt" not in stats
    # 항목마다 is_dir 는 한 번만 묻는다
    counts: dict[str, int] = {}
    for name in dir_calls:
        counts[name] = counts.get(name, 0) + 1
    assert counts and max(counts.values()) == 1


def test_entry_icon_is_cached_by_extension(tree, monkeypatch):
    from PySide6.QtGui import QIcon

    from folder_tab_explorer import widgets
    from folder_tab_explorer.fileops import Entry

    calls: list[str] = []

    class FakeProvider:
        def icon(self, info):
            calls.append(str(info.filePath()))
            return QIcon()

    monkeypatch.setattr(widgets, "_ICON_PROVIDER", FakeProvider())
    monkeypatch.setattr(widgets, "_ICON_CACHE", {})
    for index in range(50):
        path = tree / f"라벨{index}.btw"
        widgets.entry_icon(Entry(name=path.name, path=path, is_dir=False))
    assert len(calls) == 1
    # 실행 파일(.exe)·바로 가기(.lnk)·아이콘(.ico)은 파일마다 아이콘이 달라 캐시하지 않는다
    for index in range(3):
        path = tree / f"프로그램{index}.exe"
        widgets.entry_icon(Entry(name=path.name, path=path, is_dir=False))
    assert len(calls) == 4


def test_search_keeps_name_column_wide_on_narrow_window(window, tree, wait_search, qapp):
    _add_deep(tree)
    window.resize(800, 600)
    window.preview_button.setChecked(True)
    window.sidebar.show()
    window.show()
    qapp.processEvents()
    window.refresh()
    assert window.file_list.columnWidth(0) >= 180

    window.search_box.setText("라벨")
    assert wait_search(window)
    qapp.processEvents()
    assert window.file_list.isColumnHidden(4) is False
    assert window.file_list.columnWidth(0) >= 180
    assert window.file_list.header().sectionSize(0) >= 180
    assert "이름" in [window.file_list.headerItem().text(i) for i in range(5)]

    # 사용자가 이름 열을 좁게 끌어도 최소 폭 아래로 내려가지 않는다
    window.file_list.setColumnWidth(0, 30)
    assert window.file_list.columnWidth(0) >= 200
    assert window.file_list.isColumnHidden(4) is False


def test_typing_debounces_and_enter_runs_search_immediately(window, tree, wait_search, monkeypatch):
    (tree / "라벨메모.txt").write_text("x", encoding="utf-8")
    window.refresh()
    calls: list[str] = []
    real_search = fileops.search_entries

    def counting_search(folder, query, cancel=None, max_results=2000):
        calls.append(query)
        return real_search(folder, query, cancel=cancel, max_results=max_results)

    monkeypatch.setattr(fileops, "search_entries", counting_search)

    # 한글을 빨리 칠 때처럼 textChanged 가 연달아 와도 검색은 마지막 한 번만
    for partial in ("라", "라벨", "라벨메"):
        window.search_box.setText(partial)
    assert calls == []
    assert window._search_debounce.isActive() is True
    assert wait_search(window)
    assert calls == ["라벨메"]
    assert window.visible_names() == ["라벨메모.txt"]

    # Enter 를 누르면 기다리지 않고 바로 검색한다
    window.search_box.setText("라벨")
    assert calls == ["라벨메"]
    window.search_box.returnPressed.emit()
    assert window._search_in_progress is True
    assert wait_search(window)
    assert calls == ["라벨메", "라벨"]
    assert "라벨메모.txt" in window.visible_names()

    # 검색어를 지우면 기다리지 않고 곧바로 전체 목록
    window.search_box.setText("")
    assert window._search_debounce.isActive() is False
    assert window._search_in_progress is False
    assert window.file_list.isColumnHidden(4) is True
    assert "메모.txt" in window.visible_names()
