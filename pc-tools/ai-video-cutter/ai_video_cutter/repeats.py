"""말이 꼬여서 멈췄다가 다시 말한 '반복 문장'을 찾아 앞부분 삭제를 추천한다."""
from __future__ import annotations

import difflib
import re
from dataclasses import dataclass

from .model import Cue, CutItem

_PUNCT = re.compile(r"[\s\.,!?~…\"'“”‘’()\[\]{}·\-_/\\:;]+")


def normalize_text(text: str) -> str:
    return _PUNCT.sub("", text or "").lower()


def similarity(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def _short(text: str, limit: int = 22) -> str:
    text = re.sub(r"\s+", " ", (text or "").strip())
    return text if len(text) <= limit else text[:limit] + "…"


@dataclass
class RepeatHit:
    first_index: int
    second_index: int
    score: float
    reason: str


def find_repeated_cues(
    cues: list[Cue],
    threshold: float = 0.72,
    lookahead: int = 5,
    min_chars: int = 4,
) -> list[RepeatHit]:
    """앞 문장이 뒤 문장(가까운 다음 몇 문장 안)과 거의 같은 말이면 앞 문장을 실수 구간으로 본다.

    - 유사도(threshold 이상)가 높으면 반복으로 판단.
    - 한쪽이 다른 쪽에 그대로 들어 있으면(말하다 멈춘 앞부분) 반복으로 판단하되,
      앞 문장이 너무 짧고 바로 이어 말한 것(쉼 없음)이면 정상적인 문장 이어가기로 보고 넘긴다.
    """
    items = sorted(cues, key=lambda c: (c.start, c.end))
    norm = [normalize_text(c.text) for c in items]
    hits: list[RepeatHit] = []
    n = len(items)
    for i in range(n):
        a = norm[i]
        if len(a) < min_chars:
            continue
        best: tuple[int, float] | None = None
        for j in range(i + 1, min(n, i + 1 + lookahead)):
            b = norm[j]
            if len(b) < min_chars:
                continue
            gap = items[j].start - items[i].end
            score = similarity(a, b)
            contained = (a in b) or (b in a)
            has_pause = gap >= 0.2
            if score >= threshold:
                best = (j, score)
                break
            if contained and (len(a) >= 0.5 * len(b) or has_pause or len(a) >= 12):
                best = (j, max(score, 0.9))
                break
        if best is not None:
            j, sc = best
            hits.append(RepeatHit(
                first_index=i, second_index=j, score=round(float(sc), 3),
                reason=f"반복 문장 → 앞부분 자르고 “{_short(items[j].text)}” 유지",
            ))
    return hits


def build_repeat_cuts(cues: list[Cue], hits: list[RepeatHit]) -> list[CutItem]:
    """RepeatHit → 잘라낼 CutItem(kind='repeat', 기본 켬)."""
    ordered = sorted(cues, key=lambda c: (c.start, c.end))
    cuts: list[CutItem] = []
    seen: set[int] = set()
    for hit in hits:
        cue = ordered[hit.first_index]
        if hit.first_index in seen or cue.end <= cue.start:
            continue
        seen.add(hit.first_index)
        cuts.append(CutItem(
            start=cue.start, end=cue.end, kind="repeat", enabled=True,
            label=hit.reason,
        ))
    cuts.sort(key=lambda c: c.start)
    return cuts
