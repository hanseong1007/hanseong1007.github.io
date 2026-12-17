"""라벨 인쇄 도우미 — BarTender(``.btw``) 라벨을 큰/작은 라벨프린터로 바로 인쇄한다.

탐색기에서 라벨 파일을 골라 수량만 넣고 인쇄할 수 있도록 다음을 맡는다.

1. **설치된 프린터 목록** — ``QPrinterInfo`` → ``winspool.drv`` ``EnumPrintersW``
   → PowerShell 순으로 물어본다(윈도우가 아니면 빈 목록).
2. **BarTender 프로그램 찾기** — 환경변수 → ``.btw`` 연결 프로그램(레지스트리)
   → ``App Paths\\bartend.exe`` → ``Program Files\\Seagull\\BarTender *`` 순.
3. **큰/작은 라벨프린터 자동 구분** — 파일 이름에 ``바코드``·``소형`` 이 있으면
   작은 라벨프린터, 그 밖에는 큰 라벨프린터. 한 번 인쇄한 파일은 그 선택을
   설정(``file_printer_prefs``)에 기억해 두었다가 다음에 그대로 쓴다.
4. **인쇄 실행** — ``bartend.exe /F="파일" /PRN="프린터" /C=수량 /P /X``.
   ``.btw`` 가 아닌 파일(이미지·PDF 등)은 윈도우 기본 인쇄(``printto``)로 넘긴다.

윈도우가 아닌 곳(리눅스 테스트 등)에서도 import 는 안전하고, 실제 인쇄만
``reason="no_gui"`` 로 실패한다. 인쇄 명령·프린터 목록은 테스트에서 바꿔 끼울 수
있도록 ``runner``·``shell_runner`` 인자로 갈아 끼운다.
"""
from __future__ import annotations

import os
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterable, Sequence

# 큰/작은 라벨프린터 구분 값(설정에도 이 글자로 저장한다).
LARGE = "large"
SMALL = "small"
PRINTER_KINDS: tuple[str, str] = (LARGE, SMALL)

KIND_LABELS = {LARGE: "큰 라벨프린터", SMALL: "작은 라벨프린터"}

#: 파일 이름에 이 말이 들어 있으면 작은 라벨프린터(바코드만 있는 라벨)로 본다.
SMALL_NAME_KEYWORDS: tuple[str, ...] = ("바코드", "소형", "barcode")

#: BarTender 라벨 문서 확장자.
LABEL_SUFFIXES: tuple[str, ...] = (".btw",)

#: BarTender 프로그램 위치를 직접 알려 줄 때 쓰는 환경변수(테스트·특이 설치 경로).
ENV_BARTENDER = "FOLDER_TAB_EXPLORER_BARTENDER"

#: 인쇄 한 번이 끝나기를 기다리는 시간(초). 넘으면 '아직 인쇄 중'으로 본다.
PRINT_TIMEOUT_SECONDS = 60.0

#: 실패 사유 코드 → 사용자에게 보여 줄 짧은 설명.
REASON_MESSAGES = {
    "missing_file": "파일을 찾을 수 없습니다.",
    "no_printer": "프린터가 지정되지 않았습니다.",
    "no_bartender": "BarTender 프로그램을 찾지 못했습니다.",
    "command_failed": "BarTender가 인쇄를 시작하지 못했습니다.",
    "timeout": "인쇄가 제한 시간 안에 끝나지 않았습니다.",
    "shell_failed": "윈도우 기본 인쇄로 넘기지 못했습니다.",
    "no_gui": "이 컴퓨터(윈도우 아님)에서는 라벨 인쇄를 쓸 수 없습니다.",
    "error": "인쇄 중 문제가 생겼습니다.",
}

# find_bartender 결과 캐시(프로그램은 실행 중에 바뀌지 않는다).
_BARTENDER_CACHE: dict[str, object] = {}


def is_windows() -> bool:
    return sys.platform.startswith("win")


def printer_kind_label(kind: str) -> str:
    """'large' → '큰 라벨프린터'."""
    return KIND_LABELS.get(str(kind or "").strip().lower(), KIND_LABELS[LARGE])


def normalize_kind(kind: object, default: str = LARGE) -> str:
    text = str(kind or "").strip().lower()
    return text if text in PRINTER_KINDS else default


