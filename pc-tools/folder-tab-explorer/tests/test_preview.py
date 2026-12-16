"""오른쪽 미리 보기 창 — 이미지·텍스트·정보·켜고 끄기."""
from __future__ import annotations

from folder_tab_explorer import fileops
from folder_tab_explorer.widgets import PreviewPane


def test_preview_starts_empty(window):
    assert window.preview.mode == PreviewPane.MODE_EMPTY


def test_image_preview(window):
    window.select_name("사진.png")
    assert window.preview.mode == PreviewPane.MODE_IMAGE
    pixmap = window.preview.image_label.pixmap()
    assert pixmap is not None and not pixmap.isNull()
    assert window.preview.stack.currentIndex() == 1
    assert window.preview.title.text() == "사진.png"


def test_text_preview(window):
    window.select_name("메모.txt")
    assert window.preview.mode == PreviewPane.MODE_TEXT
    text = window.preview.text_view.toPlainText()
    assert "납품 수량" in text
    assert window.preview.stack.currentIndex() == 2


def test_csv_counts_as_text(window):
    window.select_name("자료.csv")
    assert window.preview.mode == PreviewPane.MODE_TEXT
    assert "배추" in window.preview.text_view.toPlainText()


def test_binary_file_shows_info(window):
    window.select_name("큰파일.bin")
    assert window.preview.mode == PreviewPane.MODE_INFO
    assert "전체 경로" in window.preview.info_label.text()
    assert window.preview.stack.currentIndex() == 3


def test_folder_shows_info(window, tree):
    window.select_name("구례축협")
    assert window.preview.mode == PreviewPane.MODE_INFO
    assert "파일 폴더" in window.preview.info_label.text()


def test_selection_cleared_resets_preview(window):
    window.select_name("메모.txt")
    assert window.preview.mode == PreviewPane.MODE_TEXT
    window.file_list.clearSelection()
    window.file_list.setCurrentItem(None)
    window._on_selection_changed()
    assert window.preview.mode == PreviewPane.MODE_EMPTY


def test_preview_toggle_off_and_on(window):
    window.select_name("사진.png")
    window.preview_button.setChecked(False)
    assert window.preview.isVisible() is False
    window.preview_button.setChecked(True)
    assert window.preview.isVisible() is True
    assert window.preview.mode == PreviewPane.MODE_IMAGE


def test_long_text_is_trimmed(tmp_path):
    long_file = tmp_path / "긴글.txt"
    long_file.write_text("\n".join(f"줄 {i} " + "가" * 120 for i in range(4000)), encoding="utf-8")
    assert long_file.stat().st_size > fileops.MAX_TEXT_BYTES
    text = fileops.read_text_preview(long_file)
    assert text.startswith("줄 0")
    assert "앞부분만 표시" in text


def test_cp949_text_is_readable(tmp_path):
    target = tmp_path / "옛한글.txt"
    target.write_bytes("경덕농수산 발주서".encode("cp949"))
    text = fileops.read_text_preview(target)
    assert "경덕농수산" in text


def test_image_file_types_recognised():
    for suffix in (".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp"):
        entry = fileops.Entry(name=f"a{suffix}", path=fileops.Path(f"/tmp/a{suffix}"), is_dir=False)
        assert entry.is_image is True
