"""시간·용량 표시 도우미."""
from __future__ import annotations


def format_time(sec: float, decimals: int = 1) -> str:
    """00:12.3 또는 1:02:03.4 형태."""
    try:
        sec = max(0.0, float(sec))
    except (TypeError, ValueError):
        sec = 0.0
    total = sec
    h = int(total // 3600)
    m = int((total % 3600) // 60)
    s = total % 60
    if decimals <= 0:
        s_int = int(round(s))
        if s_int >= 60:
            s_int -= 60
            m += 1
            if m >= 60:
                m -= 60
                h += 1
        if h > 0:
            return f"{h}:{m:02d}:{s_int:02d}"
        return f"{m:02d}:{s_int:02d}"
    if h > 0:
        return f"{h}:{m:02d}:{s:0{3 + decimals}.{decimals}f}"
    return f"{m:02d}:{s:0{3 + decimals}.{decimals}f}"


def format_duration(sec: float) -> str:
    """'2분 05초' 처럼 읽기 쉬운 길이."""
    try:
        sec = max(0.0, float(sec))
    except (TypeError, ValueError):
        sec = 0.0
    total = int(round(sec))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h}시간 {m:02d}분 {s:02d}초"
    if m > 0:
        return f"{m}분 {s:02d}초"
    return f"{s}초"


def parse_time_text(text: str) -> float | None:
    """'00:12.3', '1:02:03', '12.5', '12' → 초. 실패하면 None."""
    text = (text or "").strip()
    if not text:
        return None
    try:
        if ":" not in text:
            return max(0.0, float(text))
        parts = text.split(":")
        if len(parts) == 2:
            return max(0.0, int(parts[0]) * 60 + float(parts[1]))
        if len(parts) == 3:
            return max(0.0, int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2]))
    except ValueError:
        return None
    return None


def human_size(n: int | float) -> str:
    n = float(n or 0)
    if n >= 1024 ** 3:
        return f"{n / 1024 ** 3:.1f} GB"
    if n >= 1024 ** 2:
        return f"{n / 1024 ** 2:.1f} MB"
    if n >= 1024:
        return f"{n / 1024:.0f} KB"
    return f"{int(n)} B"
