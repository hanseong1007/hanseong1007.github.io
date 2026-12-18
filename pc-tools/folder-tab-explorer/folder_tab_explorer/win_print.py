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
5. **BarTender 무료판(UltraLite · TSC Special Edition) 대응** — 이 판은 명령줄
   인쇄(``/P``·``/PRN``·``/C``·``/PD``)를 지원하지 않고, 이미 실행 중이면 종료 코드
   0 만 돌려주고 조용히 무시한다. 그래서
   - 실행 파일 경로·버전 정보·실행 중인 창 제목에서 UltraLite/Special Edition 을
     감지하고(``detect_bartender_edition``),
   - 빠르게 끝난 ``/P`` 명령이 실제로 인쇄하지 않았으면 ``command_ignored`` 로
     실패를 알리고(``command_looks_ignored``),
   - **창 모드**(``print_label_via_window``)로 라벨을 BarTender 창에 열고
     ``Ctrl+P`` → 인쇄 창의 프린터·매수 입력 칸을 채워 → 인쇄 버튼까지 누른다.
     (외부 패키지 없이 ``ctypes`` 의 user32 · kernel32 · winspool 만 쓴다.)
     라벨은 탐색기 더블클릭과 같은 ``os.startfile`` 로 먼저 열고, 안 되면
     ``bartend.exe /F="파일"`` 로 연다. BarTender 는 MDI 라 이미 켜져 있는 창 안에
     라벨이 자식 창으로 열리기도 하므로, 자식 창 제목까지 살펴 라벨 창을 찾는다.

윈도우가 아닌 곳(리눅스 테스트 등)에서도 import 는 안전하고, 실제 인쇄만
``reason="no_gui"`` 로 실패한다. 인쇄 명령·프린터 목록·창 조작은 테스트에서 바꿔 끼울 수
있도록 ``runner``·``shell_runner``·``ui`` 인자로 갈아 끼운다.
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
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

#: UltraLite/TSC Special Edition 창 모드의 대기 시간(초).
#: (BarTender 첫 구동이 느리고 N: 네트워크 드라이브의 .btw 는 더디 열려 넉넉히 둔다.)
LABEL_WINDOW_TIMEOUT_SECONDS = 15.0
#: 라벨 창을 못 찾았을 때 한 번 더 기다려 보는 시간(초) — MDI 자식 창 제목이 늦게 바뀐다.
LABEL_WINDOW_SETTLE_SECONDS = 1.5
PRINT_DIALOG_TIMEOUT_SECONDS = 5.0
PRINT_CLOSE_TIMEOUT_SECONDS = 5.0
#: 창 모드에서 상태를 다시 읽는 간격(초).
UI_POLL_SECONDS = 0.2
#: /P 명령이 이 시간(초) 안에 끝나면 '그냥 무시됐을 수 있다'고 의심한다.
SILENT_EXIT_SECONDS = 1.0
#: 무시 여부를 확인할 때 스풀러·창 변화를 지켜보는 시간(초).
SILENT_PROBE_SECONDS = 1.5

#: BarTender 무료판(명령줄 인쇄 /P 를 무시하는 판)을 나타내는 말.
ULTRALITE_MARKERS: tuple[str, ...] = ("ultralite", "special edition", "울트라라이트")

#: 인쇄 대화상자 제목에서 찾을 낱말(한글·영문 UI).
PRINT_DIALOG_TITLE_KEYWORDS: tuple[str, ...] = ("인쇄", "print", "프린트", "출력")
#: 인쇄 창에서 매수 입력칸을 찾을 때 쓰는 글자.
COPY_LABEL_KEYWORDS: tuple[str, ...] = (
    "매수", "수량", "copies", "copy", "장수", "labels", "number of",
)
#: 인쇄 창에서 인쇄 버튼을 찾을 때 쓰는 글자와, 그 버튼이 아닌 버튼의 글자.
PRINT_BUTTON_KEYWORDS: tuple[str, ...] = ("인쇄", "print", "프린트")
PRINT_BUTTON_EXCLUDED: tuple[str, ...] = (
    "취소", "cancel", "닫기", "close", "미리", "preview", "설정", "setup",
    "속성", "properties", "도움말", "help", "찾아보기", "browse", "적용", "apply",
)

