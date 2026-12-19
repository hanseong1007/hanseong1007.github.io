"""반복 문장(말이 꼬여 다시 말한 앞부분) 감지."""
from __future__ import annotations

from ai_video_cutter.model import Cue
from ai_video_cutter.repeats import (
    RepeatHit, build_repeat_cuts, find_repeated_cues, normalize_text, similarity,
)


def test_normalize_text_removes_punctuation_and_spaces():
    assert normalize_text("여기, 가을에!  오면~ 진짜 좋거든요.") == "여기가을에오면진짜좋거든요"
    assert normalize_text("") == ""
    assert normalize_text("ABC Def") == "abcdef"


def test_similarity_bounds():
    assert similarity("", "가나") == 0.0
    assert similarity("가나다", "가나다") == 1.0
    assert similarity("가나다라", "가나다라마바") > 0.6
    assert similarity("가나다라", "전혀 다른 말이에요") < 0.4


def test_finds_identical_repeat_after_pause():
    cues = [
        Cue(start=0.0, end=2.0, text="여기 가을에 오면 진짜 좋거든요"),
        Cue(start=2.6, end=5.0, text="여기 가을에 오면 진짜 좋거든요 근데 주차가 불편해요"),
        Cue(start=6.0, end=8.0, text="사람들이 별로 없어서 산책하기 좋습니다"),
    ]
    hits = find_repeated_cues(cues)
    assert len(hits) == 1
    hit = hits[0]
    assert isinstance(hit, RepeatHit)
    assert (hit.first_index, hit.second_index) == (0, 1)
    assert hit.score >= 0.72
    assert "반복 문장" in hit.reason


def test_no_repeat_for_different_sentences():
    cues = [
        Cue(start=0.0, end=2.0, text="오늘은 조례호수공원에 왔어요"),
        Cue(start=2.5, end=4.0, text="근처에 카페도 많습니다"),
        Cue(start=4.5, end=6.0, text="산책 코스는 호수 한 바퀴예요"),
    ]
    assert find_repeated_cues(cues) == []


def test_seamless_short_prefix_is_not_repeat():
    # 바로 이어 말한 짧은 앞부분은 정상적인 문장 이어가기 → 자르면 안 된다
    cues = [
        Cue(start=0.0, end=0.8, text="이거는 제가"),
        Cue(start=0.8, end=3.0, text="이거는 제가 어제 말했던 산책 코스예요"),
    ]
    assert find_repeated_cues(cues) == []


def test_paused_prefix_is_repeat():
    # 쉼(0.2초 이상) 뒤에 처음부터 다시 말했으면 앞부분이 실수 구간
    cues = [
        Cue(start=0.0, end=0.8, text="이거는 제가"),
        Cue(start=1.2, end=3.4, text="이거는 제가 어제 말했던 산책 코스예요"),
    ]
    hits = find_repeated_cues(cues)
    assert len(hits) == 1 and hits[0].first_index == 0


def test_long_prefix_detected_even_without_pause():
    cues = [
        Cue(start=0.0, end=1.6, text="오늘 보여드릴 곳은 조례호수공원"),
        Cue(start=1.6, end=4.0, text="오늘 보여드릴 곳은 조례호수공원 근처 카페예요"),
    ]
    hits = find_repeated_cues(cues)
    assert len(hits) == 1


def test_short_cues_ignored():
    cues = [
        Cue(start=0.0, end=1.0, text="아멘"),
        Cue(start=1.2, end=2.0, text="아멘"),
    ]
    assert find_repeated_cues(cues) == []


def test_threshold_changes_result():
    cues = [
        Cue(start=0.0, end=2.0, text="여기 가을에 오면 진짜 좋거든요 정말로"),
        Cue(start=2.5, end=4.5, text="여기 가을에 오면 진짜 좋더라고요 정말로"),
    ]
    assert find_repeated_cues(cues, threshold=0.72) != []
    assert find_repeated_cues(cues, threshold=0.99) == []


def test_chain_of_three_keeps_last():
    cues = [
        Cue(start=0.0, end=1.5, text="그래서 제가 어제 말했잖아요"),
        Cue(start=1.9, end=3.4, text="그래서 제가 어제 말했잖아요"),
        Cue(start=3.8, end=6.0, text="그래서 제가 어제 말했잖아요 근데 말이죠"),
    ]
    hits = find_repeated_cues(cues)
    first_indices = sorted(h.first_index for h in hits)
    assert first_indices == [0, 1]


def test_lookahead_limits_search():
    cues = [
        Cue(start=0.0, end=1.0, text="같은 문장을 다시 말합니다"),
        Cue(start=1.5, end=2.5, text="다른 이야기 하나"),
        Cue(start=3.0, end=4.0, text="또 다른 이야기 둘"),
        Cue(start=4.5, end=5.5, text="같은 문장을 다시 말합니다"),
    ]
    assert find_repeated_cues(cues, lookahead=2) == []
    assert find_repeated_cues(cues, lookahead=4) != []


def test_build_repeat_cuts_fields():
    cues = [
        Cue(start=0.0, end=2.0, text="여기 가을에 오면 진짜 좋거든요"),
        Cue(start=2.6, end=5.0, text="여기 가을에 오면 진짜 좋거든요 근데 주차가 불편해요"),
    ]
    hits = find_repeated_cues(cues)
    cuts = build_repeat_cuts(cues, hits)
    assert len(cuts) == 1
    cut = cuts[0]
    assert cut.kind == "repeat" and cut.enabled is True
    assert cut.start == 0.0 and cut.end == 2.0
    assert cut.kind_label == "반복"
    assert "유지" in cut.label


def test_build_repeat_cuts_dedupes():
    cues = [Cue(start=0.0, end=1.0, text="가나다라마바사"), Cue(start=1.5, end=2.5, text="가나다라마바사")]
    hits = [RepeatHit(0, 1, 1.0, "r1"), RepeatHit(0, 1, 1.0, "r2")]
    cuts = build_repeat_cuts(cues, hits)
    assert len(cuts) == 1
