"""화면(오프스크린 Qt) — 영상 열기, 무음 컷, 반복·자막, 스타일, 프로젝트, 내보내기."""
from __future__ import annotations

from pathlib import Path

import pytest
from PySide6.QtCore import QMimeData, QPoint, QPointF, Qt, QUrl
from PySide6.QtGui import QDragEnterEvent, QDropEvent

from ai_video_cutter.ffmpeg_util import probe_video
from ai_video_cutter.model import Cue, CutItem, SubtitleStyle


SRT = """1
00:00:00,400 --> 00:00:01,800
여러분 안녕하세요 오늘은 조례호수공원에 왔는데요

2
00:00:05,400 --> 00:00:06,900
사람들이 별로 없어서 산책하기 정말 좋습니다
"""


def _run_silence(window, wait_for, qapp):
    window.run_silence_analysis()
    assert wait_for(lambda: not window._busy_flag and bool(window.cuts), timeout=40)


def _typecheck_pause():
    return 0.05


# ----------------------------------------------------------------------------
# 시작 상태 · 영상 열기
# ----------------------------------------------------------------------------

def test_startup_state(window):
    assert "영상을 불러와" in window.info_label.text()
    assert window.export_btn.isEnabled() is False
    assert window.play_btn.isEnabled() is False
    assert window.silence_btn.isEnabled() is False
    assert window.transcribe_btn.isEnabled() is False
    assert window.timeline.duration == 0.0
    assert "잘라낼 구간" in window.cut_summary_label.text()
    assert window.preview_canvas.has_frame() is False


def test_open_video_updates_info_and_actions(opened_window, demo_video):
    w = opened_window
    text = w.info_label.text()
    assert "데모_영상.mp4" in text
    assert "640×360" in text
    assert "25fps" in text
    assert "오디오" in text
    assert w.timeline.duration == pytest.approx(9.0, abs=0.3)
    assert w.export_btn.isEnabled() is True
    assert w.play_btn.isEnabled() is True
    assert w.silence_btn.isEnabled() is True
    assert w.transcribe_btn.isEnabled() is True
    assert "원본" in w.time_label.text()
    assert w.timeline.playhead == 0.0


def test_open_missing_file_returns_false(window, tmp_path):
    assert window.open_video(str(tmp_path / "없는영상.mp4")) is False
    assert "찾을 수 없" in window.status_label.text()


def test_silent_video_disables_audio_actions(window, silent_video):
    assert window.open_video(str(silent_video)) is True
    assert "오디오 없음" in window.info_label.text()
    assert window.silence_btn.isEnabled() is False
    assert window.transcribe_btn.isEnabled() is False
    assert window.export_btn.isEnabled() is True


def test_drag_and_drop_video(window, demo_video):
    mime = QMimeData()
    mime.setUrls([QUrl.fromLocalFile(str(demo_video))])
    enter = QDragEnterEvent(QPoint(20, 20), Qt.CopyAction, mime, Qt.LeftButton, Qt.NoModifier)
    window.dragEnterEvent(enter)
    assert enter.isAccepted()
    drop = QDropEvent(QPointF(20, 20), Qt.CopyAction, mime, Qt.LeftButton, Qt.NoModifier)
    window.dropEvent(drop)
    assert window.info is not None
    assert Path(window.info.path) == Path(demo_video)


# ----------------------------------------------------------------------------
# 무음 구간 자동 찾기
# ----------------------------------------------------------------------------

def test_silence_analysis_creates_cuts(opened_window, wait_for, qapp):
    w = opened_window
    _run_silence(w, wait_for, qapp)
    assert len(w.cuts) >= 3
    assert all(c.kind == "silence" and c.enabled for c in w.cuts)
    assert w.cut_table.rowCount() == len(w.cuts)
    assert len(w.waveform) > 100
    assert w.timeline.waveform == w.waveform
    assert w.timemap.total < w.info.duration - 1.0
    assert "무음" in w.cut_summary_label.text()
    assert "결과" in w.time_label.text()
    assert "무음 구간" in w.status_label.text()


def test_cut_checkbox_toggles_keep_and_cut(opened_window, wait_for, qapp):
    w = opened_window
    _run_silence(w, wait_for, qapp)
    total_before = w.timemap.total
    item = w.cut_table.item(0, 0)
    assert item.checkState() == Qt.Checked
    item.setCheckState(Qt.Unchecked)
    qapp.processEvents()
    assert w.cuts[0].enabled is False
    assert w.timemap.total > total_before
    item = w.cut_table.item(0, 0)
    item.setCheckState(Qt.Checked)
    qapp.processEvents()
    assert w.cuts[0].enabled is True
    assert w.timemap.total == pytest.approx(total_before)


