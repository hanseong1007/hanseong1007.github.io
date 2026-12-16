"""윈도우 셸 미리 보기·썸네일 도우미 — GUID·레지스트리·HBITMAP·처리기 흐름.

리눅스 테스트에서는 Win32 DLL/COM 대신 가짜 객체를 끼워 넣어 검증한다.
"""
from __future__ import annotations

import ctypes

from folder_tab_explorer import win_preview


# ---------------------------------------------------------------------------
# GUID
# ---------------------------------------------------------------------------
def test_guid_roundtrip():
    text = "{8895B1C6-B41F-4C1C-A562-0D564250836F}"
    guid = win_preview.guid_from_string(text)
    assert win_preview.guid_to_string(guid).upper() == text.upper()


def test_thumbnail_flags_request_real_thumbnail_only():
    assert win_preview.THUMBNAIL_FLAGS & win_preview.SIIGBF_THUMBNAILONLY
    assert win_preview.THUMBNAIL_FLAGS & win_preview.SIIGBF_BIGGERSIZEOK


# ---------------------------------------------------------------------------
# 미리 보기 처리기 CLSID 찾기
# ---------------------------------------------------------------------------
def test_find_preview_handler_clsid_direct_extension():
    ext = win_preview.PREVIEW_HANDLER_KEY
    clsid = "{12345678-1234-1234-1234-1234567890AB}"
    table = {f".btw\\ShellEx\\{ext}": clsid}
    assert win_preview.find_preview_handler_clsid("C:\\라벨\\주문.BTW", query=table.get) == clsid


def test_find_preview_handler_clsid_progid_fallback():
    ext = win_preview.PREVIEW_HANDLER_KEY
    clsid = "{11111111-2222-3333-4444-555555555555}"
    table = {
        ".pdf": "AcroExch.Document.DC",
        f"AcroExch.Document.DC\\ShellEx\\{ext}": clsid,
    }
    assert win_preview.find_preview_handler_clsid("문서.PDF", query=table.get) == clsid


def test_find_preview_handler_clsid_system_file_associations():
    ext = win_preview.PREVIEW_HANDLER_KEY
    clsid = "{AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE}"
    table = {f"SystemFileAssociations\\.hwp\\ShellEx\\{ext}": clsid}
    assert win_preview.find_preview_handler_clsid("보고서.hwp", query=table.get) == clsid


def test_find_preview_handler_clsid_ignores_invalid_and_missing():
    ext = win_preview.PREVIEW_HANDLER_KEY
    table = {f".bin\\ShellEx\\{ext}": "not-a-clsid"}
    assert win_preview.find_preview_handler_clsid("x.bin", query=table.get) is None
    assert win_preview.find_preview_handler_clsid("noext", query=table.get) is None
    assert win_preview.find_preview_handler_clsid("x.zzz", query=lambda key: None) is None


# ---------------------------------------------------------------------------
# HBITMAP → QImage (GDI 가짜)
# ---------------------------------------------------------------------------
class _FakeGDI:
    def __init__(self, width: int, height: int, pixels: bytes) -> None:
        self.width = width
        self.height = height
        self.pixels = pixels
        self.deleted: list[int] = []
        self.dcs: list[int] = []

    def GetObjectW(self, hbm, size, bm_ref):
        bm = ctypes.cast(bm_ref, ctypes.POINTER(win_preview.BITMAP)).contents
        bm.bmType = 0
        bm.bmWidth = self.width
        bm.bmHeight = self.height
        bm.bmWidthBytes = self.width * 4
        bm.bmPlanes = 1
        bm.bmBitsPixel = 32
        return ctypes.sizeof(win_preview.BITMAP)

    def CreateCompatibleDC(self, hdc):
        return 0x7777

    def DeleteDC(self, hdc):
        self.dcs.append(win_preview._ptr_value(hdc))
        return 1

    def GetDIBits(self, hdc, hbm, start, lines, buffer, bmi_ref, usage):
        bmi = ctypes.cast(bmi_ref, ctypes.POINTER(win_preview.BITMAPINFOHEADER)).contents
        assert bmi.biBitCount == 32
        assert bmi.biCompression == win_preview.BI_RGB
        assert bmi.biHeight == -self.height  # 위에서 아래(top-down)
        ctypes.memmove(buffer, self.pixels, len(self.pixels))
        return self.height

    def DeleteObject(self, hbm):
        self.deleted.append(win_preview._ptr_value(hbm))
        return 1


def test_qimage_from_bgra_opaque_when_alpha_zero():
    data = bytes([10, 20, 30, 0, 40, 50, 60, 0])  # 2x1 BGRA, 알파 0
    image = win_preview.qimage_from_bgra(data, 2, 1)
    assert (image.width(), image.height()) == (2, 1)
    first = image.pixelColor(0, 0)
    assert (first.blue(), first.green(), first.red(), first.alpha()) == (10, 20, 30, 255)
    second = image.pixelColor(1, 0)
    assert (second.blue(), second.green(), second.red(), second.alpha()) == (40, 50, 60, 255)


def test_qimage_from_bgra_keeps_real_alpha():
    data = bytes([0, 0, 255, 128, 0, 0, 255, 255])
    image = win_preview.qimage_from_bgra(data, 2, 1)
    assert image.pixelColor(0, 0).alpha() == 128
    assert image.pixelColor(1, 0).alpha() == 255