#: 실패 사유 코드 → 사용자에게 보여 줄 짧은 설명.
REASON_MESSAGES = {
    "missing_file": "파일을 찾을 수 없습니다.",
    "no_printer": "프린터가 지정되지 않았습니다.",
    "no_bartender": "BarTender 프로그램을 찾지 못했습니다.",
    "command_failed": "BarTender가 인쇄를 시작하지 못했습니다.",
    "command_ignored": (
        "BarTender가 인쇄 명령을 받았지만 실제로 인쇄하지 않은 것 같습니다"
        "(무료판 UltraLite·TSC Special Edition은 명령줄 인쇄를 무시합니다)."
    ),
    "timeout": "인쇄가 제한 시간 안에 끝나지 않았습니다.",
    "shell_failed": "윈도우 기본 인쇄로 넘기지 못했습니다.",
    "no_gui": "이 컴퓨터(윈도우 아님)에서는 라벨 인쇄를 쓸 수 없습니다.",
    "open_failed": "BarTender에서 라벨 파일을 열지 못했습니다.",
    "window_not_found": "BarTender 라벨 창이 나타나지 않았습니다.",
    "print_dialog_not_found": "BarTender 인쇄 창이 열리지 않았습니다.",
    "printer_not_found": "BarTender 인쇄 창에서 선택한 프린터를 찾지 못했습니다.",
    "copies_failed": "BarTender 인쇄 창에서 매수를 바꾸지 못했습니다.",
    "print_not_started": "인쇄 버튼을 눌렀지만 인쇄가 시작되지 않은 것 같습니다.",
    "ui_error": "BarTender 창을 자동으로 조작하는 중 문제가 생겼습니다.",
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
# BarTender 에디션(UltraLite · TSC Special Edition) 감지
# ---------------------------------------------------------------------------
@dataclass
class EditionInfo:
    """BarTender 에디션 감지 결과."""

    ultralite: bool = False
    evidence: list[str] = field(default_factory=list)

    def __bool__(self) -> bool:  # ``if edition:``
        return self.ultralite


_VERSION_STRINGS_CACHE: dict[str, list[str]] = {}


def is_ultralite_text(text: object) -> bool:
    """글자에 UltraLite / TSC Special Edition 표시가 있는가."""
    folded = str(text or "").casefold()
    return any(marker in folded for marker in ULTRALITE_MARKERS)


def _file_version_strings(exe_path: str) -> list[str]:
    """윈도우 실행 파일의 버전 정보 문자열들(ProductName·FileDescription 등)."""
    path = str(exe_path or "")
    if not path:
        return []
    if path in _VERSION_STRINGS_CACHE:
        return list(_VERSION_STRINGS_CACHE[path])
    strings: list[str] = []
    if is_windows():
        try:
            strings = _read_file_version_strings(path)
        except Exception:  # pragma: no cover - 버전 정보 없는 파일
            strings = []
    _VERSION_STRINGS_CACHE[path] = list(strings)
    return strings


def _read_file_version_strings(exe_path: str) -> list[str]:
    """version.dll 로 실행 파일 버전 정보의 문자열을 읽는다(윈도우 전용)."""
    if not is_windows():
        return []
    import ctypes
    from ctypes import wintypes

    version = ctypes.WinDLL("version", use_last_error=True)
    version.GetFileVersionInfoSizeW.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(wintypes.DWORD)]
    version.GetFileVersionInfoSizeW.restype = wintypes.DWORD
    version.GetFileVersionInfoW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p
    ]
    version.GetFileVersionInfoW.restype = wintypes.BOOL
    version.VerQueryValueW.argtypes = [
        ctypes.c_void_p, wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(wintypes.UINT)
    ]
    version.VerQueryValueW.restype = wintypes.BOOL
    ignored = wintypes.DWORD(0)
    size = int(version.GetFileVersionInfoSizeW(exe_path, ctypes.byref(ignored)) or 0)
    if size <= 0:
        return []
    buffer = ctypes.create_string_buffer(size)
    if not version.GetFileVersionInfoW(exe_path, 0, size, buffer):
        return []
    translations: list[tuple[int, int]] = []
    pointer = ctypes.c_void_p()
    length = wintypes.UINT(0)
    if version.VerQueryValueW(
        buffer, r"\VarFileInfo\Translation", ctypes.byref(pointer), ctypes.byref(length)
    ) and int(length.value) >= 4:
        words = ctypes.cast(pointer, ctypes.POINTER(wintypes.WORD))
        for index in range(int(length.value) // 4):
            translations.append((int(words[index * 2]), int(words[index * 2 + 1])))
    if not translations:
        translations = [(0x0409, 0x04B0), (0x0412, 0x04B0)]
    strings: list[str] = []
    for language, codepage in translations:
        for key in (
            "ProductName", "FileDescription", "CompanyName", "InternalName",
            "OriginalFilename", "ProductVersion", "FileVersion", "Comments",
        ):
            query = f"\\StringFileInfo\\{language:04x}{codepage:04x}\\{key}"
            pointer = ctypes.c_void_p()
            length = wintypes.UINT(0)
            if version.VerQueryValueW(buffer, query, ctypes.byref(pointer), ctypes.byref(length)) and int(length.value):
                text = ctypes.wstring_at(pointer.value, int(length.value)).rstrip("\x00").strip()
                if text:
                    strings.append(f"{key}={text}")
    return strings


def _default_top_windows() -> list["WindowInfo"]:
    """지금 열려 있는 최상위 윈도우 목록(윈도우가 아니면 빈 목록)."""
    if not is_windows():
        return []
    try:
        return Win32Ui().list_windows()
    except Exception:  # pragma: no cover - 방어
        return []


def detect_bartender_edition(
    exe: str | None = None,
    *,
    version_provider: Callable[[str], Sequence[str]] | None = None,
    windows_provider: Callable[[], Sequence["WindowInfo"]] | None = None,
) -> EditionInfo:
    """BarTender 가 UltraLite·TSC Special Edition(무료판)인지 살핀다.

    세 곳을 본다 — ① 실행 파일 경로 ② 실행 파일 버전 정보 ③ 실행 중인 창 제목.
    한 곳이라도 표시가 있으면 ``EditionInfo(ultralite=True, evidence=[...])``.
    """
    target = exe if exe is not None else find_bartender()
    evidence: list[str] = []
    if target and is_ultralite_text(target):
        evidence.append(f"경로: {target}")
    if target:
        provider = version_provider or _file_version_strings
        try:
            strings = list(provider(str(target)) or [])
        except Exception:
            strings = []
        for line in strings:
            if is_ultralite_text(line):
                evidence.append(f"버전 정보: {line}")
                break
    windows_source = windows_provider or _default_top_windows
    try:
        windows = list(windows_source() or [])
    except Exception:
        windows = []
    for window in windows:
        title = str(getattr(window, "title", "") or "")
        if not title or not is_ultralite_text(title):
            continue
        proc = str(getattr(window, "process_name", "") or "").casefold()
        if "bartender" in title.casefold() or proc == "bartend.exe":
            evidence.append(f"실행 중인 창: {title}")
            break
    return EditionInfo(ultralite=bool(evidence), evidence=evidence)


def is_ultralite_detected(exe: str | None = None) -> bool:
    """무료판(UltraLite/TSC Special Edition)인가."""
    return bool(detect_bartender_edition(exe))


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
            if self.extra.get("needs_confirm"):
                return "인쇄 창을 열었습니다. 인쇄 버튼을 눌러 주세요."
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


def command_looks_ignored(
    elapsed: float | None,
    jobs_before: int | None,
    jobs_after: int | None,
    windows_before: Sequence[str] | None,
    windows_after: Sequence[str] | None,
    min_seconds: float = SILENT_EXIT_SECONDS,
) -> bool:
    """명령이 너무 빨리 끝났는데 스풀러·창에 아무 변화도 없었는가.

    UltraLite·TSC Special Edition 은 ``/P`` 명령을 받으면 곧바로(1초 안에) 종료 코드
    0 으로 빠져나오면서 인쇄를 하지 않는다. 지켜볼 수단(스풀러 작업 수·창 목록)이
    양쪽 다 없으면 판단하지 않는다(False).
    """
    if elapsed is None or float(elapsed) >= float(min_seconds):
        return False
    if jobs_before is None and windows_before is None:
        return False
    if jobs_before is not None and jobs_after is not None and int(jobs_after) > int(jobs_before):
        return False
    if windows_before is not None and windows_after is not None and tuple(windows_after) != tuple(windows_before):
        return False
    return True


def _spool_job_count(printer: str) -> int | None:
    """프린터 대기열에 지금 걸려 있는 작업 수(윈도우가 아니거나 못 읽으면 None)."""
    if not is_windows():
        return None
    try:
        return Win32Ui().spool_job_count(printer)
    except Exception:  # pragma: no cover - 방어
        return None


def _bartender_window_signature() -> tuple[str, ...] | None:
    """BarTender 관련 최상위 창들의 (핸들, 제목) 목록 — 변화 비교용."""
    if not is_windows():
        return None
    try:
        windows = Win32Ui().list_windows()
    except Exception:  # pragma: no cover - 방어
        return None
    bartender_pids = {
        int(window.pid)
        for window in windows
        if "bartender" in str(window.title or "").casefold() or window.process_name == "bartend.exe"
    }
    signature: list[str] = []
    for window in windows:
        if not window.visible:
            continue
        related = (
            "bartender" in str(window.title or "").casefold()
            or window.process_name == "bartend.exe"
            or (window.pid and int(window.pid) in bartender_pids)
        )
        if related:
            signature.append(f"{window.hwnd}:{window.title}")
    return tuple(sorted(signature))


def _wait_for_print_activity(
    printer: str,
    jobs_before: int | None,
    windows_before: Sequence[str] | None,
    wait_seconds: float = SILENT_PROBE_SECONDS,
) -> bool:
    """빠르게 끝난 인쇄 명령이 실제로 뭔가 했는지 잠깐 지켜본다."""
    deadline = time.monotonic() + max(0.0, float(wait_seconds))
    while True:
        jobs_after = _spool_job_count(printer)
        windows_after = _bartender_window_signature()
        if not command_looks_ignored(
            SILENT_EXIT_SECONDS / 2.0, jobs_before, jobs_after, windows_before, windows_after
        ):
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.15)


