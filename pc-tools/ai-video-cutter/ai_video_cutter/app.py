"""앱 시작점 — QApplication 준비, 테마 적용, 메인 창 표시."""
from __future__ import annotations

import sys

from PySide6.QtCore import Qt
from PySide6.QtGui import QGuiApplication
from PySide6.QtWidgets import QApplication

from . import APP_ID, APP_TITLE
from .main_window import MainWindow
from .theme import apply_theme


def create_app(argv: list[str] | None = None) -> QApplication:
    """QApplication 을 만들고 테마를 입힌다(테스트에서도 재사용)."""
    existing = QApplication.instance()
    if existing is not None:
        return existing  # type: ignore[return-value]
    try:
        QGuiApplication.setHighDpiScaleFactorRoundingPolicy(
            Qt.HighDpiScaleFactorRoundingPolicy.PassThrough
        )
    except Exception:
        pass
    app = QApplication(argv if argv is not None else sys.argv)
    app.setApplicationName(APP_TITLE)
    app.setApplicationDisplayName(APP_TITLE)
    app.setOrganizationName(APP_ID)
    apply_theme(app)
    return app


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv if argv is None else argv)
    app = create_app(args)
    project_path = None
    for arg in args[1:]:
        if arg.lower().endswith(".json"):
            project_path = arg
    window = MainWindow(project_path=project_path)
    window.show()
    return app.exec()


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
