"""폴더 탭 탐색기 — 윈도우용 폴더 탭 탐색기 패키지."""

__version__ = "1.0.0"
__all__ = ["MainWindow", "TabStore", "Tab", "__version__"]


def __getattr__(name):  # pragma: no cover - 지연 임포트
    if name == "MainWindow":
        from .main_window import MainWindow

        return MainWindow
    if name in ("TabStore", "Tab"):
        from .store import Tab, TabStore

        return {"TabStore": TabStore, "Tab": Tab}[name]
    raise AttributeError(name)
