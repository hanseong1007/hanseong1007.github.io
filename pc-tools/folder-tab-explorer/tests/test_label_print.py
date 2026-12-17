"""라벨 인쇄 — 프린터 설정·자동 구분·인쇄 창·Ctrl+P 인쇄.

윈도우가 아닌 테스트 환경에서도 돌도록 인쇄 명령 실행·프린터 목록·BarTender
프로그램 찾기는 모두 바꿔 끼울 수 있게 되어 있다(``runner``·``shell_runner``·
``win_print.list_printers``·``win_print.find_bartender``).
"""
from __future__ import annotations

import time
from pathlib import Path

import pytest
from PySide6.QtCore import Qt
from PySide6.QtTest import QTest
from PySide6.QtWidgets import QDialog, QMessageBox

from folder_tab_explorer import win_print
from folder_tab_explorer.main_window import MainWindow
from folder_tab_explorer.store import MAX_FILE_PRINTER_PREFS, TabStore
from folder_tab_explorer.widgets import LabelPrintDialog


# ---------------------------------------------------------------------------
# 도우미
# ---------------------------------------------------------------------------
def make_label(folder: Path, name: str) -> Path:
    path = folder / name
    path.write_bytes(b"BTW\x00fake label")
    return path


def select(window: MainWindow, *paths: Path) -> None:
    """파일 목록에서 주어진 경로를 모두 고른다."""
    view = window.active_view()
    view.clearSelection()
    tree = window.file_list
    for index in range(tree.topLevelItemCount()):
        item = tree.topLevelItem(index)
        entry = getattr(item, "entry", None)
        if entry is not None and str(entry.path) in {str(path) for path in paths}:
            item.setSelected(True)


class FakeDialog:
    """``LabelPrintDialog`` 대신 쓰는 가짜 인쇄 창(모달 없이 결과만 돌려준다)."""

    instances: list["FakeDialog"] = []

    def __init__(
        self,
        paths,
        large_printer="",
        small_printer="",
        printers=None,
        default_kind="large",
        ultralite=False,
        window_mode=False,
        auto_click=True,
        parent=None,
    ):
        self.paths = list(paths)
        self.large_printer = large_printer
        self.small_printer = small_printer
        self.printers = list(printers or [])
        self.default_kind = default_kind
        self.copy_count = 1
        self.result = QDialog.DialogCode.Accepted
        self.kind = default_kind
        self.large_printer = large_printer or "큰프린터"
        self.small_printer = small_printer or "작은프린터"
        self.ultralite = bool(ultralite)
        self._window_mode = bool(window_mode or ultralite)
        self._auto_click = bool(auto_click)
        FakeDialog.instances.append(self)

    def exec(self):
        return self.result

    def selected_kind(self) -> str:
        return self.kind

    def chosen_printer(self) -> str:
        return self.small_printer if self.kind == "small" else self.large_printer

    def window_mode(self) -> bool:
        return self._window_mode

    def auto_click(self) -> bool:
        return self._auto_click


def wait_print(window: MainWindow, timeout: float = 5.0) -> bool:
    """인쇄 스레드가 끝나 결과가 반영될 때까지 QApplication 이벤트를 돌린다."""
    from PySide6.QtWidgets import QApplication

    app = QApplication.instance()
    deadline = time.time() + timeout
    while time.time() < deadline:
        if app is not None:
            app.processEvents()
        if window._print_worker is None:
            app.processEvents() if app is not None else None
            return True
        time.sleep(0.01)
    return False


@pytest.fixture(autouse=True)
def reset_state():
    FakeDialog.instances = []
    win_print.clear_cache()
    yield
    win_print.clear_cache()


# ---------------------------------------------------------------------------
# 1. 설정 저장 (store)
# ---------------------------------------------------------------------------
def test_label_printer_settings_persist(config_home):
    st = TabStore()
    assert st.get_label_printer("large") == ""
    assert st.set_label_printer("large", "Zebra ZD421 (큰)") is True
    assert st.set_label_printer("small", "TSC TE200") is True
    reloaded = TabStore()
    assert reloaded.get_label_printer("large") == "Zebra ZD421 (큰)"
    assert reloaded.get_label_printer("small") == "TSC TE200"


