"""자막 — SRT 읽기/쓰기, 대본 문장 나누기, 넷플릭스 규칙 한 줄 자막, ASS 자막 만들기."""
from __future__ import annotations

import re
from dataclasses import dataclass

from .model import Cue, SubtitleLine, SubtitleStyle, new_id

# ----------------------------------------------------------------------------
# 시간 표기
# ----------------------------------------------------------------------------

_SRT_TIME = re.compile(r"(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})")


def _srt_time_to_sec(text: str) -> float:
    m = _SRT_TIME.search(text)
    if not m:
        return 0.0
    h, mi, s, ms = int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(4)
    ms_val = int(ms.ljust(3, "0")[:3]) / 1000.0
    return h * 3600 + mi * 60 + s + ms_val


def format_srt_time(sec: float) -> str:
    sec = max(0.0, float(sec))
    total_ms = int(round(sec * 1000))
    h, rem = divmod(total_ms, 3600 * 1000)
    m, rem = divmod(rem, 60 * 1000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def format_ass_time(sec: float) -> str:
    sec = max(0.0, float(sec))
    cs_total = int(round(sec * 100))
    h, rem = divmod(cs_total, 3600 * 100)
    m, rem = divmod(rem, 60 * 100)
    s, cs = divmod(rem, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


# ----------------------------------------------------------------------------
# SRT · 대본 읽기 / 쓰기
# ----------------------------------------------------------------------------

def parse_srt(text: str) -> list[Cue]:
    """'00:00:01,000 --> 00:00:03,000' 형식의 SRT 를 Cue 목록으로."""
    if not text:
        return []
    text = text.replace("\ufeff", "").replace("\r\n", "\n").replace("\r", "\n")
    cues: list[Cue] = []
    blocks = re.split(r"\n\s*\n", text.strip())
    for block in blocks:
        lines = [ln.strip() for ln in block.split("\n") if ln.strip()]
        if not lines:
            continue
        arrow_idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
        if arrow_idx is None:
            continue
        stamp = lines[arrow_idx]
        if "-->" not in stamp:
            continue
        left, right = stamp.split("-->", 1)
        start = _srt_time_to_sec(left)
        end = _srt_time_to_sec(right)
        body = " ".join(lines[arrow_idx + 1:]).strip()
        if body and end > start:
            cues.append(Cue(id=new_id("cue"), start=start, end=end, text=body, source="srt"))
    cues.sort(key=lambda c: (c.start, c.end))
    return cues


def format_srt(events: list[tuple[float, float, str]]) -> str:
    """(시작, 끝, 글자) 목록 → SRT 문자열."""
    out: list[str] = []
    idx = 1
    for start, end, text in events:
        text = (text or "").strip()
        if not text or end <= start:
            continue
        out.append(str(idx))
        out.append(f"{format_srt_time(start)} --> {format_srt_time(end)}")
        out.append(text)
        out.append("")
        idx += 1
    return "\n".join(out).strip() + ("\n" if out else "")


_SENTENCE_END = re.compile(r"(?<=[.!?。？！…])\s+")


def split_sentences(text: str) -> list[str]:
    """대본을 문장 단위로 나눈다(줄바꿈·마침표 뒤 공백 기준)."""
    if not text:
        return []
    out: list[str] = []
    for raw_line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = re.sub(r"^\s*(?:[-•*]|\d+[.)])\s*", "", raw_line).strip()
        if not line:
            continue
        for piece in _SENTENCE_END.split(line):
            piece = re.sub(r"\s+", " ", piece).strip()
            if piece:
                out.append(piece)
    return out


def script_to_cues(
    text: str,
    duration: float,
    speech_ranges: list[tuple[float, float]] | None = None,
) -> list[Cue]:
    """타임스탬프 없는 대본을 글자 수 비율로 시간에 배치한다(시간은 추정치).

    speech_ranges 가 있으면 무음이 아닌 '말소리 구간'에만, 구간 길이 비율에 따라
    문장을 나눠 넣는다(문장 하나가 조용한 구간을 가로지르지 않게).
    """
    units = split_sentences(text)
    if not units:
        return []
    weights = [max(1, len(u.replace(" ", ""))) + 1 for u in units]
    total_w = sum(weights)
    if speech_ranges:
        ranges = [(float(s), float(e)) for s, e in speech_ranges if e > s]
    else:
        ranges = [(0.0, float(duration))] if duration > 0 else []
    if not ranges:
        return []
    total_span = sum(e - s for s, e in ranges)
    if total_span <= 0:
        return []

    cues: list[Cue] = []
    unit_idx = 0
    cum_w = 0.0
    cum_span = 0.0
    for r_idx, (s, e) in enumerate(ranges):
        cum_span += e - s
        limit_w = total_w if r_idx == len(ranges) - 1 else total_w * cum_span / total_span
        group: list[tuple[str, int]] = []
        while unit_idx < len(units):
            w = weights[unit_idx]
            if group and cum_w + w > limit_w + 1e-9:
                break
            group.append((units[unit_idx], w))
            cum_w += w
            unit_idx += 1
        if not group:
            continue
        w_sum = sum(w for _u, w in group)
        span = e - s
        t = s
        for k, (unit, w) in enumerate(group):
            end = e if k == len(group) - 1 else t + span * w / w_sum
            if end - t < 0.15 and k < len(group) - 1:
                end = min(e, t + 0.15)
            cues.append(Cue(id=new_id("cue"), start=t, end=max(end, t + 0.05), text=unit,
                            source="script", estimated=True))
            t = end
    # 구간이 모자라 남은 문장이 있으면 마지막 구간 끝에 이어 붙인다
    while unit_idx < len(units):
        s, e = ranges[-1]
        start = max(s, e - 0.2)
        cues.append(Cue(id=new_id("cue"), start=start, end=max(e, start + 0.05),
                        text=units[unit_idx], source="script", estimated=True))
        unit_idx += 1
    return cues


# ----------------------------------------------------------------------------
# 넷플릭스 규칙: 한 줄씩 자막 나누기
# ----------------------------------------------------------------------------

def wrap_one_line(text: str, max_chars: int = 16) -> list[str]:
    """글자 수 제한에 맞춰 한 줄씩 끊는다(띄어쓰기 우선, 너무 긴 낱말은 강제로 나눔)."""
    text = re.sub(r"\s+", " ", (text or "").strip())
    if not text:
        return []
    max_chars = max(4, int(max_chars))
    if len(text) <= max_chars:
        return [text]
    words = text.split(" ")
    lines: list[str] = []
    current = ""
    for word in words:
        if len(word) > max_chars:
            if current:
                lines.append(current)
                current = ""
            while len(word) > max_chars:
                lines.append(word[:max_chars])
                word = word[max_chars:]
            current = word
        elif not current:
            current = word
        elif len(current) + 1 + len(word) <= max_chars:
            current = f"{current} {word}"
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return [ln for ln in lines if ln]


def split_netflix(
    cues: list[Cue],
    max_chars: int = 16,
    min_duration: float = 0.35,
) -> list[SubtitleLine]:
    """받아쓰기/대본 문장을 '한 줄씩' 자막으로 나누고 시간을 글자 수 비례로 나눈다."""
    lines: list[SubtitleLine] = []
    for cue in sorted(cues, key=lambda c: (c.start, c.end)):
        text = re.sub(r"\s+", " ", (cue.text or "").strip())
        if not text:
            continue
        pieces: list[str] = []
        for sentence in split_sentences(text):
            pieces.extend(wrap_one_line(sentence, max_chars))
        if not pieces:
            continue
        weights = [max(1, len(p.replace(" ", ""))) for p in pieces]
        total_w = sum(weights)
        span = max(0.0, cue.end - cue.start)
        t = cue.start
        for i, (piece, weight) in enumerate(zip(pieces, weights)):
            if i == len(pieces) - 1:
                end = cue.end
            else:
                end = t + span * weight / total_w
                if end - t < min_duration:
                    end = min(cue.end, t + min_duration)
            if end - t < 0.05:
                end = t + 0.05
            lines.append(SubtitleLine(
                id=new_id("sub"), start=round(t, 3), end=round(end, 3),
                text=piece, enabled=True,
            ))
            t = end
            if t >= cue.end and i < len(pieces) - 1:
                # 남은 조각이 시간을 넘겼다면 남은 시간을 0.05초씩 나눠 준다
                for rest in pieces[i + 1:]:
                    lines.append(SubtitleLine(
                        id=new_id("sub"), start=round(t, 3), end=round(t + 0.05, 3),
                        text=rest, enabled=True,
                    ))
                    t += 0.05
                break
    return lines


# ----------------------------------------------------------------------------
# ASS 자막 (FFmpeg libass 로 굽기)
# ----------------------------------------------------------------------------

def _hex_to_ass_color(hex_color: str) -> str:
    """'#RRGGBB' → '&H00BBGGRR' (ASS 는 BGR 순서)."""
    value = (hex_color or "#FFFFFF").strip().lstrip("#")
    if len(value) == 3:
        value = "".join(ch * 2 for ch in value)
    if len(value) != 6:
        value = "FFFFFF"
    try:
        r = int(value[0:2], 16)
        g = int(value[2:4], 16)
        b = int(value[4:6], 16)
    except ValueError:
        r, g, b = 255, 255, 255
    return f"&H00{b:02X}{g:02X}{r:02X}"


def _ass_escape(text: str) -> str:
    text = (text or "").replace("\r", " ").replace("\n", "\\N")
    text = text.replace("{", "｛").replace("}", "｝")
    return text.strip()


def to_ass(
    events: list[tuple[float, float, str]],
    style: SubtitleStyle,
    width: int = 1920,
    height: int = 1080,
) -> str:
    """결과 타임라인 기준 자막 이벤트 → ASS 파일 내용."""
    width = int(width) if width and width > 0 else 1920
    height = int(height) if height and height > 0 else 1080
    width -= width % 2
    height -= height % 2
    short_side = max(1, min(width, height))
    font_scale = short_side / 1080.0
    font_size = max(8, int(round(style.size * font_scale)))
    outline = max(0.0, style.outline_width * font_scale)
    outline = round(outline * 2) / 2.0
    margin_v = max(0, int(round(style.margin_bottom * (height / 1080.0))))
    margin_lr = max(10, int(round(40 * width / 1920.0)))
    primary = _hex_to_ass_color(style.color)
    outline_color = _hex_to_ass_color(style.outline_color)
    bold = -1 if style.bold else 0
    shadow = 1 if outline >= 2 else 0
    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        f"PlayResX: {width}\n"
        f"PlayResY: {height}\n"
        "WrapStyle: 2\n"
        "ScaledBorderAndShadow: yes\n"
        "YCbCr Matrix: TV.709\n"
        "\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, "
        "BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, "
        "BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,{style.font},{font_size},{primary},&H000000FF,{outline_color},"
        f"&H80000000,{bold},0,0,0,100,100,0,0,1,{outline:g},{shadow},2,"
        f"{margin_lr},{margin_lr},{margin_v},1\n"
        "\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )
    rows: list[str] = []
    for start, end, text in events:
        body = _ass_escape(text)
        if not body or end <= start:
            continue
        rows.append(
            f"Dialogue: 0,{format_ass_time(start)},{format_ass_time(end)},Default,,0,0,0,,{body}"
        )
    return header + "\n".join(rows) + ("\n" if rows else "")
