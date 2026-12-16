"""윈도우 탐색기처럼 파일 미리 보기·썸네일을 띄우는 도우미 (ctypes 만 사용).

두 가지 윈도우 셸 기능을 쓴다.

1. ``IShellItemImageFactory::GetImage`` — 윈도우에 등록된 썸네일 공급자
   (BarTender ``.btw`` 라벨, PDF 첫 쪽, Office 문서 표지, 동영상 프레임 등)가
   만들어 주는 고해상도 썸네일을 ``HBITMAP`` 으로 받아 ``QImage`` 로 바꾼다.
   ``SIIGBF_THUMBNAILONLY`` 를 주므로 진짜 썸네일이 없으면 일반 아이콘 대신
   깨끗하게 실패한다.

2. ``IPreviewHandler`` — ``HKCR\\.ext\\ShellEx\\{8895b1c6-...}`` 에 등록된
   살아 있는 미리 보기 처리기(예: Office·PDF·한글 미리 보기 창)를
   ``QWidget`` 안에 띄운다. 처리기가 없거나 실패하면 1번 썸네일로 대신한다.

윈도우가 아닌 곳(리눅스 테스트 등)에서는 아무 것도 하지 않고
``None`` / ``False`` 를 돌려주므로 import 자체는 어디서나 안전하다.
"""
from __future__ import annotations

import contextlib
import ctypes
import os
import re
import sys
import uuid
from pathlib import Path
from typing import Any, Callable, Iterator

from PySide6.QtCore import Qt
from PySide6.QtGui import QImage, QPainter
from PySide6.QtWidgets import QWidget

# ---------------------------------------------------------------------------
# 상수
# ---------------------------------------------------------------------------
SIIGBF_RESIZETOFIT = 0x0
SIIGBF_BIGGERSIZEOK = 0x1
SIIGBF_MEMORYONLY = 0x2
SIIGBF_ICONONLY = 0x4
SIIGBF_THUMBNAILONLY = 0x8
SIIGBF_INCACHEONLY = 0x10
SIIGBF_CROPTOSQUARE = 0x20
SIIGBF_WIDETHUMBNAILS = 0x40
SIIGBF_ICONBACKGROUND = 0x80
SIIGBF_SCALEUP = 0x100

#: 진짜 썸네일만 요청한다(없으면 실패 → 메타 정보만 보여 줌).
THUMBNAIL_FLAGS = SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK

IID_IShellItemImageFactory = "{bcc18b79-ba16-442f-80c4-8a59c30c463b}"
IID_IShellItem = "{43826d1e-e718-42ee-bc55-a1e261c37bfe}"
IID_IPreviewHandler = "{8895b1c6-b41f-4c1c-a562-0d564250836f}"
IID_IInitializeWithFile = "{b7d14566-0509-4cce-a71f-0a554233bd9b}"
IID_IInitializeWithStream = "{b824b49d-22ac-4161-ac8a-9916e8fa3f7f}"
IID_IInitializeWithItem = "{7f73be3f-fb79-493c-a6c7-7ee14e245841}"

#: 탐색기 '미리 보기 창' 에 쓰는 미리 보기 처리기 등록 키.
PREVIEW_HANDLER_KEY = IID_IPreviewHandler

CLSCTX_INPROC_SERVER = 0x1
CLSCTX_LOCAL_SERVER = 0x4
CLSCTX_PREVIEW = CLSCTX_LOCAL_SERVER | CLSCTX_INPROC_SERVER

COINIT_APARTMENTTHREADED = 0x2
COINIT_DISABLE_OLE1DDE = 0x4

STGM_READ = 0x00000000
STGM_SHARE_DENY_WRITE = 0x00000020
FILE_ATTRIBUTE_NORMAL = 0x00000080

DIB_RGB_COLORS = 0
BI_RGB = 0

# IPreviewHandler vtable indices (IUnknown 다음부터)
_IPH_SETWINDOW = 3
_IPH_SETRECT = 4
_IPH_DOPREVIEW = 5
_IPH_UNLOAD = 6

_CLSID_RE = re.compile(
    r"^\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}$"
)

_HRESULT = ctypes.c_int32
_DWORD = ctypes.c_uint32
_BOOL = ctypes.c_int32
_ULONG = ctypes.c_uint32

if hasattr(ctypes, "WINFUNCTYPE"):  # 윈도우
    _FUNCTYPE = ctypes.WINFUNCTYPE
