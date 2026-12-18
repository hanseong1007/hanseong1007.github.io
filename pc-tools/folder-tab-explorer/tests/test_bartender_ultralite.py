"""BarTender 무료판(UltraLite · TSC Special Edition) 감지 · 창 자동 인쇄 테스트.

윈도우가 아닌 환경(리눅스 CI)에서도 돌도록 창 조작은 ``FakeUi`` 로 흉내 내고,
``ctypes`` 기반 ``Win32Ui`` 는 import 만 해 두고 실제 호출은 하지 않는다.
"""
from __future__ import annotations

import time
from pathlib import Path

import pytest
from PySide6.QtCore import Qt
from PySide6.QtWidgets import QDialog, QMessageBox

from folder_tab_explorer import win_print
from folder_tab_explorer.main_window import MainWindow
from folder_tab_explorer.store import TabStore
from folder_tab_explorer.widgets import LabelPrintDialog

from folder_tab_explorer.win_print import ControlInfo, WindowInfo


# ---------------------------------------------------------------------------
# 도우미
# ---------------------------------------------------------------------------
def make_label(folder: Path, name: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(b"BTW\x00fake label")
    return path


class FakeClock:
    """time.monotonic/sleep 대신 쓰는 가짜 시계 — 대기 시간을 실제로 흘리지 않는다."""

    def __init__(self) -> None:
        self.now = 0.0
        self.sleeps: list[float] = []

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += max(0.0, float(seconds))


class FakeUi(win_print.BartenderUi):
    """BarTender 창을 흉내 내는 가짜 UI(창 목록·컨트롤·동작을 기억한다)."""

    COMBO_HWND = 300
    EDIT_HWND = 301
    PRINT_HWND = 302
    CANCEL_HWND = 303
    LABEL_HWND = 100
    DIALOG_HWND = 200
    PID = 5000

    def __init__(self, filename: str = "구운채_양태_1kg.btw") -> None:
        self.filename = filename
        self.clock = FakeClock()
        self.window_flag = True
        self.windows: list[WindowInfo] = []
        self.controls: dict[int, list[ControlInfo]] = {}
        self.calls: list[tuple] = []
        self.open_files: list[tuple[str, str]] = []
        self.open_result = True
        self.label_on_open = True
        self.polls_until_label = 0
        self._pending_label: int | None = None
        self.show_dialog = True
        self.polls_until_dialog = 0
        self._pending_dialog: int | None = None
        self.dialog_title = "인쇄"
        self.dialog_class = "#32770"
        self.dialog_closes = True
        self.default_printer = "TSC TTP-244 Pro_소"
        self.default_printer_changeable = True
        self.combo_items = ["TSC TTP-244 Pro_소", "TSC TTP-244 Pro_대"]
        self.combo_text = "TSC TTP-244 Pro_소"
        self.combo_select_works = True
        self.copies_edit = True
        self.copies_text = "1"
        self.set_text_works = True
        self.print_button = True
        self.print_button_text = "인쇄(&P)"
        self.button_click_works = True
        self.enter_works = True
        self.spool_count: int | None = None
        self.raise_on_list = False
        self._dialog_count = 0
        self.label_title_without_filename = False
        #: BarTender 창 안 자식 창(MDI 문서 창)의 제목 — 있으면 그 글자로 파일을 알아본다.
        self.label_doc_text: str | None = None
        #: 열기를 하면 라벨이 창 안 자식 창으로 열리는 것으로 흔내 낸다.
        self.open_sets_doc_text = False

    # --- BartenderUi -------------------------------------------------------
    def is_windows(self) -> bool:
        return self.window_flag

    def now(self) -> float:
        return self.clock.monotonic()

    def sleep(self, seconds: float) -> None:
        self.clock.sleep(seconds)

    def label_window(self, title: str | None = None) -> WindowInfo:
        if title is None:
            if self.label_title_without_filename:
                title = "TSC Special Edition BarTender"
            else:
                title = f"TSC Special Edition BarTender - [{self.filename}]"
        return WindowInfo(
            hwnd=self.LABEL_HWND,
            title=title,
            class_name="BarTenderMain",
            pid=self.PID,
            visible=True,
            process_name="bartend.exe",
        )

    def dialog_window(self) -> WindowInfo:
        return WindowInfo(
            hwnd=self.DIALOG_HWND,
            title=self.dialog_title,
            class_name=self.dialog_class,
            pid=self.PID,
            visible=True,
            process_name="bartend.exe",
        )

    def _build_controls(self) -> list[ControlInfo]:
        combo_text = self.combo_text
        if self._dialog_count > 1 and self.default_printer in self.combo_items:
            combo_text = self.default_printer
        controls = [
            ControlInfo(hwnd=250, class_name="Static", text="프린터:", ctrl_id=1101, left=20, top=40, right=70, bottom=60),
            ControlInfo(
                hwnd=self.COMBO_HWND, class_name="ComboBox", text=combo_text, ctrl_id=1200,
                left=80, top=38, right=340, bottom=60, items=tuple(self.combo_items),
            ),
            ControlInfo(hwnd=251, class_name="Static", text="매수", ctrl_id=1102, left=20, top=100, right=60, bottom=120),
        ]
        if self.copies_edit:
            controls.append(
                ControlInfo(
                    hwnd=self.EDIT_HWND, class_name="Edit", text=self.copies_text, ctrl_id=1300,
                    left=80, top=100, right=150, bottom=120,
                )
            )
        if self.print_button:
            controls.append(
                ControlInfo(
                    hwnd=self.PRINT_HWND, class_name="Button", text=self.print_button_text,
                    ctrl_id=1, left=280, top=160, right=370, bottom=185, default_button=True,
                )
            )
        controls.append(
            ControlInfo(hwnd=self.CANCEL_HWND, class_name="Button", text="취소", ctrl_id=2, left=380, top=160, right=470, bottom=185)
        )
        return controls

    _dialog_count = 0

    def _open_dialog(self) -> None:
        self._dialog_count += 1
        self.windows.append(self.dialog_window())
        self.controls[self.DIALOG_HWND] = self._build_controls()

    def _close_dialog(self) -> None:
        self.windows = [w for w in self.windows if w.hwnd != self.DIALOG_HWND]

    def list_windows(self) -> list[WindowInfo]:
        if self.raise_on_list:
            raise RuntimeError("창 목록을 읽다 실패")
        if self._pending_label is not None:
            if self._pending_label <= 0:
                self._pending_label = None
                if self.label_on_open:
                    self.windows.append(self.label_window())
            else:
                self._pending_label -= 1
        if self._pending_dialog is not None:
            if self._pending_dialog <= 0:
                self._pending_dialog = None
                self._open_dialog()
            else:
                self._pending_dialog -= 1
        return list(self.windows)

    def child_controls(self, hwnd: int) -> list[ControlInfo]:
        if int(hwnd) == self.LABEL_HWND and self.label_doc_text:
            return [
                ControlInfo(hwnd=self.LABEL_HWND + 40, class_name="MDIClient", text=""),
                ControlInfo(
                    hwnd=self.LABEL_HWND + 41, class_name="BarTenderDoc", text=self.label_doc_text
                ),
            ]
        return list(self.controls.get(int(hwnd), []))

    def child_window_titles(self, hwnd: int) -> list[str]:
        """실제 Win32Ui 처럼 GetWindowTextW 로 읽은 자식 창 제목(캡션)을 돌려준다."""
        if int(hwnd) == self.LABEL_HWND and self.label_doc_text:
            return ["", self.label_doc_text]
        return []

    def open_file(self, exe: str, path: Path) -> bool:
        self.calls.append(("open_file", exe, str(path)))
        self.open_files.append((str(exe), str(path)))
        if not self.open_result:
            return False
        if self.open_sets_doc_text:
            self.label_doc_text = f"{Path(str(path)).name} - 라벨"
        self._pending_label = int(self.polls_until_label)
        return True

    def bring_to_front(self, hwnd: int) -> bool:
        self.calls.append(("bring_to_front", int(hwnd)))
        return True

    def send_ctrl_p(self, hwnd: int) -> bool:
        self.calls.append(("send_ctrl_p", int(hwnd)))
        if self.show_dialog:
            self._pending_dialog = int(self.polls_until_dialog)
        return True

    def send_enter(self, hwnd: int) -> bool:
        self.calls.append(("send_enter", int(hwnd)))
        if self.enter_works and self.dialog_closes:
            self._close_dialog()
        return True

    def send_escape(self, hwnd: int) -> bool:
        self.calls.append(("send_escape", int(hwnd)))
        self._close_dialog()
        return True

    def _control(self, hwnd: int) -> ControlInfo | None:
        for controls in self.controls.values():
            for control in controls:
                if control.hwnd == int(hwnd):
                    return control
        return None

    def select_combo_text(self, hwnd: int, text: str) -> bool:
        self.calls.append(("select_combo_text", int(hwnd), str(text)))
        if not self.combo_select_works:
            return False
        combo = self._control(hwnd)
        if combo is None:
            return False
        index = win_print.find_combo_index(combo.items, text)
        if index is None:
            return False
        combo.text = combo.items[index]
        return True

    def set_text(self, hwnd: int, text: str) -> bool:
        self.calls.append(("set_text", int(hwnd), str(text)))
        if not self.set_text_works:
            return False
        edit = self._control(hwnd)
        if edit is None:
            return False
        edit.text = str(text)
        return True

    def get_text(self, hwnd: int) -> str:
        control = self._control(hwnd)
        return control.text if control is not None else ""

    def click_button(self, hwnd: int) -> bool:
        self.calls.append(("click_button", int(hwnd)))
        if not self.button_click_works:
            return False
        if int(hwnd) == self.PRINT_HWND and self.dialog_closes:
            self._close_dialog()
        return True

    def is_window(self, hwnd: int) -> bool:
        return any(w.hwnd == int(hwnd) for w in self.windows)

    def get_default_printer(self) -> str:
        return self.default_printer

    def set_default_printer(self, name: str) -> bool:
        self.calls.append(("set_default_printer", str(name)))
        if not self.default_printer_changeable:
            return False
        self.default_printer = str(name)
        return True

    def spool_job_count(self, printer: str) -> int | None:
        return self.spool_count

    # --- 검사 도우미 --------------------------------------------------------
    def action_names(self) -> list[str]:
        return [call[0] for call in self.calls]

    def combo_value(self) -> str:
        combo = self._control(self.COMBO_HWND)
        return combo.text if combo is not None else ""

    def copies_value(self) -> str:
        edit = self._control(self.EDIT_HWND)
        return edit.text if edit is not None else ""


@pytest.fixture(autouse=True)
def reset_cache():
    win_print.clear_cache()
    yield
    win_print.clear_cache()


# ---------------------------------------------------------------------------
# 1. 에디션 감지
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "text",
    [
        "C:\\Program Files\\Seagull\\BarTender UltraLite\\bartend.exe",
        "TSC Special Edition BarTender",
        "TSC Special Edition BarTender - [구운채_양태_1kg.btw]",
        "BarTender ULTRALITE",
        "바텐더 울트라라이트",
        "ProductName=BarTender UltraLite",
    ],
)
def test_is_ultralite_text_detects_markers(text):
    assert win_print.is_ultralite_text(text) is True


