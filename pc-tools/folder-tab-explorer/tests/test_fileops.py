"""파일 작업 — 새 폴더·이름바꾸기·복사/잘라내기/붙여넣기·삭제·경로 복사."""
from __future__ import annotations

import pytest

from folder_tab_explorer import fileops


def test_new_folder_created_and_selected(window, tree):
    created = window.new_folder(name="새로만든폴더")
    assert created is not None
    assert created.is_dir()
    assert "새로만든폴더" in window.visible_names()
    assert [entry.name for entry in window.selected_entries()] == ["새로만든폴더"]


def test_default_new_folder_name_avoids_duplicates(tree):
    assert fileops.new_folder_name(tree) == "새 폴더"
    (tree / "새 폴더").mkdir()
    assert fileops.new_folder_name(tree) == "새 폴더 (2)"


def test_rename_file_updates_list(window, tree):
    window.select_name("메모.txt")
    renamed = window.rename_selected("납품메모.txt")
    assert renamed is not None
    assert renamed.name == "납품메모.txt"
    assert (tree / "납품메모.txt").is_file()
    assert "납품메모.txt" in window.visible_names()
    assert "메모.txt" not in window.visible_names()


def test_rename_to_existing_name_is_blocked(window, tree):
    window.select_name("메모.txt")
    assert window.rename_selected("자료.csv") is None
    assert (tree / "메모.txt").is_file()


def test_copy_and_paste_creates_copy(window, tree):
    window.select_name("메모.txt")
    assert window.copy_selected() == 1
    made = window.paste()
    assert len(made) == 1
    assert made[0].name == "메모 (2).txt"
    assert made[0].read_text(encoding="utf-8").startswith("구례축협")
    assert "메모 (2).txt" in window.visible_names()


def test_copy_and_paste_folder(window, tree):
    window.select_name("구례축협")
    window.copy_selected()
    made = window.paste()
    assert made[0].is_dir()
    assert (made[0] / "납품").is_dir()


def test_cut_and_paste_moves(window, tree):
    window.select_name("자료.csv")
    assert window.cut_selected() == 1
    window.navigate_to(tree / "구례축협")
    made = window.paste()
    assert made[0] == tree / "구례축협" / "자료.csv"
    assert not (tree / "자료.csv").exists()
    window.navigate_to(tree)
    assert "자료.csv" not in window.visible_names()


def test_paste_without_clipboard_does_nothing(window):
    assert window.paste() == []


def test_paste_external_paths_from_clipboard(window, qapp, tree):
    from PySide6.QtWidgets import QApplication

    extra = tree / "외부파일.txt"
    extra.write_text("바깥에서 복사", encoding="utf-8")
    window.clipboard_paths = []
    window.clipboard_mode = None
    QApplication.clipboard().setText(str(extra))
    window.navigate_to(tree / "구례농협")
    made = window.paste()
    assert made and made[0].name == "외부파일.txt"
    assert made[0].is_file()


def test_delete_file(window, tree):
    window.select_name("큰파일.bin")
    assert window.delete_selected(confirm=True, to_trash=False) == 1
    assert not (tree / "큰파일.bin").exists()
    assert "큰파일.bin" not in window.visible_names()


def test_delete_needs_confirmation(window, tree):
    window.select_name("자료.csv")
    assert window.delete_selected(confirm=False) == 0
    assert (tree / "자료.csv").exists()


def test_multiple_selection_copy(window, tree):
    window.file_list.clearSelection()
    items = {
        window.file_list.topLevelItem(index).entry.name: window.file_list.topLevelItem(index)
        for index in range(window.file_list.topLevelItemCount())
    }
    for name in ("메모.txt", "자료.csv"):
        items[name].setSelected(True)
    assert len(window.selected_entries()) == 2
    assert window.copy_selected() == 2
    assert len(window.paste()) == 2


def test_copy_selected_path(window, tree):
    window.select_name("자료.csv")
    text = window.copy_selected_path()
    assert text == str(tree / "자료.csv")


def test_create_folder_helper(tmp_path):
    folder = fileops.create_folder(tmp_path, "테스트")
    assert folder.is_dir()
    second = fileops.create_folder(tmp_path, "테스트")
    assert second == folder  # exist_ok


def test_rename_path_helper(tmp_path):
    target = tmp_path / "a.txt"
    target.write_text("x", encoding="utf-8")
    renamed = fileops.rename_path(target, "b.txt")
    assert renamed.name == "b.txt"
    assert not target.exists()
    (tmp_path / "c.txt").write_text("y", encoding="utf-8")
    with pytest.raises(FileExistsError):
        fileops.rename_path(renamed, "c.txt")


@pytest.mark.parametrize(
    "size,expected",
    [(0, "0 B"), (999, "999 B"), (1024, "1 KB"), (1536, "1.5 KB"), (1048576, "1 MB"), (5 * 1024 * 1024, "5 MB")],
)
def test_format_size(size, expected):
    assert fileops.format_size(size) == expected


def test_format_size_folder_is_blank():
    assert fileops.format_size(0, True) == ""


def test_type_labels(tmp_path):
    image = tmp_path / "a.png"
    image.write_bytes(b"x")
    entry = fileops.Entry(name="a.png", path=image, is_dir=False, size=1, mtime=0)
    assert fileops.type_label(entry) == "PNG 이미지"
    folder_entry = fileops.Entry(name="구례축협", path=tmp_path, is_dir=True)
    assert fileops.type_label(folder_entry) == "파일 폴더"
    unknown = fileops.Entry(name="x.abc", path=tmp_path / "x.abc", is_dir=False, size=1)
    assert fileops.type_label(unknown) == "ABC 파일"


def test_format_datetime_korean():
    text = fileops.format_datetime(1766000000)
    assert "오전" in text or "오후" in text
    assert text.count(":") == 1