def is_label_file(path: str | Path) -> bool:
    """BarTender 라벨 문서(.btw)인가."""
    return Path(str(path)).suffix.lower() in LABEL_SUFFIXES


def auto_printer_kind(name: str | Path) -> str:
    """파일 이름만 보고 큰/작은 라벨프린터를 고른다.

    ``바코드`` 또는 ``소형`` 이 이름에 들어 있으면 작은 라벨프린터, 그 밖에는
    큰 라벨프린터. (대소문자 구분 없이 본다.)
    """
    text = Path(str(name)).name.lower()
    for keyword in SMALL_NAME_KEYWORDS:
        if keyword in text:
            return SMALL
    return LARGE


def choose_printer_kind(path: str | Path, prefs: dict | None = None) -> str:
    """이 파일에 쓸 프린터를 고른다.

    설정에 기억해 둔 프린터(``file_printer_prefs``)가 있으면 그것을 먼저 쓰고,
    처음 인쇄하는 파일이면 파일 이름 규칙(``auto_printer_kind``)을 따른다.
    """
    key = _path_key(path)
    if prefs and key:
        remembered = prefs.get(key)
        if str(remembered or "").strip().lower() in PRINTER_KINDS:
            return str(remembered).strip().lower()
    return auto_printer_kind(path)


def _path_key(path: str | Path) -> str:
    # store 쪽과 같은 규칙(config.normalize_path_key)으로 경로를 맞춘다.
    from .config import normalize_path_key

    return normalize_path_key(path)


# ---------------------------------------------------------------------------
# 프린터 목록
# ---------------------------------------------------------------------------
def list_printers() -> list[str]:
    """이 컴퓨터에 설치된 프린터 이름 목록(중복 없이)."""
    for source in (_printers_from_qt, _printers_from_winspool, _printers_from_powershell):
        try:
            names = source()
        except Exception:  # pragma: no cover - 방어(프린터 스풀러 오류 등)
            names = []
        names = [str(name).strip() for name in names or [] if str(name).strip()]
        if names:
            return _dedupe(names)
    return []


def _dedupe(names: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for name in names:
        key = name.casefold()
        if key in seen:
            continue
        seen.add(key)
        result.append(name)
    return result


def _printers_from_qt() -> list[str]:
    """Qt(윈도우 인쇄 스풀러)에 물어본다 — 가장 빠르고 확실하다."""
    try:
        from PySide6.QtPrintSupport import QPrinterInfo
    except Exception:
        return []
    try:
        return [str(name) for name in QPrinterInfo.availablePrinterNames()]
    except Exception:  # pragma: no cover - 아주 오래된 Qt 등
        return []


def default_printer() -> str:
    """윈도우 기본 프린터 이름(모르면 빈 글자)."""
    try:
        from PySide6.QtPrintSupport import QPrinterInfo

        return str(QPrinterInfo.defaultPrinterName() or "")
    except Exception:
        return ""


def _printers_from_winspool() -> list[str]:
    """winspool.drv EnumPrintersW 로 직접 읽는다(Qt 가 없거나 비었을 때)."""
    if not is_windows():
        return []
    import ctypes
    from ctypes import wintypes

    PRINTER_ENUM_LOCAL = 0x00000002
    PRINTER_ENUM_CONNECTIONS = 0x00000004
    flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS
    level = 2

    class PRINTER_INFO_2W(ctypes.Structure):
        _fields_ = [
            ("pServerName", wintypes.LPWSTR),
            ("pPrinterName", wintypes.LPWSTR),
            ("pShareName", wintypes.LPWSTR),
            ("pPortName", wintypes.LPWSTR),
            ("pDriverName", wintypes.LPWSTR),
            ("pComment", wintypes.LPWSTR),
            ("pLocation", wintypes.LPWSTR),
            ("pDevMode", ctypes.c_void_p),
            ("pSepFile", wintypes.LPWSTR),
            ("pPrintProcessor", wintypes.LPWSTR),
            ("pDatatype", wintypes.LPWSTR),
            ("pParameters", wintypes.LPWSTR),
            ("pSecurityDescriptor", ctypes.c_void_p),
            ("Attributes", wintypes.DWORD),
            ("Priority", wintypes.DWORD),
            ("DefaultPriority", wintypes.DWORD),
            ("StartTime", wintypes.DWORD),
            ("UntilTime", wintypes.DWORD),
            ("Status", wintypes.DWORD),
            ("cJobs", wintypes.DWORD),
            ("AveragePPM", wintypes.DWORD),
        ]

    spool = ctypes.WinDLL("winspool.drv")
    needed = wintypes.DWORD(0)
    returned = wintypes.DWORD(0)
    spool.EnumPrintersW(flags, None, level, None, 0, ctypes.byref(needed), ctypes.byref(returned))
    if needed.value <= 0:
        return []
    buffer = ctypes.create_string_buffer(needed.value)
    ok = spool.EnumPrintersW(
        flags, None, level, buffer, needed.value, ctypes.byref(needed), ctypes.byref(returned)
    )
    if not ok or returned.value <= 0:
        return []
    array = ctypes.cast(buffer, ctypes.POINTER(PRINTER_INFO_2W))
    names: list[str] = []
    for index in range(returned.value):
        name = array[index].pPrinterName
        if name:
            names.append(str(name))
    return names


def _printers_from_powershell() -> list[str]:
    """마지막 수단 — PowerShell Get-Printer."""
    if not is_windows():
        return []
    try:
        completed = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-Printer | Select-Object -ExpandProperty Name",
            ],
            capture_output=True,
            timeout=20,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    text = (completed.stdout or b"").decode("utf-8", "replace")
    return [line.strip() for line in text.splitlines() if line.strip()]


