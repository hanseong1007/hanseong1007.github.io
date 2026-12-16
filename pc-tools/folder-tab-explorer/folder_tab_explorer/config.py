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