def print_label(
    path: str | Path,
    printer: str,
    copies: int = 1,
    *,
    bartend_path: str | None = None,
    show_dialog: bool = False,
    runner: Callable[[str], tuple[int | None, str]] | None = None,
    verify_ignored: bool | None = None,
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
    probe = bool(verify_ignored) if verify_ignored is not None else (runner is None and is_windows())
    jobs_before = _spool_job_count(printer) if probe else None
    windows_before = _bartender_window_signature() if probe else None
    started = time.monotonic()
    try:
        code, output = run(command)
    except subprocess.TimeoutExpired:  # pragma: no cover - runner 가 직접 올릴 때
        result.reason = "timeout"
        return result
    except OSError as exc:
        result.reason = "command_failed"
        result.detail = str(exc)
        return result
    elapsed = time.monotonic() - started
    result.extra["elapsed"] = round(elapsed, 3)
    result.returncode = code
    if code is None and output == "timeout":
        result.reason = "timeout"
        return result
    if code != 0:
        result.reason = "command_failed"
        result.detail = output[:300] if output else f"종료 코드 {code}"
        return result
    if probe and elapsed < SILENT_EXIT_SECONDS:
        # 아주 빨리 끝났다 — 스풀러 작업이 늘었거나 창이 바뀌었는지 잠깐 더 지켜본다.
        # (UltraLite·TSC Special Edition 은 /P 를 조용히 무시하고 바로 종료 코드 0 을 준다.)
        if not _wait_for_print_activity(printer, jobs_before, windows_before):
            result.reason = "command_ignored"
            result.detail = f"{elapsed:.2f}초 만에 종료 코드 0 — 인쇄 흔적이 없습니다"
            return result
    result.ok = True
    return result


# ---------------------------------------------------------------------------
# BarTender 창 자동 인쇄 (UltraLite · TSC Special Edition 무료판용)
# ---------------------------------------------------------------------------
@dataclass
class WindowInfo:
    """최상위 윈도우 하나(창 제목·클래스·프로세스)."""

    hwnd: int
    title: str = ""
    class_name: str = ""
    pid: int = 0
    visible: bool = True
    process_name: str = ""


@dataclass
class ControlInfo:
    """창 안의 컨트롤 하나(콤보박스·편집칸·버튼 등)."""

    hwnd: int
    class_name: str = ""
    text: str = ""
    ctrl_id: int = 0
    visible: bool = True
    enabled: bool = True
    left: int = 0
    top: int = 0
    right: int = 0
    bottom: int = 0
    items: tuple[str, ...] = ()
    default_button: bool = False

    @property
    def cls(self) -> str:
        return str(self.class_name or "").strip().casefold()

    @property
    def width(self) -> int:
        return max(1, int(self.right) - int(self.left))

    @property
    def height(self) -> int:
        return max(1, int(self.bottom) - int(self.top))


def _norm_text(text: object) -> str:
    return " ".join(str(text or "").split()).casefold()


def window_title_has_filename(title: str, filename: str) -> bool:
    """창 제목에 파일 이름(확장자 포함·제외)이 들어 있는가."""
    folded = str(title or "").casefold()
    name = Path(str(filename or "")).name.casefold()
    if not name or not folded:
        return False
    if name in folded:
        return True
    stem = Path(name).stem
    return bool(stem) and stem in folded


def is_bartender_main_window(window: "WindowInfo") -> bool:
    """BarTender 의 라벨(문서) 창인가 — 대화상자(#32770)는 뺸다."""
    if not getattr(window, "visible", True):
        return False
    cls = str(getattr(window, "class_name", "") or "").strip().casefold()
    if cls == "#32770":
        return False
    title = str(getattr(window, "title", "") or "").casefold()
    proc = str(getattr(window, "process_name", "") or "").casefold()
    return proc == "bartend.exe" or "bartender" in title


def _child_control_texts(ui, hwnd: int) -> list[str]:
    """창 안 자식 창들의 제목 — 읽지 못하면 빈 목록.

    ``child_window_titles``(GetWindowTextW)가 있으면 그것을 먼저 쓴다. 윈도우는
    다른 프로세스의 창이라도 캡션(창 제목)은 GetWindowTextW 로 읽히지만, 콤보박스·
    편집칸 같은 표준 컨트롤의 내용은 읽히지 않는다. BarTender 의 MDI 자식 창
    (라벨 문서 창) 제목은 캡션이므로 이 쪽이 확실하다.
    """
    if ui is None:
        return []
    reader = getattr(ui, "child_window_titles", None)
    if callable(reader):
        try:
            titles = reader(int(hwnd))
        except Exception:  # 창이 그 사이 닫히는 등
            titles = None
        if titles:
            return [str(title or "") for title in titles]
    try:
        controls = ui.child_controls(int(hwnd))
    except Exception:  # pragma: no cover - 창이 그 사이 닫히는 등
        return []
    return [str(getattr(control, "text", "") or "") for control in controls or []]


def find_label_window(
    windows: Sequence[WindowInfo],
    filename: str,
    *,
    exclude_pid: int | None = None,
    ui=None,
) -> WindowInfo | None:
    """열려 있는 BarTender 라벨 창을 찾는다.

    먼저 최상위 창 제목에서 파일 이름을 찾고, 없으면(``ui`` 를 준 경우) BarTender
    창 안의 자식 창 제목까지 본다. BarTender 는 MDI 라 이미 켜져 있는 창에 라벨을
    열면 새 최상위 창이 생기지 않고, 자식 창이 최대화되지 않았으면 최상위 창 제목도
    ``TSC Special Edition BarTender`` 그대로일 수 있다.
    """
    candidates: list[WindowInfo] = []
    for window in windows or []:
        if not getattr(window, "visible", True):
            continue
        pid = int(getattr(window, "pid", 0) or 0)
        if exclude_pid is not None and pid == int(exclude_pid):
            continue
        title = str(getattr(window, "title", "") or "")
        cls = str(getattr(window, "class_name", "") or "").strip().casefold()
        if cls == "#32770":  # 대화상자는 라벨 창이 아니다
            continue
        proc = str(getattr(window, "process_name", "") or "").casefold()
        if not (proc == "bartend.exe" or "bartender" in title.casefold() or cls.startswith("bartender")):
            continue
        if window_title_has_filename(title, filename):
            return window
        candidates.append(window)
    for window in candidates:
        if not is_bartender_main_window(window):
            continue
        for text in _child_control_texts(ui, int(window.hwnd)):
            if window_title_has_filename(text, filename):
                return window
    return None


def find_print_dialog(
    windows: Sequence[WindowInfo],
    main_hwnd: int,
    main_pid: int = 0,
    known_hwnds: Iterable[int] = (),
) -> WindowInfo | None:
    """Ctrl+P 로 새로 열린 BarTender 인쇄 대화상자를 찾는다."""
    known = {int(hwnd) for hwnd in (known_hwnds or ())}
    best: WindowInfo | None = None
    best_score = -1
    for window in windows or []:
        hwnd = int(getattr(window, "hwnd", 0) or 0)
        if hwnd == int(main_hwnd) or hwnd in known:
            continue
        if not getattr(window, "visible", True):
            continue
        pid = int(getattr(window, "pid", 0) or 0)
        if main_pid and pid and pid != int(main_pid):
            continue
        cls = str(getattr(window, "class_name", "") or "").strip().casefold()
        title = str(getattr(window, "title", "") or "").casefold()
        score = 0
        if cls == "#32770":
            score += 2
        if any(keyword in title for keyword in PRINT_DIALOG_TITLE_KEYWORDS):
            score += 3
        if "bartender" in title:
            score += 1
        if score == 0:
            continue
        if score > best_score:
            best, best_score = window, score
    return best


def find_combo_index(items: Sequence[str], wanted: str) -> int | None:
    """콤보박스 항목 중 원하는 프린터 이름의 위치(정확 → 앞부분 → 포함)."""
    want = _norm_text(wanted)
    if not want:
        return None
    normed = [_norm_text(item) for item in items or ()]
    if want in normed:
        return normed.index(want)
    for index, item in enumerate(normed):
        if item and (item.startswith(want) or want in item):
            return index
    for index, item in enumerate(normed):
        if item and item in want:
            return index
    return None


def choose_printer_combo(controls: Sequence[ControlInfo], printer: str) -> ControlInfo | None:
    """프린터 이름이 들어 있는 콤보박스를 고른다."""
    want = _norm_text(printer)
    if not want:
        return None
    for control in controls or []:
        if control.cls != "combobox" or not control.visible or not control.enabled:
            continue
        if control.items and find_combo_index(control.items, printer) is not None:
            return control
        if _norm_text(control.text) == want:
            return control
    return None


def _copy_label_near(edit: ControlInfo, controls: Sequence[ControlInfo]) -> bool:
    """편집칸 같은 줄 가까이에 '매수·수량·Copies' 같은 글자가 있는가."""
    for control in controls or []:
        if control.cls != "static" or not control.visible:
            continue
        label = _norm_text(control.text)
        if not label or not any(word in label for word in COPY_LABEL_KEYWORDS):
            continue
        overlap = min(edit.bottom, control.bottom) - max(edit.top, control.top)
        if overlap <= 0:
            continue
        shift = max(0, min(edit.left - control.right, control.left - edit.right))
        if shift <= 260:
            return True
    return False


def choose_copies_edit(controls: Sequence[ControlInfo], copies: int = 1) -> ControlInfo | None:
    """매수(수량)를 넣을 편집칸을 고른다.

    ① '매수·수량·Copies' 같은 글자 옆의 Edit
    ② (매수 > 1 일 때) 숫자가 들어 있는 Edit — '1' 이 들어 있는 칸 우선
    ③ 편집칸이 하나뿐이면 그것
    """
    edits = [c for c in (controls or []) if c.cls == "edit" and c.visible and c.enabled]
    if not edits:
        return None
    labelled = [edit for edit in edits if _copy_label_near(edit, controls)]
    if labelled:
        return labelled[0]
    if int(copies or 1) <= 1:
        return None
    numeric = [edit for edit in edits if str(edit.text or "").strip().isdigit()]
    if numeric:
        ones = [edit for edit in numeric if str(edit.text).strip() == "1"]
        return (ones or numeric)[0]
    if len(edits) == 1:
        return edits[0]
    return None


def choose_print_button(controls: Sequence[ControlInfo]) -> ControlInfo | None:
    """인쇄 대화상자의 '인쇄/Print' 버튼을 고른다."""
    candidates: list[ControlInfo] = []
    for control in controls or []:
        if control.cls != "button" or not control.visible or not control.enabled:
            continue
        text = _norm_text(control.text).replace("&", "")
        if not text:
            continue
        if any(word in text for word in PRINT_BUTTON_EXCLUDED):
            continue
        if any(word in text for word in PRINT_BUTTON_KEYWORDS):
            candidates.append(control)
    if not candidates:
        return None
    defaults = [button for button in candidates if button.default_button]
    return (defaults or candidates)[0]


@dataclass
class _PrinterChoice:
    """인쇄 창에서 프린터를 고른 결과."""

    ok: bool = False
    dialog_hwnd: int = 0
    controls: list = field(default_factory=list)
    method: str = ""
    restore_default: str = ""
    detail: str = ""


def _poll_until(ui, probe: Callable[[], object], timeout: float, poll: float = UI_POLL_SECONDS):
    """probe 가 참을 돌려줄 때까지(최대 timeout 초) 기다린다."""
    deadline = ui.now() + max(0.0, float(timeout))
    while True:
        value = probe()
        if value:
            return value
        if ui.now() >= deadline:
            return None
        ui.sleep(poll)


def _wait_until(ui, condition: Callable[[], bool], timeout: float, poll: float = UI_POLL_SECONDS) -> bool:
    return bool(_poll_until(ui, lambda: True if condition() else None, timeout, poll))


def _apply_printer_choice(
    ui,
    main_hwnd: int,
    dialog_hwnd: int,
    controls: Sequence[ControlInfo],
    printer: str,
    main_pid: int,
    dialog_timeout: float,
) -> _PrinterChoice:
    """인쇄 창에서 프린터를 고른다. 콤보박스가 안 되면 기본 프린터를 잠시 바꿔 다시 연다."""
    combo = choose_printer_combo(controls, printer)
    if combo is not None:
        if _norm_text(combo.text) == _norm_text(printer):
            return _PrinterChoice(True, int(dialog_hwnd), list(controls), "combo")
        if ui.select_combo_text(combo.hwnd, printer):
            return _PrinterChoice(True, int(dialog_hwnd), list(controls), "combo")
    try:
        original = str(ui.get_default_printer() or "")
    except Exception:
        original = ""
    if _norm_text(original) == _norm_text(printer):
        # 이미 윈도우 기본 프린터 — 인쇄 창도 이 프린터를 쓸 것이다.
        return _PrinterChoice(True, int(dialog_hwnd), list(controls), "default")
    if not ui.set_default_printer(printer):
        return _PrinterChoice(
            False, int(dialog_hwnd), list(controls), "", "",
            f"'{printer}' 프린터를 목록에서 찾지 못했습니다",
        )
    # 지금 인쇄 창을 Esc 로 닫고, 새 기본 프린터로 인쇄 창을 다시 연다.
    ui.send_escape(dialog_hwnd)
    if not _wait_until(ui, lambda: not ui.is_window(dialog_hwnd), 2.0):
        ui.set_default_printer(original)
        return _PrinterChoice(False, int(dialog_hwnd), list(controls), "", "", "인쇄 창을 닫지 못했습니다")
    known = {int(w.hwnd) for w in ui.list_windows()}
    ui.bring_to_front(main_hwnd)
    ui.sleep(0.15)
    ui.send_ctrl_p(main_hwnd)
    dialog_again = _poll_until(
        ui,
        lambda: find_print_dialog(ui.list_windows(), main_hwnd, main_pid, known),
        dialog_timeout,
    )
    if dialog_again is None:
        ui.set_default_printer(original)
        return _PrinterChoice(False, int(dialog_hwnd), list(controls), "", "", "인쇄 창을 다시 열지 못했습니다")
    new_hwnd = int(dialog_again.hwnd)
    controls_again = ui.child_controls(new_hwnd)
    combo_again = choose_printer_combo(controls_again, printer)
    if combo_again is not None and _norm_text(combo_again.text) != _norm_text(printer):
        ui.select_combo_text(combo_again.hwnd, printer)
    return _PrinterChoice(True, new_hwnd, list(controls_again), "default", original)


def _fallback_label_window(
    ui,
    filename: str,
    exclude_pid: int | None,
    existing_mains: Iterable[int],
) -> tuple[WindowInfo | None, str]:
    """창 제목에 파일 이름이 없어도 라벨이 열렸다고 볼 만한 BarTender 창을 고른다.

    한 번 더 기다려(``LABEL_WINDOW_SETTLE_SECONDS``) 제목이 바뀌는지 본 뒤,
    ① 제목·자식 창 제목에 파일 이름이 보이면 그 창,
    ② 열기 전에는 없던 라벨 창이 딱 하나면 그 창(새로 켜진 BarTender),
    ③ 실행 중인 라벨 창이 딱 하나뿐이면 그 창(이미 켜져 있던 BarTender 안에 열림)
    순으로 고른다. 어느 쪽도 아니면 ``(None, "")``.
    """
    known = {int(hwnd) for hwnd in existing_mains or ()}
    ui.sleep(LABEL_WINDOW_SETTLE_SECONDS)
    windows = ui.list_windows()
    found = find_label_window(windows, filename, exclude_pid=exclude_pid, ui=ui)
    if found is not None:
        return found, "title_after_settle"
    mains = [window for window in windows if is_bartender_main_window(window)]
    if exclude_pid is not None:
        mains = [w for w in mains if int(getattr(w, "pid", 0) or 0) != int(exclude_pid)]
    new_mains = [window for window in mains if int(window.hwnd) not in known]
    if len(new_mains) == 1:
        return new_mains[0], "new_main_window"
    if len(mains) == 1:
        return mains[0], "single_main_window"
    return None, ""


def print_label_via_window(
    path: str | Path,
    printer: str,
    copies: int = 1,
    *,
    bartend_path: str | None = None,
    auto_click: bool = True,
    ui=None,
    window_timeout: float = LABEL_WINDOW_TIMEOUT_SECONDS,
    dialog_timeout: float = PRINT_DIALOG_TIMEOUT_SECONDS,
    close_timeout: float = PRINT_CLOSE_TIMEOUT_SECONDS,
) -> PrintResult:
    """BarTender 무료판(UltraLite·TSC Special Edition)용 인쇄.

    라벨을 BarTender 창에 열고 → Ctrl+P 로 인쇄 창을 띄워 → 프린터·매수를 채우고 →
    (auto_click 이면) 인쇄 버튼까지 눌러 준다. ``auto_click=False`` 면 프린터·매수를
    채운 인쇄 창을 열어 둔 채로 끝난다.
    """
    target = Path(str(path))
    count = max(1, int(copies or 1))
    result = PrintResult(path=str(target), printer=str(printer or ""), copies=count)
    if not target.is_file():
        result.reason = "missing_file"
        return result
    if not str(printer or "").strip():
        result.reason = "no_printer"
        return result
    backend = ui if ui is not None else default_ui()
    if not backend.is_windows():
        result.reason = "no_gui"
        return result
    exe = bartend_path or find_bartender()
    if not exe:
        result.reason = "no_bartender"
        return result
    result.extra.update({"bartender": str(exe), "mode": "window_ui", "auto_click": bool(auto_click)})
    try:
        return _print_via_window_impl(
            backend,
            target,
            str(printer),
            count,
            str(exe),
            result,
            bool(auto_click),
            window_timeout,
            dialog_timeout,
            close_timeout,
        )
    except Exception as exc:  # pragma: no cover - 방어
        result.reason = "ui_error"
        result.detail = str(exc)[:300]
        return result


def _print_via_window_impl(
    ui,
    target: Path,
    printer: str,
    copies: int,
    exe: str,
    result: PrintResult,
    auto_click: bool,
    window_timeout: float,
    dialog_timeout: float,
    close_timeout: float,
) -> PrintResult:
    filename = target.name
    exclude_pid = os.getpid()
    initial_windows = ui.list_windows()
    label_window = find_label_window(initial_windows, filename, exclude_pid=exclude_pid, ui=ui)
    found_via = "already_open" if label_window is not None else ""
    if label_window is None:
        existing_mains = {int(w.hwnd) for w in initial_windows if is_bartender_main_window(w)}
        if not ui.open_file(exe, target):
            result.reason = "open_failed"
            return result
        label_window = _poll_until(
            ui,
            lambda: find_label_window(ui.list_windows(), filename, exclude_pid=exclude_pid, ui=ui),
            window_timeout,
        )
        if label_window is not None:
            found_via = "title"
        else:
            label_window, found_via = _fallback_label_window(ui, filename, exclude_pid, existing_mains)
    if label_window is None:
        result.reason = "window_not_found"
        return result
    main_hwnd = int(label_window.hwnd)
    main_pid = int(getattr(label_window, "pid", 0) or 0)
    result.extra["label_window"] = main_hwnd
    if found_via:
        result.extra["label_window_via"] = found_via

    known_before = {int(w.hwnd) for w in ui.list_windows()}
    # 『프린터·수량만 채우고 인쇄 창 띄우기』로 열어 둔 인쇄 창이 이미 있으면 그 창을 그대로 쓴다.
    dialog = find_print_dialog(ui.list_windows(), main_hwnd, main_pid, ())
    if dialog is None:
        ui.bring_to_front(main_hwnd)
        ui.sleep(0.15)
        ui.send_ctrl_p(main_hwnd)
        dialog = _poll_until(
            ui,
            lambda: find_print_dialog(ui.list_windows(), main_hwnd, main_pid, known_before),
            dialog_timeout,
        )
    if dialog is None:
        result.reason = "print_dialog_not_found"
        return result
    dialog_hwnd = int(dialog.hwnd)
    result.extra["print_dialog"] = dialog_hwnd
    ui.bring_to_front(dialog_hwnd)
    ui.sleep(0.1)

    controls = ui.child_controls(dialog_hwnd)
    choice = _apply_printer_choice(ui, main_hwnd, dialog_hwnd, controls, printer, main_pid, dialog_timeout)
    restore_default = choice.restore_default
    try:
        if not choice.ok:
            result.reason = "printer_not_found"
            result.detail = choice.detail
            return result
        dialog_hwnd = int(choice.dialog_hwnd)
        controls = list(choice.controls)
        result.extra["printer_method"] = choice.method
        result.extra["print_dialog"] = dialog_hwnd

        # 매수 채우기
        edit = choose_copies_edit(controls, copies)
        if edit is None:
            if copies > 1:
                result.reason = "copies_failed"
                result.detail = "매수 입력칸을 찾지 못했습니다"
                return result
        else:
            if not ui.set_text(edit.hwnd, str(copies)):
                result.reason = "copies_failed"
                result.detail = "매수 칸에 값을 쓰지 못했습니다"
                return result
            actual = str(ui.get_text(edit.hwnd) or "").strip()
            if actual != str(copies):
                result.reason = "copies_failed"
                result.detail = f"매수 칸 값이 '{actual}' 그대로입니다"
                return result
            result.extra["copies_edit"] = int(edit.hwnd)

        ui.bring_to_front(dialog_hwnd)
        if not auto_click:
            result.extra["needs_confirm"] = True
            result.ok = True
            return result

        button = choose_print_button(controls)
        clicked = False
        if button is not None:
            result.extra["print_button"] = int(button.hwnd)
            clicked = bool(ui.click_button(button.hwnd))
        if not clicked:
            ui.send_enter(dialog_hwnd)
        closed = _wait_until(ui, lambda: not ui.is_window(dialog_hwnd), close_timeout)
        if not closed:
            result.reason = "print_not_started"
            result.detail = "인쇄 창이 닫히지 않았습니다. 인쇄 버튼을 직접 눌러 주세요."
            return result
        result.ok = True
        return result
    finally:
        if restore_default:
            try:
                ui.set_default_printer(restore_default)
            except Exception:  # pragma: no cover - 복원 실패는 인쇄 결과를 바꾸지 않는다
                pass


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


class BartenderUi:
    """BarTender 창을 다루는 데 필요한 기능 묶음(테스트에서는 가짜로 바꿔 끼운다)."""

    def is_windows(self) -> bool:
        return is_windows()

    def now(self) -> float:
        return time.monotonic()

    def sleep(self, seconds: float) -> None:
        if seconds > 0:
            time.sleep(seconds)

    def list_windows(self) -> list[WindowInfo]:
        raise NotImplementedError

    def child_controls(self, hwnd: int) -> list[ControlInfo]:
        raise NotImplementedError

    def child_window_titles(self, hwnd: int) -> list[str]:
        """창 안 자식 창들의 제목(캡션) — BarTender MDI 문서 창을 알아볼 때 쓴다."""
        raise NotImplementedError

    def open_file(self, exe: str, path: Path) -> bool:
        raise NotImplementedError

    def bring_to_front(self, hwnd: int) -> bool:
        raise NotImplementedError

    def send_ctrl_p(self, hwnd: int) -> bool:
        raise NotImplementedError

    def send_enter(self, hwnd: int) -> bool:
        raise NotImplementedError

    def send_escape(self, hwnd: int) -> bool:
        raise NotImplementedError

    def select_combo_text(self, hwnd: int, text: str) -> bool:
        raise NotImplementedError

    def set_text(self, hwnd: int, text: str) -> bool:
        raise NotImplementedError

    def get_text(self, hwnd: int) -> str:
        raise NotImplementedError

    def click_button(self, hwnd: int) -> bool:
        raise NotImplementedError

    def is_window(self, hwnd: int) -> bool:
        raise NotImplementedError

    def get_default_printer(self) -> str:
        raise NotImplementedError

    def set_default_printer(self, name: str) -> bool:
        raise NotImplementedError

    def spool_job_count(self, printer: str) -> int | None:
        raise NotImplementedError


def default_ui() -> BartenderUi:
    """실제 윈도우 API 를 쓰는 창 조작기."""
    return Win32Ui()


# ---- Win32 상수 ------------------------------------------------------------
WM_SETTEXT = 0x000C
WM_GETTEXT = 0x000D
WM_GETTEXTLENGTH = 0x000E
WM_COMMAND = 0x0111
CB_GETCOUNT = 0x0146
CB_GETCURSEL = 0x0147
CB_GETLBTEXT = 0x0148
CB_GETLBTEXTLEN = 0x0149
CB_SETCURSEL = 0x014E
CBN_SELCHANGE = 1
BM_CLICK = 0x00F5
SMTO_ABORTIFHUNG = 0x0002
GWL_STYLE = -16
BS_TYPEMASK = 0x000F
BS_DEFPUSHBUTTON = 0x0001
SW_SHOW = 5
SW_RESTORE = 9
VK_RETURN = 0x0D
VK_ESCAPE = 0x1B
VK_CONTROL = 0x11
VK_MENU = 0x12
VK_P = 0x50
KEYEVENTF_KEYUP = 0x0002
TH32CS_SNAPPROCESS = 0x00000002

_WIN32_API = None


def _win32():
    """user32·kernel32·winspool 핸들(윈도우에서만, 처음 쓸 때 불러온다)."""
    global _WIN32_API
    if _WIN32_API is None:
        _WIN32_API = _Win32Api()
    return _WIN32_API


class _Win32Api:
    """ctypes 로 윈도우 API 함수들의 반환형·인자형을 맞춰 둔다."""

    def __init__(self) -> None:
        import ctypes
        from ctypes import wintypes

        self.ctypes = ctypes
        self.wintypes = wintypes
        self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        self.kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self.winspool = ctypes.WinDLL("winspool.drv", use_last_error=True)
        self._set_prototypes()

    def _set_prototypes(self) -> None:
        ctypes = self.ctypes
        wintypes = self.wintypes
        HWND = wintypes.HWND
        BOOL = wintypes.BOOL
        DWORD = wintypes.DWORD
        UINT = wintypes.UINT
        LPARAM = ctypes.c_ssize_t
        WPARAM = ctypes.c_size_t
        LRESULT = ctypes.c_ssize_t
        self.WNDENUMPROC = ctypes.WINFUNCTYPE(BOOL, HWND, LPARAM)

        u = self.user32
        u.EnumWindows.argtypes = [self.WNDENUMPROC, LPARAM]
        u.EnumWindows.restype = BOOL
        u.EnumChildWindows.argtypes = [HWND, self.WNDENUMPROC, LPARAM]
        u.EnumChildWindows.restype = BOOL
        u.GetWindowTextW.argtypes = [HWND, wintypes.LPWSTR, ctypes.c_int]
        u.GetWindowTextW.restype = ctypes.c_int
        u.GetWindowTextLengthW.argtypes = [HWND]
        u.GetWindowTextLengthW.restype = ctypes.c_int
        u.GetClassNameW.argtypes = [HWND, wintypes.LPWSTR, ctypes.c_int]
        u.GetClassNameW.restype = ctypes.c_int
        u.GetWindowThreadProcessId.argtypes = [HWND, ctypes.POINTER(DWORD)]
        u.GetWindowThreadProcessId.restype = DWORD
        u.IsWindowVisible.argtypes = [HWND]
        u.IsWindowVisible.restype = BOOL
        u.IsWindowEnabled.argtypes = [HWND]
        u.IsWindowEnabled.restype = BOOL
        u.IsWindow.argtypes = [HWND]
        u.IsWindow.restype = BOOL
        u.IsIconic.argtypes = [HWND]
        u.IsIconic.restype = BOOL
        u.GetDlgCtrlID.argtypes = [HWND]
        u.GetDlgCtrlID.restype = ctypes.c_int
        u.GetParent.argtypes = [HWND]
        u.GetParent.restype = HWND
        u.GetForegroundWindow.argtypes = []
        u.GetForegroundWindow.restype = HWND
        u.GetWindowRect.argtypes = [HWND, ctypes.POINTER(wintypes.RECT)]
        u.GetWindowRect.restype = BOOL
        u.GetWindowLongW.argtypes = [HWND, ctypes.c_int]
        u.GetWindowLongW.restype = ctypes.c_long
        u.SendMessageTimeoutW.argtypes = [
            HWND, UINT, WPARAM, LPARAM, UINT, UINT, ctypes.POINTER(ctypes.c_size_t)
        ]
        u.SendMessageTimeoutW.restype = LRESULT
        u.PostMessageW.argtypes = [HWND, UINT, WPARAM, LPARAM]
        u.PostMessageW.restype = BOOL
        u.SetForegroundWindow.argtypes = [HWND]
        u.SetForegroundWindow.restype = BOOL
        u.ShowWindow.argtypes = [HWND, ctypes.c_int]
        u.ShowWindow.restype = BOOL
        u.BringWindowToTop.argtypes = [HWND]
        u.BringWindowToTop.restype = BOOL
        u.AttachThreadInput.argtypes = [DWORD, DWORD, BOOL]
        u.AttachThreadInput.restype = BOOL
        u.SetFocus.argtypes = [HWND]
        u.SetFocus.restype = HWND
        u.keybd_event.argtypes = [wintypes.BYTE, wintypes.BYTE, DWORD, ctypes.c_size_t]
        u.keybd_event.restype = None

        k = self.kernel32
        k.GetCurrentThreadId.argtypes = []
        k.GetCurrentThreadId.restype = DWORD
        k.CloseHandle.argtypes = [wintypes.HANDLE]
        k.CloseHandle.restype = BOOL

        class PROCESSENTRY32W(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD),
                ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.c_size_t),
                ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", ctypes.c_long),
                ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260),
            ]

        self.PROCESSENTRY32W = PROCESSENTRY32W
        k.CreateToolhelp32Snapshot.argtypes = [DWORD, DWORD]
        k.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
        k.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
        k.Process32FirstW.restype = BOOL
        k.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
        k.Process32NextW.restype = BOOL

        w = self.winspool
        w.OpenPrinterW.argtypes = [wintypes.LPWSTR, ctypes.POINTER(wintypes.HANDLE), ctypes.c_void_p]
        w.OpenPrinterW.restype = BOOL
        w.ClosePrinter.argtypes = [wintypes.HANDLE]
        w.ClosePrinter.restype = BOOL
        w.GetPrinterW.argtypes = [
            wintypes.HANDLE, DWORD, ctypes.c_void_p, DWORD, ctypes.POINTER(DWORD)
        ]
        w.GetPrinterW.restype = BOOL
        w.SetDefaultPrinterW.argtypes = [wintypes.LPWSTR]
        w.SetDefaultPrinterW.restype = BOOL
        w.GetDefaultPrinterW.argtypes = [wintypes.LPWSTR, ctypes.POINTER(DWORD)]
        w.GetDefaultPrinterW.restype = BOOL