else:  # 테스트용 리눅스
    _FUNCTYPE = ctypes.CFUNCTYPE


def is_windows() -> bool:
    return sys.platform == "win32"


# ---------------------------------------------------------------------------
# Win32 구조체
# ---------------------------------------------------------------------------
class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_uint32),
        ("Data2", ctypes.c_uint16),
        ("Data3", ctypes.c_uint16),
        ("Data4", ctypes.c_ubyte * 8),
    ]


class SIZE(ctypes.Structure):
    _fields_ = [("cx", ctypes.c_int32), ("cy", ctypes.c_int32)]


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_int32),
        ("top", ctypes.c_int32),
        ("right", ctypes.c_int32),
        ("bottom", ctypes.c_int32),
    ]


class BITMAP(ctypes.Structure):
    _fields_ = [
        ("bmType", ctypes.c_int32),
        ("bmWidth", ctypes.c_int32),
        ("bmHeight", ctypes.c_int32),
        ("bmWidthBytes", ctypes.c_int32),
        ("bmPlanes", ctypes.c_uint16),
        ("bmBitsPixel", ctypes.c_uint16),
        ("bmBits", ctypes.c_void_p),
    ]


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ("biSize", ctypes.c_uint32),
        ("biWidth", ctypes.c_int32),
        ("biHeight", ctypes.c_int32),
        ("biPlanes", ctypes.c_uint16),
        ("biBitCount", ctypes.c_uint16),
        ("biCompression", ctypes.c_uint32),
        ("biSizeImage", ctypes.c_uint32),
        ("biXPelsPerMeter", ctypes.c_int32),
        ("biYPelsPerMeter", ctypes.c_int32),
        ("biClrUsed", ctypes.c_uint32),
        ("biClrImportant", ctypes.c_uint32),
    ]


def guid_from_string(text: str) -> GUID:
    """'{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}' 문자열을 GUID 구조체로."""
    parsed = uuid.UUID(str(text).strip().strip("{}"))
    guid = GUID()
    guid.Data1 = parsed.time_low
    guid.Data2 = parsed.time_mid
    guid.Data3 = parsed.time_hi_version
    raw = parsed.bytes[8:]
    for index in range(8):
        guid.Data4[index] = raw[index]
    return guid


def guid_to_string(guid: GUID) -> str:
    raw = bytes(guid.Data4)
    value = uuid.UUID(
        fields=(
            guid.Data1,
            guid.Data2,
            guid.Data3,
            raw[0],
            raw[1],
            int.from_bytes(raw[2:], "big"),
        )
    )
    return "{" + str(value) + "}"


# ---------------------------------------------------------------------------
# ctypes DLL 불러오기 (테스트에서는 이 캐시를 가짜 객체로 바꿔 끼운다)
# ---------------------------------------------------------------------------
_LIBS: dict[str, Any] = {}


def _get_lib(name: str) -> Any:
    if name in _LIBS:
        return _LIBS[name]
    if not is_windows():
        raise OSError("Windows only")
    lib = ctypes.WinDLL(name, use_last_error=True)  # type: ignore[attr-defined]
    _LIBS[name] = lib
    return lib


def _shell32() -> Any:
    lib = _get_lib("shell32")
    lib.SHCreateItemFromParsingName.argtypes = [
        ctypes.c_wchar_p,
        ctypes.c_void_p,
        ctypes.POINTER(GUID),
        ctypes.POINTER(ctypes.c_void_p),
    ]
    lib.SHCreateItemFromParsingName.restype = _HRESULT
    return lib


def _shlwapi() -> Any:
    lib = _get_lib("shlwapi")
    lib.SHCreateStreamOnFileEx.argtypes = [
        ctypes.c_wchar_p,
        _DWORD,
        _DWORD,
        _BOOL,
        ctypes.c_void_p,
        ctypes.POINTER(ctypes.c_void_p),
    ]
    lib.SHCreateStreamOnFileEx.restype = _HRESULT
    return lib


def _ole32() -> Any:
    lib = _get_lib("ole32")
    lib.CoInitializeEx.argtypes = [ctypes.c_void_p, _DWORD]
    lib.CoInitializeEx.restype = _HRESULT
    lib.CoUninitialize.argtypes = []
    lib.CoUninitialize.restype = None
    lib.CoCreateInstance.argtypes = [
        ctypes.POINTER(GUID),
        ctypes.c_void_p,
        _DWORD,
        ctypes.POINTER(GUID),
        ctypes.POINTER(ctypes.c_void_p),
    ]
    lib.CoCreateInstance.restype = _HRESULT
    return lib