def test_label_printer_rejects_unknown_kind(config_home):
    st = TabStore()
    assert st.set_label_printer("huge", "아무거나") is False
    assert st.get_label_printer("huge") == ""
    assert st.get_label_printer("small") == ""


def test_label_printer_can_be_cleared(config_home):
    st = TabStore()
    st.set_label_printer("large", "프린터A")
    st.set_label_printer("large", "")
    assert TabStore().get_label_printer("large") == ""


def test_file_printer_pref_is_remembered_and_normalized(config_home, tmp_path):
    folder = tmp_path / "라벨"
    folder.mkdir()
    label = make_label(folder, "바코드_1kg.btw")
    st = TabStore()
    # 상대 경로(..)로 넣어도 절대 경로 키로 저장된다.
    relative = folder / ".." / "라벨" / "바코드_1kg.btw"
    assert st.set_file_printer(relative, "large") is True
    assert st.get_file_printer(label) == "large"
    assert TabStore().get_file_printer(label) == "large"
    assert st.get_file_printer(folder / "다른파일.btw") == ""


def test_file_printer_pref_rejects_bad_kind(config_home, tmp_path):
    st = TabStore()
    assert st.set_file_printer(tmp_path / "a.btw", "huge") is False
    assert st.file_printer_prefs() == {}


def test_file_printer_prefs_are_capped(config_home, tmp_path):
    st = TabStore()
    for index in range(MAX_FILE_PRINTER_PREFS + 5):
        st.set_file_printer(tmp_path / f"라벨{index}.btw", "small")
    prefs = TabStore().file_printer_prefs()
    assert len(prefs) == MAX_FILE_PRINTER_PREFS
    # 가장 최근에 기억한 파일은 남아 있다.
    assert st.get_file_printer(tmp_path / f"라벨{MAX_FILE_PRINTER_PREFS + 4}.btw") == "small"


def test_forget_file_printer(config_home, tmp_path):
    st = TabStore()
    label = make_label(tmp_path, "호두.btw")
    st.set_file_printer(label, "small")
    assert st.forget_file_printer(label) is True
    assert st.get_file_printer(label) == ""
    assert st.forget_file_printer(label) is False


# ---------------------------------------------------------------------------
# 2. 자동 구분 규칙 (win_print)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "name,kind",
    [
        ("바코드_1kg.btw", "small"),
        ("건미역_200g_소형.btw", "small"),
        ("BARCODE_only.btw", "small"),
        ("호두분태_1kg.btw", "large"),
        ("건미역_150g_삼미.btw", "large"),
        ("★금식_구례농협★.btw", "large"),
    ],
)
def test_auto_printer_kind_by_name(name, kind):
    assert win_print.auto_printer_kind(name) == kind
    # 폴더 경로가 붙어 있어도 파일 이름만 본다.
    assert win_print.auto_printer_kind(Path("/labels") / name) == kind


def test_choose_printer_kind_uses_remembered_pref(tmp_path):
    label = tmp_path / "바코드_1kg.btw"
    key = win_print._path_key(label)
    # 이름 규칙은 small 이지만, 기억해 둔 큰 라벨프린터가 우선.
    assert win_print.choose_printer_kind(label, {}) == "small"
    assert win_print.choose_printer_kind(label, {key: "large"}) == "large"


def test_choose_printer_kind_ignores_unknown_pref(tmp_path):
    label = tmp_path / "호두.btw"
    key = win_print._path_key(label)
    assert win_print.choose_printer_kind(label, {key: "huge"}) == "large"


def test_printer_kind_labels():
    assert win_print.printer_kind_label("large") == "큰 라벨프린터"
    assert win_print.printer_kind_label("small") == "작은 라벨프린터"
    assert win_print.printer_kind_label("이상한값") == "큰 라벨프린터"
    assert win_print.normalize_kind("SMALL") == "small"
    assert win_print.normalize_kind(None) == "large"


def test_is_label_file():
    assert win_print.is_label_file("호두.BTW") is True
    assert win_print.is_label_file("호두.pdf") is False