def test_cut_all_and_none_buttons(opened_window, wait_for, qapp):
    w = opened_window
    _run_silence(w, wait_for, qapp)
    w.cut_none_btn.click()
    qapp.processEvents()
    assert all(not c.enabled for c in w.cuts)
    assert w.timemap.total == pytest.approx(w.info.duration, abs=0.01)
    w.cut_all_btn.click()
    qapp.processEvents()
    assert all(c.enabled for c in w.cuts)
    assert w.timemap.total < w.info.duration


def test_silence_padding_slider_changes_result(opened_window, wait_for, qapp):
    w = opened_window
    _run_silence(w, wait_for, qapp)
    total_small_pad = w.timemap.total
    w.padding_slider.setValue(10)      # 0.5초 여유 → 말소리를 더 많이 남김
    assert w.padding_value_label.text() == "0.50초"
    w.run_silence_analysis()
    assert wait_for(lambda: not w._busy_flag, timeout=40)
    assert w.timemap.total > total_small_pad


# ----------------------------------------------------------------------------
# 받아쓰기 · 반복 문장 · 자막
# ----------------------------------------------------------------------------

def test_repeat_and_subtitle_flow(opened_window, qapp):
    w = opened_window
    w.set_cues([
        Cue(start=0.3, end=1.9, text="여기 가을에 오면 진짜 좋거든요"),
        Cue(start=2.9, end=4.3, text="여기 가을에 오면 진짜 좋거든요 근데 주차가 불편해요"),
        Cue(start=5.3, end=7.0, text="사람들이 별로 없어서 산책하기 정말 좋습니다"),
    ])
    assert w.repeat_btn.isEnabled() and w.make_subs_btn.isEnabled()
    count = w.apply_repeated_sentences(auto=False)
    assert count == 1
    repeat_cuts = [c for c in w.cuts if c.kind == "repeat"]
    assert len(repeat_cuts) == 1
    assert repeat_cuts[0].start == 0.3 and repeat_cuts[0].end == 1.9
    assert w.cut_table.rowCount() == 1
    assert w.cut_table.item(0, 1).text() == "반복"
    assert "반복 문장" in w.status_label.text()

    made = w.make_subtitles(auto=False)
    assert made == len(w.sub_lines) > 0
    assert w.sub_table.rowCount() == len(w.sub_lines)
    max_chars = w.max_chars_spin.value()
    assert all(len(line.text) <= max_chars for line in w.sub_lines)
    assert "한 줄 자막" in w.sub_summary_label.text()

    # 표에서 글자 고치기 → 모델에 반영
    w.sub_table.item(0, 3).setText("고친 자막입니다")
    qapp.processEvents()
    assert w.sub_lines[0].text == "고친 자막입니다"

    # 체크 끄기 → 사용 안 함
    w.sub_table.item(0, 0).setCheckState(Qt.Unchecked)
    qapp.processEvents()
    assert w.sub_lines[0].enabled is False
    assert "사용" in w.sub_summary_label.text()

    w.clear_subs_btn.click()
    qapp.processEvents()
    assert w.sub_lines == []
    assert w.srt_btn.isEnabled() is False


def test_paste_srt_and_plain_script(opened_window, qapp):
    w = opened_window
    w.speech_mode_combo.setCurrentIndex(2)
    qapp.processEvents()
    assert w.speech_stack.currentIndex() == 2
    assert "붙여넣은 대본" in w.transcribe_btn.text()

    w.paste_edit.setPlainText(SRT)
    w.apply_pasted_script()
    qapp.processEvents()
    assert len(w.cues) == 2
    assert all(c.source == "srt" for c in w.cues)
    assert "SRT" in w.cues_summary_label.text()
    assert w.sub_lines and "SRT" in w.status_label.text()
    assert w.srt_btn.isEnabled() is True

    # 타임스탬프 없는 대본 → 문장별 시간 추정 배치
    w.sub_lines = []
    w.paste_edit.setPlainText("첫 번째 문장입니다.\n두 번째 문장이 조금 더 길어요.\n셋째 문장.")
    w.apply_pasted_script()
    qapp.processEvents()
    assert len(w.cues) == 3
    assert all(c.source == "script" and c.estimated for c in w.cues)
    assert w.sub_lines