@pytest.mark.parametrize(
    "text",
    [
        "",
        None,
        "C:\\Program Files\\Seagull\\BarTender Suite\\bartend.exe",
        "BarTender - [구운채_양태_1kg.btw]",
        "TSC TTP-244 Pro_대",
    ],
)
def test_is_ultralite_text_ignores_normal_text(text):
    assert win_print.is_ultralite_text(text) is False


def test_detect_edition_from_exe_path(tmp_path):
    exe = tmp_path / "BarTender UltraLite" / "bartend.exe"
    info = win_print.detect_bartender_edition(
        str(exe), version_provider=lambda path: [], windows_provider=lambda: []
    )
    assert info.ultralite is True
    assert bool(info) is True
    assert any("경로" in line for line in info.evidence)


def test_detect_edition_from_version_strings(tmp_path):
    exe = tmp_path / "bartend.exe"
    exe.write_bytes(b"MZ")
    info = win_print.detect_bartender_edition(
        str(exe),
        version_provider=lambda path: ["ProductName=BarTender", "FileDescription=TSC Special Edition BarTender"],
        windows_provider=lambda: [],
    )
    assert info.ultralite is True
    assert any("버전 정보" in line for line in info.evidence)


def test_detect_edition_from_running_window_title(tmp_path):
    exe = tmp_path / "bartend.exe"
    exe.write_bytes(b"MZ")
    windows = [
        WindowInfo(hwnd=1, title="메모장", class_name="Notepad", pid=10, visible=True),
        WindowInfo(hwnd=2, title="TSC Special Edition BarTender", class_name="Bartender", pid=20, visible=True),
    ]
    info = win_print.detect_bartender_edition(
        str(exe), version_provider=lambda path: [], windows_provider=lambda: windows
    )
    assert info.ultralite is True
    assert any("실행 중인 창" in line for line in info.evidence)


def test_detect_edition_from_window_process_name(tmp_path):
    windows = [
        WindowInfo(hwnd=3, title="UltraLite - 라벨", class_name="Whatever", pid=20, visible=True, process_name="bartend.exe"),
    ]
    info = win_print.detect_bartender_edition(
        str(tmp_path / "bartend.exe"), version_provider=lambda path: [], windows_provider=lambda: windows
    )
    assert info.ultralite is True


def test_detect_edition_false_for_standard_bartender(tmp_path):
    exe = tmp_path / "Seagull" / "BarTender Suite" / "bartend.exe"
    windows = [WindowInfo(hwnd=2, title="BarTender - [라벨.btw]", class_name="Bartender", pid=20, visible=True)]
    info = win_print.detect_bartender_edition(
        str(exe),
        version_provider=lambda path: ["ProductName=BarTender", "FileDescription=BarTender"],
        windows_provider=lambda: windows,
    )
    assert info.ultralite is False
    assert info.evidence == []
    assert bool(info) is False


def test_detect_edition_uses_find_bartender_when_exe_missing(monkeypatch, tmp_path):
    exe = tmp_path / "BarTender UltraLite" / "bartend.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"MZ")
    monkeypatch.setattr(win_print, "find_bartender", lambda refresh=False: str(exe))
    assert win_print.is_ultralite_detected() is True


def test_detect_edition_provider_errors_are_swallowed(tmp_path):
    def broken(path):
        raise OSError("버전 정보 없음")

    def broken_windows():
        raise RuntimeError("창 목록 실패")

    info = win_print.detect_bartender_edition(
        str(tmp_path / "bartend.exe"), version_provider=broken, windows_provider=broken_windows
    )
    assert info.ultralite is False


# ---------------------------------------------------------------------------
# 2. 순수 매칭 도우미 (창 · 컨트롤)
# ---------------------------------------------------------------------------
def test_window_title_has_filename_with_and_without_extension():
    assert win_print.window_title_has_filename("TSC Special Edition BarTender - [구운채_양태_1kg.btw]", "구운채_양태_1kg.btw")
    assert win_print.window_title_has_filename("구운채_양태_1KG — BarTender", "구운채_양태_1kg.btw")
    assert not win_print.window_title_has_filename("BarTender", "구운채_양태_1kg.btw")
    assert not win_print.window_title_has_filename("", "a.btw")


def test_find_label_window_skips_dialogs_invisible_and_self_pid():
    windows = [
        WindowInfo(hwnd=1, title="라벨.btw - 대화상자", class_name="#32770", pid=50, visible=True),
        WindowInfo(hwnd=2, title="라벨.btw - 숨은 창", class_name="Bartender", pid=50, visible=False),
        WindowInfo(hwnd=3, title="라벨.btw - 나", class_name="Qt", pid=999, visible=True),
        WindowInfo(hwnd=4, title="TSC Special Edition BarTender - 라벨.btw", class_name="Bartender", pid=50, visible=True),
    ]
    found = win_print.find_label_window(windows, "라벨.btw", exclude_pid=999)
    assert found is not None and found.hwnd == 4