# ---------------------------------------------------------------------------
# 3. BarTender 인쇄 명령
# ---------------------------------------------------------------------------
def test_build_print_command_exact():
    command = win_print.build_print_command(
        r"C:\Program Files\Seagull\BarTender Suite\bartend.exe",
        r"N:\개인\LABEL\호두 분태 1kg.btw",
        "Zebra ZD421",
        3,
    )
    assert command == (
        '"C:\\Program Files\\Seagull\\BarTender Suite\\bartend.exe" '
        '/F="N:\\개인\\LABEL\\호두 분태 1kg.btw" '
        '/PRN="Zebra ZD421" /C=3 /P /X'
    )


def test_build_print_command_show_dialog_and_copies_floor():
    command = win_print.build_print_command("bartend.exe", "a.btw", "P", 0, show_dialog=True)
    assert "/PD" in command
    assert "/C=1" in command
    assert "/P " not in command.replace("/PD", "")


def test_print_label_runs_bartender(tmp_path):
    label = make_label(tmp_path, "호두분태_1kg.btw")
    seen: list[str] = []

    def runner(command: str):
        seen.append(command)
        return 0, ""

    result = win_print.print_label(
        label, "Zebra ZD421", 3, bartend_path=r"C:\BT\bartend.exe", runner=runner
    )
    assert result.ok is True
    assert len(seen) == 1
    assert '/PRN="Zebra ZD421"' in seen[0]
    assert "/C=3" in seen[0]
    assert "/P /X" in seen[0]
    assert result.copies == 3
    assert result.name == "호두분태_1kg.btw"


def test_print_label_reports_nonzero_exit(tmp_path):
    label = make_label(tmp_path, "호두.btw")
    result = win_print.print_label(
        label, "P", 1, bartend_path="bartend.exe", runner=lambda command: (2, "에디션 제한")
    )
    assert result.ok is False
    assert result.reason == "command_failed"
    assert "에디션 제한" in result.detail
    assert result.message


def test_print_label_timeout(tmp_path):
    label = make_label(tmp_path, "호두.btw")
    result = win_print.print_label(
        label, "P", 1, bartend_path="bartend.exe", runner=lambda command: (None, "timeout")
    )
    assert result.ok is False
    assert result.reason == "timeout"


def test_print_label_missing_file(tmp_path):
    result = win_print.print_label(tmp_path / "없는파일.btw", "P", 1, bartend_path="bartend.exe")
    assert result.ok is False
    assert result.reason == "missing_file"


def test_print_label_needs_printer(tmp_path):
    label = make_label(tmp_path, "호두.btw")
    result = win_print.print_label(label, "", 1, bartend_path="bartend.exe")
    assert result.ok is False
    assert result.reason == "no_printer"