def _gdi32() -> Any:
    lib = _get_lib("gdi32")
    lib.GetObjectW.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(BITMAP)]
    lib.GetObjectW.restype = ctypes.c_int
    lib.GetDIBits.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        _DWORD,
        _DWORD,
        ctypes.c_void_p,
        ctypes.POINTER(BITMAPINFOHEADER),
        _DWORD,
    ]
    lib.GetDIBits.restype = ctypes.c_int
    lib.CreateCompatibleDC.argtypes = [ctypes.c_void_p]
    lib.CreateCompatibleDC.restype = ctypes.c_void_p
    lib.DeleteDC.argtypes = [ctypes.c_void_p]
    lib.DeleteDC.restype = _BOOL
    lib.DeleteObject.argtypes = [ctypes.c_void_p]
    lib.DeleteObject.restype = _BOOL
    return lib


# ---------------------------------------------------------------------------
# COM 도우미
# ---------------------------------------------------------------------------
def _ptr_value(ptr: Any) -> int:
    if ptr is None:
        return 0
    if isinstance(ptr, ctypes.c_void_p):
        return int(ptr.value or 0)
    if isinstance(ptr, int):
        return ptr
    try:
        return int(ctypes.cast(ptr, ctypes.c_void_p).value or 0)
    except Exception:
        return 0


_PROTO_CACHE: dict[tuple[Any, tuple[Any, ...]], Any] = {}


def _proto(restype: Any, argtypes: tuple[Any, ...]) -> Any:
    key = (restype, argtypes)
    proto = _PROTO_CACHE.get(key)
    if proto is None:
        proto = _FUNCTYPE(restype, ctypes.c_void_p, *argtypes)
        _PROTO_CACHE[key] = proto
    return proto


def _vtbl_call(ptr: Any, index: int, restype: Any, argtypes: tuple[Any, ...], *args: Any) -> Any:
    """COM 인터페이스 포인터의 vtable[index] 메서드를 부른다."""
    value = _ptr_value(ptr)
    if not value:
        raise ValueError("null COM pointer")
    table = ctypes.cast(
        ctypes.c_void_p(value), ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))
    ).contents
    address = table[index]
    if not address:
        raise ValueError("null vtable entry")
    function = _proto(restype, argtypes)(address)
    return function(ctypes.c_void_p(value), *args)


def _failed(hr: Any) -> bool:
    try:
        return int(hr) < 0
    except (TypeError, ValueError):
        return True


def _com_release(ptr: Any) -> None:
    if not _ptr_value(ptr):
        return
    try:
        _vtbl_call(ptr, 2, _ULONG, ())
    except Exception:
        pass


def _com_query_interface(ptr: Any, iid: str | GUID) -> ctypes.c_void_p | None:
    try:
        guid = guid_from_string(iid) if isinstance(iid, str) else iid
        out = ctypes.c_void_p()
        hr = _vtbl_call(
            ptr,
            0,
            _HRESULT,
            (ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)),
            ctypes.byref(guid),
            ctypes.byref(out),
        )
        if not _failed(hr) and out.value:
            return out
    except Exception:
        pass
    return None


@contextlib.contextmanager
def com_initialized() -> Iterator[bool]:
    """이 스레드에서 COM(STA) 을 준비한다. 이미 준비돼 있으면 그대로 둔다."""
    if not is_windows():
        yield False
        return
    balanced = False
    try:
        ole32 = _ole32()
        hr = ole32.CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE)
        # S_OK(0) 또는 S_FALSE(1) 일 때만 우리가 짝을 맞춰 CoUninitialize 한다.
        balanced = int(hr) in (0, 1)
    except Exception:
        balanced = False
    try:
        yield balanced
    finally:
        if balanced:
            try:
                _ole32().CoUninitialize()
            except Exception:
                pass


def _create_shell_item(path: str) -> ctypes.c_void_p | None:
    try:
        shell32 = _shell32()
        item = ctypes.c_void_p()
        iid = guid_from_string(IID_IShellItem)
        hr = shell32.SHCreateItemFromParsingName(
            path, None, ctypes.byref(iid), ctypes.byref(item)
        )
        if not _failed(hr) and item.value:
            return item
    except Exception:
        pass
    return None


