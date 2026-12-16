"""python -m folder_tab_explorer 로 실행."""
from __future__ import annotations

import multiprocessing
import sys

from .app import main

if __name__ == "__main__":
    multiprocessing.freeze_support()
    sys.exit(main())