def test_print_label_without_bartender(tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")
    monkeypatch.setattr(win_print, "find_bartender", lambda refresh=False: None)
    called: list[str] = []
    result = win_print.print_label(label, "P", 1, runner=lambda command: called.append(command) or (0, ""))
    assert result.ok is False
    assert result.reason == "no_bartender"
    assert called == []


def test_print_label_without_gui_on_linux(tmp_path):
    if win_print.is_windows():
        pytest.skip("윈도우에서는 실제 인쇄를 시도하므로 건너뛴다")
    label = make_label(tmp_path, "호두.btw")
    result = win_print.print_label(label, "P", 1)
    assert result.ok is False
    assert result.reason == "no_gui"


def test_find_bartender_from_env(tmp_path, monkeypatch):
    fake = tmp_path / "bartend.exe"
    fake.write_bytes(b"MZ")
    monkeypatch.setenv(win_print.ENV_BARTENDER, str(fake))
    win_print.clear_cache()
    assert win_print.find_bartender() == str(fake)
    # 한 번 찾으면 기억한다(파일을 지워도 캐시는 그대로, refresh 로 다시 찾는다).
    assert win_print.find_bartender() == str(fake)
    fake.unlink()
    assert win_print.find_bartender(refresh=True) is None


def test_find_bartender_env_missing_file_is_ignored(tmp_path, monkeypatch):
    monkeypatch.setenv(win_print.ENV_BARTENDER, str(tmp_path / "없음.exe"))
    win_print.clear_cache()
    # 윈도우가 아니면 레지스트리·Program Files 검색도 비어 있다.
    if not win_print.is_windows():
        assert win_print.find_bartender() is None


def test_print_generic_sends_printto_per_copy(tmp_path):
    image = tmp_path / "라벨.png"
    image.write_bytes(b"\x89PNG")
    calls: list[tuple[str, str]] = []

    def shell(path: str, printer: str) -> bool:
        calls.append((path, printer))
        return True

    result = win_print.print_generic(image, "Zebra", 4, shell_runner=shell)
    assert result.ok is True
    assert len(calls) == 4
    assert all(printer == "Zebra" for _path, printer in calls)


def test_print_generic_shell_failure(tmp_path):
    image = tmp_path / "라벨.png"
    image.write_bytes(b"\x89PNG")
    result = win_print.print_generic(image, "Zebra", 1, shell_runner=lambda path, printer: False)
    assert result.ok is False
    assert result.reason == "shell_failed"


def test_print_path_picks_by_extension(tmp_path):
    label = make_label(tmp_path, "호두.btw")
    image = tmp_path / "라벨.png"
    image.write_bytes(b"\x89PNG")
    commands: list[str] = []
    shells: list[str] = []

    def runner(command: str):
        commands.append(command)
        return 0, ""

    def shell(path: str, printer: str) -> bool:
        shells.append(path)
        return True

    btw_result = win_print.print_path(
        label, "P", 1, bartend_path="bartend.exe", runner=runner, shell_runner=shell
    )
    png_result = win_print.print_path(
        image, "P", 1, bartend_path="bartend.exe", runner=runner, shell_runner=shell
    )
    assert btw_result.ok is True and png_result.ok is True
    assert len(commands) == 1
    assert shells == [str(image)]


def test_open_in_bartender_needs_windows(tmp_path):
    label = make_label(tmp_path, "호두.btw")
    if win_print.is_windows():
        pytest.skip("윈도우에서는 실제 프로그램을 띄운다")
    assert win_print.open_in_bartender(label) is False
    assert win_print.open_in_default_app(label) is False


def test_list_printers_is_a_list():
    printers = win_print.list_printers()
    assert isinstance(printers, list)
    assert all(isinstance(name, str) and name for name in printers)


def test_dedupe_keeps_order():
    assert win_print._dedupe(["A", "b", "a", "B", "c"]) == ["A", "b", "c"]


# ---------------------------------------------------------------------------
# 4. 실패 안내 문구
# ---------------------------------------------------------------------------
def test_failure_hint_explains_edition_limit():
    results = [
        win_print.PrintResult(path="a.btw", reason="command_failed"),
        win_print.PrintResult(path="b.btw", reason="no_bartender"),
    ]
    hint = win_print.failure_hint(results)
    assert "에디션" in hint
    assert "BarTender" in hint
    assert "인쇄 창 열기" in hint


def test_failure_hint_for_generic_and_missing():
    results = [
        win_print.PrintResult(path="a.png", reason="shell_failed"),
        win_print.PrintResult(path="b.png", reason="missing_file"),
    ]
    hint = win_print.failure_hint(results)
    assert "연결" in hint
    assert "지워졌는지" in hint


def test_failure_hint_empty_when_ok():
    assert win_print.failure_hint([win_print.PrintResult(path="a.btw", ok=True)]) == ""


# ---------------------------------------------------------------------------
# 5. 인쇄 창 (LabelPrintDialog)
# ---------------------------------------------------------------------------
def test_dialog_shows_selected_file_and_radios(qapp, tmp_path):
    label = make_label(tmp_path, "호두분태_1kg.btw")
    dialog = LabelPrintDialog(
        [label],
        large_printer="큰프린터",
        small_printer="작은프린터",
        printers=["큰프린터", "작은프린터"],
        default_kind="large",
    )
    try:
        assert "호두분태_1kg.btw" in dialog.files_label.text()
        assert dialog.large_radio.isChecked() is True
        assert dialog.small_radio.isChecked() is False
        assert "큰프린터" in dialog.large_radio.text()
        assert "작은프린터" in dialog.small_radio.text()
        assert dialog.copy_count == 1
        assert dialog.copies_spin.minimum() == 1
        assert dialog.copies_spin.maximum() == 9999
    finally:
        dialog.deleteLater()


def test_dialog_default_small_for_barcode(qapp, tmp_path):
    label = make_label(tmp_path, "바코드_150g.btw")
    dialog = LabelPrintDialog(
        [label], large_printer="큰", small_printer="작은", printers=["큰"], default_kind="small"
    )
    try:
        assert dialog.small_radio.isChecked() is True
        assert dialog.selected_kind() == "small"
        assert dialog.chosen_printer() == "작은"
    finally:
        dialog.deleteLater()


def test_dialog_lists_many_files(qapp, tmp_path):
    paths = [make_label(tmp_path, f"라벨{i}.btw") for i in range(8)]
    dialog = LabelPrintDialog(paths, printers=["P"], default_kind="large")
    try:
        text = dialog.files_label.text()
        assert "8개 파일" in text
        assert "외 2개" in text
    finally:
        dialog.deleteLater()


def test_dialog_focuses_copies_with_selection(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], large_printer="P", printers=["P"], default_kind="large")
    try:
        dialog.show()
        qapp.processEvents()
        dialog.focus_copies()
        qapp.processEvents()
        assert dialog.copies_spin.hasFocus() is True
        assert dialog.copies_spin.lineEdit().selectedText() == "1"
    finally:
        dialog.close()
        dialog.deleteLater()


