"""탭(고정 폴더) 목록과 마지막 상태를 tabs.json 에 영구 저장한다.

GUI 없이도 쓸 수 있도록 Qt 를 쓰지 않는다(테스트 용이).
"""
from __future__ import annotations

import json
import os
import sys
import time
import uuid
from pathlib import Path
from typing import Any, Iterable

from .config import (
    DEFAULT_VIEW_MODE,
    VIEW_MODE_SETTING,
    config_file,
    normalize_path_key,
    normalize_view_mode,
)

DEFAULT_COLOR = "#0067C0"

# 라벨 인쇄 설정 — 큰/작은 라벨프린터 이름과 파일별로 기억한 프린터.
LARGE_LABEL_PRINTER_SETTING = "large_label_printer"
SMALL_LABEL_PRINTER_SETTING = "small_label_printer"
FILE_PRINTER_PREFS_SETTING = "file_printer_prefs"
# UltraLite·TSC Special Edition 무료판용 '창 열어서 인쇄' 설정.
LABEL_WINDOW_MODE_SETTING = "label_window_mode"
LABEL_WINDOW_AUTO_CLICK_SETTING = "label_window_auto_click"
LABEL_PRINTER_SETTINGS = {
    "large": LARGE_LABEL_PRINTER_SETTING,
    "small": SMALL_LABEL_PRINTER_SETTING,
}
# 파일별 프린터 기억은 이만큼만 남긴다(설정 파일이 끝없이 커지지 않게).
MAX_FILE_PRINTER_PREFS = 1000

# 탭 색상 태그 선택지 (이름, 색)
COLOR_PRESETS: list[tuple[str, str]] = [
    ("파랑", "#0067C0"),
    ("초록", "#107C10"),
    ("주황", "#C2610A"),
    ("빨강", "#C42B1C"),
    ("보라", "#7160E8"),
    ("청록", "#0F7B7B"),
    ("회색", "#616161"),
]


def color_name(value: str) -> str:
    for name, color in COLOR_PRESETS:
        if color.lower() == (value or "").lower():
            return name
    return value or "기본"


def _user_dir_candidates(kind: str) -> list[Path]:
    home = Path.home()
    if sys.platform.startswith("win"):
        table = {
            "desktop": ["Desktop", "OneDrive/Desktop", "바탕 화면"],
            "documents": ["Documents", "OneDrive/Documents", "내 문서"],
            "downloads": ["Downloads", "다운로드"],
        }
    else:
        table = {
            "desktop": ["Desktop", "바탕화면"],
            "documents": ["Documents", "문서"],
            "downloads": ["Downloads", "다운로드"],
        }
    return [home / part for part in table.get(kind, [])]


def _first_existing(candidates: Iterable[Path], fallback: Path) -> Path:
    for candidate in candidates:
        try:
            if candidate.is_dir():
                return candidate
        except OSError:
            continue
    return fallback


def default_tabs() -> list["Tab"]:
    """첫 실행 때 넣어 두는 기본 탭: 바탕화면 · 문서 · 다운로드."""
    home = Path.home()
    specs = [
        ("바탕화면", "desktop", "🗔", DEFAULT_COLOR),
        ("문서", "documents", "📄", "#107C10"),
        ("다운로드", "downloads", "⬇", "#C2610A"),
    ]
    tabs: list[Tab] = []
    for name, kind, icon, color in specs:
        tabs.append(
            Tab(
                id=uuid.uuid4().hex[:12],
                name=name,
                path=str(_first_existing(_user_dir_candidates(kind), home)),
                color=color,
                icon=icon,
            )
        )
    return tabs


class Tab:
    """상단에 고정된 폴더 하나."""

    __slots__ = ("id", "name", "path", "color", "icon", "last_path", "search_query")

    def __init__(
        self,
        id: str = "",
        name: str = "",
        path: str = "",
        color: str = DEFAULT_COLOR,
        icon: str = "",
        last_path: str = "",
        search_query: str = "",
    ) -> None:
        self.id = id or uuid.uuid4().hex[:12]
        self.name = name
        self.path = path
        self.color = color or DEFAULT_COLOR
        self.icon = icon
        self.last_path = last_path
        self.search_query = search_query or ""

    # --- 직렬화 -------------------------------------------------------
    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "path": self.path,
            "color": self.color,
            "icon": self.icon,
            "last_path": self.last_path,
            "search_query": self.search_query,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Tab":
        return cls(
            id=str(data.get("id") or uuid.uuid4().hex[:12]),
            name=str(data.get("name") or ""),
            path=str(data.get("path") or ""),
            color=str(data.get("color") or DEFAULT_COLOR),
            icon=str(data.get("icon") or ""),
            last_path=str(data.get("last_path") or ""),
            search_query=str(data.get("search_query") or ""),
        )

    def __repr__(self) -> str:  # pragma: no cover - 디버깅용
        return f"Tab(id={self.id!r}, name={self.name!r}, path={self.path!r})"