def _create_stream_on_file(path: str) -> ctypes.c_void_p | None:
    try:
        shlwapi = _shlwapi()
        stream = ctypes.c_void_p()
        mode = STGM_READ | STGM_SHARE_DENY_WRITE
        hr = shlwapi.SHCreateStreamOnFileEx(
            path, mode, FILE_ATTRIBUTE_NORMAL, 0, None, ctypes.byref(stream)
        )
        if not _failed(hr) and stream.value:
            return stream
    except Exception:
        pass
    return None


def _co_create_instance(clsid: str | GUID, iid: str | GUID) -> ctypes.c_void_p | None:
    try:
        ole32 = _ole32()
        clsid_guid = guid_from_string(clsid) if isinstance(clsid, str) else clsid
        iid_guid = guid_from_string(iid) if isinstance(iid, str) else iid
        out = ctypes.c_void_p()
        hr = ole32.CoCreateInstance(
            ctypes.byref(clsid_guid),
            None,
            CLSCTX_PREVIEW,
            ctypes.byref(iid_guid),
            ctypes.byref(out),
        )
        if not _failed(hr) and out.value:
            return out
    except Exception:
        pass
    return None


def _initialize_preview_handler(
    handler: Any, path: str
) -> tuple[Any, list[Any]] | None:
    """IInitializeWithFile → IInitializeWithStream → IInitializeWithItem 순서로 초기화.

    성공하면 (초기화 인터페이스 포인터, 살려 둘 참조 목록) 을 돌려준다.
    """
    init_file = _com_query_interface(handler, IID_IInitializeWithFile)
    if init_file is not None:
        try:
            hr = _vtbl_call(
                init_file, 3, _HRESULT, (ctypes.c_wchar_p, _DWORD), path, 0
            )
            if not _failed(hr):
                return init_file, []
        except Exception:
            pass
        _com_release(init_file)

    init_stream = _com_query_interface(handler, IID_IInitializeWithStream)
    if init_stream is not None:
        stream = _create_stream_on_file(path)
        if stream is not None:
            try:
                hr = _vtbl_call(init_stream, 3, _HRESULT, (ctypes.c_void_p, _DWORD), stream, 0)
                if not _failed(hr):
                    return init_stream, [stream]
            except Exception:
                pass
            _com_release(stream)
        _com_release(init_stream)

    init_item = _com_query_interface(handler, IID_IInitializeWithItem)
    if init_item is not None:
        item = _create_shell_item(path)
        if item is not None:
            try:
                hr = _vtbl_call(init_item, 3, _HRESULT, (ctypes.c_void_p, _DWORD), item, 0)
                if not _failed(hr):
                    return init_item, [item]
            except Exception:
                pass
            _com_release(item)
        _com_release(init_item)

    return None


# ---------------------------------------------------------------------------
# 1) 썸네일 (IShellItemImageFactory)
# ---------------------------------------------------------------------------
def qimage_from_bgra(data: bytes, width: int, height: int) -> QImage:
    """BGRA 32비트 픽셀 버퍼(위→아래)를 QImage 로 복사한다.

    GDI 가 알파를 채우지 않아 알파가 전부 0 이면 불투명으로 간주해 255 로 바꾼다.
    """
    stride = width * 4
    if width <= 0 or height <= 0 or len(data) < stride * height:
        return QImage()
    alpha = data[3::4]
    if alpha.count(0) == width * height:  # 알파가 전부 0 → GDI 그림처럼 불투명 처리
        mutable = bytearray(data)
        mutable[3::4] = b"\xff" * (width * height)
        data = bytes(mutable)
    image = QImage(data, width, height, stride, QImage.Format.Format_ARGB32_Premultiplied)
    return image.copy()