class Win32Ui(BartenderUi):
    """윈도우 API(ctypes)로 BarTender 창을 실제로 다룬다."""

    # --- 시간 -------------------------------------------------------------
    def now(self) -> float:
        return time.monotonic()

    def sleep(self, seconds: float) -> None:
        if seconds > 0:
            time.sleep(seconds)

    def is_windows(self) -> bool:
        return is_windows()

    # --- 최상위 윈도우 ---------------------------------------------------
    def list_windows(self) -> list[WindowInfo]:
        api = _win32()
        ctypes, wintypes = api.ctypes, api.wintypes
        bartender_pids = self._process_ids("bartend.exe")
        windows: list[WindowInfo] = []

        def _callback(hwnd, _lparam):
            handle = int(hwnd)
            pid = wintypes.DWORD(0)
            api.user32.GetWindowThreadProcessId(handle, ctypes.byref(pid))
            windows.append(
                WindowInfo(
                    hwnd=handle,
                    title=self._window_title(api, handle),
                    class_name=self._class_name(api, handle),
                    pid=int(pid.value),
                    visible=bool(api.user32.IsWindowVisible(handle)),
                    process_name="bartend.exe" if int(pid.value) in bartender_pids else "",
                )
            )
            return True

        api.user32.EnumWindows(api.WNDENUMPROC(_callback), 0)
        return windows

    @staticmethod
    def _process_ids(process_name: str) -> set[int]:
        """실행 중인 프로세스 이름(예: bartend.exe)의 PID 목록."""
        api = _win32()
        ctypes = api.ctypes
        wanted = str(process_name or "").casefold()
        pids: set[int] = set()
        if not wanted:
            return pids
        snapshot = api.kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        invalid = ctypes.c_void_p(-1).value
        if not snapshot or int(snapshot) == invalid:
            return pids
        try:
            entry = api.PROCESSENTRY32W()
            entry.dwSize = ctypes.sizeof(api.PROCESSENTRY32W)
            ok = api.kernel32.Process32FirstW(snapshot, ctypes.byref(entry))
            while ok:
                if str(entry.szExeFile).casefold() == wanted:
                    pids.add(int(entry.th32ProcessID))
                ok = api.kernel32.Process32NextW(snapshot, ctypes.byref(entry))
        finally:
            api.kernel32.CloseHandle(snapshot)
        return pids

    @staticmethod
    def _window_title(api, hwnd: int) -> str:
        ctypes = api.ctypes
        length = api.user32.GetWindowTextLengthW(int(hwnd))
        size = max(int(length or 0) + 1, 2)
        buf = ctypes.create_unicode_buffer(size)
        api.user32.GetWindowTextW(int(hwnd), buf, size)
        return buf.value

    @staticmethod
    def _class_name(api, hwnd: int) -> str:
        ctypes = api.ctypes
        buf = ctypes.create_unicode_buffer(256)
        api.user32.GetClassNameW(int(hwnd), buf, 256)
        return buf.value

    @staticmethod
    def _send(api, hwnd: int, message: int, wparam: int = 0, lparam: int = 0, timeout_ms: int = 1500) -> int | None:
        """SendMessageTimeoutW — 멈춘 창을 기다리다 프로그램이 멈추지 않게."""
        ctypes = api.ctypes
        result = ctypes.c_size_t(0)
        ok = api.user32.SendMessageTimeoutW(
            int(hwnd), int(message), wparam, lparam, SMTO_ABORTIFHUNG, int(timeout_ms), ctypes.byref(result)
        )
        if not ok:
            return None
        value = int(result.value)
        bits = ctypes.sizeof(ctypes.c_size_t) * 8
        if value >= (1 << (bits - 1)):
            value -= 1 << bits
        return value

    def _control_text(self, api, hwnd: int) -> str:
        ctypes = api.ctypes
        length = self._send(api, hwnd, WM_GETTEXTLENGTH, 0, 0)
        if length is None or length < 0:
            length = 0
        buf = ctypes.create_unicode_buffer(int(length) + 2)
        got = self._send(api, hwnd, WM_GETTEXT, len(buf), ctypes.addressof(buf))
        if got is None:
            return ""
        return buf.value

    def _combo_items(self, api, hwnd: int) -> tuple[str, ...]:
        ctypes = api.ctypes
        count = self._send(api, hwnd, CB_GETCOUNT, 0, 0)
        if count is None or count <= 0:
            return ()
        items: list[str] = []
        for index in range(int(count)):
            length = self._send(api, hwnd, CB_GETLBTEXTLEN, index, 0)
            if length is None or length < 0:
                continue
            buf = ctypes.create_unicode_buffer(int(length) + 2)
            got = self._send(api, hwnd, CB_GETLBTEXT, index, ctypes.addressof(buf))
            if got is not None and got >= 0:
                items.append(buf.value)
        return tuple(items)

    # --- 창 안의 컨트롤 ---------------------------------------------------
    def child_controls(self, hwnd: int) -> list[ControlInfo]:
        api = _win32()
        controls: list[ControlInfo] = []

        def _callback(child, _lparam):
            controls.append(self._control_info(api, int(child)))
            return True

        api.user32.EnumChildWindows(int(hwnd), api.WNDENUMPROC(_callback), 0)
        return controls

    def child_window_titles(self, hwnd: int) -> list[str]:
        """창 안 자식 창들의 제목(캡션)을 GetWindowTextW 로 읽는다.

        다른 프로세스의 창 캡션도 읽히고, 창이 멈춰 있어도 멈추지 않는다.
        (WM_GETTEXT 는 다른 프로세스의 콤보박스·편집칸 같은 표준 컨트롤에만 통하고
        BarTender 의 문서 창 같은 사용자 정의 창에는 통하지 않는다.)
        """
        api = _win32()
        titles: list[str] = []

        def _callback(child, _lparam):
            titles.append(self._window_title(api, int(child)))
            return True

        api.user32.EnumChildWindows(int(hwnd), api.WNDENUMPROC(_callback), 0)
        return titles

    def _control_info(self, api, hwnd: int) -> ControlInfo:
        ctypes, wintypes = api.ctypes, api.wintypes
        cls = self._class_name(api, hwnd)
        text = self._control_text(api, hwnd)
        items: tuple[str, ...] = ()
        folded = cls.strip().casefold()
        if folded == "combobox":
            items = self._combo_items(api, hwnd)
            current = self._send(api, hwnd, CB_GETCURSEL, 0, 0)
            if current is not None and 0 <= current < len(items):
                text = items[int(current)]
        rect = wintypes.RECT()
        api.user32.GetWindowRect(hwnd, ctypes.byref(rect))
        style = int(api.user32.GetWindowLongW(hwnd, GWL_STYLE) or 0) & 0xFFFFFFFF
        return ControlInfo(
            hwnd=int(hwnd),
            class_name=cls,
            text=text,
            ctrl_id=int(api.user32.GetDlgCtrlID(hwnd) or 0),
            visible=bool(api.user32.IsWindowVisible(hwnd)),
            enabled=bool(api.user32.IsWindowEnabled(hwnd)),
            left=int(rect.left),
            top=int(rect.top),
            right=int(rect.right),
            bottom=int(rect.bottom),
            items=items,
            default_button=(folded == "button" and (style & BS_TYPEMASK) == BS_DEFPUSHBUTTON),
        )

    # --- 동작 -------------------------------------------------------------
    def open_file(self, exe: str, path: Path) -> bool:
        """라벨 파일을 연다 — 탐색기 더블클릭처럼, 안 되면 ``bartend.exe /F=`` 로."""
        return open_label_file(path, exe)

    def bring_to_front(self, hwnd: int) -> bool:
        """창을 앞으로 올리고 포커스를 준다(AttachThreadInput 우회 포함)."""
        api = _win32()
        u, k = api.user32, api.kernel32
        handle = int(hwnd)
        if u.IsIconic(handle):
            u.ShowWindow(handle, SW_RESTORE)
        foreground = u.GetForegroundWindow()
        foreground_thread = u.GetWindowThreadProcessId(int(foreground), None) if foreground else 0
        target_thread = u.GetWindowThreadProcessId(handle, None)
        current_thread = k.GetCurrentThreadId()
        attached: list[int] = []
        for other in (foreground_thread, target_thread):
            other = int(other or 0)
            if other and other != current_thread and other not in attached:
                if u.AttachThreadInput(current_thread, other, True):
                    attached.append(other)
        try:
            u.BringWindowToTop(handle)
            u.ShowWindow(handle, SW_SHOW)
            u.SetForegroundWindow(handle)
            u.SetFocus(handle)
        finally:
            for other in attached:
                u.AttachThreadInput(current_thread, other, False)
        if int(u.GetForegroundWindow() or 0) == handle:
            return True
        # Alt 키를 눌러 전면 전환 허용을 푼 뒤 한 번 더 시도한다.
        u.keybd_event(VK_MENU, 0, 0, 0)
        u.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
        u.SetForegroundWindow(handle)
        return int(u.GetForegroundWindow() or 0) == handle

    def _press_key(self, hwnd: int, vk: int) -> bool:
        api = _win32()
        self.bring_to_front(hwnd)
        self.sleep(0.12)
        api.user32.keybd_event(vk, 0, 0, 0)
        self.sleep(0.03)
        api.user32.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)
        return True

    def send_ctrl_p(self, hwnd: int) -> bool:
        api = _win32()
        self.bring_to_front(hwnd)
        self.sleep(0.12)
        u = api.user32
        u.keybd_event(VK_CONTROL, 0, 0, 0)
        self.sleep(0.03)
        u.keybd_event(VK_P, 0, 0, 0)
        self.sleep(0.03)
        u.keybd_event(VK_P, 0, KEYEVENTF_KEYUP, 0)
        self.sleep(0.03)
        u.keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0)
        return True

    def send_enter(self, hwnd: int) -> bool:
        return self._press_key(hwnd, VK_RETURN)

    def send_escape(self, hwnd: int) -> bool:
        return self._press_key(hwnd, VK_ESCAPE)

    def select_combo_text(self, hwnd: int, text: str) -> bool:
        api = _win32()
        handle = int(hwnd)
        items = self._combo_items(api, handle)
        index = find_combo_index(items, text)
        if index is None:
            return False
        previous = self._send(api, handle, CB_SETCURSEL, index, 0)
        if previous is None or previous < 0:
            return False

        # 쓸 수 있는(editable) 콤보박스의 Edit 자식에도 같은 글자를 써 둔다.
        def _write_edit(child, _lparam):
            child_handle = int(child)
            if self._class_name(api, child_handle).strip().casefold() == "edit":
                self._set_control_text(api, child_handle, str(text))
            return True

        api.user32.EnumChildWindows(handle, api.WNDENUMPROC(_write_edit), 0)

        # 부모에게 CBN_SELCHANGE 를 알려 준다(CB_SETCURSEL 은 알림을 보내지 않는다).
        parent = api.user32.GetParent(handle)
        ctrl_id = int(api.user32.GetDlgCtrlID(handle) or 0)
        if parent:
            wparam = (CBN_SELCHANGE << 16) | (ctrl_id & 0xFFFF)
            api.user32.PostMessageW(int(parent), WM_COMMAND, wparam, handle)
        return True

    def _set_control_text(self, api, hwnd: int, text: str) -> bool:
        ctypes = api.ctypes
        buf = ctypes.create_unicode_buffer(str(text))
        result = self._send(api, int(hwnd), WM_SETTEXT, 0, ctypes.addressof(buf))
        return result is not None and result > 0

    def set_text(self, hwnd: int, text: str) -> bool:
        return self._set_control_text(_win32(), int(hwnd), str(text))

    def get_text(self, hwnd: int) -> str:
        return self._control_text(_win32(), int(hwnd))

    def click_button(self, hwnd: int) -> bool:
        api = _win32()
        return bool(api.user32.PostMessageW(int(hwnd), BM_CLICK, 0, 0))

    def is_window(self, hwnd: int) -> bool:
        api = _win32()
        return bool(api.user32.IsWindow(int(hwnd)))

    # --- 프린터 -----------------------------------------------------------
    def get_default_printer(self) -> str:
        api = _win32()
        ctypes, wintypes = api.ctypes, api.wintypes
        needed = wintypes.DWORD(0)
        api.winspool.GetDefaultPrinterW(None, ctypes.byref(needed))
        if int(needed.value) <= 0:
            return ""
        buf = ctypes.create_unicode_buffer(int(needed.value))
        if not api.winspool.GetDefaultPrinterW(buf, ctypes.byref(needed)):
            return ""
        return buf.value

    def set_default_printer(self, name: str) -> bool:
        api = _win32()
        if not str(name or "").strip():
            return False
        return bool(api.winspool.SetDefaultPrinterW(str(name)))

    def spool_job_count(self, printer: str) -> int | None:
        """프린터 대기열에 걸려 있는 작업 수(GetPrinter 레벨 2 의 cJobs)."""
        api = _win32()
        ctypes, wintypes = api.ctypes, api.wintypes
        if not str(printer or "").strip():
            return None
        handle = wintypes.HANDLE()
        if not api.winspool.OpenPrinterW(str(printer), ctypes.byref(handle), None):
            return None
        try:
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

            needed = wintypes.DWORD(0)
            api.winspool.GetPrinterW(handle, 2, None, 0, ctypes.byref(needed))
            if int(needed.value) <= 0:
                return None
            buffer = ctypes.create_string_buffer(int(needed.value))
            if not api.winspool.GetPrinterW(handle, 2, buffer, int(needed.value), ctypes.byref(needed)):
                return None
            info = ctypes.cast(buffer, ctypes.POINTER(PRINTER_INFO_2W)).contents
            return int(info.cJobs)
        finally:
            api.winspool.ClosePrinter(handle)