def test_dialog_enter_accepts(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], large_printer="P", printers=["P"], default_kind="large")
    try:
        dialog.show()
        qapp.processEvents()
        dialog.copies_spin.setValue(5)
        dialog.copies_spin.lineEdit().returnPressed.emit()
        qapp.processEvents()
        assert dialog.result() == QDialog.DialogCode.Accepted
        assert dialog.copy_count == 5
    finally:
        dialog.close()
        dialog.deleteLater()


def test_dialog_blocks_without_printer(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=[], default_kind="large")
    try:
        dialog.show()
        qapp.processEvents()
        dialog.accept_print()
        assert dialog.result() != QDialog.DialogCode.Accepted  # 창은 열린 채로 남는다
        assert dialog.error_label.isVisible() is True
        assert "비어 있습니다" in dialog.error_label.text()
        assert dialog.isVisible() is True
    finally:
        dialog.close()
        dialog.deleteLater()


def test_dialog_accepts_typed_printer_name(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=[], default_kind="large")
    try:
        dialog.large_combo.setEditText("\\\\PRINT-SERVER\\Zebra")
        dialog.accept_print()
        assert dialog.result() == QDialog.DialogCode.Accepted
        assert dialog.chosen_printer() == "\\\\PRINT-SERVER\\Zebra"
    finally:
        dialog.close()
        dialog.deleteLater()


def test_dialog_copies_clamped(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], large_printer="P", printers=["P"], default_kind="large")
    try:
        dialog.copies_spin.setValue(0)
        assert dialog.copy_count == 1
        dialog.copies_spin.setValue(99999)
        assert dialog.copy_count == 9999
    finally:
        dialog.deleteLater()


def test_dialog_reload_printers_keeps_choice(qapp, tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], large_printer="옛 프린터", printers=["옛 프린터"], default_kind="large")
    try:
        monkeypatch.setattr(win_print, "list_printers", lambda: ["새 프린터", "옛 프린터"])
        printers = dialog.reload_printers()
        assert printers == ["새 프린터", "옛 프린터"]
        assert dialog.large_combo.currentText() == "옛 프린터"
        assert dialog.large_combo.count() == 2
    finally:
        dialog.deleteLater()


def test_dialog_hint_mentions_auto_rule(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=[], default_kind="large")
    try:
        hint = dialog.printer_hint.text()
        assert "바코드" in hint and "소형" in hint
        assert "직접 입력" in hint
    finally:
        dialog.deleteLater()