def _hbitmap_to_qimage(hbm: Any, delete_handle: bool = True) -> QImage | None:
    """HBITMAP 을 32비트 BGRA 로 읽어 QImage 로 바꾼다."""
    gdi = None
    try:
        gdi = _gdi32()
    except Exception:
        return None
    try:
        bm = BITMAP()
        if not gdi.GetObjectW(hbm, ctypes.sizeof(BITMAP), ctypes.pointer(bm)):
            return None
        width = int(bm.bmWidth)
        height = int(bm.bmHeight)
        if width <= 0 or height <= 0 or width > 16384 or height > 16384:
            return None

        bmi = BITMAPINFOHEADER()
        bmi.biSize = ctypes.sizeof(BITMAPINFOHEADER)
        bmi.biWidth = width
        bmi.biHeight = -height  # 음수 = 위에서 아래(top-down)
        bmi.biPlanes = 1
        bmi.biBitCount = 32
        bmi.biCompression = BI_RGB

        stride = width * 4
        buffer = (ctypes.c_ubyte * (stride * height))()
        hdc = gdi.CreateCompatibleDC(None)
        if not hdc:
            return None
        try:
            lines = gdi.GetDIBits(
                hdc,
                hbm,
                0,
                height,
                ctypes.cast(buffer, ctypes.c_void_p),
                ctypes.pointer(bmi),
                DIB_RGB_COLORS,
            )
        finally:
            gdi.DeleteDC(hdc)
        if lines != height:
            return None
        return qimage_from_bgra(bytes(buffer), width, height)
    except Exception:
        return None
    finally:
        if delete_handle:
            try:
                gdi.DeleteObject(hbm)
            except Exception:
                pass


def get_shell_thumbnail(path: str | os.PathLike[str], size: int = 512) -> QImage | None:
    """윈도우 셸 썸네일 공급자에게서 QImage 를 받는다. 없으면 None."""
    if not is_windows():
        return None
    text = os.fspath(path)
    if not text or not os.path.exists(text):
        return None
    try:
        shell32 = _shell32()
    except Exception:
        return None
    factory: ctypes.c_void_p | None = None
    with com_initialized():
        try:
            pointer = ctypes.c_void_p()
            iid = guid_from_string(IID_IShellItemImageFactory)
            hr = shell32.SHCreateItemFromParsingName(
                text, None, ctypes.byref(iid), ctypes.byref(pointer)
            )
            if _failed(hr) or not pointer.value:
                return None
            factory = pointer
            hbm = ctypes.c_void_p()
            size_struct = SIZE(int(size), int(size))
            hr = _vtbl_call(
                factory,
                3,  # IShellItemImageFactory::GetImage
                _HRESULT,
                (SIZE, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p)),
                size_struct,
                THUMBNAIL_FLAGS,
                ctypes.byref(hbm),
            )
            if _failed(hr) or not hbm.value:
                return None
            return _hbitmap_to_qimage(hbm)
        except Exception:
            return None
        finally:
            if factory is not None:
                _com_release(factory)


# ---------------------------------------------------------------------------
# 미리 보기 처리기 찾기 (레지스트리)
# ---------------------------------------------------------------------------
def _reg_query_default(subkey: str) -> str | None:
    """HKCR\\subkey 의 기본값을 읽는다. 없으면 None."""
    if not is_windows():
        return None
    try:
        import winreg
    except ImportError:
        return None
    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, subkey, 0, winreg.KEY_READ) as key:
            value, _kind = winreg.QueryValueEx(key, "")
            if isinstance(value, str):
                value = value.strip()
                if value:
                    return value
    except OSError:
        pass
    return None


