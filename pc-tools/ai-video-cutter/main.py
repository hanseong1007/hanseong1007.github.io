"""PyInstaller 진입점 (윈도우 .exe 빌드용)."""
from __future__ import annotations

import multiprocessing
import sys

from ai_video_cutter.app import main

if __name__ == "__main__":
    multiprocessing.freeze_support()
    sys.exit(main())