# ---------------------------------------------------------------------------
# BarTender 프로그램 찾기
# ---------------------------------------------------------------------------
def find_bartender(refresh: bool = False) -> str | None:
    """``bartend.exe`` 전체 경로. 못 찾으면 ``None``."""
    if not refresh and "path" in _BARTENDER_CACHE:
        return _BARTENDER_CACHE["path"]  # type: ignore[return-value]
    found: str | None = None
    env = os.environ.get(ENV_BARTENDER)
    if env:
        candidate = Path(env).expanduser()
        found = str(candidate) if candidate.is_file() else None
    if found is None:
        found = _bartender_from_registry()
    if found is None:
        found = _bartender_from_program_files()
    if found is None and is_windows():
        import shutil

        located = shutil.which("bartend.exe") or shutil.which("bartend")
        found = located or None
    _BARTENDER_CACHE["path"] = found
    return found


def _bartender_from_registry() -> str | None:
    """``.btw`` 연결 프로그램과 ``App Paths\\bartend.exe`` 에서 찾는다."""
    if not is_windows():
        return None
    import winreg

    def _command_path(value: object) -> str | None:
        text = str(value or "").strip()
        if not text:
            return None
        if text.startswith('"'):
            end = text.find('"', 1)
            if end > 1:
                return text[1:end]
        token = text.split(" ")[0]
        return token or None

    roots = [
        (winreg.HKEY_CLASSES_ROOT, r".btw"),
        (winreg.HKEY_CLASSES_ROOT, r"SystemFileAssociations\.btw"),
        (winreg.HKEY_CURRENT_USER, r"Software\Classes\.btw"),
    ]
    prog_ids: list[str] = []
    for root, key_path in roots:
        try:
            with winreg.OpenKey(root, key_path) as key:
                value, _kind = winreg.QueryValueEx(key, "")
        except OSError:
            continue
        if isinstance(value, str) and value.strip():
            prog_ids.append(value.strip())
    prog_ids.extend(["BarTender.Document", "BarTender.Label"])

    for prog_id in prog_ids:
        for command_key in (rf"{prog_id}\shell\open\command", rf"{prog_id}\shell\print\command"):
            try:
                with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, command_key) as key:
                    value, _kind = winreg.QueryValueEx(key, "")
            except OSError:
                continue
            path = _command_path(value)
            if path and Path(path).is_file():
                return path

    for subkey in (
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\bartend.exe",
        r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\bartend.exe",
    ):
        for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(root, subkey) as key:
                    value, _kind = winreg.QueryValueEx(key, "")
            except OSError:
                continue
            path = _command_path(value)
            if path and Path(path).is_file():
                return path
    return None