def find_preview_handler_clsid(
    path: str | os.PathLike[str],
    query: Callable[[str], str | None] | None = None,
) -> str | None:
    """파일 확장자에 등록된 IPreviewHandler(미리 보기 처리기) CLSID 를 찾는다."""
    lookup = query or _reg_query_default
    suffix = Path(str(path)).suffix.lower()
    if not suffix:
        return None
    shell_ex_key = f"ShellEx\\{PREVIEW_HANDLER_KEY}"
    candidates = [f"{suffix}\\{shell_ex_key}"]
    try:
        prog_id = lookup(suffix)
    except Exception:
        prog_id = None
    if prog_id and not prog_id.startswith("."):
        candidates.append(f"{prog_id}\\{shell_ex_key}")
    candidates.append(f"SystemFileAssociations\\{suffix}\\{shell_ex_key}")

    for key in candidates:
        try:
            value = lookup(key)
        except Exception:
            value = None
        if not value:
            continue
        value = value.strip()
        if _CLSID_RE.match(value):
            return value
        if re.match(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$", value):
            return "{" + value + "}"
    return None


# ---------------------------------------------------------------------------
# 2) 살아 있는 미리 보기 처리기 (IPreviewHandler)
# ---------------------------------------------------------------------------
class PreviewHandlerHost(QWidget):
    """윈도우 IPreviewHandler 미리 보기를 담는 네이티브 위젯.

    ``load(path)`` 로 파일의 미리 보기를 시작하고, 다른 파일을 보여 주거나
    창을 닫을 때 ``unload()`` 로 처리기를 정리한다.
    """

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("previewHandlerHost")
        self.setAttribute(Qt.WidgetAttribute.WA_NativeWindow, True)
        self.setAttribute(Qt.WidgetAttribute.WA_DontCreateNativeAncestors, True)
        self.setAutoFillBackground(True)
        self._handler: ctypes.c_void_p | None = None
        self._init_ptr: ctypes.c_void_p | None = None
        self._extra_refs: list[Any] = []
        self._loaded_path: str | None = None
        self._preview_clsid: str | None = None
        self._com_balanced = False

    # --- 상태 ---------------------------------------------------------
    @property
    def is_loaded(self) -> bool:
        return self._handler is not None and self._loaded_path is not None

    @property
    def loaded_path(self) -> str | None:
        return self._loaded_path

    def _client_rect(self) -> RECT:
        return RECT(0, 0, max(1, int(self.width())), max(1, int(self.height())))

    def _native_hwnd(self) -> int:
        return int(self.winId())

    # --- COM 준비 -----------------------------------------------------
    def _begin_com(self) -> None:
        if not is_windows():
            return
        try:
            hr = _ole32().CoInitializeEx(
                None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE
            )
            if int(hr) in (0, 1):
                self._com_balanced = True
        except Exception:
            pass

    def _end_com(self) -> None:
        if self._com_balanced:
            self._com_balanced = False
            try:
                _ole32().CoUninitialize()
            except Exception:
                pass

    # --- 불러오기 / 정리 ----------------------------------------------
    def load(self, path: str | os.PathLike[str]) -> bool:
        """파일의 살아 있는 미리 보기를 띄운다. 성공하면 True."""
        self.unload()
        if not is_windows():
            return False
        text = os.fspath(path)
        if not text or not os.path.exists(text):
            return False
        clsid_text = find_preview_handler_clsid(text)
        if not clsid_text:
            return False

        self._begin_com()
        try:
            handler = _co_create_instance(clsid_text, IID_IPreviewHandler)
            if handler is None:
                self.unload()
                return False
            self._handler = handler
            self._preview_clsid = clsid_text
            initialized = _initialize_preview_handler(handler, text)
            if initialized is None:
                self.unload()
                return False
            self._init_ptr, self._extra_refs = initialized

            hwnd = self._native_hwnd()
            rect = self._client_rect()
            hr = _vtbl_call(
                handler,
                _IPH_SETWINDOW,
                _HRESULT,
                (ctypes.c_void_p, ctypes.POINTER(RECT)),
                ctypes.c_void_p(hwnd),
                ctypes.byref(rect),
            )
            if _failed(hr):
                self.unload()
                return False
            hr = _vtbl_call(handler, _IPH_DOPREVIEW, _HRESULT, ())
            if _failed(hr):
                self.unload()
                return False
            self._loaded_path = text
            return True
        except Exception:
            self.unload()
            return False

    def unload(self) -> None:
        """미리 보기 처리기를 내리고 COM 참조를 정리한다."""
        handler = self._handler
        self._handler = None
        if handler is not None:
            try:
                _vtbl_call(handler, _IPH_UNLOAD, _HRESULT, ())
            except Exception:
                pass
        init_ptr = self._init_ptr
        self._init_ptr = None
        if init_ptr is not None:
            _com_release(init_ptr)
        extra = self._extra_refs
        self._extra_refs = []
        for reference in extra:
            _com_release(reference)
        if handler is not None:
            _com_release(handler)
        self._loaded_path = None
        self._preview_clsid = None
        self._end_com()

    def _update_rect(self) -> None:
        if self._handler is None or not is_windows():
            return
        try:
            rect = self._client_rect()
            _vtbl_call(
                self._handler, _IPH_SETRECT, _HRESULT, (ctypes.POINTER(RECT),), ctypes.byref(rect)
            )
        except Exception:
            pass

    # --- Qt 이벤트 ----------------------------------------------------
    def paintEvent(self, event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.fillRect(self.rect(), self.palette().window())
        painter.end()

    def resizeEvent(self, event) -> None:  # noqa: N802
        super().resizeEvent(event)
        self._update_rect()

    def showEvent(self, event) -> None:  # noqa: N802
        super().showEvent(event)
        self._update_rect()

    def closeEvent(self, event) -> None:  # noqa: N802
        self.unload()
        super().closeEvent(event)