def test_speech_mode_local_engine_switch(opened_window, qapp):
    w = opened_window
    w.speech_stack.setCurrentIndex(0)
    assert w.local_model_combo.itemText(0) == "tiny"
    w.local_engine_combo.setCurrentIndex(1)         # openai-whisper
    qapp.processEvents()
    assert w.current_local_engine() == "openai_whisper"
    assert "large" in [w.local_model_combo.itemText(i) for i in range(w.local_model_combo.count())]
    assert w.local_model_combo.currentText() == "base"
    w.speech_mode_combo.setCurrentIndex(1)          # Groq
    qapp.processEvents()
    assert w.speech_stack.currentIndex() == 1
    assert "받아쓰기 시작" in w.transcribe_btn.text()


def test_groq_key_remember_and_reload(window, app_home, qapp):
    window.groq_remember_check.setChecked(True)
    window.groq_key_edit.setText("gsk_test_123")
    window._remember_groq_key("gsk_test_123")
    assert window._settings_store().value("groq_api_key", "", type=str) == "gsk_test_123"
    window.groq_key_edit.clear()
    window._load_saved_groq_key()
    assert window.groq_key_edit.text() == "gsk_test_123"
    window.groq_remember_check.setChecked(False)
    window._remember_groq_key("gsk_test_123")
    assert window._settings_store().value("groq_api_key", "", type=str) == ""


def test_transcribe_without_key_shows_status(opened_window, qapp, monkeypatch):
    # 메시지 창이 뜨지 않도록 QMessageBox.information 을 바꾼다
    from PySide6.QtWidgets import QMessageBox

    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    caught = []
    monkeypatch.setattr(QMessageBox, "information", lambda *a, **k: caught.append(a[1:]))
    w = opened_window
    w.speech_mode_combo.setCurrentIndex(1)
    w.groq_key_edit.clear()
    w.start_transcription()
    assert caught and "Groq" in caught[0][0]
    assert "Groq API 키" in w.status_label.text()
    assert w._busy_flag is False


def test_transcribe_local_not_installed_shows_status(opened_window, qapp, monkeypatch):
    from PySide6.QtWidgets import QMessageBox

    from ai_video_cutter import main_window as mw

    monkeypatch.setattr(mw, "local_engine_available", lambda engine: False)
    caught = []
    monkeypatch.setattr(QMessageBox, "information", lambda *a, **k: caught.append(a[1:]))
    w = opened_window
    w.speech_mode_combo.setCurrentIndex(0)
    w.start_transcription()
    assert caught and "로컬" in caught[0][0]
    assert w._busy_flag is False


# ----------------------------------------------------------------------------
# 미리보기 캔버스 · 타임라인
# ----------------------------------------------------------------------------

def test_canvas_overlay_and_cut_marker(opened_window, qapp):
    w = opened_window
    w.set_cues([Cue(start=0.3, end=1.9, text="첫 번째 자막 문장"), Cue(start=5.3, end=7.0, text="두 번째 자막 문장")])
    w.make_subtitles(auto=True)
    w.seek_to(0.5)
    qapp.processEvents()
    assert w.preview_canvas.subtitle_text() != ""
    assert w.preview_canvas.is_cut_here() is False

    w.cuts = [CutItem(start=0.0, end=0.8, kind="silence", label="조용한 구간")]
    w._refresh_all()
    w.seek_to(0.4)
    qapp.processEvents()
    assert w.preview_canvas.is_cut_here() is True

    w.seek_to(2.0)
    qapp.processEvents()
    assert w.preview_canvas.is_cut_here() is False
    assert w.playhead == 2.0


def test_timeline_click_moves_playhead(opened_window, qapp):
    from PySide6.QtTest import QTest

    w = opened_window
    tl = w.timeline
    x = int(tl.width() * 0.5)
    QTest.mouseClick(tl, Qt.LeftButton, pos=QPoint(x, 40))
    qapp.processEvents()
    assert w.playhead > 2.0
    assert w.playhead < w.info.duration
    assert f"원본 {int(w.playhead // 60):02d}:" in w.time_label.text()