def test_find_label_window_requires_bartender_title_or_process():
    windows = [WindowInfo(hwnd=5, title="라벨.btw - 메모장", class_name="Notepad", pid=50, visible=True)]
    assert win_print.find_label_window(windows, "라벨.btw") is None
    windows = [WindowInfo(hwnd=6, title="라벨.btw", class_name="Other", pid=50, visible=True, process_name="bartend.exe")]
    assert win_print.find_label_window(windows, "라벨.btw").hwnd == 6


class _ChildTextUi:
    """자식 컨트롤 제목만 돌려주는 가짜 창 조작기."""

    def __init__(self, texts: list[str], error: Exception | None = None) -> None:
        self.texts = texts
        self.error = error
        self.seen: list[int] = []

    def child_controls(self, hwnd: int):
        self.seen.append(int(hwnd))
        if self.error is not None:
            raise self.error
        return (
            [ControlInfo(hwnd=hwnd * 10 + i, class_name="BarTenderDoc", text=text) for i, text in enumerate(self.texts)]
            + [ControlInfo(hwnd=hwnd * 10 + 90, class_name="MDIClient", text="")]
        )


def test_find_label_window_matches_mdi_child_title():
    """최상위 창 제목이 그대로여도 자식 창(MDI 문서) 제목에 파일 이름이 있으면 그 창을 찾는다."""
    filename = "황태채_300g_명성.btw"
    windows = [
        WindowInfo(
            hwnd=100,
            title="TSC Special Edition BarTender",
            class_name="BarTenderMain",
            pid=5000,
            visible=True,
            process_name="bartend.exe",
        )
    ]
    # ui 가 없으면 제목만 본다
    assert win_print.find_label_window(windows, filename) is None
    ui = _ChildTextUi(["", f"{filename} - 라벨"])
    found = win_print.find_label_window(windows, filename, ui=ui)
    assert found is not None and found.hwnd == 100
    assert ui.seen == [100]


def test_find_label_window_ignores_other_child_titles_and_errors():
    filename = "황태채_300g_명성.btw"
    windows = [
        WindowInfo(
            hwnd=100,
            title="TSC Special Edition BarTender",
            class_name="BarTenderMain",
            pid=5000,
            visible=True,
            process_name="bartend.exe",
        )
    ]
    assert win_print.find_label_window(windows, filename, ui=_ChildTextUi(["다른라벨.btw"])) is None
    broken = _ChildTextUi([], error=RuntimeError("창이 그 사이 닫힘"))
    assert win_print.find_label_window(windows, filename, ui=broken) is None


class _ChildTitleUi:
    """``child_window_titles``(GetWindowTextW)만 가진 가짜 창 조작기."""

    def __init__(self, titles: list[str]) -> None:
        self.titles = titles

    def child_window_titles(self, hwnd: int) -> list[str]:
        return list(self.titles)

    def child_controls(self, hwnd: int):
        raise AssertionError("child_window_titles 가 있으면 컨트롤 내용까지 읽지 않는다")


def test_find_label_window_prefers_child_window_captions():
    """다른 프로세스 창도 읽히는 GetWindowTextW 쪽으로 자식 창 제목을 본다."""
    filename = "황태채_300g_명성.btw"
    windows = [
        WindowInfo(
            hwnd=100,
            title="TSC Special Edition BarTender",
            class_name="BarTenderMain",
            pid=5000,
            visible=True,
            process_name="bartend.exe",
        )
    ]
    assert win_print.find_label_window(windows, filename, ui=_ChildTitleUi(["", filename])).hwnd == 100
    assert win_print.find_label_window(windows, filename, ui=_ChildTitleUi(["다른라벨.btw"])) is None


def test_find_print_dialog_picks_new_dialog_of_same_process():
    main = WindowInfo(hwnd=100, title="BT - a.btw", class_name="Main", pid=50, visible=True)
    existing = WindowInfo(hwnd=101, title="시작", class_name="#32770", pid=50, visible=True)
    dialog = WindowInfo(hwnd=200, title="인쇄", class_name="#32770", pid=50, visible=True)
    other_process = WindowInfo(hwnd=201, title="Print", class_name="#32770", pid=99, visible=True)
    hidden = WindowInfo(hwnd=202, title="인쇄", class_name="#32770", pid=50, visible=False)
    found = win_print.find_print_dialog([main, existing, dialog, other_process, hidden], 100, 50, known_hwnds={101})
    assert found is not None and found.hwnd == 200


def test_find_print_dialog_matches_english_title():
    main = WindowInfo(hwnd=100, title="BT - a.btw", class_name="Main", pid=50, visible=True)
    dialog = WindowInfo(hwnd=200, title="Print Document", class_name="Dialog", pid=50, visible=True)
    found = win_print.find_print_dialog([main, dialog], 100, 50, known_hwnds={100})
    assert found is not None and found.hwnd == 200


def test_find_combo_index_exact_startswith_substring():
    items = ["OneNote", "TSC TTP-244 Pro_소", "TSC TTP-244 Pro_대"]
    assert win_print.find_combo_index(items, "TSC TTP-244 Pro_대") == 2
    assert win_print.find_combo_index(items, "tsc ttp-244 pro_소") == 1
    assert win_print.find_combo_index(items, "TSC TTP-244") == 1
    assert win_print.find_combo_index(items, "TSC TTP-244 Pro_대 (복사본)") == 2
    assert win_print.find_combo_index(items, "없는 프린터") is None
    assert win_print.find_combo_index(items, "") is None


def test_choose_printer_combo_skips_invisible_and_disabled():
    controls = [
        ControlInfo(hwnd=1, class_name="ComboBox", items=("TSC TTP-244 Pro_대",), visible=False),
        ControlInfo(hwnd=2, class_name="ComboBox", items=("TSC TTP-244 Pro_대",), enabled=False),
        ControlInfo(hwnd=3, class_name="ComboBox", items=("OneNote",)),
        ControlInfo(hwnd=4, class_name="ComboBox", items=("TSC TTP-244 Pro_소", "TSC TTP-244 Pro_대")),
    ]
    combo = win_print.choose_printer_combo(controls, "TSC TTP-244 Pro_대")
    assert combo is not None and combo.hwnd == 4


def test_choose_printer_combo_matches_current_text_even_without_items():
    controls = [ControlInfo(hwnd=7, class_name="ComboBox", text="Zebra ZD421", items=())]
    combo = win_print.choose_printer_combo(controls, "Zebra ZD421")
    assert combo is not None and combo.hwnd == 7


def test_choose_copies_edit_uses_label_next_to_it():
    controls = [
        ControlInfo(hwnd=1, class_name="Static", text="매수", left=10, top=100, right=40, bottom=120),
        ControlInfo(hwnd=2, class_name="Edit", text="1", left=50, top=100, right=100, bottom=120),
        ControlInfo(hwnd=3, class_name="Static", text="시작 위치", left=10, top=200, right=60, bottom=220),
        ControlInfo(hwnd=4, class_name="Edit", text="1", left=70, top=200, right=120, bottom=220),
    ]
    edit = win_print.choose_copies_edit(controls, 3)
    assert edit is not None and edit.hwnd == 2


def test_choose_copies_edit_falls_back_to_numeric_edit_only_when_copies_gt_one():
    controls = [
        ControlInfo(hwnd=1, class_name="Edit", text="0", left=10, top=10, right=50, bottom=30),
        ControlInfo(hwnd=2, class_name="Edit", text="1", left=60, top=10, right=100, bottom=30),
    ]
    # 매수 > 1 이면 숫자 칸 중 '1' 이 든 칸을 고른다.
    edit = win_print.choose_copies_edit(controls, 2)
    assert edit is not None and edit.hwnd == 2
    # 매수 == 1 이면 글자 없는 곳의 숫자 칸은 건드리지 않는다.
    assert win_print.choose_copies_edit(controls, 1) is None


