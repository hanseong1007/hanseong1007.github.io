"""파일 목록 조회 · 종류/크기 표시 · 복사/이동/삭제 같은 파일 작업."""
from __future__ import annotations

import codecs
import os
import shutil
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Callable

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp", ".ico", ".tif", ".tiff"}
TEXT_EXTS = {".txt", ".csv", ".json", ".log", ".md", ".ini", ".xml", ".html", ".htm", ".py", ".js", ".css", ".bat", ".ps1", ".yaml", ".yml"}
MAX_TEXT_BYTES = 256 * 1024
MAX_IMAGE_BYTES = 40 * 1024 * 1024

TYPE_LABELS = {
    ".png": "PNG 이미지",
    ".jpg": "JPG 이미지",
    ".jpeg": "JPEG 이미지",
    ".bmp": "BMP 이미지",
    ".gif": "GIF 이미지",
    ".webp": "WEBP 이미지",
    ".txt": "텍스트 문서",
    ".csv": "CSV 파일",
    ".json": "JSON 파일",
    ".log": "로그 파일",
    ".md": "마크다운 문서",
    ".pdf": "PDF 문서",
    ".hwp": "한글 문서",
    ".hwpx": "한글 문서",
    ".xls": "Excel 워크시트",
    ".xlsx": "Excel 워크시트",
    ".doc": "Word 문서",
    ".docx": "Word 문서",
    ".ppt": "PowerPoint 프레젠테이션",
    ".pptx": "PowerPoint 프레젠테이션",
    ".zip": "압축 파일",
    ".exe": "응용 프로그램",
    ".apk": "Android 패키지",
}


@dataclass
class Entry:
    """탐색기 목록 한 줄."""

    name: str
    path: Path
    is_dir: bool
    size: int = 0
    mtime: float = 0.0
    rel_dir: str = ""

    @property
    def suffix(self) -> str:
        return "" if self.is_dir else self.path.suffix.lower()

    @property
    def type_name(self) -> str:
        return type_label(self)

    @property
    def is_image(self) -> bool:
        return (not self.is_dir) and self.suffix in IMAGE_EXTS

    @property
    def is_text(self) -> bool:
        return (not self.is_dir) and self.suffix in TEXT_EXTS


def type_label(entry: Entry) -> str:
    if entry.is_dir:
        return "파일 폴더"
    label = TYPE_LABELS.get(entry.suffix)
    if label:
        return label
    suffix = entry.suffix.replace(".", "").upper()
    return f"{suffix} 파일" if suffix else "파일"


def format_size(size: int, is_dir: bool = False) -> str:
    if is_dir:
        return ""
    if size < 1024:
        return f"{size} B"
    value = float(size)
    for unit in ("KB", "MB", "GB", "TB"):
        value /= 1024.0
        if value < 1024 or unit == "TB":
            text = f"{value:,.1f}".rstrip("0").rstrip(".")
            return f"{text} {unit}"
    return f"{size} B"


def format_datetime(mtime: float) -> str:
    if not mtime:
        return ""
    moment = datetime.fromtimestamp(mtime)
    half = "오전" if moment.hour < 12 else "오후"
    hour = moment.hour % 12 or 12
    return f"{moment.year}-{moment.month:02d}-{moment.day:02d} {half} {hour}:{moment.minute:02d}"


def list_entries(folder: str | os.PathLike[str], show_hidden: bool = False) -> list[Entry]:
    """폴더 안 항목을 읽는다(권한 오류는 조용히 건너뜀)."""
    base = Path(folder)
    entries: list[Entry] = []
    try:
        with os.scandir(base) as it:
            for item in it:
                name = item.name
                if not show_hidden and name.startswith("."):
                    continue
                try:
                    is_dir = item.is_dir(follow_symlinks=False)
                    stat = item.stat(follow_symlinks=False)
                    size = 0 if is_dir else int(stat.st_size)
                    entries.append(
                        Entry(
                            name=name,
                            path=Path(item.path),
                            is_dir=is_dir,
                            size=size,
                            mtime=float(stat.st_mtime),
                        )
                    )
                except OSError:
                    continue
    except (PermissionError, FileNotFoundError, NotADirectoryError, OSError):
        return []
    entries.sort(key=lambda e: (not e.is_dir, e.name.lower()))
    return entries


