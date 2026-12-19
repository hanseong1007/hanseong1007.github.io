"""자막 — SRT 읽기/쓰기, 한 줄 자막 나누기, ASS 만들기, 대본 배치."""
from __future__ import annotations

from ai_video_cutter.model import Cue, SubtitleLine, SubtitleStyle
from ai_video_cutter.subtitles import (
    _hex_to_ass_color, format_ass_time, format_srt, format_srt_time,
    parse_srt, script_to_cues, split_netflix, split_sentences, to_ass,
    wrap_one_line,
)


SRT_TEXT = """1
00:00:00,600 --> 00:00:03,200
여러분 안녕하세요 오늘은 조례호수공원에 왔는데요

2
00:00:04,900 --> 00:00:07,600
여기 가을에 오면 진짜 좋거든요
근데 주차가 조금 불편해요

3
00:00:09.400 --> 00:00:11.800
사람들이 별로 없어서 산책하기 정말 좋습니다
"""


def test_parse_srt_basic():
    cues = parse_srt(SRT_TEXT)
    assert len(cues) == 3
    assert cues[0].start == 0.6 and cues[0].end == 3.2
    assert cues[0].text == "여러분 안녕하세요 오늘은 조례호수공원에 왔는데요"
    # 두 줄은 한 문장으로 합친다
    assert cues[1].text == "여기 가을에 오면 진짜 좋거든요 근데 주차가 조금 불편해요"
    # 점(.) 소수점도 읽는다
    assert abs(cues[2].start - 9.4) < 1e-6
    assert all(c.source == "srt" for c in cues)


def test_parse_srt_with_bom_and_crlf():
    text = "\ufeff1\r\n00:00:01,000 --> 00:00:02,500\r\n안녕\r\n\r\n"
    cues = parse_srt(text)
    assert len(cues) == 1 and cues[0].text == "안녕"
    assert cues[0].start == 1.0 and cues[0].end == 2.5


def test_parse_srt_skips_bad_blocks():
    text = "제목\n\n1\n00:00:05,000 --> 00:00:04,000\n거꾸로\n\n2\n00:00:06,000 --> 00:00:07,000\n정상\n"
    cues = parse_srt(text)
    assert len(cues) == 1
    assert cues[0].text == "정상"


def test_parse_srt_empty():
    assert parse_srt("") == []
    assert parse_srt("   ") == []


def test_srt_time_formatting_roundtrip():
    assert format_srt_time(0) == "00:00:00,000"
    assert format_srt_time(3723.456) == "01:02:03,456"
    cues = parse_srt(SRT_TEXT)
    out = format_srt([(c.start, c.end, c.text) for c in cues])
    again = parse_srt(out)
    assert len(again) == len(cues)
    for a, b in zip(cues, again):
        assert abs(a.start - b.start) < 0.002
        assert abs(a.end - b.end) < 0.002
        assert a.text == b.text


def test_format_srt_drops_empty_lines():
    text = format_srt([(0.0, 1.0, " "), (1.0, 2.0, "가"), (2.0, 2.0, "시간없음")])
    assert "가" in text
    assert text.count("-->") == 1
    assert " 시간없음" not in text


def test_ass_time_formatting():
    assert format_ass_time(0) == "0:00:00.00"
    assert format_ass_time(61.234) == "0:01:01.23"
    assert format_ass_time(3661.5) == "1:01:01.50"


def test_hex_to_ass_color_bgr():
    # 흰색 → &H00FFFFFF, 노란색 #FFE14D → BGR 4D E1 FF
    assert _hex_to_ass_color("#FFFFFF") == "&H00FFFFFF"
    assert _hex_to_ass_color("#FFE14D") == "&H004DE1FF"
    assert _hex_to_ass_color("000000") == "&H00000000"
    assert _hex_to_ass_color("invalid") == "&H00FFFFFF"


def test_wrap_one_line_limit():
    text = "여러분 안녕하세요 오늘은 조례호수공원에 왔는데요"
    lines = wrap_one_line(text, 16)
    assert len(lines) >= 2
    assert all(len(line) <= 16 for line in lines)
    assert " ".join(lines) == text


def test_wrap_one_line_short_text_unchanged():
    assert wrap_one_line("짧은 문장", 16) == ["짧은 문장"]
    assert wrap_one_line("", 16) == []
    assert wrap_one_line("   ", 16) == []


def test_wrap_one_line_long_word_hard_split():
    text = "가" * 25
    lines = wrap_one_line(text, 10)
    assert lines == ["가" * 10, "가" * 10, "가" * 5]


def test_wrap_one_line_normalizes_spaces():
    assert wrap_one_line("  오늘은   날씨가   좋아요 ", 20) == ["오늘은 날씨가 좋아요"]


def test_split_sentences():
    text = "첫 문장입니다. 둘째 문장이에요! 셋째는 질문이죠?\n넷째 줄"
    out = split_sentences(text)
    assert out == ["첫 문장입니다.", "둘째 문장이에요!", "셋째는 질문이죠?", "넷째 줄"]


def test_split_sentences_strips_bullets_and_numbers():
    text = "- 첫째\n2) 둘째\n* 셋째"
    assert split_sentences(text) == ["첫째", "둘째", "셋째"]