def test_choose_copies_edit_single_unlabelled_edit_when_copies_gt_one():
    controls = [ControlInfo(hwnd=9, class_name="Edit", text="", left=10, top=10, right=50, bottom=30)]
    assert win_print.choose_copies_edit(controls, 1) is None
    edit = win_print.choose_copies_edit(controls, 4)
    assert edit is not None and edit.hwnd == 9


def test_choose_copies_edit_ignores_hidden_or_disabled():
    controls = [
        ControlInfo(hwnd=1, class_name="Static", text="매수", left=10, top=100, right=40, bottom=120),
        ControlInfo(hwnd=2, class_name="Edit", text="1", left=50, top=100, right=100, bottom=120, visible=False),
        ControlInfo(hwnd=3, class_name="Edit", text="1", left=50, top=100, right=100, bottom=120, enabled=False),
    ]
    assert win_print.choose_copies_edit(controls, 3) is None


def test_choose_print_button_skips_cancel_and_prefers_default():
    controls = [
        ControlInfo(hwnd=1, class_name="Button", text="인쇄 미리보기"),
        ControlInfo(hwnd=2, class_name="Button", text="취소"),
        ControlInfo(hwnd=3, class_name="Button", text="인쇄(&P)", default_button=False),
        ControlInfo(hwnd=4, class_name="Button", text="인쇄(&P)", default_button=True),
        ControlInfo(hwnd=5, class_name="Button", text="&Print"),
    ]
    button = win_print.choose_print_button(controls)
    assert button is not None and button.hwnd == 4
    assert win_print.choose_print_button([control for control in controls if control.hwnd != 4]).hwnd == 3
    english = [ControlInfo(hwnd=6, class_name="Button", text="&Print")]
    assert win_print.choose_print_button(english).hwnd == 6


def test_choose_print_button_none_when_only_cancel():
    controls = [ControlInfo(hwnd=1, class_name="Button", text="취소"), ControlInfo(hwnd=2, class_name="Button", text="닫기")]
    assert win_print.choose_print_button(controls) is None


# ---------------------------------------------------------------------------
# 3. /P 명령이 조용히 무시됐는지 판별
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "elapsed,jobs_before,jobs_after,windows_before,windows_after,expected",
    [
        (0.3, 0, 0, ("100:BT",), ("100:BT",), True),      # 빨리 끝 + 변화 없음 → 무시됨
        (0.3, 0, 1, ("100:BT",), ("100:BT",), False),     # 스풀러 작업이 늘어남 → 정상
        (0.3, 0, 0, ("100:BT",), ("100:BT", "200:인쇄"), False),  # 창이 바뀜 → 정상
        (0.3, None, None, None, None, False),             # 지켜볼 수단 없음 → 판단 보류
        (1.5, 0, 0, ("100:BT",), ("100:BT",), False),     # 오래 걸림 → 정상
        (0.3, None, None, ("100:BT",), ("100:BT",), True),
        (0.3, 0, 0, None, None, True),
    ],
)
def test_command_looks_ignored(elapsed, jobs_before, jobs_after, windows_before, windows_after, expected):
    assert (
        win_print.command_looks_ignored(elapsed, jobs_before, jobs_after, windows_before, windows_after)
        is expected
    )


