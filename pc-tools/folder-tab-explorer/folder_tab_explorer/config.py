"""설정 파일(tabs.json) 위치를 정한다.

윈도우에서는 %APPDATA%\\FolderTabExplorer\\tabs.json, 리눅스에서는
~/.config/FolderTabExplorer/tabs.json 을 쓴다. 테스트나 다른 위치가 필요하면
환경변수 FOLDER_TAB_EXPLORER_HOME 또는 FOLDER_TAB_EXPLORER_CONFIG 로 바꿀 수 있다.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

APP_NAME = "FolderTabExplorer"
ENV_HOME = "FOLDER_TAB_EXPLORER_HOME"
ENV_CONFIG = "FOLDER_TAB_EXPLORER_CONFIG"

# 파일 보기 방식(윈도우 탐색기의 보기 메뉴와 같은 다섯 가지).
VIEW_DETAILS = "details"
VIEW_LIST = "list"
VIEW_SMALL_ICONS = "small_icons"
VIEW_MEDIUM_ICONS = "medium_icons"
VIEW_LARGE_ICONS = "large_icons"
VIEW_MODES: tuple[tuple[str, str], ...] = (
    (VIEW_DETAILS, "자세히"),
    (VIEW_LIST, "목록"),
    (VIEW_SMALL_ICONS, "작은 아이콘"),
    (VIEW_MEDIUM_ICONS, "보통 아이콘"),
    (VIEW_LARGE_ICONS, "큰 아이콘"),
)
DEFAULT_VIEW_MODE = VIEW_DETAILS
VIEW_MODE_SETTING = "view_mode"
_VIEW_KEYS = {key for key, _ in VIEW_MODES}


def normalize_view_mode(mode: object) -> str:
    """모르는 값이면 기본값(자세히)으로 돌린다."""
    text = str(mode or "").strip().lower()
    return text if text in _VIEW_KEYS else DEFAULT_VIEW_MODE


def view_mode_label(mode: object) -> str:
    """보기 모드의 한글 이름(자세히 · 목록 · 작은/보통/큰 아이콘)."""
    key = normalize_view_mode(mode)
    for value, label in VIEW_MODES:
        if value == key:
            return label
    return VIEW_MODES[0][1]


def normalize_path_key(path: object) -> str:
    """파일 경로를 설정에 저장할 키로 바꾼다.

    같은 파일을 상대 경로·다른 대소문자로 골라도 같은 키가 되게 절대 경로로
    펴고, 윈도우에서는 대소문자를 무시한다(``file_printer_prefs`` 등).
    """
    text = str(path or "").strip()
    if not text:
        return ""
    try:
        widened = os.path.abspath(os.path.expanduser(text))
    except (OSError, ValueError):  # pragma: no cover - 방어
        return text
    return os.path.normcase(widened)


def config_dir() -> Path:
    env = os.environ.get(ENV_CONFIG)
    if env:
        return Path(env).expanduser()
    env = os.environ.get(ENV_HOME)
    if env:
        return Path(env).expanduser()
    if sys.platform.startswith("win"):
        base = os.environ.get("APPDATA") or os.environ.get("LOCALAPPDATA")
        if not base:
            base = str(Path.home() / "AppData" / "Roaming")
        return Path(base) / APP_NAME
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / APP_NAME
    xdg = os.environ.get("XDG_CONFIG_HOME")
    return (Path(xdg) if xdg else Path.home() / ".config") / APP_NAME


def config_file() -> Path:
    return config_dir() / "tabs.json"