def test_transport_buttons(opened_window, qapp):
    w = opened_window
    w.seek_to(4.0)
    w.fwd1_btn.click()
    qapp.processEvents()
    assert w.playhead == pytest.approx(5.0, abs=0.01)
    w.back1_btn.click()
    qapp.processEvents()
    assert w.playhead == pytest.approx(4.0, abs=0.01)
    w.jump_start_btn.click()
    qapp.processEvents()
    assert w.playhead == 0.0
    w.jump_end_btn.click()
    qapp.processEvents()
    assert w.playhead == pytest.approx(w.info.duration, abs=0.05)


def test_style_widgets_build_style(opened_window, qapp):
    w = opened_window
    w.font_combo.setCurrentIndex(1)          # 나눔고딕
    w.size_spin.setValue(64)
    w.color_combo.setCurrentIndex(1)         # 노란색
    w.outline_color_combo.setCurrentIndex(2)
    w.outline_width_spin.setValue(3.0)
    w.margin_spin.setValue(90)
    w.bold_check.setChecked(False)
    w.max_chars_spin.setValue(18)
    qapp.processEvents()
    style = w.current_style()
    assert style.font == "NanumGothic"
    assert style.size == 64
    assert style.color == "#FFE14D"
    assert style.outline_color == "#0B1B3A"
    assert style.outline_width == 3.0
    assert style.margin_bottom == 90
    assert style.bold is False
    assert style.max_chars == 18


def test_effect_widgets_build_effects(opened_window, wait_for, qapp):
    w = opened_window
    _run_silence(w, wait_for, qapp)
    w.zoom_check.setChecked(True)
    w.zoom_slider.setValue(5)
    w.sfx_combo.setCurrentIndex(1)
    w.sfx_volume_slider.setValue(42)
    w.quality_combo.setCurrentIndex(0)
    qapp.processEvents()
    effects = w.current_effects()
    assert effects.zoom_enabled is True and effects.zoom_percent == 5.0
    assert effects.sfx_mode == "transition" and effects.sfx_volume == 42
    assert effects.quality == "high"
    assert w.zoom_value_label.text() == "5%"
    assert w.sfx_volume_value_label.text() == "42%"

    args = w.build_render_args(str(Path(w.info.path).parent / "x.mp4"), preview=False)
    assert args["zoom_percent"] == 5.0
    assert args["sfx_joins"] and len(args["sfx_joins"]) == len(w.kept) - 1
    assert args["crf"] == 18
    assert args["subtitles_ass"] is None


# ----------------------------------------------------------------------------
# 프로젝트 저장/불러오기
# ----------------------------------------------------------------------------

def test_project_save_and_load_restores_ui(opened_window, qapp, tmp_path, app_home):
    from ai_video_cutter.main_window import MainWindow

    w = opened_window
    w.set_cues([
        Cue(start=0.3, end=1.9, text="여기 가을에 오면 진짜 좋거든요"),
        Cue(start=2.9, end=4.3, text="여기 가을에 오면 진짜 좋거든요 근데 주차가 불편해요"),
    ])
    w.apply_repeated_sentences(auto=True)
    w.make_subtitles(auto=True)
    w.font_combo.setCurrentIndex(1)
    w.size_spin.setValue(60)
    w.zoom_check.setChecked(1)
    w.zoom_slider.setValue(6)
    w.sfx_combo.setCurrentIndex(1)
    w.seek_to(1.0)
    qapp.processEvents()

    saved = w.save_project(str(tmp_path / "내프로젝트.json"))
    assert saved and Path(saved).exists()

    second = MainWindow()
    second._fetch_frame_now = lambda: None
    try:
        assert second.load_project(saved) is True
        qapp.processEvents()
        assert second.info is not None
        assert Path(second.info.path) == Path(w.info.path)
        assert [c.text for c in second.cues] == [c.text for c in w.cues]
        assert len(second.cuts) == len(w.cuts)
        assert [s.text for s in second.sub_lines] == [s.text for s in w.sub_lines]
        assert second.current_style().font == "NanumGothic"
        assert second.size_spin.value() == 60
        assert second.zoom_check.isChecked() is True
        assert second.zoom_slider.value() == 6
        assert second.sfx_combo.currentIndex() == 1
        assert second.playhead == pytest.approx(1.0, abs=0.01)
        assert second.export_btn.isEnabled() is True
    finally:
        second.close()
        second.deleteLater()
        qapp.processEvents()