def test_print_label_flags_command_ignored_when_nothing_happened(tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")
    monkeypatch.setattr(win_print, "SILENT_PROBE_SECONDS", 0.0)
    monkeypatch.setattr(win_print, "_spool_job_count", lambda printer: 0)
    monkeypatch.setattr(win_print, "_bartender_window_signature", lambda: ("100:BT",))
    result = win_print.print_label(
        label,
        "TSC TTP-244 Pro_대",
        2,
        bartend_path="bartend.exe",
        runner=lambda command: (0, ""),
        verify_ignored=True,
    )
    assert result.ok is False
    assert result.reason == "command_ignored"
    assert "무시" in result.message or "UltraLite" in result.message
    assert result.returncode == 0


def test_print_label_ok_when_spooler_job_increases(tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")
    monkeypatch.setattr(win_print, "SILENT_PROBE_SECONDS", 0.0)
    counts = iter([0, 1, 1, 1])
    monkeypatch.setattr(win_print, "_spool_job_count", lambda printer: next(counts, 1))
    monkeypatch.setattr(win_print, "_bartender_window_signature", lambda: ("100:BT",))
    result = win_print.print_label(
        label, "P", 1, bartend_path="bartend.exe", runner=lambda command: (0, ""), verify_ignored=True
    )
    assert result.ok is True


def test_print_label_ok_when_window_changes(tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")
    monkeypatch.setattr(win_print, "SILENT_PROBE_SECONDS", 0.0)
    signatures = iter([("100:BT",), ("100:BT", "200:인쇄")])
    monkeypatch.setattr(win_print, "_spool_job_count", lambda printer: 0)
    monkeypatch.setattr(win_print, "_bartender_window_signature", lambda: next(signatures, ("100:BT", "200:인쇄")))
    result = win_print.print_label(
        label, "P", 1, bartend_path="bartend.exe", runner=lambda command: (0, ""), verify_ignored=True
    )
    assert result.ok is True


def test_print_label_ok_when_no_probes_available(tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")
    monkeypatch.setattr(win_print, "SILENT_PROBE_SECONDS", 0.0)
    monkeypatch.setattr(win_print, "_spool_job_count", lambda printer: None)
    monkeypatch.setattr(win_print, "_bartender_window_signature", lambda: None)
    result = win_print.print_label(
        label, "P", 1, bartend_path="bartend.exe", runner=lambda command: (0, ""), verify_ignored=True
    )
    assert result.ok is True


def test_print_label_slow_command_is_not_flagged(tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")
    clock = FakeClock()

    def fake_runner(command):
        clock.now += 1.2  # 1초 넘게 걸린 정상 인쇄
        return 0, ""

    monkeypatch.setattr(win_print, "time", clock)
    monkeypatch.setattr(win_print, "_spool_job_count", lambda printer: 0)
    monkeypatch.setattr(win_print, "_bartender_window_signature", lambda: ("100:BT",))
    result = win_print.print_label(
        label, "P", 1, bartend_path="bartend.exe", runner=fake_runner, verify_ignored=True
    )
    assert result.ok is True
    assert result.extra["elapsed"] >= 1.0


def test_print_label_injected_runner_skips_probe_by_default(tmp_path, monkeypatch):
    label = make_label(tmp_path, "호두.btw")

    def probe_should_not_run(printer):
        raise AssertionError("runner 를 바꿔 끼우면 무시 여부를 따지지 않는다")

    monkeypatch.setattr(win_print, "_spool_job_count", probe_should_not_run)
    monkeypatch.setattr(win_print, "_bartender_window_signature", probe_should_not_run)
    result = win_print.print_label(label, "P", 1, bartend_path="bartend.exe", runner=lambda command: (0, ""))
    assert result.ok is True


# ---------------------------------------------------------------------------
# 4. 창 모드 인쇄 흐름 (print_label_via_window) — FakeUi
# ---------------------------------------------------------------------------
def test_window_print_happy_path(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    result = win_print.print_label_via_window(
        label, "TSC TTP-244 Pro_대", 3, bartend_path=r"C:\BT\bartend.exe", ui=ui
    )
    assert result.ok is True
    assert result.reason == ""
    assert result.copies == 3
    assert result.message == "인쇄했습니다."
    assert result.extra["mode"] == "window_ui"
    assert result.extra["printer_method"] == "combo"
    assert result.extra["print_dialog"] == FakeUi.DIALOG_HWND
    assert ui.open_files == [(r"C:\BT\bartend.exe", str(label))]
    assert ui.combo_value() == "TSC TTP-244 Pro_대"
    assert ui.copies_value() == "3"
    assert ui.action_names().count("click_button") == 1
    assert ("click_button", FakeUi.PRINT_HWND) in ui.calls
    assert ("select_combo_text", FakeUi.COMBO_HWND, "TSC TTP-244 Pro_대") in ui.calls
    assert ("set_text", FakeUi.EDIT_HWND, "3") in ui.calls
    assert ("send_ctrl_p", FakeUi.LABEL_HWND) in ui.calls


def test_window_print_reuses_already_open_label(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.windows = [ui.label_window(title=f"{label.stem} - TSC Special Edition BarTender")]
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert ui.open_files == []  # 이미 열려 있어 다시 열지 않는다
    assert ("send_ctrl_p", FakeUi.LABEL_HWND) in ui.calls
    assert ui.copies_value() == "1"


def test_window_print_waits_until_label_window_appears(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.polls_until_label = 3
    ui.polls_until_dialog = 2
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert ui.clock.now > 0  # 기다렸다


def test_window_print_open_failed(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.open_result = False
    result = win_print.print_label_via_window(label, "P", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is False
    assert result.reason == "open_failed"


def test_window_print_label_window_never_appears(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.label_on_open = False
    result = win_print.print_label_via_window(
        label, "P", 1, bartend_path="bartend.exe", ui=ui, window_timeout=1.0
    )
    assert result.ok is False
    assert result.reason == "window_not_found"


def test_window_print_falls_back_to_newly_opened_main_window_without_filename(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.label_title_without_filename = True  # 창 제목에 파일 이름이 안 보이는 판
    result = win_print.print_label_via_window(
        label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui, window_timeout=1.0
    )
    assert result.ok is True
    assert result.extra["label_window"] == FakeUi.LABEL_HWND


def test_window_print_accepts_single_existing_bartender_window_without_filename(tmp_path):
    """이미 켜져 있던 BarTender(MDI) 창 안에 라벨이 열린 경우 — 창이 하나뿐이면 그 창에서 인쇄한다."""
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.label_title_without_filename = True
    ui.label_on_open = False  # 새 최상위 창은 안 생긴다(기존 창 안 자식 창으로 열림)
    ui.windows = [ui.label_window()]  # 열기 전부터 있던 제목 없는 BarTender 창
    result = win_print.print_label_via_window(
        label, "P", 1, bartend_path="bartend.exe", ui=ui, window_timeout=1.0
    )
    assert result.ok is True
    assert result.extra["label_window"] == FakeUi.LABEL_HWND
    assert result.extra["label_window_via"] == "single_main_window"
    assert ("send_ctrl_p", FakeUi.LABEL_HWND) in ui.calls
    # 제목이 늦게 바뀌는지 한 번 더 기다렸다
    assert ui.clock.now >= win_print.LABEL_WINDOW_SETTLE_SECONDS


def test_window_print_finds_mdi_child_label_title_in_existing_window(tmp_path):
    """최상위 제목은 그대로여도 자식 창(MDI 문서) 제목에 파일 이름이 있으면 그 창으로 인쇄한다."""
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    ui = FakeUi(filename=label.name)
    ui.label_title_without_filename = True
    ui.label_on_open = False
    ui.windows = [ui.label_window()]
    ui.label_doc_text = f"[{label.name}] - 라벨"
    result = win_print.print_label_via_window(
        label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui, window_timeout=1.0
    )
    assert result.ok is True
    assert result.extra["label_window"] == FakeUi.LABEL_HWND
    assert result.extra["label_window_via"] == "already_open"
    assert ui.open_files == []  # 이미 그 라벨이 열려 있다 — 다시 열지 않는다


def test_window_print_detects_child_title_after_opening(tmp_path):
    """열기 뒤에 자식 창 제목으로 라벨을 알아보는 길 — 기다리지 않고 바로 찾는다."""
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    ui = FakeUi(filename=label.name)
    ui.label_title_without_filename = True
    ui.open_sets_doc_text = True
    result = win_print.print_label_via_window(
        label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui, window_timeout=1.0
    )
    assert result.ok is True
    assert result.extra["label_window_via"] == "title"
    assert ui.open_files == [(r"bartend.exe", str(label))]


def test_window_print_does_not_guess_between_two_untitled_windows(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.label_title_without_filename = True
    ui.label_on_open = False
    ui.windows = [
        ui.label_window(),  # 열기 전부터 있던 제목 없는 BarTender 창
        WindowInfo(
            hwnd=101,
            title="TSC Special Edition BarTender",
            class_name="BarTenderMain",
            pid=6000,
            visible=True,
            process_name="bartend.exe",
        ),
    ]
    result = win_print.print_label_via_window(
        label, "P", 1, bartend_path="bartend.exe", ui=ui, window_timeout=1.0
    )
    assert result.ok is False
    assert result.reason == "window_not_found"
    assert "send_ctrl_p" not in ui.action_names()



def test_window_print_dialog_never_appears(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.show_dialog = False
    result = win_print.print_label_via_window(
        label, "P", 1, bartend_path="bartend.exe", ui=ui, dialog_timeout=1.0
    )
    assert result.ok is False
    assert result.reason == "print_dialog_not_found"
    assert ("send_ctrl_p", FakeUi.LABEL_HWND) in ui.calls


def test_window_print_skips_combo_when_printer_already_selected(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.combo_text = "TSC TTP-244 Pro_대"
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert "select_combo_text" not in ui.action_names()
    assert result.extra["printer_method"] == "combo"


def test_window_print_printer_not_in_combo_but_is_default(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.combo_items = ["OneNote", "Microsoft Print to PDF"]
    ui.combo_text = "OneNote"
    ui.default_printer = "TSC TTP-244 Pro_대"
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert result.extra["printer_method"] == "default"
    assert "set_default_printer" not in ui.action_names()


def test_window_print_printer_fallback_changes_default_and_restores(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.combo_select_works = False  # 콤보박스 선택이 먹히지 않는다
    ui.default_printer = "TSC TTP-244 Pro_소"
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 2, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert result.extra["printer_method"] == "default"
    assert ("set_default_printer", "TSC TTP-244 Pro_대") in ui.calls
    assert ("send_escape", FakeUi.DIALOG_HWND) in ui.calls
    # 인쇄가 끝나면 원래 기본 프린터로 되돌린다.
    assert ui.default_printer == "TSC TTP-244 Pro_소"
    assert ui.calls[-1] == ("set_default_printer", "TSC TTP-244 Pro_소")
    assert ui.copies_value() == "2"


def test_window_print_printer_not_found(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.combo_items = ["OneNote"]
    ui.combo_text = "OneNote"
    ui.default_printer = "OneNote"
    ui.default_printer_changeable = False
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is False
    assert result.reason == "printer_not_found"
    assert "TSC TTP-244 Pro_대" in result.detail


def test_window_print_fallback_fails_when_dialog_cannot_reopen(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.combo_select_works = False
    ui.default_printer = "TSC TTP-244 Pro_소"

    original_send_ctrl_p = ui.send_ctrl_p
    state = {"count": 0}

    def send_ctrl_p_once(hwnd):
        state["count"] += 1
        if state["count"] == 1:
            return original_send_ctrl_p(hwnd)
        ui.calls.append(("send_ctrl_p", int(hwnd)))
        return True  # 두 번째 Ctrl+P 는 인쇄 창이 열리지 않음

    ui.send_ctrl_p = send_ctrl_p_once  # type: ignore[method-assign]
    result = win_print.print_label_via_window(
        label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui, dialog_timeout=1.0
    )
    assert result.ok is False
    assert result.reason == "printer_not_found"
    assert ui.default_printer == "TSC TTP-244 Pro_소"  # 실패해도 기본 프린터는 되돌린다


def test_window_print_copies_failed_when_no_edit_for_multiple_copies(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.copies_edit = False
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 3, bartend_path="bartend.exe", ui=ui)
    assert result.ok is False
    assert result.reason == "copies_failed"


def test_window_print_copies_one_without_edit_is_ok(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.copies_edit = False
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert "set_text" not in ui.action_names()


def test_window_print_copies_failed_when_text_does_not_stick(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.set_text_works = False
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 3, bartend_path="bartend.exe", ui=ui)
    assert result.ok is False
    assert result.reason == "copies_failed"


def test_window_print_fill_only_leaves_dialog_open(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    result = win_print.print_label_via_window(
        label, "TSC TTP-244 Pro_대", 2, bartend_path="bartend.exe", auto_click=False, ui=ui
    )
    assert result.ok is True
    assert result.extra["needs_confirm"] is True
    assert "인쇄 창을 열었습니다" in result.message
    assert "click_button" not in ui.action_names()
    assert ui.is_window(FakeUi.DIALOG_HWND) is True  # 인쇄 창이 열린 채로 남는다
    assert ui.copies_value() == "2"


def test_window_print_without_print_button_uses_enter(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.print_button = False
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert ("send_enter", FakeUi.DIALOG_HWND) in ui.calls
    assert "click_button" not in ui.action_names()


def test_window_print_click_failure_falls_back_to_enter(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.button_click_works = False
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert ("click_button", FakeUi.PRINT_HWND) in ui.calls
    assert ("send_enter", FakeUi.DIALOG_HWND) in ui.calls


def test_window_print_dialog_staying_open_is_print_not_started(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.dialog_closes = False
    result = win_print.print_label_via_window(
        label, "TSC TTP-244 Pro_대", 1, bartend_path="bartend.exe", ui=ui, close_timeout=1.0
    )
    assert result.ok is False
    assert result.reason == "print_not_started"


def test_window_print_validation_errors(tmp_path, monkeypatch):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    monkeypatch.setattr(win_print, "find_bartender", lambda refresh=False: None)
    missing = win_print.print_label_via_window(tmp_path / "없음.btw", "P", 1, bartend_path="bartend.exe", ui=ui)
    assert missing.reason == "missing_file"
    no_printer = win_print.print_label_via_window(label, "  ", 1, bartend_path="bartend.exe", ui=ui)
    assert no_printer.reason == "no_printer"
    ui.window_flag = False
    no_gui = win_print.print_label_via_window(label, "P", 1, bartend_path="bartend.exe", ui=ui)
    assert no_gui.reason == "no_gui"
    ui.window_flag = True
    no_bartender = win_print.print_label_via_window(label, "P", 1, bartend_path="", ui=ui)
    assert no_bartender.reason == "no_bartender"


def test_window_print_reuses_already_open_dialog(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.windows = [ui.label_window()]
    ui._open_dialog()  # 『프린터·수량만 채우고 인쇄 창 띄우기』로 열어 둔 인쇄 창
    result = win_print.print_label_via_window(label, "TSC TTP-244 Pro_대", 2, bartend_path="bartend.exe", ui=ui)
    assert result.ok is True
    assert "send_ctrl_p" not in ui.action_names()  # 새로 Ctrl+P  하지 않고 이미 열린 창을 채운다
    assert ui.combo_value() == "TSC TTP-244 Pro_대"
    assert ui.copies_value() == "2"


def test_window_print_ui_exception_becomes_ui_error(tmp_path):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    ui = FakeUi(filename=label.name)
    ui.raise_on_list = True
    result = win_print.print_label_via_window(label, "P", 1, bartend_path="bartend.exe", ui=ui)
    assert result.ok is False
    assert result.reason == "ui_error"
    assert "창 목록" in result.detail


# ---------------------------------------------------------------------------
# 5. 라벨 열기 — 탐색기 더블클릭(os.startfile) 먼저, /F= 는 그다음
# ---------------------------------------------------------------------------
def test_label_window_timeout_is_generous():
    """BarTender 첫 구동·네트워크 드라이브(N:) 라벨을 기다릴 수 있게 15초 이상 둔다."""
    assert win_print.LABEL_WINDOW_TIMEOUT_SECONDS >= 15.0


def test_open_label_file_uses_startfile_before_popen(tmp_path, monkeypatch):
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    monkeypatch.setattr(win_print, "is_windows", lambda: True)
    opened: list[str] = []
    monkeypatch.setattr(win_print.os, "startfile", lambda path: opened.append(str(path)), raising=False)

    def popen_should_not_run(*args, **kwargs):
        raise AssertionError("startfile 이 되면 /F= 로 또 띄우지 않는다")

    monkeypatch.setattr(win_print.subprocess, "Popen", popen_should_not_run)
    assert win_print.open_label_file(label, r"C:\BT\bartend.exe") is True
    assert opened == [str(label)]


def test_open_label_file_falls_back_to_slash_f(tmp_path, monkeypatch):
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    monkeypatch.setattr(win_print, "is_windows", lambda: True)

    def no_association(path):
        raise OSError("연결 프로그램 없음")

    monkeypatch.setattr(win_print.os, "startfile", no_association, raising=False)
    started: dict = {}

    def fake_popen(args, **kwargs):
        started["args"] = list(args)
        started["cwd"] = kwargs.get("cwd")
        return object()

    monkeypatch.setattr(win_print.subprocess, "Popen", fake_popen)
    assert win_print.open_label_file(label, r"C:\BT\bartend.exe") is True
    assert started["args"] == [r"C:\BT\bartend.exe", f"/F={label}"]
    assert started["cwd"] == str(label.parent)


def test_open_label_file_falls_back_to_found_bartender(tmp_path, monkeypatch):
    """실행 파일 경로를 안 줘도 — 탐색기 열기가 실패하면 찾아 둔 bartend.exe 로 연다."""
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    monkeypatch.setattr(win_print, "is_windows", lambda: True)
    monkeypatch.setattr(win_print, "find_bartender", lambda refresh=False: r"D:\Seagull\bartend.exe")

    def no_association(path):
        raise OSError("연결 프로그램 없음")

    monkeypatch.setattr(win_print.os, "startfile", no_association, raising=False)
    started: dict = {}
    monkeypatch.setattr(
        win_print.subprocess, "Popen", lambda args, **kwargs: started.setdefault("args", list(args))
    )
    assert win_print.open_label_file(label) is True
    assert started["args"][0] == r"D:\Seagull\bartend.exe"


def test_open_label_file_returns_false_when_nothing_opens(tmp_path, monkeypatch):
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    monkeypatch.setattr(win_print, "is_windows", lambda: True)
    monkeypatch.setattr(win_print, "find_bartender", lambda refresh=False: None)

    def no_association(path):
        raise OSError("연결 프로그램 없음")

    monkeypatch.setattr(win_print.os, "startfile", no_association, raising=False)
    assert win_print.open_label_file(label, r"C:\BT\bartend.exe") is False
    assert win_print.open_label_file(tmp_path / "없는파일.btw", r"C:\BT\bartend.exe") is False


def test_win32ui_open_file_uses_shared_opener(tmp_path, monkeypatch):
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    seen: list[tuple[str, str | None]] = []
    monkeypatch.setattr(
        win_print, "open_label_file", lambda path, exe=None: seen.append((str(path), exe)) or True
    )
    assert win_print.Win32Ui().open_file(r"C:\BT\bartend.exe", label) is True
    assert seen == [(str(label), r"C:\BT\bartend.exe")]


def test_open_in_bartender_uses_startfile_without_exe(tmp_path, monkeypatch):
    label = make_label(tmp_path, "황태채_300g_명성.btw")
    monkeypatch.setattr(win_print, "is_windows", lambda: True)
    opened: list[str] = []
    monkeypatch.setattr(win_print.os, "startfile", lambda path: opened.append(str(path)), raising=False)
    assert win_print.open_in_bartender(label) is True
    assert opened == [str(label)]



@pytest.mark.skipif(not win_print.is_windows(), reason="윈도우 전용 — 실제 ctypes 구조체·함수 모양 확인")
def test_win32ui_can_enumerate_windows_on_windows():
    ui = win_print.Win32Ui()
    assert ui.is_windows() is True
    windows = ui.list_windows()
    assert isinstance(windows, list)
    assert all(isinstance(window.hwnd, int) for window in windows)
    if windows:
        assert isinstance(ui.child_controls(windows[0].hwnd), list)
    assert ui.is_window(0) is False
    assert isinstance(ui.get_default_printer(), str)
    assert ui.spool_job_count("이런 프린터는 없다") is None



def test_print_path_routes_window_mode(tmp_path, monkeypatch):
    label = make_label(tmp_path, "구운채_양태_1kg.btw")
    seen = {}

    def fake_window(path, printer, copies=1, **kwargs):
        seen.update({"path": path, "printer": printer, "copies": copies, **kwargs})
        return win_print.PrintResult(path=str(path), ok=True, extra={"mode": "window_ui"})

    def fail_label(*args, **kwargs):
        raise AssertionError("window_mode 면 명령줄 인쇄를 쓰지 않는다")

    monkeypatch.setattr(win_print, "print_label_via_window", fake_window)
    monkeypatch.setattr(win_print, "print_label", fail_label)
    result = win_print.print_path(
        label, "TSC TTP-244 Pro_대", 2, bartend_path="bartend.exe", window_mode=True, auto_click=False
    )
    assert result.ok is True
    assert seen["copies"] == 2
    assert seen["auto_click"] is False
    assert seen["bartend_path"] == "bartend.exe"
    assert seen["ui"] is None


def test_print_path_window_mode_still_uses_shell_for_images(tmp_path):
    image = tmp_path / "사진.png"
    image.write_bytes(b"\x89PNG")
    shells: list[str] = []
    result = win_print.print_path(
        image,
        "P",
        1,
        window_mode=True,
        shell_runner=lambda path, printer: shells.append(path) or True,
    )
    assert result.ok is True
    assert shells == [str(image)]


# ---------------------------------------------------------------------------
# 5. 실패 안내 문구
# ---------------------------------------------------------------------------
def test_failure_hint_for_ignored_command_mentions_ultralite_and_window_mode():
    hint = win_print.failure_hint([win_print.PrintResult(path="a.btw", reason="command_ignored")])
    assert "UltraLite" in hint
    assert "TSC Special Edition" in hint
    assert "창 열어서 인쇄" in hint


def test_failure_hint_for_window_mode_reasons():
    reasons = ["window_not_found", "print_dialog_not_found", "printer_not_found", "copies_failed", "print_not_started", "ui_error", "open_failed"]
    hint = win_print.failure_hint([win_print.PrintResult(path="a.btw", reason=reason) for reason in reasons])
    assert "BarTender로 열기" in hint
    assert "프린터" in hint
    assert "매수" in hint
    assert "인쇄 버튼" in hint


def test_print_result_message_for_needs_confirm():
    result = win_print.PrintResult(path="a.btw", ok=True, extra={"needs_confirm": True})
    assert "인쇄 창" in result.message
    assert "인쇄 버튼" in result.message


# ---------------------------------------------------------------------------
# 6. 인쇄 창 (LabelPrintDialog) — 창 열어서 인쇄 옵션
# ---------------------------------------------------------------------------
def test_dialog_window_mode_unchecked_by_default(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=["P"], default_kind="large")
    try:
        assert dialog.window_mode_check.isChecked() is False
        assert dialog.fill_only_check.isEnabled() is False
        assert dialog.window_mode() is False
        assert dialog.auto_click() is True
        assert "UltraLite" in dialog.method_hint.text()
        assert "TSC Special Edition" in dialog.method_hint.text()
    finally:
        dialog.deleteLater()


def test_dialog_ultralite_auto_checks_window_mode(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=["P"], default_kind="large", ultralite=True)
    try:
        assert dialog.window_mode_check.isChecked() is True
        assert dialog.window_mode() is True
        assert dialog.fill_only_check.isEnabled() is True
        assert dialog.fill_only_check.isChecked() is False
        assert dialog.auto_click() is True
        assert "감지" in dialog.method_hint.text()
        assert "TSC Special Edition" in dialog.method_hint.text()
    finally:
        dialog.deleteLater()


def test_dialog_window_mode_toggle_enables_fill_only(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=["P"], default_kind="large")
    try:
        dialog.window_mode_check.setChecked(True)
        assert dialog.fill_only_check.isEnabled() is True
        assert dialog.window_mode() is True
        dialog.fill_only_check.setChecked(True)
        assert dialog.auto_click() is False
        dialog.window_mode_check.setChecked(False)
        assert dialog.fill_only_check.isEnabled() is False
    finally:
        dialog.deleteLater()


def test_dialog_window_mode_and_auto_click_from_settings(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=["P"], default_kind="large", window_mode=True, auto_click=False)
    try:
        assert dialog.window_mode_check.isChecked() is True
        assert dialog.fill_only_check.isChecked() is True
        assert dialog.window_mode() is True
        assert dialog.auto_click() is False
    finally:
        dialog.deleteLater()


def test_dialog_accept_still_requires_printer(qapp, tmp_path):
    label = make_label(tmp_path, "호두.btw")
    dialog = LabelPrintDialog([label], printers=[], default_kind="large", ultralite=True)
    try:
        dialog.show()
        qapp.processEvents()
        dialog.accept_print()
        assert dialog.result() != QDialog.DialogCode.Accepted
        assert dialog.window_mode() is True
    finally:
        dialog.close()
        dialog.deleteLater()


# ---------------------------------------------------------------------------
# 7. 설정 저장 (store)
# ---------------------------------------------------------------------------
def test_store_label_window_mode_roundtrip(config_home):
    store = TabStore()
    assert store.get_label_window_mode() is False
    assert store.get_label_window_auto_click() is True
    store.set_label_window_mode(True)
    store.set_label_window_auto_click(False)
    reloaded = TabStore()
    assert reloaded.get_label_window_mode() is True
    assert reloaded.get_label_window_auto_click() is False
    reloaded.set_label_window_mode(False)
    reloaded.set_label_window_auto_click(True)
    assert TabStore().get_label_window_mode() is False
    assert TabStore().get_label_window_auto_click() is True


def test_store_bool_parsing_is_forgiving(config_home):
    store = TabStore()
    store.set_setting("label_window_mode", "yes")
    assert store.get_label_window_mode() is True
    store.set_setting("label_window_auto_click", "0")
    assert store.get_label_window_auto_click() is False
    store.set_setting("label_window_mode", "이상한 값")
    assert store.get_label_window_mode() is False


# ---------------------------------------------------------------------------
# 8. 탐색기 연결 (MainWindow) — UltraLite 감지 · 창 모드 · 재시도
# ---------------------------------------------------------------------------
def select_file(window: MainWindow, *paths: Path) -> None:
    tree = window.file_list
    tree.clearSelection()
    wanted = {str(path) for path in paths}
    for index in range(tree.topLevelItemCount()):
        item = tree.topLevelItem(index)
        entry = getattr(item, "entry", None)
        if entry is not None and str(entry.path) in wanted:
            item.setSelected(True)


def wait_print(window: MainWindow, timeout: float = 5.0) -> bool:
    from PySide6.QtWidgets import QApplication

    app = QApplication.instance()
    deadline = time.time() + timeout
    while time.time() < deadline:
        if app is not None:
            app.processEvents()
        if window._print_worker is None:
            if app is not None:
                app.processEvents()
            return True
        time.sleep(0.01)
    return False


class FakeDialog:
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
        self.large_printer = large_printer or "큰프린터"
        self.small_printer = small_printer or "작은프린터"
        self.printers = list(printers or [])
        self.default_kind = default_kind
        self.ultralite = bool(ultralite)
        self.window_mode_default = bool(window_mode)
        self.auto_click_default = bool(auto_click)
        self.copy_count = 1
        self.kind = default_kind
        self._window_mode = bool(ultralite or window_mode)
        self._auto_click = bool(auto_click)
        FakeDialog.instances.append(self)

    def exec(self):
        return QDialog.DialogCode.Accepted

    def selected_kind(self) -> str:
        return self.kind

    def chosen_printer(self) -> str:
        return self.small_printer if self.kind == "small" else self.large_printer

    def window_mode(self) -> bool:
        return self._window_mode

    def auto_click(self) -> bool:
        return self._auto_click


@pytest.fixture
def fake_dialogs(monkeypatch):
    FakeDialog.instances = []
    monkeypatch.setattr("folder_tab_explorer.widgets.LabelPrintDialog", FakeDialog)
    return FakeDialog


def test_print_dialog_gets_ultralite_detection(window, tree, monkeypatch, fake_dialogs):
    label = make_label(tree, "구운채_양태_1kg.btw")
    window.refresh()
    select_file(window, label)
    monkeypatch.setattr(
        win_print, "detect_bartender_edition", lambda *args, **kwargs: win_print.EditionInfo(True, ["창: TSC Special Edition"])
    )
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터", "작은프린터"])
    printed: list[dict] = []
    monkeypatch.setattr(
        win_print,
        "print_path",
        lambda path, printer, copies=1, **kwargs: printed.append(kwargs) or win_print.PrintResult(path=str(path), ok=True),
    )
    assert window.print_selected_labels() is True
    dialog = FakeDialog.instances[0]
    assert dialog.ultralite is True
    # 저장된 설정은 아직 아니어도, UltraLite 가 감지되면 인쇄 창이 '창 열어서 인쇄'를 자동으로 골라 둔다.
    assert dialog.window_mode_default is False
    assert dialog._window_mode is True
    assert wait_print(window) is True
    assert printed and printed[0]["window_mode"] is True
    assert window.store.get_label_window_mode() is True


def test_print_dialog_uses_saved_window_mode_and_auto_click(window, tree, monkeypatch, fake_dialogs):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select_file(window, label)
    window.store.set_label_window_mode(True)
    window.store.set_label_window_auto_click(False)
    monkeypatch.setattr(win_print, "detect_bartender_edition", lambda *args, **kwargs: win_print.EditionInfo())
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터"])
    monkeypatch.setattr(
        win_print, "print_path", lambda path, printer, copies=1, **kwargs: win_print.PrintResult(path=str(path), ok=True)
    )
    window.print_selected_labels()
    dialog = FakeDialog.instances[0]
    assert dialog.ultralite is False
    assert dialog.window_mode_default is True
    assert dialog.auto_click_default is False
    assert dialog._auto_click is False
    assert wait_print(window) is True


def test_print_dialog_saves_window_choice_and_passes_to_worker(window, tree, monkeypatch, fake_dialogs):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select_file(window, label)
    monkeypatch.setattr(win_print, "detect_bartender_edition", lambda *args, **kwargs: win_print.EditionInfo())
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터"])
    captured: list[dict] = []

    def fake_print(path, printer, copies=1, **kwargs):
        captured.append({"path": str(path), "printer": printer, "copies": copies, **kwargs})
        return win_print.PrintResult(path=str(path), ok=True, printer=printer, copies=copies)

    monkeypatch.setattr(win_print, "print_path", fake_print)

    original_exec = FakeDialog.exec

    def accept_with_fill_only(self):
        self._window_mode = True
        self._auto_click = False
        return original_exec(self)

    monkeypatch.setattr(FakeDialog, "exec", accept_with_fill_only)
    assert window.print_selected_labels() is True
    assert wait_print(window) is True
    assert window.store.get_label_window_mode() is True
    assert window.store.get_label_window_auto_click() is False
    assert captured and captured[0]["window_mode"] is True
    assert captured[0]["auto_click"] is False
    assert window.last_print_request["window_mode"] is True
    assert window.last_print_request["auto_click"] is False


def test_worker_passes_window_mode_to_print_path(window, monkeypatch):
    label = make_label(Path(window.current_dir), "라벨.btw")
    captured: list[dict] = []
    monkeypatch.setattr(
        win_print,
        "print_path",
        lambda path, printer, copies=1, **kwargs: captured.append(kwargs) or win_print.PrintResult(path=str(path), ok=True),
    )
    assert window.start_label_print([label], "TSC TTP-244 Pro_대", 2, window_mode=True, auto_click=False) is True
    assert wait_print(window) is True
    assert captured[0]["window_mode"] is True
    assert captured[0]["auto_click"] is False
    assert captured[0]["show_dialog"] is False


def test_status_message_for_fill_only_print(window, tree, monkeypatch, fake_dialogs):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select_file(window, label)
    monkeypatch.setattr(win_print, "detect_bartender_edition", lambda *args, **kwargs: win_print.EditionInfo(True))
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터"])
    monkeypatch.setattr(
        win_print,
        "print_path",
        lambda path, printer, copies=1, **kwargs: win_print.PrintResult(
            path=str(path), ok=True, printer=printer, extra={"needs_confirm": True}
        ),
    )
    window.print_selected_labels()
    assert wait_print(window) is True
    message = window.statusBar().currentMessage()
    assert "인쇄 창" in message
    assert "인쇄 버튼" in message


def test_retry_after_command_ignored_uses_window_mode(window, tree, monkeypatch, fake_dialogs):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select_file(window, label)
    monkeypatch.setattr(win_print, "detect_bartender_edition", lambda *args, **kwargs: win_print.EditionInfo())
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터"])
    calls: list[dict] = []

    def fake_print(path, printer, copies=1, **kwargs):
        calls.append(kwargs)
        ok = len(calls) > 1
        return win_print.PrintResult(path=str(path), ok=ok, printer=printer, reason="" if ok else "command_ignored")

    monkeypatch.setattr(win_print, "print_path", fake_print)
    window.print_selected_labels()
    assert wait_print(window) is True
    assert len(calls) == 1
    assert calls[0]["window_mode"] is False
    assert window._print_failure_buttons["retry"] is not None
    assert window._print_failure_buttons["retry"].text() == "창 열어서 다시 인쇄"
    assert "UltraLite" in window._last_print_failure_box.informativeText()

    assert window.retry_print_with_dialog() is True
    assert wait_print(window) is True
    assert len(calls) == 2
    assert calls[1]["window_mode"] is True
    assert calls[1]["show_dialog"] is False
    assert window.last_print_results[0].ok is True
    if window._last_print_failure_box is not None:
        window._last_print_failure_box.close()


def test_retry_after_window_mode_failure_stays_in_window_mode(window, tree, monkeypatch, fake_dialogs):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select_file(window, label)
    monkeypatch.setattr(win_print, "detect_bartender_edition", lambda *args, **kwargs: win_print.EditionInfo(True))
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터"])
    calls: list[dict] = []

    def fake_print(path, printer, copies=1, **kwargs):
        calls.append(kwargs)
        ok = len(calls) > 1
        return win_print.PrintResult(path=str(path), ok=ok, printer=printer, reason="" if ok else "print_not_started")

    monkeypatch.setattr(win_print, "print_path", fake_print)
    window.print_selected_labels()
    assert wait_print(window) is True
    assert calls[0]["window_mode"] is True

    assert window.retry_print_with_dialog() is True
    assert wait_print(window) is True
    assert calls[1]["window_mode"] is True
    assert calls[1]["auto_click"] is True
    if window._last_print_failure_box is not None:
        window._last_print_failure_box.close()


def test_failure_box_without_bartender_still_hides_retry(window, tree, monkeypatch, fake_dialogs):
    label = make_label(tree, "호두.btw")
    window.refresh()
    select_file(window, label)
    monkeypatch.setattr(win_print, "detect_bartender_edition", lambda *args, **kwargs: win_print.EditionInfo())
    monkeypatch.setattr(win_print, "list_printers", lambda: ["큰프린터"])
    monkeypatch.setattr(
        win_print, "print_path", lambda path, printer, copies=1, **kwargs: win_print.PrintResult(path=str(path), reason="no_bartender")
    )
    window.print_selected_labels()
    assert wait_print(window) is True
    assert window._print_failure_buttons["retry"] is None
    window._last_print_failure_box.close()