class TabStore:
    """탭 목록 + 화면 상태를 읽고 쓰고 바꾼다."""

    VERSION = 1

    def __init__(self, path: str | os.PathLike[str] | None = None, autosave: bool = True) -> None:
        self.path = Path(path) if path is not None else config_file()
        self.autosave = autosave
        self.tabs: list[Tab] = []
        self.settings: dict[str, Any] = {}
        self.loaded_from_disk = False
        self.load()

    # --- 읽기/쓰기 ----------------------------------------------------
    def load(self) -> None:
        data: dict[str, Any] | None = None
        try:
            text = self.path.read_text(encoding="utf-8")
            data = json.loads(text)
        except (FileNotFoundError, json.JSONDecodeError, OSError, UnicodeDecodeError):
            data = None
        if not isinstance(data, dict):
            self.tabs = default_tabs()
            self.settings = {}
            self.loaded_from_disk = False
            self.save()
            return
        tabs: list[Tab] = []
        for item in data.get("tabs") or []:
            if isinstance(item, dict) and item.get("path"):
                tabs.append(Tab.from_dict(item))
        self.tabs = tabs
        self.settings = dict(data.get("settings") or {})
        self.loaded_from_disk = True
        if not self.tabs:
            self.tabs = default_tabs()
            self.save()

    def save(self) -> None:
        payload = {
            "version": self.VERSION,
            "saved_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "tabs": [tab.to_dict() for tab in self.tabs],
            "settings": self.settings,
        }
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(self.path.name + ".tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, self.path)

    def _touch(self) -> None:
        if self.autosave:
            self.save()

    # --- 조회 ---------------------------------------------------------
    def get(self, tab_id: str) -> Tab | None:
        for tab in self.tabs:
            if tab.id == tab_id:
                return tab
        return None

    def index_of(self, tab_id: str) -> int:
        for index, tab in enumerate(self.tabs):
            if tab.id == tab_id:
                return index
        return -1

    # --- 변경 ---------------------------------------------------------
    def add(
        self,
        name: str,
        path: str,
        color: str = DEFAULT_COLOR,
        icon: str = "📁",
        index: int | None = None,
    ) -> Tab:
        tab = Tab(name=name, path=str(path), color=color, icon=icon, last_path=str(path))
        if index is None or index < 0 or index > len(self.tabs):
            self.tabs.append(tab)
        else:
            self.tabs.insert(index, tab)
        self._touch()
        return tab

    def rename(self, tab_id: str, name: str) -> bool:
        tab = self.get(tab_id)
        if tab is None:
            return False
        tab.name = name
        self._touch()
        return True

    def set_path(self, tab_id: str, path: str) -> bool:
        tab = self.get(tab_id)
        if tab is None:
            return False
        tab.path = str(path)
        tab.last_path = str(path)
        self._touch()
        return True

    def set_color(self, tab_id: str, color: str) -> bool:
        tab = self.get(tab_id)
        if tab is None:
            return False
        tab.color = color
        self._touch()
        return True

    def set_last_path(self, tab_id: str, path: str) -> bool:
        tab = self.get(tab_id)
        if tab is None:
            return False
        tab.last_path = str(path)
        self._touch()
        return True

    def set_search_query(self, tab_id: str, query: str) -> bool:
        """탭마다 따로 기억하는 검색어를 저장한다."""
        tab = self.get(tab_id)
        if tab is None:
            return False
        tab.search_query = str(query or "")
        self._touch()
        return True

    def move(self, tab_id: str, delta: int) -> bool:
        index = self.index_of(tab_id)
        if index < 0:
            return False
        target = index + delta
        if target < 0 or target >= len(self.tabs):
            return False
        self.tabs.insert(target, self.tabs.pop(index))
        self._touch()
        return True

    def remove(self, tab_id: str) -> bool:
        index = self.index_of(tab_id)
        if index < 0:
            return False
        self.tabs.pop(index)
        self._touch()
        return True

    # --- 화면 상태 ----------------------------------------------------
    def get_setting(self, key: str, default: Any = None) -> Any:
        return self.settings.get(key, default)

    def set_setting(self, key: str, value: Any) -> None:
        self.settings[key] = value
        self._touch()

    # --- 보기 모드 ----------------------------------------------------
    def get_view_mode(self) -> str:
        """저장된 파일 보기 방식(자세히·목록·작은/보통/큰 아이콘)."""
        return normalize_view_mode(self.get_setting(VIEW_MODE_SETTING, DEFAULT_VIEW_MODE))

    def set_view_mode(self, mode: str) -> str:
        """보기 방식을 저장한다. 모르는 값은 '자세히'로 돌린다."""
        normalized = normalize_view_mode(mode)
        self.set_setting(VIEW_MODE_SETTING, normalized)
        return normalized

    # --- 라벨 인쇄 ----------------------------------------------------
    def get_label_printer(self, kind: str) -> str:
        """큰(large)·작은(small) 라벨프린터로 지정해 둔 프린터 이름."""
        key = LABEL_PRINTER_SETTINGS.get(str(kind or "").strip().lower())
        if key is None:
            return ""
        return str(self.get_setting(key, "") or "")

    def set_label_printer(self, kind: str, name: str) -> bool:
        """큰/작은 라벨프린터를 지정한다(빈 글자를 주면 지정을 해제)."""
        key = LABEL_PRINTER_SETTINGS.get(str(kind or "").strip().lower())
        if key is None:
            return False
        text = str(name or "").strip()
        self.settings[key] = text
        self._touch()
        return True

    def file_printer_prefs(self) -> dict[str, str]:
        """파일 경로별로 기억해 둔 프린터('large'/'small') 사전(사본)."""
        stored = self.settings.get(FILE_PRINTER_PREFS_SETTING)
        if not isinstance(stored, dict):
            return {}
        return {
            str(key): str(value)
            for key, value in stored.items()
            if isinstance(key, str) and str(value) in LABEL_PRINTER_SETTINGS
        }

    def get_file_printer(self, path: str | os.PathLike[str]) -> str:
        """이 파일에 기억해 둔 프린터('large'/'small'). 없으면 빈 글자."""
        key = normalize_path_key(path)
        if not key:
            return ""
        return self.file_printer_prefs().get(key, "")

    def set_file_printer(self, path: str | os.PathLike[str], kind: str) -> bool:
        """이 파일은 이 프린터로 인쇄한다고 기억한다."""
        key = normalize_path_key(path)
        normalized = str(kind or "").strip().lower()
        if not key or normalized not in LABEL_PRINTER_SETTINGS:
            return False
        prefs = self.file_printer_prefs()
        prefs[key] = normalized
        # 오래된 기억부터 지워 정해진 개수만 남긴다.
        if len(prefs) > MAX_FILE_PRINTER_PREFS:
            for stale in list(prefs)[: len(prefs) - MAX_FILE_PRINTER_PREFS]:
                prefs.pop(stale, None)
        self.settings[FILE_PRINTER_PREFS_SETTING] = prefs
        self._touch()
        return True

    def forget_file_printer(self, path: str | os.PathLike[str]) -> bool:
        """이 파일에 기억해 둔 프린터를 지운다(다시 이름 규칙으로 고르게)."""
        key = normalize_path_key(path)
        prefs = self.file_printer_prefs()
        if not key or key not in prefs:
            return False
        prefs.pop(key, None)
        self.settings[FILE_PRINTER_PREFS_SETTING] = prefs
        self._touch()
        return True

    def get_label_window_mode(self) -> bool:
        """'창 열어서 인쇄'(UltraLite·TSC Special Edition 무료판용)를 기본으로 쓸지."""
        return _as_bool(self.get_setting(LABEL_WINDOW_MODE_SETTING, False), default=False)

    def set_label_window_mode(self, enabled: bool) -> None:
        self.set_setting(LABEL_WINDOW_MODE_SETTING, bool(enabled))

    def get_label_window_auto_click(self) -> bool:
        """창 모드에서 인쇄 버튼까지 자동으로 누를지(기본 True)."""
        return _as_bool(self.get_setting(LABEL_WINDOW_AUTO_CLICK_SETTING, True), default=True)

    def set_label_window_auto_click(self, enabled: bool) -> None:
        self.set_setting(LABEL_WINDOW_AUTO_CLICK_SETTING, bool(enabled))


def _as_bool(value: Any, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return default
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "y", "on"}:
        return True
    if text in {"0", "false", "no", "n", "off"}:
        return False
    return default