def _is_link_like(item: os.DirEntry) -> bool:
    """심볼릭 링크·정션(다른 곳을 가리키는 폴더)인지."""
    try:
        if item.is_symlink():
            return True
        is_junction = getattr(item, "is_junction", None)
        if callable(is_junction) and is_junction():
            return True
    except OSError:
        return True
    return False


def search_entries(
    folder: str | os.PathLike[str],
    query: str,
    cancel: Callable[[], bool] | None = None,
    max_results: int = 2000,
) -> list[Entry]:
    """폴더와 그 하위 폴더까지 이름에 query 가 들어간 파일·폴더를 찾는다.

    * 숨김(점으로 시작하는) 항목과 심볼릭 링크·정션 폴더는 건너뛴다.
    * ``cancel()`` 이 True 를 돌려주면 바로 멈춘다(창을 닫거나 검색어를 바꿀 때).
    * 하위 폴더 결과의 ``rel_dir`` 에 기준 폴더 기준의 상대 경로를 넣는다.
    """
    needle = (query or "").strip().lower()
    base = Path(folder)
    results: list[Entry] = []
    if not needle or max_results <= 0:
        return results
    try:
        if not base.is_dir():
            return results
    except OSError:
        return results

    # (탐색할 폴더, 기준 폴더로부터의 상대 경로)
    stack: list[tuple[Path, str]] = [(base, "")]
    while stack:
        if cancel is not None and cancel():
            return []
        if len(results) >= max_results:
            break
        current, rel = stack.pop()
        try:
            it = os.scandir(current)
        except OSError:
            continue
        try:
            with it:
                items = sorted(it, key=lambda item: item.name.lower())
        except OSError:
            continue
        subdirs: list[tuple[Path, str]] = []
        for item in items:
            if cancel is not None and cancel():
                return []
            name = item.name
            if name.startswith("."):
                continue
            try:
                is_dir = item.is_dir(follow_symlinks=False)
            except OSError:
                continue
            if needle in name.lower():
                # 일치하는 항목만 stat 한다 — 빗나간 파일마다 stat 하면
                # 윈도우 NTFS·네트워크(SMB) 드라이브에서 검색이 아주 느려진다.
                try:
                    stat = item.stat(follow_symlinks=False)
                except OSError:
                    stat = None
                if stat is not None:
                    results.append(
                        Entry(
                            name=name,
                            path=Path(item.path),
                            is_dir=is_dir,
                            size=0 if is_dir else int(stat.st_size),
                            mtime=float(stat.st_mtime),
                            rel_dir=rel,
                        )
                    )
                    if len(results) >= max_results:
                        break
            if is_dir and not _is_link_like(item):
                child_rel = name if not rel else rel + os.sep + name
                subdirs.append((Path(item.path), child_rel))
        if len(results) >= max_results:
            break
        stack.extend(reversed(subdirs))
    return results


def looks_textual(path: Path) -> bool:
    if path.suffix.lower() in TEXT_EXTS:
        return True
    if path.suffix.lower() in IMAGE_EXTS:
        return False
    try:
        with path.open("rb") as handle:
            chunk = handle.read(2048)
    except OSError:
        return False
    if b"\x00" in chunk:
        return False
    try:
        chunk.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def _decode_bytes(raw: bytes) -> str:
    """인코딩을 차례로 시도한다. 잘린 파일의 마지막 조각 글자는 버린다."""
    for encoding in ("utf-8-sig", "utf-8", "cp949", "euc-kr"):
        try:
            decoder = codecs.getincrementaldecoder(encoding)()
            return decoder.decode(raw, final=False)
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1", errors="replace")