def test_hbitmap_to_qimage_converts_bgra(monkeypatch):
    pixels = bytes([10, 20, 30, 255, 40, 50, 60, 255])
    fake = _FakeGDI(2, 1, pixels)
    monkeypatch.setattr(win_preview, "_gdi32", lambda: fake)
    hbm = ctypes.c_void_p(0xABC)
    image = win_preview._hbitmap_to_qimage(hbm)
    assert image is not None
    assert (image.width(), image.height()) == (2, 1)
    assert fake.deleted == [0xABC]
    assert fake.dcs == [0x7777]
    color = image.pixelColor(0, 0)
    assert (color.blue(), color.green(), color.red(), color.alpha()) == (10, 20, 30, 255)


def test_get_shell_thumbnail_skips_when_not_windows(monkeypatch, tmp_path):
    target = tmp_path / "라벨.btw"
    target.write_bytes(b"BTW\x00\x01")
    monkeypatch.setattr(win_preview, "is_windows", lambda: False)
    assert win_preview.get_shell_thumbnail(target) is None


# ---------------------------------------------------------------------------
# PreviewHandlerHost (COM 흐름은 가짜로)
# ---------------------------------------------------------------------------
def test_preview_handler_host_load_and_unload(monkeypatch, tmp_path, qapp):
    target = tmp_path / "라벨.btw"
    target.write_bytes(b"BTW\x00\x01")
    handler_ptr = ctypes.c_void_p(0x1111)
    init_ptr = ctypes.c_void_p(0x2222)
    extra_ptr = ctypes.c_void_p(0x3333)
    calls: list[tuple[int, int]] = []
    released: list[int] = []

    monkeypatch.setattr(win_preview, "is_windows", lambda: True)
    monkeypatch.setattr(
        win_preview,
        "find_preview_handler_clsid",
        lambda path: "{12345678-1234-1234-1234-1234567890AB}",
    )
    monkeypatch.setattr(win_preview, "_co_create_instance", lambda clsid, iid: handler_ptr)
    monkeypatch.setattr(
        win_preview,
        "_initialize_preview_handler",
        lambda handler, path: (init_ptr, [extra_ptr]),
    )
    monkeypatch.setattr(
        win_preview, "_com_release", lambda ptr: released.append(win_preview._ptr_value(ptr))
    )
    monkeypatch.setattr(win_preview.PreviewHandlerHost, "_begin_com", lambda self: None)
    monkeypatch.setattr(win_preview.PreviewHandlerHost, "_end_com", lambda self: None)

    def fake_call(ptr, index, restype, argtypes, *args):
        calls.append((win_preview._ptr_value(ptr), index))
        return 0

    monkeypatch.setattr(win_preview, "_vtbl_call", fake_call)

    host = win_preview.PreviewHandlerHost()
    host.resize(320, 240)
    assert host.load(target) is True
    assert host.is_loaded is True
    assert host.loaded_path == str(target)
    indices = [index for _, index in calls]
    assert win_preview._IPH_SETWINDOW in indices
    assert win_preview._IPH_DOPREVIEW in indices

    host.unload()
    assert host.is_loaded is False
    assert host.loaded_path is None
    assert any(index == win_preview._IPH_UNLOAD for _, index in calls)
    assert set(released) == {0x1111, 0x2222, 0x3333}
    host.close()


def test_preview_handler_host_falls_back_when_do_preview_fails(monkeypatch, tmp_path, qapp):
    target = tmp_path / "라벨.btw"
    target.write_bytes(b"BTW\x00\x01")
    handler_ptr = ctypes.c_void_p(0x1111)
    released: list[int] = []

    monkeypatch.setattr(win_preview, "is_windows", lambda: True)
    monkeypatch.setattr(
        win_preview,
        "find_preview_handler_clsid",
        lambda path: "{12345678-1234-1234-1234-1234567890AB}",
    )
    monkeypatch.setattr(win_preview, "_co_create_instance", lambda clsid, iid: handler_ptr)
    monkeypatch.setattr(
        win_preview,
        "_initialize_preview_handler",
        lambda handler, path: (ctypes.c_void_p(0x2222), []),
    )
    monkeypatch.setattr(
        win_preview, "_com_release", lambda ptr: released.append(win_preview._ptr_value(ptr))
    )
    monkeypatch.setattr(win_preview.PreviewHandlerHost, "_begin_com", lambda self: None)
    monkeypatch.setattr(win_preview.PreviewHandlerHost, "_end_com", lambda self: None)

    def fake_call(ptr, index, restype, argtypes, *args):
        if index == win_preview._IPH_DOPREVIEW:
            return -2147467259  # E_FAIL
        return 0

    monkeypatch.setattr(win_preview, "_vtbl_call", fake_call)

    host = win_preview.PreviewHandlerHost()
    assert host.load(target) is False
    assert host.is_loaded is False
    assert 0x1111 in released
    assert 0x2222 in released
    host.close()


def test_preview_handler_host_returns_false_without_registered_handler(monkeypatch, tmp_path, qapp):
    target = tmp_path / "라벨.btw"
    target.write_bytes(b"BTW\x00\x01")
    monkeypatch.setattr(win_preview, "is_windows", lambda: True)
    monkeypatch.setattr(win_preview, "find_preview_handler_clsid", lambda path: None)
    host = win_preview.PreviewHandlerHost()
    assert host.load(target) is False
    assert host.is_loaded is False
    host.close()


def test_preview_handler_host_returns_false_on_linux(tmp_path, qapp):
    target = tmp_path / "라벨.btw"
    target.write_bytes(b"BTW\x00\x01")
    host = win_preview.PreviewHandlerHost()
    if not win_preview.is_windows():
        assert host.load(target) is False
    host.unload()
    host.close()