# ---------------------------------------------------------------------------
# 6. 탐색기 연결 — 툴바 · 우클릭 · Ctrl+P · 인쇄 실행
# ---------------------------------------------------------------------------
def test_ctrl_p_shortcut_installed(window):
    keys = [shortcut.key().toString() for shortcut in window._shortcuts]
    assert "Ctrl+P" in keys


def test_print_button_in_nav_bar(window):
    assert window.print_button.text() == "🖨 라벨 인쇄"
    assert "Ctrl+P" in window.print_button.toolTip()


def test_print_button_click_opens_dialog(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select(window, label)
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    QTest.mouseClick(window.print_button, Qt.MouseButton.LeftButton)
    assert len(FakeDialog.instances) == 1
    wait_print(window)


def test_ctrl_p_opens_dialog(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select(window, label)
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    shortcut = next(s for s in window._shortcuts if s.key().toString() == "Ctrl+P")
    shortcut.activated.emit()
    assert len(FakeDialog.instances) == 1
    assert FakeDialog.instances[0].paths[0] == label
    wait_print(window)


def test_context_menu_has_print_action(window, tree):
    label = make_label(tree, "호두분태_1kg.btw")
    window.refresh()
    select(window, label)
    menu = window._build_file_menu()
    labels = [action.text() for action in menu.actions()]
    assert any("라벨 인쇄 (Ctrl+P)" in text for text in labels)
    menu.deleteLater()


def test_context_menu_print_action_opens_dialog(window, tree, monkeypatch):
    label = make_label(tree, "호두분태_1kg.btw")
    window.refresh()
    select(window, label)
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    menu = window._build_file_menu()
    action = next(a for a in menu.actions() if "라벨 인쇄" in a.text())
    action.trigger()
    assert len(FakeDialog.instances) == 1
    assert FakeDialog.instances[0].paths[0] == label
    menu.deleteLater()
    wait_print(window)


def test_print_without_selection_warns(window):
    window.active_view().clearSelection()
    warnings: list[str] = []
    window._warn = lambda message: warnings.append(message)
    assert window.print_selected_labels() is False
    assert warnings and "먼저 고르세요" in warnings[0]


def test_print_skips_folders(window, tree, monkeypatch):
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    folder = tree / "구례축협"
    select(window, folder)
    window._warn = lambda message: None
    assert window.print_selected_labels() is False
    assert FakeDialog.instances == []


def test_print_selected_labels_end_to_end(window, tree, monkeypatch):
    label = make_label(tree, "호두분태_1kg.btw")
    image = make_label(tree, "사진.png")
    window.refresh()
    select(window, label, image)

    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    fake_dialog_cls = FakeDialog

    printed: list[tuple[str, str, int, bool]] = []

    def fake_print(path, printer, copies=1, **kwargs):
        printed.append((str(path), printer, copies, kwargs.get("show_dialog", False)))
        return win_print.PrintResult(path=str(path), ok=True, printer=printer, copies=copies)

    monkeypatch.setattr(win_print, "print_path", fake_print)
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터", "작은프린터"])

    assert window.print_selected_labels() is True
    dialog = fake_dialog_cls.instances[0]
    dialog.result = QDialog.DialogCode.Accepted
    assert wait_print(window) is True

    assert len(printed) == 2
    assert {entry[1] for entry in printed} == {"큰프린터"}
    assert window.store.get_label_printer("large") == "큰프린터"
    assert window.store.get_label_printer("small") == "작은프린터"
    assert window.store.get_file_printer(label) == dialog.default_kind
    assert "인쇄했습니다" in window.statusBar().currentMessage()


def test_print_remembers_printer_per_file(window, tree, monkeypatch):
    label = make_label(tree, "호두분태_1kg.btw")
    window.refresh()
    select(window, label)

    class SmallDialog(FakeDialog):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self.kind = "small"
            self.small_printer = "작은프린터"

    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", SmallDialog)
    monkeypatch.setattr(
        win_print,
        "print_path",
        lambda path, printer, copies=1, **kwargs: win_print.PrintResult(path=str(path), ok=True),
    )
    window.print_selected_labels()
    wait_print(window)
    assert window.store.get_file_printer(label) == "small"
    # 다음에 같은 파일을 고르면 작은 라벨프린터가 미리 골라진다.
    assert window._default_print_kind([label]) == "small"


def test_cancelled_dialog_prints_nothing(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select(window, label)
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    printed: list[str] = []
    monkeypatch.setattr(
        win_print,
        "print_path",
        lambda path, printer, copies=1, **kwargs: printed.append(str(path))
    )
    monkeypatch.setattr(FakeDialog, "exec", lambda self: QDialog.DialogCode.Rejected)
    assert window.print_selected_labels() is False
    assert printed == []


def test_default_print_kind_majority(window, tree):
    small_one = make_label(tree, "바코드_1.btw")
    small_two = make_label(tree, "바코드_2.btw")
    large_one = make_label(tree, "호두.btw")
    assert window._default_print_kind([small_one, small_two, large_one]) == "small"
    assert window._default_print_kind([small_one, large_one]) == "small"  # 반반이면 첫 파일
    assert window._default_print_kind([large_one]) == "large"


def test_default_print_kind_uses_saved_pref(window, tree):
    label = make_label(tree, "바코드_1.btw")
    window.store.set_file_printer(label, "large")
    assert window._default_print_kind([label]) == "large"


def test_print_failure_shows_guidance(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select(window, label)
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    monkeypatch.setattr(
        win_print,
        "print_path",
        lambda path, printer, copies=1, **kwargs: win_print.PrintResult(
            path=str(path), reason="command_failed", detail="에디션 제한"
        ),
    )
    window.print_selected_labels()
    assert wait_print(window) is True

    assert len(window.last_print_failures) == 1
    box = window._last_print_failure_box
    assert isinstance(box, QMessageBox)
    assert "인쇄하지 못했습니다" in box.text()
    assert "에디션" in box.informativeText()
    assert window._print_failure_buttons["retry"] is not None
    assert window._print_failure_buttons["open"] is not None
    # 실패한 파일은 프린터를 기억하지 않는다.
    assert window.store.get_file_printer(label) == ""
    box.close()


def test_print_failure_without_bartender_hides_retry(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select(window, label)
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    monkeypatch.setattr(
        win_print,
        "print_path",
        lambda path, printer, copies=1, **kwargs: win_print.PrintResult(
            path=str(path), reason="no_bartender"
        ),
    )
    window.print_selected_labels()
    assert wait_print(window) is True
    # 인쇄 창(/PD)도 bartend.exe 가 필요하므로 '인쇄 창 열기'는 내지 않는다.
    assert window._print_failure_buttons["retry"] is None
    assert window._print_failure_buttons["open"] is not None
    assert "BarTender" in window._last_print_failure_box.informativeText()
    window._last_print_failure_box.close()


def test_retry_uses_print_dialog_mode(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select(window, label)
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    modes: list[bool] = []

    def fake_print(path, printer, copies=1, **kwargs):
        modes.append(kwargs.get("show_dialog", False))
        ok = len(modes) > 1
        return win_print.PrintResult(path=str(path), ok=ok, printer=printer)

    monkeypatch.setattr(win_print, "print_path", fake_print)
    window.print_selected_labels()
    assert wait_print(window) is True
    assert modes == [False]

    assert window.retry_print_with_dialog() is True
    assert wait_print(window) is True
    assert modes == [False, True]
    assert window.last_print_results[0].ok is True
    if window._last_print_failure_box is not None:
        window._last_print_failure_box.close()


def test_open_failed_in_bartender_calls_helper(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.last_print_failures = [win_print.PrintResult(path=str(label), reason="command_failed")]
    opened: list[str] = []
    monkeypatch.setattr(win_print, "open_in_bartender", lambda path, exe=None: opened.append(str(path)) or True)
    assert window.open_failed_in_bartender() is True
    assert opened == [str(label)]


def test_print_ignored_while_printing(window, tree, monkeypatch):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select(window, label)

    class SlowWorker:
        def isRunning(self):
            return True

    window._print_worker = SlowWorker()
    assert window.print_selected_labels() is False
    assert "이미 인쇄 중" in window.statusBar().currentMessage()
    window._print_worker = None