def _bartender_from_program_files() -> str | None:
    """``Program Files\\Seagull\\BarTender *`` 폴더를 훑는다(새 버전 먼저)."""
    roots = [os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)")]
    patterns = (
        "Seagull/BarTender */bartend.exe",
        "Seagull/BarTender Suite/bartend.exe",
        "Seagull/BarTender/bartend.exe",
        "BarTender Suite/bartend.exe",
    )
    candidates: list[Path] = []
    for root in roots:
        if not root:
            continue
        base = Path(root)
        for pattern in patterns:
            try:
                candidates.extend(sorted(base.glob(pattern), reverse=True))
            except OSError:  # pragma: no cover - 권한 없는 경로
                continue
    for candidate in candidates:
        try:
            if candidate.is_file():
                return str(candidate)
        except OSError:  # pragma: no cover
            continue
    return None


# ---------------------------------------------------------------------------
# 인쇄
# ---------------------------------------------------------------------------
@dataclass
class PrintResult:
    """파일 하나를 인쇄한 결과."""

    path: str
    ok: bool = False
    printer: str = ""
    copies: int = 1
    command: str = ""
    reason: str = ""
    detail: str = ""
    returncode: int | None = None
    extra: dict = field(default_factory=dict)

    @property
    def name(self) -> str:
        return Path(self.path).name

    @property
    def message(self) -> str:
        if self.ok:
            return "인쇄했습니다."
        text = REASON_MESSAGES.get(self.reason, REASON_MESSAGES["error"])
        if self.detail:
            text = f"{text} ({self.detail})"
        return text


def build_print_command(
    exe: str | Path,
    path: str | Path,
    printer: str,
    copies: int = 1,
    show_dialog: bool = False,
) -> str:
    """BarTender 명령줄을 만든다.

    ``/F="파일" /PRN="프린터" /C=수량 /P /X`` — ``show_dialog`` 이면 ``/P`` 대신
    ``/PD`` 를 줘서 프린터·수량이 채워진 인쇄 창을 띄운다(에디션 제한에 걸릴 때).
    """
    print_flag = "/PD" if show_dialog else "/P"
    count = max(1, int(copies or 1))
    return (
        f'"{exe}" /F="{path}" /PRN="{printer}" /C={count} {print_flag} /X'
    )