def print_path(
    path: str | Path,
    printer: str,
    copies: int = 1,
    *,
    bartend_path: str | None = None,
    show_dialog: bool = False,
    window_mode: bool = False,
    auto_click: bool = True,
    runner: Callable[[str], tuple[int | None, str]] | None = None,
    shell_runner: Callable[[str, str], bool] | None = None,
    ui=None,
) -> PrintResult:
    """파일 종류에 맞춰 인쇄한다(.btw → BarTender, 그 밖 → 윈도우 기본 인쇄).

    ``window_mode=True`` 면 UltraLite·TSC Special Edition 무료판용 창 모드
    (``print_label_via_window``)로 인쇄한다.
    """
    if is_label_file(path):
        if window_mode:
            return print_label_via_window(
                path,
                printer,
                copies,
                bartend_path=bartend_path,
                auto_click=auto_click,
                ui=ui,
            )
        return print_label(
            path,
            printer,
            copies,
            bartend_path=bartend_path,
            show_dialog=show_dialog,
            runner=runner,
        )
    return print_generic(path, printer, copies, shell_runner=shell_runner)


def _startfile_open(target: Path) -> bool:
    """윈도우 탐색기에서 더블클릭한 것처럼 기본 프로그램(BarTender)으로 연다."""
    try:
        os.startfile(str(target))  # type: ignore[attr-defined]
        return True
    except (OSError, AttributeError):
        return False