def test_load_project_with_missing_video_shows_notice(window, qapp, tmp_path):
    import json

    payload = {
        "app": "AI영상자동편집기", "version": 1,
        "video_path": str(tmp_path / "사라진영상.mp4"),
        "info": {"path": str(tmp_path / "사라진영상.mp4"), "duration": 10.0, "width": 1280, "height": 720},
        "cuts": [{"id": "cut-1", "start": 1.0, "end": 2.0, "kind": "silence", "label": "조용한 구간", "enabled": True}],
        "cues": [], "subtitle_lines": [], "playhead": 0.0,
    }
    path = tmp_path / "proj.json"
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    assert window.load_project(str(path)) is True
    assert "찾을 수 없" in window.status_label.text()
    assert len(window.cuts) == 1
    assert window.timemap.total == pytest.approx(9.0)


def test_save_project_without_video_returns_none(window):
    assert window.save_project(None) is None


# ----------------------------------------------------------------------------
# 내보내기 · SRT · 미리보기
# ----------------------------------------------------------------------------

def test_export_mp4_srt_and_preview(opened_window, wait_for, qapp, tmp_path, demo_video, ffmpeg_exe):
    w = opened_window
    _run_silence(w, wait_for, qapp)
    w.set_cues([
        Cue(start=0.4, end=1.8, text="여러분 안녕하세요 오늘은 조례호수공원에 왔는데요"),
        Cue(start=5.4, end=6.9, text="사람들이 별로 없어서 산책하기 정말 좋습니다"),
    ])
    w.make_subtitles(auto=True)

    # 자막 .srt 저장 (편집된 영상 시간 기준)
    srt_path = tmp_path / "자막.srt"
    lines = w.save_srt(str(srt_path))
    assert lines >= 2
    srt_text = srt_path.read_text(encoding="utf-8-sig")
    assert "-->" in srt_text and "여러분 안녕하세요" in srt_text
    assert "00:00:" in srt_text

    # MP4 내보내기
    out = tmp_path / "최종_편집.mp4"
    assert w.start_export(str(out), notify=False) is True
    assert wait_for(lambda: not w._busy_flag and w.last_export_path == str(out), timeout=120)
    assert out.exists() and out.stat().st_size > 5000
    out_info = probe_video(str(out), ffmpeg_exe)
    assert abs(out_info.duration - w.timemap.total) < 0.6
    assert "저장했습니다" in w.status_label.text()

    # 미리보기 (현재 위치부터 최대 30초 → 이 영상은 전체 9초 미만이라 전체 미리보기)
    assert w.play_preview(open_player=False) is True
    assert wait_for(lambda: not w._busy_flag and w.last_preview_path, timeout=120)
    assert Path(w.last_preview_path).exists()
    assert Path(w.last_preview_path).stat().st_size > 2000
    assert "미리보기가 준비" in w.status_label.text()


def test_preview_range_is_at_most_30_seconds(window, demo_video, qapp):
    window.open_video(str(demo_video))
    window.cuts = []
    window._refresh_timeline()
    # 9초짜리 영상 → 전체 구간
    assert window.preview_range() == (0.0, pytest.approx(window.timemap.total, abs=0.1))
    # 긴 영상이라고 치면 현재 위치 기준 최대 30초
    window.info.duration = 120.0
    window.cuts = []
    window._refresh_timeline()
    window.seek_to(60.0)
    start, end = window.preview_range()
    assert end - start == pytest.approx(30.0, abs=0.01)
    assert start == pytest.approx(59.5, abs=0.01)


def test_start_export_without_video_returns_false(window, tmp_path):
    assert window.start_export(str(tmp_path / "x.mp4"), notify=False) is False


def test_preview_range_used_in_preview_render(opened_window, wait_for, qapp, tmp_path):
    w = opened_window
    w.zoom_check.setChecked(True)
    w.zoom_slider.setValue(4)
    w.sfx_combo.setCurrentIndex(1)
    w.cuts = [CutItem(start=2.0, end=3.0, kind="silence", label="조용한 구간")]
    w._refresh_all()
    out = tmp_path / "prev.mp4"
    args = w.build_render_args(str(out), preview=True, out_range=(0.0, 3.0))
    assert args["preview"] is True
    assert args["crf"] == 30 and args["preset"] == "veryfast"
    assert args["out_range"] == (0.0, 3.0)
    assert args["zoom_percent"] == 4.0
    assert args["sfx_joins"] == [2.0]