def read_text_preview(path: Path, limit: int = MAX_TEXT_BYTES) -> str:
    """텍스트 파일 앞부분을 읽는다(인코딩 자동 판별)."""
    try:
        size = path.stat().st_size
    except OSError:
        return ""
    truncated = size > limit
    if truncated:
        with path.open("rb") as handle:
            raw = handle.read(limit)
    else:
        try:
            raw = path.read_bytes()
        except OSError:
            return ""
    text = _decode_bytes(raw)
    if truncated:
        text += "\n\n… (앞부분만 표시)"
    return text


def is_text_previewable(path: Path) -> bool:
    return path.is_file() and looks_textual(path)


def unique_destination(folder: Path, name: str) -> Path:
    """같은 이름이 있으면 '이름 (2).ext' 처럼 비켜 간다."""
    target = folder / name
    if not target.exists():
        return target
    source = Path(name)
    stem, suffix = source.stem, source.suffix
    for number in range(2, 1000):
        candidate = folder / f"{stem} ({number}){suffix}"
        if not candidate.exists():
            return candidate
    return folder / f"{stem} ({os.getpid()}){suffix}"


def copy_path(src: Path, folder: Path) -> Path:
    src = Path(src)
    dest = unique_destination(folder, src.name)
    if src.is_dir() and not src.is_symlink():
        shutil.copytree(src, dest, symlinks=True)
    else:
        shutil.copy2(src, dest)
    return dest


def move_path(src: Path, folder: Path) -> Path:
    src = Path(src)
    if src.parent.resolve() == Path(folder).resolve():
        return src  # 같은 폴더로 옮기면 그대로 둔다
    dest = unique_destination(folder, src.name)
    try:
        shutil.move(str(src), str(dest))
    except OSError:
        if src.is_dir():
            shutil.copytree(src, dest, symlinks=True)
            shutil.rmtree(src, ignore_errors=True)
        else:
            shutil.copy2(src, dest)
            src.unlink(missing_ok=True)
    return dest


def delete_path(path: Path, to_trash: bool = True) -> tuple[bool, str]:
    """휴지통으로 보낸다(가능하면). 실패하면 False 와 이유."""
    path = Path(path)
    if to_trash:
        try:
            from PySide6.QtCore import QFile

            ok, reason = QFile.moveToTrash(str(path))
            if ok:
                return True, "휴지통"
            last_reason = reason
        except Exception as exc:  # pragma: no cover - 플랫폼 의존
            last_reason = str(exc)
        try:  # 보조 수단
            import send2trash  # type: ignore

            send2trash.send2trash(str(path))
            return True, "휴지통"
        except Exception:
            pass
        _ = last_reason
    try:
        if path.is_dir() and not path.is_symlink():
            shutil.rmtree(path)
        else:
            path.unlink()
        return True, "삭제"
    except OSError as exc:
        return False, str(exc)


def new_folder_name(folder: Path) -> str:
    """'새 폴더', '새 폴더 (2)' … 사용 가능한 이름."""
    try:
        existing = {item.name for item in folder.iterdir()}
    except OSError:
        existing = set()
    base = "새 폴더"
    if base not in existing:
        return base
    for number in range(2, 1000):
        name = f"{base} ({number})"
        if name not in existing:
            return name
    return f"{base} ({os.getpid()})"


def create_folder(folder: Path, name: str | None = None) -> Path:
    folder = Path(folder)
    target = folder / (name or new_folder_name(folder))
    target.mkdir(parents=True, exist_ok=True)
    return target


def rename_path(path: Path, new_name: str) -> Path:
    path = Path(path)
    new_name = new_name.strip()
    if not new_name or new_name == path.name:
        return path
    target = path.with_name(new_name)
    if target.exists():
        raise FileExistsError(f"같은 이름이 이미 있습니다: {new_name}")
    path.rename(target)
    return target