def _default_runner(command: str, timeout: float = PRINT_TIMEOUT_SECONDS) -> tuple[int | None, str]:
    """명령을 실행하고 (종료코드, 출력) 을 돌려준다. 시간이 넘으면 (None, 'timeout')."""
    try:
        completed = subprocess.run(command, capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return None, "timeout"
    except OSError as exc:
        return None, str(exc)
    raw = (completed.stdout or b"") + (completed.stderr or b"")
    text = raw.decode("utf-8", "replace") if raw else ""
    return completed.returncode, text.strip()


def print_label(
    path: str | Path,
    printer: str,
    copies: int = 1,
    *,
    bartend_path: str | None = None,
    show_dialog: bool = False,
    runner: Callable[[str], tuple[int | None, str]] | None = None,
) -> PrintResult:
    """``.btw`` 라벨 하나를 BarTender 로 인쇄한다."""
    target = Path(str(path))
    count = max(1, int(copies or 1))
    result = PrintResult(path=str(target), printer=str(printer or ""), copies=count)
    if not target.is_file():
        result.reason = "missing_file"
        return result
    if not str(printer or "").strip():
        result.reason = "no_printer"
        return result
    if not is_windows() and runner is None:
        result.reason = "no_gui"
        return result
    exe = bartend_path or find_bartender()
    if not exe:
        result.reason = "no_bartender"
        return result
    result.extra["bartender"] = str(exe)
    command = build_print_command(exe, target, printer, count, show_dialog=show_dialog)
    result.command = command
    run = runner or _default_runner
    try:
        code, output = run(command)
    except subprocess.TimeoutExpired:  # pragma: no cover - runner 가 직접 올릴 때
        result.reason = "timeout"
        return result
    except OSError as exc:
        result.reason = "command_failed"
        result.detail = str(exc)
        return result
    result.returncode = code
    if code is None and output == "timeout":
        result.reason = "timeout"
        return result
    if code != 0:
        result.reason = "command_failed"
        result.detail = output[:300] if output else f"종료 코드 {code}"
        return result
    result.ok = True
    return result


def print_generic(
    path: str | Path,
    printer: str,
    copies: int = 1,
    *,
    shell_runner: Callable[[str, str], bool] | None = None,
) -> PrintResult:
    """이미지·PDF 같은 보통 파일을 윈도우 기본 인쇄(``printto``)로 넘긴다."""
    target = Path(str(path))
    count = max(1, int(copies or 1))
    result = PrintResult(path=str(target), printer=str(printer or ""), copies=count)
    if not target.is_file():
        result.reason = "missing_file"
        return result
    if not str(printer or "").strip():
        result.reason = "no_printer"
        return result
    if not is_windows() and shell_runner is None:
        result.reason = "no_gui"
        return result
    result.command = f'printto "{target}" "{printer}"'
    send = shell_runner or _shell_printto
    for _ in range(count):
        try:
            if not send(str(target), str(printer)):
                result.reason = "shell_failed"
                return result
        except OSError as exc:
            result.reason = "shell_failed"
            result.detail = str(exc)
            return result
    result.ok = True
    return result


def _shell_printto(path: str, printer: str) -> bool:
    """ShellExecuteW 'printto' — 윈도우 기본 인쇄. 성공이면 True."""
    if not is_windows():
        return False
    import ctypes

    try:
        handle = ctypes.windll.shell32.ShellExecuteW(
            None, "printto", path, f'"{printer}"', str(Path(path).parent), 0
        )
    except (AttributeError, OSError):  # pragma: no cover - 방어
        return False
    return int(handle) > 32


def print_path(
    path: str | Path,
    printer: str,
    copies: int = 1,
    *,
    bartend_path: str | None = None,
    show_dialog: bool = False,
    runner: Callable[[str], tuple[int | None, str]] | None = None,
    shell_runner: Callable[[str, str], bool] | None = None,
) -> PrintResult:
    """파일 종류에 맞춰 인쇄한다(.btw → BarTender, 그 밖 → 윈도우 기본 인쇄)."""
    if is_label_file(path):
        return print_label(
            path,
            printer,
            copies,
            bartend_path=bartend_path,
            show_dialog=show_dialog,
            runner=runner,
        )
    return print_generic(path, printer, copies, shell_runner=shell_runner)


def open_in_bartender(path: str | Path, exe: str | None = None) -> bool:
    """BarTender 프로그램으로 파일을 연다(인쇄 명령이 막혔을 때 대신)."""
    target = Path(str(path))
    if not target.is_file():
        return False
    if not is_windows():
        return False
    program = exe or find_bartender()
    try:
        if program:
            subprocess.Popen([program, f"/F={target}"])
        else:
            os.startfile(str(target))  # type: ignore[attr-defined]
    except OSError:
        return False
    return True


def open_in_default_app(path: str | Path) -> bool:
    """윈도우 기본 연결 프로그램으로 파일을 연다."""
    target = Path(str(path))
    if not target.is_file() or not is_windows():
        return False
    try:
        os.startfile(str(target))  # type: ignore[attr-defined]
    except OSError:
        return False
    return True


def failure_hint(results: Sequence[PrintResult]) -> str:
    """실패한 인쇄 결과에 맞는 안내 문구(여러 개면 필요한 것만 모아서)."""
    reasons = {result.reason for result in results}
    lines: list[str] = []
    if "no_bartender" in reasons:
        lines.append(
            "BarTender 프로그램을 찾지 못했습니다. BarTender가 설치돼 있는지 확인해 주세요."
        )
    if reasons & {"command_failed", "timeout"}:
        lines.append(
            "BarTender Basic·Professional 에디션은 창 없이 바로 인쇄하는 명령이 막혀 있을 수 있습니다.\n"
            "'인쇄 창 열기'를 누르면 프린터와 수량이 미리 채워진 인쇄 창이 열리니, 인쇄 버튼만 눌러 주세요."
        )
    if "shell_failed" in reasons:
        lines.append(
            "이 종류의 파일을 인쇄할 프로그램(PDF 리더·그림판 등)이 연결돼 있지 않을 수 있습니다."
        )
    if "no_printer" in reasons:
        lines.append("프린터 설정에서 큰/작은 라벨프린터를 먼저 골라 주세요.")
    if "missing_file" in reasons:
        lines.append("파일이 옮겨지거나 지워졌는지 확인해 주세요.")
    return "\n".join(lines)


def clear_cache() -> None:
    """프로그램 찾기 결과 캐시를 비운다(설치 직후 새로 찾을 때·테스트)."""
    _BARTENDER_CACHE.clear()
