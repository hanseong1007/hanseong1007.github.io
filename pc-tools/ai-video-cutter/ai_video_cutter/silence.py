"""무음 구간 → 잘라낼 구간(CutItem) 만들기."""
from __future__ import annotations

from .model import CutItem


def silence_to_cuts(
    silences: list[tuple[float, float]],
    padding: float = 0.15,
    duration: float | None = None,
    min_cut: float = 0.05,
) -> list[tuple[float, float]]:
    """무음 구간에서 앞뒤로 padding 만큼 말소리를 남기고 자를 구간을 계산한다.

    - 영상 맨 앞/맨 뒤의 무음은 끝까지 자른다(여유를 둘 말소리가 없으므로).
    - 겹치거나 붙은 컷은 하나로 합친다.
    """
    out: list[tuple[float, float]] = []
    for start, end in silences:
        start = max(0.0, float(start))
        end = float(end)
        if duration is not None:
            end = min(end, float(duration))
        if end <= start:
            continue
        at_begin = start <= 0.001
        at_end = duration is not None and end >= duration - 0.001
        cut_start = 0.0 if at_begin else start + padding
        cut_end = end if at_end else end - padding
        if cut_end - cut_start >= min_cut:
            out.append((round(cut_start, 3), round(cut_end, 3)))
    out.sort()
    merged: list[tuple[float, float]] = []
    for s, e in out:
        if merged and s <= merged[-1][1] + 0.001:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))
        else:
            merged.append((s, e))
    return merged


def build_silence_cuts(
    silences: list[tuple[float, float]],
    padding: float = 0.15,
    duration: float | None = None,
) -> list[CutItem]:
    """무음 감지 결과를 CutItem 목록으로 (기본: 자르기 켬)."""
    items: list[CutItem] = []
    for s, e in silence_to_cuts(silences, padding, duration):
        length = e - s
        items.append(CutItem(
            start=s, end=e, kind="silence", enabled=True,
            label=f"조용한 구간 {length:.1f}초",
        ))
    return items