def _popen_open(exe: str, target: Path) -> bool:
    """``bartend.exe /F="파일"`` 로 연다(탐색기 연결이 없는 설치본 대비).

    BarTender 는 bare 경로만 주면(``bartend.exe 파일.btw``) 열지 않는 판이 있다.
    """
    try:
        subprocess.Popen([str(exe), f"/F={target}"], cwd=str(target.parent))
        return True
    except OSError:
        return False


def open_label_file(path: str | Path, exe: str | None = None) -> bool:
    """라벨(.btw) 파일을 BarTender 로 연다.

    이미 켜져 있는 BarTender 에도 새 라벨이 열리도록 윈도우 탐색기 더블클릭과 같은
    ``os.startfile`` 을 먼저 쓰고, 그것이 실패할 때만 ``bartend.exe /F="파일"`` 로 실행한다.
    """
    target = Path(str(path))
    if not target.is_file() or not is_windows():
        return False
    if _startfile_open(target):
        return True
    program = exe or find_bartender()
    if program and _popen_open(str(program), target):
        return True
    return False


def open_in_bartender(path: str | Path, exe: str | None = None) -> bool:
    """BarTender 프로그램으로 파일을 연다(인쇄 명령이 막혔을 때 대신)."""
    return open_label_file(path, exe)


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
    if "command_ignored" in reasons:
        lines.append(
            "BarTender 무료판(TSC Special Edition·UltraLite)은 명령줄 바로 인쇄를 무시합니다.\n"
            "인쇄 창에서 '창 열어서 인쇄 (TSC 무료판·UltraLite용)'를 체크하면 라벨을 열고 "
            "프린터·수량을 자동으로 채워 인쇄합니다."
        )
    if reasons & {"command_failed", "timeout"}:
        lines.append(
            "BarTender Basic·Professional 에디션은 창 없이 바로 인쇄하는 명령이 막혀 있을 수 있습니다.\n"
            "'인쇄 창 열기'를 누르면 프린터와 수량이 미리 채워진 인쇄 창이 열리니, 인쇄 버튼만 눌러 주세요."
        )
    if reasons & {"window_not_found", "print_dialog_not_found", "open_failed"}:
        lines.append(
            "BarTender 창에서 라벨을 여는 동안 문제가 생겼습니다. BarTender를 한 번 열어 둔 뒤 다시 시도하거나, "
            "실패 안내의 'BarTender로 열기'로 직접 열어 인쇄해 주세요."
        )
    if "printer_not_found" in reasons:
        lines.append(
            "선택한 프린터 이름이 BarTender 인쇄 창의 프린터 목록에 없습니다. "
            "라벨 인쇄 창에서 프린터 이름을 윈도우에 설치된 이름과 띄우기까지 같게 맞춰 주세요."
        )
    if "copies_failed" in reasons:
        lines.append(
            "BarTender 인쇄 창에서 매수 입력칸을 찾지 못했습니다. 인쇄 창에서 매수를 직접 확인해 주세요."
        )
    if "print_not_started" in reasons:
        lines.append(
            "인쇄 버튼을 누른 뒤에도 인쇄 창이 닫히지 않았습니다. 열려 있는 인쇄 창에서 내용을 확인하고 "
            "인쇄 버튼을 직접 눌러 주세요."
        )
    if "ui_error" in reasons:
        lines.append(
            "BarTender 창을 자동으로 다루다 오류가 생겼습니다. 'BarTender로 열기'로 직접 인쇄해 주세요."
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
    _VERSION_STRINGS_CACHE.clear()