def test_split_netflix_one_line_each_and_time_proportional():
    cue = Cue(start=0.6, end=3.2, text="여러분 안녕하세요 오늘은 조례호수공원에 왔는데요")
    lines = split_netflix([cue], max_chars=16)
    assert len(lines) >= 2
    assert all(isinstance(line, SubtitleLine) for line in lines)
    assert all(len(line.text) <= 16 for line in lines)
    # 시간은 겹치지 않고 큐 범위를 채운다
    assert abs(lines[0].start - 0.6) < 1e-6
    assert abs(lines[-1].end - 3.2) < 1e-6
    for prev, nxt in zip(lines, lines[1:]):
        assert prev.end <= nxt.start + 1e-6
    for line in lines:
        assert line.duration > 0.05


def test_split_netflix_sentences_split_into_separate_lines():
    cue = Cue(start=1.0, end=5.0, text="첫 문장입니다. 둘째 문장이에요.")
    lines = split_netflix([cue], max_chars=16)
    assert [line.text for line in lines] == ["첫 문장입니다.", "둘째 문장이에요."]
    assert lines[0].start == 1.0 and lines[-1].end == 5.0


def test_split_netflix_multiple_cues_sorted_and_empty_skipped():
    cues = [Cue(start=5.0, end=7.0, text="둘째 문장"), Cue(start=1.0, end=2.0, text="  "), Cue(start=0.0, end=1.0, text="첫째 문장")]
    lines = split_netflix(cues, max_chars=16)
    assert [line.text for line in lines] == ["첫째 문장", "둘째 문장"]


def test_split_netflix_respects_max_chars_setting():
    cue = Cue(start=0.0, end=6.0, text="가나다라마바사 아자차카타파하 가나다라마바사")
    for limit in (8, 12, 20):
        lines = split_netflix([cue], max_chars=limit)
        assert all(len(line.text) <= limit for line in lines)
        assert " ".join(line.text for line in lines).replace(" ", "") == cue.text.replace(" ", "")


def test_to_ass_header_and_dialogues():
    style = SubtitleStyle(font="Malgun Gothic", size=54, color="#FFE14D", outline_color="#000000",
                          outline_width=4.0, margin_bottom=70, bold=True, max_chars=16)
    events = [(0.0, 1.5, "첫 번째 자막"), (1.6, 3.0, "둘째 {중괄호}\n줄바꿈")]
    ass = to_ass(events, style, 1920, 1080)
    assert "PlayResX: 1920" in ass
    assert "PlayResY: 1080" in ass
    assert "Style: Default,Malgun Gothic,54,&H004DE1FF" in ass
    assert "-1,0,0,0,100,100,0,0,1,4," in ass   # bold, outline 4
    assert ",2,40,40,70,1" in ass              # alignment 2, marginV 70
    dialogues = [ln for ln in ass.splitlines() if ln.startswith("Dialogue:")]
    assert len(dialogues) == 2
    assert "Dialogue: 0,0:00:00.00,0:00:01.50,Default,,0,0,0,,첫 번째 자막" in ass
    assert "｛중괄호｝\\N줄바꿈" in ass
    assert "{중괄호}" not in ass


def test_to_ass_scales_for_720p_and_vertical():
    style = SubtitleStyle(size=54, outline_width=4.0, margin_bottom=70)
    ass_720 = to_ass([(0, 1, "가")], style, 1280, 720)
    assert "PlayResX: 1280" in ass_720 and "PlayResY: 720" in ass_720
    assert ",Malgun Gothic,36," in ass_720            # 54 * 720/1080 = 36
    assert "1,2.5,1,2,27,27,47,1" in ass_720          # 외곽선 2.5 · 아래 여백 47
    # 세로(1080x1920) 영상: 짧은 변 기준 글자 크기 그대로, 아래 여백은 키에 비례
    ass_vertical = to_ass([(0, 1, "가")], style, 1080, 1920)
    assert "PlayResX: 1080" in ass_vertical and "PlayResY: 1920" in ass_vertical
    assert ",Malgun Gothic,54," in ass_vertical
    assert ",124,1" in ass_vertical                  # 70 * 1920/1080 = 124


def test_to_ass_empty_events_has_header_only():
    ass = to_ass([], SubtitleStyle())
    assert "[Events]" in ass
    assert "Dialogue:" not in ass


def test_script_to_cues_spreads_over_duration():
    text = "첫 번째 문장입니다. 두 번째 문장이 조금 더 길어요. 셋째."
    cues = script_to_cues(text, duration=12.0)
    assert len(cues) == 3
    assert all(c.estimated for c in cues)
    assert all(c.source == "script" for c in cues)
    assert abs(cues[0].start) < 1e-6
    assert abs(cues[-1].end - 12.0) < 1e-6
    # 긴 문장이 더 오래 머문다
    assert cues[1].duration > cues[2].duration
    for prev, nxt in zip(cues, cues[1:]):
        assert abs(prev.end - nxt.start) < 1e-6


def test_script_to_cues_uses_speech_ranges():
    text = "첫 문장입니다. 둘째 문장이에요."
    speech = [(0.5, 2.5), (5.0, 7.0)]
    cues = script_to_cues(text, duration=9.0, speech_ranges=speech)
    assert len(cues) == 2
    # 무음 구간(2.5~5.0)을 건너뛰고 말소리 구간 안에만 놓인다
    assert cues[0].start >= 0.5 and cues[0].end <= 2.5 + 1e-6
    assert cues[1].start >= 5.0 - 1e-6 and cues[1].end <= 7.0 + 1e-6


def test_script_to_cues_empty():
    assert script_to_cues("", 10.0) == []
    assert script_to_cues("문장", 0.0) == []
