"""메인 창 — 영상 불러오기 · 무음/반복 컷 · 받아쓰기 · 한 줄 자막 · 미리보기/내보내기."""
from __future__ import annotations

import os
from pathlib import Path

from PySide6.QtCore import QSettings, QTimer, Qt, QUrl
from PySide6.QtGui import QDesktopServices, QImage, QKeySequence, QShortcut
from PySide6.QtWidgets import (
    QCheckBox, QComboBox, QDoubleSpinBox, QFileDialog, QGridLayout, QGroupBox,
    QHBoxLayout, QLabel, QLineEdit, QMainWindow, QMessageBox, QPlainTextEdit,
    QProgressBar, QPushButton, QSizePolicy, QSpinBox, QSplitter, QStackedWidget,
    QTabWidget, QVBoxLayout, QWidget,
)

from . import APP_ID, APP_TITLE
from .ffmpeg_util import (
    ffmpeg_label, find_ffmpeg, probe_video,
)
from .model import (
    FONT_CHOICES, OUTLINE_COLORS, TEXT_COLORS, VIDEO_EXTENSIONS, Cue, CutItem,
    EffectSettings, SilenceSettings, SubtitleLine, SubtitleStyle, VideoInfo,
)
from .project import (
    PROJECT_SUFFIX, ProjectData, load_project, save_project,
)
from .render import (
    QUALITY_PRESETS, TimeMap, kept_ranges, map_lines_to_output, shift_events,
)
from .repeats import build_repeat_cuts, find_repeated_cues
from .silence import build_silence_cuts
from .speech import (
    GROQ_MODELS, LANGUAGE_CHOICES, LOCAL_ENGINES, app_data_dir,
    groq_key_from_env, local_engine_available,
)
from .subtitles import (
    format_srt, parse_srt, script_to_cues, split_netflix, to_ass,
)
from .util import format_duration, format_time, human_size
from .widgets import (
    CutTable, PreviewCanvas, PreviewPlayerDialog, QSliderWithRange, SubtitleTable,
    TimelineWidget, multimedia_available,
)
from .workers import (
    AnalyzeWorker, FrameWorker, InstallWorker, RenderWorker, TranscribeWorker,
)


class MainWindow(QMainWindow):
    def __init__(self, project_path: str | None = None, ffmpeg: str | None = None, parent=None):
        super().__init__(parent)
        self.setWindowTitle(APP_TITLE)
        self.resize(1480, 930)
        self.setMinimumSize(1180, 740)
        self.setAcceptDrops(True)

        # --- FFmpeg ---
        try:
            self.ffmpeg = ffmpeg or find_ffmpeg()
            self.ffmpeg_name = ffmpeg_label(self.ffmpeg)
        except Exception:
            self.ffmpeg = ffmpeg or ""
            self.ffmpeg_name = "FFmpeg 없음"

        # --- 상태 ---
        self._busy_flag = False
        self.info: VideoInfo | None = None
        self.cuts: list[CutItem] = []
        self.cues: list[Cue] = []
        self.sub_lines: list[SubtitleLine] = []
        self.waveform: list[float] = []
        self.kept: list[tuple[float, float]] = []
        self.timemap = TimeMap(0.0, [])
        self.playhead = 0.0
        self.project_path: str | None = None
        self.last_export_path: str | None = None
        self.last_preview_path: str | None = None

        # --- 작업 스레드/타이머 ---
        self._analyze_worker: AnalyzeWorker | None = None
        self._transcribe_worker: TranscribeWorker | None = None
        self._install_worker: InstallWorker | None = None
        self._render_worker: RenderWorker | None = None
        self._render_kind = "export"
        self._render_status_prefix = ""
        self._notify_after_render = True
        self._open_player_after_preview = True
        self._last_preview_len = 0.0
        self._frame_workers: list[FrameWorker] = []
        self._frame_token = 0
        self._pending_seek_t = 0.0
        self._seek_timer = QTimer(self)
        self._seek_timer.setSingleShot(True)
        self._seek_timer.setInterval(90)
        self._seek_timer.timeout.connect(self._fetch_frame_now)

        self._build_ui()
        self._connect_signals()
        self._update_silence_labels()
        self._update_effect_labels()
        self._load_saved_groq_key()
        self._refresh_all()
        self._set_status(
            "영상을 끌어다 놓거나 [📂 영상 열기]를 누르세요. "
            "무음 구간을 자동으로 찾아 자르고, 받아쓰기로 반복 문장 정리·한 줄 자막까지 만들어 줍니다."
        )
        if project_path:
            QTimer.singleShot(0, lambda: self.load_project(project_path))

    # ------------------------------------------------------------------
    # UI 구성
    # ------------------------------------------------------------------
    def _build_ui(self) -> None:
        root = QWidget(self)
        root.setObjectName("centralArea")
        root_layout = QVBoxLayout(root)
        root_layout.setContentsMargins(0, 0, 0, 0)
        root_layout.setSpacing(0)

        # ---- 헤더 ----
        header = QWidget(root)
        header.setObjectName("headerBar")
        header_layout = QHBoxLayout(header)
        header_layout.setContentsMargins(16, 9, 14, 9)
        header_layout.setSpacing(8)

        title_box = QVBoxLayout()
        title_box.setSpacing(0)
        title_label = QLabel("🎬 AI 영상 자동 편집기", header)
        title_label.setObjectName("appTitle")
        subtitle_label = QLabel(
            "무음·반복 문장은 자동으로 잘라 주고, 자막은 넷플릭스처럼 한 줄씩 — 클로드 없이 윈도우 PC에서 무료로",
            header,
        )
        subtitle_label.setObjectName("appSubtitle")
        title_box.addWidget(title_label)
        title_box.addWidget(subtitle_label)
        header_layout.addLayout(title_box)
        header_layout.addStretch(1)

        self.open_btn = QPushButton("📂 영상 열기", header)
        self.open_btn.setToolTip("MP4 · MOV · MKV · AVI · WEBM 영상을 불러옵니다 (Ctrl+O)")
        self.load_proj_btn = QPushButton("📁 프로젝트 열기", header)
        self.save_proj_btn = QPushButton("💾 프로젝트 저장", header)
        self.play_btn = QPushButton("▶ 미리보기 재생", header)
        self.play_btn.setToolTip("지금 위치부터 30초 미리보기를 만들어 잘라낸 구간·자막이 적용된 모습을 재생합니다")
        self.export_btn = QPushButton("🎬 MP4 저장", header)
        self.export_btn.setObjectName("primaryBtn")
        for btn in (self.open_btn, self.load_proj_btn, self.save_proj_btn, self.play_btn, self.export_btn):
            header_layout.addWidget(btn)
        root_layout.addWidget(header)

        # ---- 본문 ----
        body = QWidget(root)
        body_layout = QHBoxLayout(body)
        body_layout.setContentsMargins(12, 10, 12, 8)
        body_layout.setSpacing(0)
        splitter = QSplitter(Qt.Horizontal, body)
        splitter.setChildrenCollapsible(False)

        # 왼쪽: 미리보기 + 타임라인 + 무음 분석
        left = QWidget(splitter)
        left_layout = QVBoxLayout(left)
        left_layout.setContentsMargins(0, 0, 10, 0)
        left_layout.setSpacing(8)

        self.info_label = QLabel(left)
        self.info_label.setObjectName("infoChip")
        self.info_label.setWordWrap(True)
        self.info_label.setTextInteractionFlags(Qt.TextSelectableByMouse)
        left_layout.addWidget(self.info_label)

        self.preview_canvas = PreviewCanvas(left)
        left_layout.addWidget(self.preview_canvas, 1)

        self.time_label = QLabel(left)
        self.time_label.setObjectName("mutedLabel")
        self.time_label.setWordWrap(True)

        transport = QHBoxLayout()
        transport.setSpacing(4)
        transport.addWidget(self.time_label, 1)
        self.jump_start_btn = QPushButton("⏮ 처음", left)
        self.back1_btn = QPushButton("⏪ 1초", left)
        self.fwd1_btn = QPushButton("1초 ⏩", left)
        self.jump_end_btn = QPushButton("⏭ 끝", left)
        for btn in (self.jump_start_btn, self.back1_btn, self.fwd1_btn, self.jump_end_btn):
            btn.setObjectName("ghostBtn")
            transport.addWidget(btn)
        left_layout.addLayout(transport)

        self.timeline = TimelineWidget(left)
        left_layout.addWidget(self.timeline)

        # 무음 분석 카드
        silence_box = QGroupBox("🔇 무음(조용한) 구간 자동 찾기", left)
        silence_layout = QVBoxLayout(silence_box)
        silence_layout.setSpacing(6)
        grid = QGridLayout()
        grid.setHorizontalSpacing(8)
        grid.setVerticalSpacing(4)

        grid.addWidget(QLabel("조용한 기준", silence_box), 0, 0)
        self.noise_slider = QSliderWithRange(-60, -15, -35, silence_box)
        self.noise_slider.setToolTip("이 데시벨보다 조용하면 무음으로 봅니다. 값이 클수록(0에 가까울수록) 더 많이 자릅니다.")
        grid.addWidget(self.noise_slider, 0, 1)
        self.noise_value_label = QLabel("", silence_box)
        self.noise_value_label.setMinimumWidth(58)
        self.noise_value_label.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        grid.addWidget(self.noise_value_label, 0, 2)

        grid.addWidget(QLabel("최소 무음 길이", silence_box), 1, 0)
        self.min_silence_slider = QSliderWithRange(1, 50, 5, silence_box)
        self.min_silence_slider.setToolTip("이 길이 이상 조용한 곳만 무음으로 자릅니다.")
        grid.addWidget(self.min_silence_slider, 1, 1)
        self.min_silence_value_label = QLabel("", silence_box)
        self.min_silence_value_label.setMinimumWidth(58)
        self.min_silence_value_label.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        grid.addWidget(self.min_silence_value_label, 1, 2)

        grid.addWidget(QLabel("앞뒤 여유", silence_box), 2, 0)
        self.padding_slider = QSliderWithRange(0, 20, 3, silence_box)
        self.padding_slider.setToolTip("말소리 앞뒤로 남겨 둘 여유 시간입니다(너무 줄이면 말이 뚝 끊깁니다).")
        grid.addWidget(self.padding_slider, 2, 1)
        self.padding_value_label = QLabel("", silence_box)
        self.padding_value_label.setMinimumWidth(58)
        self.padding_value_label.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        grid.addWidget(self.padding_value_label, 2, 2)
        grid.setColumnStretch(1, 1)
        silence_layout.addLayout(grid)

        btn_row = QHBoxLayout()
        self.silence_btn = QPushButton("🔍 무음 구간 자동 찾기", silence_box)
        self.silence_btn.setObjectName("primaryBtn")
        self.silence_btn.setToolTip("FFmpeg로 조용한 곳을 찾아 잘라낼 구간 목록(오른쪽 ✂ 컷 구간 탭)에 넣습니다")
        btn_row.addWidget(self.silence_btn)
        self.silence_hint_label = QLabel(
            "말이 멈춘 곳을 찾아 자동으로 잘라낼 구간으로 표시합니다. 슬라이더로 민감하게 조절해 보세요.",
            silence_box,
        )
        self.silence_hint_label.setObjectName("mutedLabel")
        self.silence_hint_label.setWordWrap(True)
        btn_row.addWidget(self.silence_hint_label, 1)
        silence_layout.addLayout(btn_row)
        left_layout.addWidget(silence_box)

        # 오른쪽: 탭
        right = QWidget(splitter)
        right_layout = QVBoxLayout(right)
        right_layout.setContentsMargins(4, 0, 0, 0)
        self.tabs = QTabWidget(right)
        right_layout.addWidget(self.tabs)

        self.tabs.addTab(self._build_cut_tab(), "✂ 컷 구간")
        self.tabs.addTab(self._build_speech_tab(), "🎤 받아쓰기")
        self.tabs.addTab(self._build_subtitle_tab(), "💬 자막")
        self.tabs.addTab(self._build_effect_tab(), "✨ 효과·내보내기")

        splitter.addWidget(left)
        splitter.addWidget(right)
        splitter.setStretchFactor(0, 62)
        splitter.setStretchFactor(1, 38)
        splitter.setSizes([860, 560])
        body_layout.addWidget(splitter)
        root_layout.addWidget(body, 1)

        # ---- 아래 상태줄 ----
        footer = QWidget(root)
        footer.setObjectName("headerBar")
        footer_layout = QHBoxLayout(footer)
        footer_layout.setContentsMargins(14, 5, 12, 5)
        footer_layout.setSpacing(10)
        self.status_label = QLabel("", footer)
        self.status_label.setObjectName("statusLabel")
        self.status_label.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Preferred)
        footer_layout.addWidget(self.status_label, 1)
        self.progress_bar = QProgressBar(footer)
        self.progress_bar.setFixedWidth(240)
        self.progress_bar.setVisible(False)
        footer_layout.addWidget(self.progress_bar)
        self.ffmpeg_label = QLabel(f"⚙ {self.ffmpeg_name}", footer)
        self.ffmpeg_label.setObjectName("mutedLabel")
        footer_layout.addWidget(self.ffmpeg_label)
        root_layout.addWidget(footer)

        self.setCentralWidget(root)

        # 단축키
        QShortcut(QKeySequence("Ctrl+O"), self, activated=self.open_video_dialog)
        QShortcut(QKeySequence("Ctrl+S"), self, activated=self.save_project_dialog)
        QShortcut(QKeySequence("Ctrl+E"), self, activated=self.export_video_dialog)
        QShortcut(QKeySequence("Ctrl+P"), self, activated=self.play_preview)

    def _build_cut_tab(self) -> QWidget:
        page = QWidget()
        layout = QVBoxLayout(page)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(7)
        self.cut_summary_label = QLabel(page)
        self.cut_summary_label.setObjectName("summaryLabel")
        self.cut_summary_label.setWordWrap(True)
        layout.addWidget(self.cut_summary_label)
        self.cut_table = CutTable(page)
        layout.addWidget(self.cut_table, 1)
        row = QHBoxLayout()
        self.cut_all_btn = QPushButton("모두 자르기", page)
        self.cut_none_btn = QPushButton("모두 유지", page)
        row.addWidget(self.cut_all_btn)
        row.addWidget(self.cut_none_btn)
        row.addStretch(1)
        layout.addLayout(row)
        hint = QLabel(
            "☑ 체크 = 자르기(결과에서 삭제) · ☐ 체크 해제 = 유지 · 행을 두 번 누르면 그 위치로 이동합니다.\n"
            "빨간색 = 무음 구간, 보라색 = 반복 문장(앞부분) 추천 컷",
            page,
        )
        hint.setObjectName("mutedLabel")
        hint.setWordWrap(True)
        layout.addWidget(hint)
        return page

    def _build_speech_tab(self) -> QWidget:
        page = QWidget()
        layout = QVBoxLayout(page)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(7)

        mode_row = QHBoxLayout()
        mode_row.addWidget(QLabel("받아쓰기 방법", page))
        self.speech_mode_combo = QComboBox(page)
        self.speech_mode_combo.addItems([
            "① 오프라인 로컬 Whisper (설치 필요)",
            "② Groq 무료 API (인터넷 · 초고속)",
            "③ 대본 · SRT 붙여넣기",
        ])
        mode_row.addWidget(self.speech_mode_combo, 1)
        layout.addLayout(mode_row)

        self.speech_stack = QStackedWidget(page)

        # --- ① 로컬 Whisper ---
        local_page = QWidget(page)
        local_layout = QVBoxLayout(local_page)
        local_layout.setContentsMargins(0, 0, 0, 0)
        local_layout.setSpacing(6)
        row1 = QHBoxLayout()
        row1.addWidget(QLabel("엔진", local_page))
        self.local_engine_combo = QComboBox(local_page)
        for spec in LOCAL_ENGINES.values():
            self.local_engine_combo.addItem(spec["label"], spec["pip"])
        row1.addWidget(self.local_engine_combo, 1)
        local_layout.addLayout(row1)
        row2 = QHBoxLayout()
        row2.addWidget(QLabel("모델", local_page))
        self.local_model_combo = QComboBox(local_page)
        row2.addWidget(self.local_model_combo, 1)
        local_layout.addLayout(row2)
        row3 = QHBoxLayout()
        self.install_btn = QPushButton("⬇ 로컬 엔진 설치", local_page)
        self.install_btn.setToolTip("faster-whisper 를 사용자 폴더에 설치합니다(한 번만, 인터넷 필요)")
        row3.addWidget(self.install_btn)
        self.local_status_label = QLabel("", local_page)
        self.local_status_label.setObjectName("mutedLabel")
        self.local_status_label.setWordWrap(True)
        row3.addWidget(self.local_status_label, 1)
        local_layout.addLayout(row3)
        note = QLabel(
            "인터넷 없이 PC에서 받아씁니다. 처음 받아쓰기 때 모델을 한 번 내려받습니다 — "
            "tiny(가장 빠름) · base · small(추천) · medium · large-v3(가장 정확).",
            local_page,
        )
        note.setObjectName("mutedLabel")
        note.setWordWrap(True)
        local_layout.addWidget(note)
        local_layout.addStretch(1)
        self.speech_stack.addWidget(local_page)

        # --- ② Groq ---
        groq_page = QWidget(page)
        groq_layout = QVBoxLayout(groq_page)
        groq_layout.setContentsMargins(0, 0, 0, 0)
        groq_layout.setSpacing(6)
        key_row = QHBoxLayout()
        key_row.addWidget(QLabel("API 키", groq_page))
        self.groq_key_edit = QLineEdit(groq_page)
        self.groq_key_edit.setPlaceholderText("gsk_ 로 시작하는 무료 API 키를 붙여넣으세요")
        self.groq_key_edit.setEchoMode(QLineEdit.Password)
        key_row.addWidget(self.groq_key_edit, 1)
        groq_layout.addLayout(key_row)
        opt_row = QHBoxLayout()
        self.groq_show_check = QCheckBox("키 보이기", groq_page)
        self.groq_remember_check = QCheckBox("이 PC에 키 저장", groq_page)
        self.groq_remember_check.setChecked(True)
        opt_row.addWidget(self.groq_show_check)
        opt_row.addWidget(self.groq_remember_check)
        opt_row.addSpacing(8)
        self.groq_model_combo = QComboBox(groq_page)
        self.groq_model_combo.addItems(GROQ_MODELS)
        opt_row.addWidget(QLabel("모델", groq_page))
        opt_row.addWidget(self.groq_model_combo, 1)
        groq_layout.addLayout(opt_row)
        groq_help = QLabel(
            '무료 키 발급: <a href="https://console.groq.com/keys">console.groq.com/keys</a> — 가입 후 <b>Create API Key</b> '
            '(무료 티어로도 아주 빠르게 받아씁니다 · 카드 등록 필요 없음)',
            groq_page,
        )
        groq_help.setOpenExternalLinks(True)
        groq_help.setWordWrap(True)
        groq_help.setObjectName("mutedLabel")
        groq_layout.addWidget(groq_help)
        groq_note = QLabel(
            "키는 이 PC에만 저장되며, Groq (api.groq.com)로 영상의 소리만 전송됩니다. "
            "긴 영상은 15분씩 나눠 보내고 시간도 그대로 맞춰 받아씁니다.",
            groq_page,
        )
        groq_note.setObjectName("mutedLabel")
        groq_note.setWordWrap(True)
        groq_layout.addWidget(groq_note)
        groq_layout.addStretch(1)
        self.speech_stack.addWidget(groq_page)

        # --- ③ 붙여넣기 ---
        paste_page = QWidget(page)
        paste_layout = QVBoxLayout(paste_page)
        paste_layout.setContentsMargins(0, 0, 0, 0)
        paste_layout.setSpacing(6)
        self.paste_edit = QPlainTextEdit(paste_page)
        self.paste_edit.setPlaceholderText(
            "여기에 SRT 자막 또는 대본을 붙여넣으세요.\n\n"
            "[00:00:01,000 --> 00:00:03,000] 형식이 있으면 시간까지 그대로 쓰고,\n"
            "일반 글만 있으면 문장별로 영상 말소리 구간에 비례해 배치합니다(시간은 추정)."
        )
        self.paste_edit.setMinimumHeight(110)
        paste_layout.addWidget(self.paste_edit, 1)
        paste_row = QHBoxLayout()
        self.paste_apply_btn = QPushButton("📋 붙여넣은 대본 적용", paste_page)
        paste_row.addWidget(self.paste_apply_btn)
        paste_row.addStretch(1)
        paste_layout.addLayout(paste_row)
        self.speech_stack.addWidget(paste_page)

        layout.addWidget(self.speech_stack)

        opt_row2 = QHBoxLayout()
        opt_row2.addWidget(QLabel("언어", page))
        self.language_combo = QComboBox(page)
        for label, _code in LANGUAGE_CHOICES:
            self.language_combo.addItem(label)
        opt_row2.addWidget(self.language_combo)
        opt_row2.addStretch(1)
        layout.addLayout(opt_row2)

        btn_row = QHBoxLayout()
        self.transcribe_btn = QPushButton("🎤 받아쓰기 시작", page)
        self.transcribe_btn.setObjectName("primaryBtn")
        self.transcribe_btn.setToolTip("소리를 받아써서 문장별 시간을 뽑고, 반복 문장 정리와 한 줄 자막까지 자동으로 준비합니다")
        btn_row.addWidget(self.transcribe_btn)
        self.repeat_btn = QPushButton("🔁 반복 문장 정리", page)
        self.repeat_btn.setToolTip("비슷한 문장이 두 번 나오면 앞부분(실수한 문장)을 잘라낼 구간으로 추천합니다")
        btn_row.addWidget(self.repeat_btn)
        btn_row.addWidget(QLabel("유사도", page))
        self.repeat_threshold_spin = QSpinBox(page)
        self.repeat_threshold_spin.setRange(50, 95)
        self.repeat_threshold_spin.setValue(72)
        self.repeat_threshold_spin.setSuffix("%")
        self.repeat_threshold_spin.setToolTip("이 비율 이상 비슷하면 반복 문장으로 봅니다(기본 72%)")
        btn_row.addWidget(self.repeat_threshold_spin)
        btn_row.addStretch(1)
        layout.addLayout(btn_row)

        self.cues_summary_label = QLabel(page)
        self.cues_summary_label.setObjectName("mutedLabel")
        self.cues_summary_label.setWordWrap(True)
        layout.addWidget(self.cues_summary_label)

        self.transcript_view = QPlainTextEdit(page)
        self.transcript_view.setReadOnly(True)
        self.transcript_view.setPlaceholderText("받아쓴 문장이 시간과 함께 여기에 나옵니다.")
        self.transcript_view.setStyleSheet(
            "QPlainTextEdit { background: #FAFBFD; }"
        )
        layout.addWidget(self.transcript_view, 1)
        return page

    def _build_subtitle_tab(self) -> QWidget:
        page = QWidget()
        layout = QVBoxLayout(page)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(7)

        self.sub_summary_label = QLabel(page)
        self.sub_summary_label.setObjectName("summaryLabel")
        self.sub_summary_label.setWordWrap(True)
        layout.addWidget(self.sub_summary_label)

        self.sub_table = SubtitleTable(page)
        layout.addWidget(self.sub_table, 1)

        row = QHBoxLayout()
        self.make_subs_btn = QPushButton("✨ 한 줄 자막 자동 만들기", page)
        self.make_subs_btn.setObjectName("primaryBtn")
        self.make_subs_btn.setToolTip("넷플릭스 규칙처럼 한 줄씩 끊어 자막을 만들고 시간을 글자 수 비례로 나눕니다")
        row.addWidget(self.make_subs_btn)
        self.clear_subs_btn = QPushButton("자막 지우기", page)
        row.addWidget(self.clear_subs_btn)
        row.addStretch(1)
        layout.addLayout(row)

        style_box = QGroupBox("🖌 자막 모양", page)
        style_layout = QGridLayout(style_box)
        style_layout.setHorizontalSpacing(8)
        style_layout.setVerticalSpacing(5)

        style_layout.addWidget(QLabel("글꼴"), 0, 0)
        self.font_combo = QComboBox(style_box)
        for label, _value in FONT_CHOICES:
            self.font_combo.addItem(label)
        style_layout.addWidget(self.font_combo, 0, 1)
        style_layout.addWidget(QLabel("글자 크기"), 0, 2)
        self.size_spin = QSpinBox(style_box)
        self.size_spin.setRange(20, 140)
        self.size_spin.setValue(54)
        self.size_spin.setSuffix(" px")
        self.size_spin.setToolTip("1080p 영상 기준 글자 크기입니다(영상 해상도에 맞춰 자동 비례)")
        style_layout.addWidget(self.size_spin, 0, 3)

        style_layout.addWidget(QLabel("글자 색"), 1, 0)
        self.color_combo = QComboBox(style_box)
        for label, _value in TEXT_COLORS:
            self.color_combo.addItem(label)
        style_layout.addWidget(self.color_combo, 1, 1)
        style_layout.addWidget(QLabel("외곽선 색"), 1, 2)
        self.outline_color_combo = QComboBox(style_box)
        for label, _value in OUTLINE_COLORS:
            self.outline_color_combo.addItem(label)
        style_layout.addWidget(self.outline_color_combo, 1, 3)

        style_layout.addWidget(QLabel("외곽선 두께"), 2, 0)
        self.outline_width_spin = QDoubleSpinBox(style_box)
        self.outline_width_spin.setRange(0.0, 10.0)
        self.outline_width_spin.setSingleStep(0.5)
        self.outline_width_spin.setValue(4.0)
        style_layout.addWidget(self.outline_width_spin, 2, 1)
        style_layout.addWidget(QLabel("아래 여백"), 2, 2)
        self.margin_spin = QSpinBox(style_box)
        self.margin_spin.setRange(0, 400)
        self.margin_spin.setSingleStep(5)
        self.margin_spin.setValue(70)
        self.margin_spin.setSuffix(" px")
        self.margin_spin.setToolTip("1080p 영상 기준 아래쪽 여백입니다")
        style_layout.addWidget(self.margin_spin, 2, 3)

        style_layout.addWidget(QLabel("한 줄 최대 글자수"), 3, 0)
        self.max_chars_spin = QSpinBox(style_box)
        self.max_chars_spin.setRange(6, 40)
        self.max_chars_spin.setValue(16)
        self.max_chars_spin.setSuffix(" 자")
        self.max_chars_spin.setToolTip("이 글자 수를 넘으면 한 줄 자막을 다음 줄로 나눕니다(넷플릭스 규칙 기본 16자)")
        style_layout.addWidget(self.max_chars_spin, 3, 1)
        self.bold_check = QCheckBox("굵게", style_box)
        self.bold_check.setChecked(True)
        style_layout.addWidget(self.bold_check, 3, 2, 1, 2)
        style_layout.setColumnStretch(1, 1)
        style_layout.setColumnStretch(3, 1)
        layout.addWidget(style_box)
        return page

    def _build_effect_tab(self) -> QWidget:
        page = QWidget()
        layout = QVBoxLayout(page)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(8)

        zoom_box = QGroupBox("🎞 화면 — 부드러운 줌", page)
        zoom_layout = QVBoxLayout(zoom_box)
        self.zoom_check = QCheckBox("장면이 바뀔 때 아주 천천히 부드럽게 확대 (흔들림 없음)", zoom_box)
        zoom_layout.addWidget(self.zoom_check)
        zoom_row = QHBoxLayout()
        zoom_row.addWidget(QLabel("줌 정도", zoom_box))
        self.zoom_slider = QSliderWithRange(1, 8, 3, zoom_box)
        zoom_row.addWidget(self.zoom_slider, 1)
        self.zoom_value_label = QLabel("", zoom_box)
        self.zoom_value_label.setMinimumWidth(44)
        self.zoom_value_label.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        zoom_row.addWidget(self.zoom_value_label)
        zoom_layout.addLayout(zoom_row)
        zoom_note = QLabel(
            "장면(남긴 구간)마다 시작에 100%에서 아주 조금씩 확대됩니다. 과한 흔들림이나 급한 줌 없이 "
            "차분한 방송 느낌만 줍니다. 끄면 원본 화면 그대로입니다.",
            zoom_box,
        )
        zoom_note.setObjectName("mutedLabel")
        zoom_note.setWordWrap(True)
        zoom_layout.addWidget(zoom_note)
        layout.addWidget(zoom_box)

        sfx_box = QGroupBox("🔔 효과음 — 장면 전환 시에만 아주 약하게", page)
        sfx_layout = QVBoxLayout(sfx_box)
        self.sfx_combo = QComboBox(sfx_box)
        self.sfx_combo.addItems(["없음", "장면 전환 시에만 (아주 약하게)"])
        sfx_layout.addWidget(self.sfx_combo)
        vol_row = QHBoxLayout()
        vol_row.addWidget(QLabel("효과음 크기", sfx_box))
        self.sfx_volume_slider = QSliderWithRange(0, 100, 35, sfx_box)
        vol_row.addWidget(self.sfx_volume_slider, 1)
        self.sfx_volume_value_label = QLabel("", sfx_box)
        self.sfx_volume_value_label.setMinimumWidth(44)
        self.sfx_volume_value_label.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        vol_row.addWidget(self.sfx_volume_value_label)
        sfx_layout.addLayout(vol_row)
        sfx_note = QLabel(
            "화면이 바뀌는 컷 지점에만 0.2초짜리 아주 짧고 약한 '톡' 소리를 깔아 줍니다. "
            "말소리를 덮지 않도록 기본은 아주 작게(35%)되어 있습니다.",
            sfx_box,
        )
        sfx_note.setObjectName("mutedLabel")
        sfx_note.setWordWrap(True)
        sfx_layout.addWidget(sfx_note)
        layout.addWidget(sfx_box)

        quality_box = QGroupBox("💾 내보내기 화질", page)
        quality_layout = QVBoxLayout(quality_box)
        self.quality_combo = QComboBox(quality_box)
        self.quality_combo.addItems([
            "높은 화질 (큰 파일 · CRF 18)",
            "보통 화질 (추천 · CRF 20)",
            "용량 작게 (빠른 저장 · CRF 24)",
        ])
        self.quality_combo.setCurrentIndex(1)
        quality_layout.addWidget(self.quality_combo)
        layout.addWidget(quality_box)

        btn_row = QHBoxLayout()
        self.export_tab_btn = QPushButton("🎬 MP4로 저장", page)
        self.export_tab_btn.setObjectName("primaryBtn")
        self.srt_btn = QPushButton("💬 자막 .srt 파일 저장", page)
        btn_row.addWidget(self.export_tab_btn)
        btn_row.addWidget(self.srt_btn)
        btn_row.addStretch(1)
        layout.addLayout(btn_row)
        out_note = QLabel(
            "· MP4: 잘라낸 구간 + 한 줄 자막(구운 자막) + 효과가 적용된 최종 영상입니다.\n"
            "· SRT: 편집된 영상 시간에 맞춘 자막 파일입니다(유튜브 등에 올릴 때 사용).\n"
            "· 프로젝트 저장(.json): 컷·받아쓰기·자막·모양 설정을 그대로 저장해 나중에 이어서 편집합니다.",
            page,
        )
        out_note.setObjectName("mutedLabel")
        out_note.setWordWrap(True)
        layout.addWidget(out_note)
        layout.addStretch(1)

        self.sfx_volume_value_label.setText("35%")
        return page

    # ------------------------------------------------------------------
    # 시그널 연결
    # ------------------------------------------------------------------
    def _connect_signals(self) -> None:
        self.open_btn.clicked.connect(self.open_video_dialog)
        self.load_proj_btn.clicked.connect(self.open_project_dialog)
        self.save_proj_btn.clicked.connect(self.save_project_dialog)
        self.play_btn.clicked.connect(self.play_preview)
        self.export_btn.clicked.connect(self.export_video_dialog)
        self.export_tab_btn.clicked.connect(self.export_video_dialog)
        self.srt_btn.clicked.connect(self.export_srt_dialog)

        self.noise_slider.valueChanged.connect(self._update_silence_labels)
        self.min_silence_slider.valueChanged.connect(self._update_silence_labels)
        self.padding_slider.valueChanged.connect(self._update_silence_labels)
        self.silence_btn.clicked.connect(self.run_silence_analysis)

        self.timeline.seek_requested.connect(self.seek_to)
        self.back1_btn.clicked.connect(lambda: self.seek_to(self.playhead - 1.0))
        self.fwd1_btn.clicked.connect(lambda: self.seek_to(self.playhead + 1.0))
        self.jump_start_btn.clicked.connect(lambda: self.seek_to(0.0))
        self.jump_end_btn.clicked.connect(self._seek_end)

        self.cut_table.toggled_cut.connect(self._on_cut_toggled)
        self.cut_table.seek_to.connect(self.seek_to)
        self.cut_all_btn.clicked.connect(lambda: self._set_all_cuts(True))
        self.cut_none_btn.clicked.connect(lambda: self._set_all_cuts(False))

        self.speech_mode_combo.currentIndexChanged.connect(self._on_speech_mode_changed)
        self.local_engine_combo.currentIndexChanged.connect(self._on_local_engine_changed)
        self.install_btn.clicked.connect(self.install_local_engine)
        self.transcribe_btn.clicked.connect(self.start_transcription)
        self.paste_apply_btn.clicked.connect(self.apply_pasted_script)
        self.groq_show_check.toggled.connect(
            lambda on: self.groq_key_edit.setEchoMode(QLineEdit.Normal if on else QLineEdit.Password)
        )
        self.repeat_btn.clicked.connect(lambda: self.apply_repeated_sentences(auto=False))

        self.make_subs_btn.clicked.connect(lambda: self.make_subtitles(auto=False))
        self.clear_subs_btn.clicked.connect(self.clear_subtitles)
        self.sub_table.edited_text.connect(self._on_sub_text_edited)
        self.sub_table.toggled_line.connect(self._on_sub_toggled)
        for widget in (self.font_combo,):
            widget.currentIndexChanged.connect(self._on_style_changed)
        for widget in (self.size_spin, self.outline_width_spin, self.margin_spin, self.max_chars_spin):
            widget.valueChanged.connect(self._on_style_changed)
        for widget in (self.color_combo, self.outline_color_combo):
            widget.currentIndexChanged.connect(self._on_style_changed)
        self.bold_check.toggled.connect(self._on_style_changed)

        self.zoom_check.toggled.connect(self._update_effect_labels)
        self.zoom_slider.valueChanged.connect(self._update_effect_labels)
        self.sfx_volume_slider.valueChanged.connect(self._update_effect_labels)

        self._on_local_engine_changed()
        self._on_speech_mode_changed(self.speech_mode_combo.currentIndex())

    # ------------------------------------------------------------------
    # 작은 UI 도우미
    # ------------------------------------------------------------------
    def _set_status(self, text: str) -> None:
        self.status_label.setText(text)

    def _set_busy(self, busy: bool, text: str = "") -> None:
        self._busy_flag = bool(busy)
        self.progress_bar.setVisible(bool(busy))
        if busy:
            self.progress_bar.setRange(0, 0)     # 진행률을 모를 때는 지나가는 막대
            if text:
                self._set_status(text)
        self._update_actions()

    def _set_progress(self, pct: int) -> None:
        if not self.progress_bar.isVisible():
            self.progress_bar.setVisible(True)
        if self.progress_bar.maximum() != 100:
            self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(max(0, min(100, int(pct))))

    def _update_silence_labels(self, *_args) -> None:
        self.noise_value_label.setText(f"{self.noise_slider.value()} dB")
        self.min_silence_value_label.setText(f"{self.min_silence_slider.value() / 10.0:.1f}초")
        self.padding_value_label.setText(f"{self.padding_slider.value() / 20.0:.2f}초")

    def _update_effect_labels(self, *_args) -> None:
        self.zoom_value_label.setText(f"{self.zoom_slider.value()}%")
        self.sfx_volume_value_label.setText(f"{self.sfx_volume_slider.value()}%")

    def _on_speech_mode_changed(self, index: int) -> None:
        self.speech_stack.setCurrentIndex(max(0, min(2, int(index))))
        if index == 2:
            self.transcribe_btn.setText("📋 붙여넣은 대본 적용")
        else:
            self.transcribe_btn.setText("🎤 받아쓰기 시작")

    def _on_local_engine_changed(self, *_args) -> None:
        engine = self.current_local_engine()
        spec = LOCAL_ENGINES[engine]
        self.local_model_combo.clear()
        self.local_model_combo.addItems(spec["models"])
        default_model = spec["default_model"]
        if default_model in spec["models"]:
            self.local_model_combo.setCurrentIndex(spec["models"].index(default_model))
        if local_engine_available(engine):
            self.local_status_label.setText(f"✅ {spec['label']} 사용 가능 — 바로 받아쓸 수 있습니다.")
            self.install_btn.setText("⬇ 다시 설치/업데이트")
        else:
            self.local_status_label.setText(
                f"설치 안 됨 · [{spec['pip']}] — [⬇ 로컬 엔진 설치]를 누르면 사용자 폴더에 설치합니다."
            )
            self.install_btn.setText("⬇ 로컬 엔진 설치")

    def _on_style_changed(self, *_args) -> None:
        self._update_canvas_overlay()

    # ------------------------------------------------------------------
    # 설정 읽기
    # ------------------------------------------------------------------
    def noise_db_value(self) -> float:
        return float(self.noise_slider.value())

    def min_silence_value(self) -> float:
        return self.min_silence_slider.value() / 10.0

    def padding_value(self) -> float:
        return self.padding_slider.value() / 20.0

    def current_silence_settings(self) -> SilenceSettings:
        return SilenceSettings(
            noise_db=self.noise_db_value(),
            min_duration=self.min_silence_value(),
            padding=self.padding_value(),
        )

    def current_local_engine(self) -> str:
        return "faster_whisper" if self.local_engine_combo.currentIndex() == 0 else "openai_whisper"

    def current_language(self) -> str:
        return LANGUAGE_CHOICES[max(0, self.language_combo.currentIndex())][1]

    def speech_mode(self) -> str:
        return ["local", "groq", "paste"][max(0, min(2, self.speech_mode_combo.currentIndex()))]

    def current_style(self) -> SubtitleStyle:
        return SubtitleStyle(
            font=FONT_CHOICES[max(0, self.font_combo.currentIndex())][1],
            size=int(self.size_spin.value()),
            color=TEXT_COLORS[max(0, self.color_combo.currentIndex())][1],
            outline_color=OUTLINE_COLORS[max(0, self.outline_color_combo.currentIndex())][1],
            outline_width=float(self.outline_width_spin.value()),
            margin_bottom=int(self.margin_spin.value()),
            bold=self.bold_check.isChecked(),
            max_chars=int(self.max_chars_spin.value()),
        )

    def current_effects(self) -> EffectSettings:
        quality = ["high", "normal", "small"][max(0, min(2, self.quality_combo.currentIndex()))]
        return EffectSettings(
            zoom_enabled=self.zoom_check.isChecked(),
            zoom_percent=float(self.zoom_slider.value()),
            sfx_mode="transition" if self.sfx_combo.currentIndex() == 1 else "none",
            sfx_volume=int(self.sfx_volume_slider.value()),
            quality=quality,
        )

    def _settings_store(self) -> QSettings:
        home = os.environ.get("AI_VIDEO_CUTTER_HOME")
        if home:
            return QSettings(str(Path(home) / "settings.ini"), QSettings.IniFormat)
        return QSettings(APP_ID, APP_ID)

    def _load_saved_groq_key(self) -> None:
        key = ""
        try:
            key = self._settings_store().value("groq_api_key", "", type=str) or ""
        except Exception:
            key = ""
        if not key:
            key = groq_key_from_env()
        if key:
            self.groq_key_edit.setText(key)

    def _remember_groq_key(self, api_key: str) -> None:
        try:
            store = self._settings_store()
            if self.groq_remember_check.isChecked():
                store.setValue("groq_api_key", api_key)
            else:
                store.remove("groq_api_key")
        except Exception:
            pass

    # ------------------------------------------------------------------
    # 영상 불러오기
    # ------------------------------------------------------------------
    def open_video_dialog(self) -> None:
        start_dir = str(Path(self.info.path).parent) if self.info and self.info.path else str(Path.home())
        filters = "동영상 파일 (" + " ".join(f"*{ext}" for ext in sorted(VIDEO_EXTENSIONS)) + ");;모든 파일 (*.*)"
        path, _selected = QFileDialog.getOpenFileName(self, "영상 열기", start_dir, filters)
        if path:
            self.open_video(path)

    def _confirm_replace(self) -> bool:
        if not (self.cuts or self.cues or self.sub_lines):
            return True
        answer = QMessageBox.question(
            self, "새 영상 불러오기",
            "지금 편집 중인 내용(컷·받아쓰기·자막)이 사라집니다.\n계속 불러올까요?",
            QMessageBox.Yes | QMessageBox.No, QMessageBox.No,
        )
        return answer == QMessageBox.Yes

    def open_video(self, path: str) -> bool:
        path = str(path)
        if not Path(path).exists():
            self._set_status(f"파일을 찾을 수 없습니다 — {path}")
            return False
        if not self.ffmpeg:
            QMessageBox.warning(self, "FFmpeg 없음", "FFmpeg를 찾을 수 없어 영상을 열 수 없습니다.")
            return False
        if not self._confirm_replace():
            return False
        try:
            info = probe_video(path, self.ffmpeg)
        except Exception as exc:
            QMessageBox.warning(self, "영상 열기", f"영상을 읽지 못했습니다.\n{exc}")
            return False
        if info.duration <= 0.05:
            QMessageBox.warning(
                self, "영상 열기",
                "영상 길이를 읽지 못했습니다(손상되었거나 지원하지 않는 형식일 수 있습니다).",
            )
            return False
        self.info = info
        self.cuts = []
        self.cues = []
        self.sub_lines = []
        self.waveform = []
        self.playhead = 0.0
        self.project_path = None
        self._refresh_all()
        self.seek_to(0.0, force=True)
        self._set_status(
            f"영상을 불러왔습니다 — {Path(path).name} ({format_duration(info.duration)}). "
            "먼저 [🔍 무음 구간 자동 찾기]를 눌러 보세요."
        )
        return True

    def _update_info(self) -> None:
        if not self.info:
            self.info_label.setText("🎬 영상을 불러와 주세요 — MP4 · MOV · MKV · AVI · WEBM (여기로 끌어다 놓아도 됩니다)")
            self.info_label.setToolTip("")
            return
        info = self.info
        parts = [f"📄 {Path(info.path).name}", f"⏱ {format_duration(info.duration)}"]
        if info.width and info.height:
            parts.append(f"🖥 {info.width}×{info.height}")
        if info.fps:
            fps = info.fps
            parts.append(f"{fps:.0f}fps" if abs(fps - round(fps)) < 0.05 else f"{fps:.2f}fps")
        if info.video_codec:
            parts.append(info.video_codec.upper())
        if info.has_audio:
            channel = {1: "모노", 2: "스테레오", 6: "5.1"}.get(
                info.audio_channels, f"{info.audio_channels}ch" if info.audio_channels else ""
            )
            audio = f"🔊 오디오 {info.audio_codec.upper()}".strip()
            if channel:
                audio += f" · {channel}"
            if info.audio_rate:
                audio += f" · {info.audio_rate}Hz"
            parts.append(audio)
        else:
            parts.append("🔇 오디오 없음")
        if info.size_bytes:
            parts.append(human_size(info.size_bytes))
        self.info_label.setText("   ·   ".join(parts))
        self.info_label.setToolTip(info.path)

    # ------------------------------------------------------------------
    # 타임라인/표 갱신
    # ------------------------------------------------------------------
    def _refresh_all(self) -> None:
        self._update_info()
        self._refresh_timeline()
        self.cut_table.set_cuts(self.cuts)
        self._refresh_sub_tab()
        self._refresh_transcript_view()
        self._update_canvas_overlay()
        self._update_actions()

    def _refresh_timeline(self) -> None:
        duration = self.info.duration if self.info else 0.0
        self.kept = kept_ranges(duration, self.cuts) if duration > 0 else []
        self.timemap = TimeMap(duration, self.kept)
        self.timeline.set_data(duration, self.waveform, self.cuts, self.kept)
        self.timeline.set_playhead(self.playhead)
        self._update_time_label()
        self._update_cut_summary()

    def _update_cut_summary(self) -> None:
        duration = self.info.duration if self.info else 0.0
        if duration <= 0:
            self.cut_summary_label.setText("영상을 불러오면 잘라낼 구간이 여기에 표시됩니다.")
            return
        enabled = [c for c in self.cuts if c.enabled]
        silence_n = sum(1 for c in enabled if c.kind == "silence")
        repeat_n = sum(1 for c in enabled if c.kind == "repeat")
        cut_total = max(0.0, duration - self.timemap.total)
        self.cut_summary_label.setText(
            f"✂ 잘라낼 구간 {len(enabled)}개 (무음 {silence_n} · 반복 {repeat_n}) · "
            f"{cut_total:.1f}초 삭제 → 결과 {format_duration(self.timemap.total)} (원본 {format_duration(duration)})"
        )

    def _refresh_sub_tab(self) -> None:
        self.sub_table.set_lines(self.sub_lines)
        self._refresh_sub_summary()

    def _refresh_sub_summary(self) -> None:
        if self.sub_lines:
            on = sum(1 for line in self.sub_lines if line.enabled)
            self.sub_summary_label.setText(
                f"💬 한 줄 자막 {len(self.sub_lines)}개 (사용 {on}개) · 자막 글자를 두 번 누르면 바로 고칠 수 있습니다"
            )
        else:
            self.sub_summary_label.setText(
                "💬 아직 자막이 없습니다 — [🎤 받아쓰기] 뒤 [✨ 한 줄 자막 자동 만들기]를 누르세요"
            )

    def _refresh_transcript_view(self) -> None:
        if not self.cues:
            self.transcript_view.setPlainText("")
            self.cues_summary_label.setText(
                "아직 받아쓴 문장이 없습니다 — [🎤 받아쓰기 시작]을 누르거나 대본을 붙여넣어 주세요."
            )
            return
        source_label = {
            "local": "로컬 Whisper", "groq": "Groq Whisper",
            "srt": "SRT 붙여넣기", "script": "대본 붙여넣기",
        }.get(self.cues[0].source, "")
        rows = []
        for cue in self.cues:
            mark = " (시간 추정)" if cue.estimated else ""
            rows.append(f"[{format_time(cue.start, 1)} → {format_time(cue.end, 1)}]{mark} {cue.text}")
        self.transcript_view.setPlainText("\n".join(rows))
        self.cues_summary_label.setText(f"🎤 문장 {len(self.cues)}개 · 원문: {source_label}")

    def _update_time_label(self) -> None:
        if not self.info:
            self.time_label.setText("원본 00:00.0  ·  결과 00:00.0")
            return
        out = self.timemap.map_time(self.playhead)
        out_text = format_time(out, 1) if out is not None else "✂ 잘림"
        self.time_label.setText(
            f"▶ 원본 {format_time(self.playhead, 1)}  ·  결과 {out_text}  ·  "
            f"결과 길이 {format_duration(self.timemap.total)} (원본 {format_duration(self.info.duration)})"
        )

    def _update_canvas_overlay(self) -> None:
        cut_here = False
        if self.info and self.timemap.duration > 0:
            cut_here = self.timemap.is_cut(self.playhead)
        self.preview_canvas.set_subtitle_state(
            self._subtitle_at(self.playhead), self.current_style(), cut_here
        )

    def _subtitle_at(self, t: float) -> str:
        for line in self.sub_lines:
            if line.enabled and line.start <= t < line.end:
                return line.text
        return ""

    def _update_actions(self) -> None:
        has_video = self.info is not None
        busy = self._busy_flag
        has_audio = bool(self.info and self.info.has_audio)
        can_render = has_video and not busy and self.timemap.total >= 0.1
        self.open_btn.setEnabled(not busy)
        self.load_proj_btn.setEnabled(not busy)
        self.save_proj_btn.setEnabled((has_video or bool(self.cuts) or bool(self.cues)) and not busy)
        self.silence_btn.setEnabled(has_video and has_audio and not busy)
        if has_video and not has_audio:
            self.silence_btn.setToolTip("이 영상에는 오디오가 없어 무음 구간을 찾을 수 없습니다.")
        else:
            self.silence_btn.setToolTip("FFmpeg로 조용한 곳을 찾아 잘라낼 구간 목록(오른쪽 ✂ 컷 구간 탭)에 넣습니다")
        self.transcribe_btn.setEnabled(has_video and has_audio and not busy)
        self.paste_apply_btn.setEnabled(has_video and not busy)
        self.repeat_btn.setEnabled(bool(self.cues) and not busy)
        self.make_subs_btn.setEnabled(bool(self.cues) and not busy)
        self.clear_subs_btn.setEnabled(bool(self.sub_lines) and not busy)
        self.play_btn.setEnabled(can_render)
        self.export_btn.setEnabled(can_render)
        self.export_tab_btn.setEnabled(can_render)
        self.srt_btn.setEnabled(has_video and bool(self.sub_lines) and not busy)
        self.cut_all_btn.setEnabled(bool(self.cuts) and not busy)
        self.cut_none_btn.setEnabled(bool(self.cuts) and not busy)
        self.install_btn.setEnabled(not busy)

    # ------------------------------------------------------------------
    # 재생 위치 / 프레임 미리보기
    # ------------------------------------------------------------------
    def _seek_end(self) -> None:
        if self.info:
            self.seek_to(max(0.0, self.info.duration - 0.01))

    def seek_to(self, t: float, force: bool = False) -> None:
        if not self.info:
            return
        t = max(0.0, min(self.info.duration, float(t)))
        self.playhead = t
        self.timeline.set_playhead(t)
        self._update_time_label()
        self._update_canvas_overlay()
        self._pending_seek_t = t
        if force:
            self._seek_timer.stop()
            self._fetch_frame_now()
        else:
            self._seek_timer.start()

    def _fetch_frame_now(self) -> None:
        if not self.info or not self.ffmpeg:
            return
        t = self._pending_seek_t
        self._frame_token += 1
        token = self._frame_token
        scale_w = 960 if (self.info.width or 0) > 960 else None
        worker = FrameWorker(self.info.path, self.ffmpeg, t, token, scale_width=scale_w, parent=self)
        worker.done.connect(self._on_frame_ready)
        worker.finished.connect(lambda w=worker: self._cleanup_frame_worker(w))
        self._frame_workers.append(worker)
        self._frame_worker = worker
        worker.start()

    def _cleanup_frame_worker(self, worker: FrameWorker) -> None:
        if worker in self._frame_workers:
            self._frame_workers.remove(worker)
        try:
            worker.deleteLater()
        except Exception:
            pass

    def _on_frame_ready(self, token: int, data: bytes) -> None:
        if token != self._frame_token:
            return
        image = QImage()
        if data and image.loadFromData(data) and not image.isNull():
            self.preview_canvas.set_frame(image)
            self._update_canvas_overlay()

    # ------------------------------------------------------------------
    # 무음 구간 자동 찾기
    # ------------------------------------------------------------------
    def run_silence_analysis(self) -> None:
        if not self.info or self._busy_flag:
            return
        if not self.info.has_audio:
            self._set_status("이 영상에는 오디오가 없어 무음 구간을 찾을 수 없습니다.")
            return
        self._set_busy(True, "🔍 무음 구간을 찾는 중… (영상 길이에 따라 조금 걸립니다)")
        worker = AnalyzeWorker(
            self.info.path, self.ffmpeg, self.noise_db_value(), self.min_silence_value(),
            self.info.duration, want_waveform=not self.waveform, parent=self,
        )
        self._analyze_worker = worker
        worker.done.connect(self._on_analysis_done)
        worker.failed.connect(self._on_analysis_failed)
        worker.start()

    def _on_analysis_done(self, result: dict) -> None:
        self._set_busy(False)
        if not self.info:
            return
        silences = result.get("silences") or []
        wave = result.get("waveform") or []
        if wave:
            self.waveform = wave
        silence_cuts = build_silence_cuts(silences, self.padding_value(), self.info.duration)
        repeat_cuts = [c for c in self.cuts if c.kind == "repeat"]
        self.cuts = sorted(silence_cuts + repeat_cuts, key=lambda c: c.start)
        self._refresh_all()
        if silence_cuts:
            total = sum(c.duration for c in silence_cuts)
            self._set_status(
                f"무음 구간 {len(silence_cuts)}개(약 {total:.1f}초)를 찾아 자동으로 잘라낼 목록에 넣었습니다. "
                "필요 없는 곳은 [✂ 컷 구간] 탭에서 체크를 풀어 주세요."
            )
        else:
            self._set_status(
                "무음 구간을 찾지 못했습니다. '조용한 기준'을 조금 높이거나(예: -30 dB) "
                "'최소 무음 길이'를 줄여 다시 시도해 보세요."
            )

    def _on_analysis_failed(self, message: str) -> None:
        self._set_busy(False)
        self._set_status("무음 구간을 찾지 못했습니다.")
        QMessageBox.warning(self, "무음 구간 찾기", message)

    def _on_cut_toggled(self, cut_id: str, enabled: bool) -> None:
        for cut in self.cuts:
            if cut.id == cut_id:
                cut.enabled = bool(enabled)
                break
        self._refresh_timeline()
        self._update_canvas_overlay()
        self._update_actions()

    def _set_all_cuts(self, enabled: bool) -> None:
        for cut in self.cuts:
            cut.enabled = enabled
        self._refresh_all()
        self._set_status(
            "모든 컷 구간을 자르기로 표시했습니다." if enabled else "모든 컷 구간을 유지로 바꿨습니다."
        )

    # ------------------------------------------------------------------
    # 받아쓰기 / 대본
    # ------------------------------------------------------------------
    def install_local_engine(self) -> None:
        if self._busy_flag:
            return
        engine = self.current_local_engine()
        self._set_busy(True, "⬇ 로컬 Whisper 엔진을 설치하는 중… (인터넷 · 몇 분 걸릴 수 있습니다)")
        worker = InstallWorker(engine, parent=self)
        self._install_worker = worker
        worker.progress.connect(lambda line: self._set_status(f"⬇ 설치 중… {line[-80:]}"))
        worker.done.connect(self._on_install_done)
        worker.failed.connect(self._on_install_failed)
        worker.start()

    def _on_install_done(self, message: str) -> None:
        self._set_busy(False)
        self._on_local_engine_changed()
        self._set_status("✅ " + message)

    def _on_install_failed(self, message: str) -> None:
        self._set_busy(False)
        self._on_local_engine_changed()
        self._set_status("로컬 엔진을 설치하지 못했습니다.")
        QMessageBox.warning(self, "로컬 엔진 설치", message)

    def start_transcription(self) -> None:
        mode = self.speech_mode()
        if mode == "paste":
            self.apply_pasted_script()
            return
        if not self.info or self._busy_flag:
            return
        if not self.info.has_audio:
            self._set_status("이 영상에는 오디오가 없어 받아쓸 수 없습니다.")
            return
        if mode == "local":
            engine = self.current_local_engine()
            model = self.local_model_combo.currentText()
            if not local_engine_available(engine):
                self._set_status("로컬 Whisper가 아직 설치되지 않았습니다 — [⬇ 로컬 엔진 설치]를 누르거나 ② Groq 무료 API를 쓰세요.")
                QMessageBox.information(
                    self, "로컬 엔진 설치 필요",
                    "오프라인 로컬 Whisper를 쓰려면 먼저 [⬇ 로컬 엔진 설치]를 눌러 주세요.\n"
                    "설치 없이 바로 받아쓰려면 받아쓰기 방법을 [② Groq 무료 API]로 바꾸세요.",
                )
                return
            self._set_busy(True, "🎤 로컬 Whisper로 받아쓰는 중…")
            worker = TranscribeWorker(
                self.info.path, self.ffmpeg, mode="local", local_engine=engine,
                model=model, language=self.current_language(),
                duration=self.info.duration, parent=self,
            )
        else:
            api_key = self.groq_key_edit.text().strip() or groq_key_from_env()
            if not api_key:
                self._set_status("Groq API 키를 입력해 주세요 (무료 키: console.groq.com/keys)")
                QMessageBox.information(
                    self, "Groq API 키 필요",
                    "무료 Groq API 키를 입력해 주세요.\n\n"
                    "1) https://console.groq.com/keys 접속 (무료 가입)\n"
                    "2) Create API Key → gsk_ 로 시작하는 키 복사\n"
                    "3) 받아쓰기 방법 ②의 API 키 칸에 붙여넣기\n\n"
                    "무료 티어로도 아주 빠르게 받아쓸 수 있습니다.",
                )
                self.tabs.setCurrentIndex(1)
                self.groq_key_edit.setFocus()
                return
            self._remember_groq_key(api_key)
            model = self.groq_model_combo.currentText() or GROQ_MODELS[0]
            self._set_busy(True, "🎤 Groq Whisper로 받아쓰는 중…")
            worker = TranscribeWorker(
                self.info.path, self.ffmpeg, mode="groq", model=model,
                language=self.current_language(), api_key=api_key,
                duration=self.info.duration, parent=self,
            )
        self._transcribe_worker = worker
        worker.progress.connect(self._on_transcribe_progress)
        worker.done.connect(self._on_transcribe_done)
        worker.failed.connect(self._on_transcribe_failed)
        worker.start()

    def _on_transcribe_progress(self, pct: int, message: str) -> None:
        self._set_progress(pct)
        if message:
            self._set_status(f"🎤 {message}")

    def _on_transcribe_done(self, cues: list[Cue]) -> None:
        self._set_busy(False)
        if not cues:
            self._set_status("받아쓴 문장이 없습니다. 소리가 너무 작거나 말이 없는 영상일 수 있습니다.")
            return
        self.set_cues(cues)
        self._refresh_transcript_view()
        repeat_n = self.apply_repeated_sentences(auto=True)
        if not self.sub_lines:
            self.make_subtitles(auto=True)
        parts = [f"받아쓰기 완료 — 문장 {len(self.cues)}개"]
        if repeat_n:
            parts.append(f"반복 문장 {repeat_n}개 자동 정리 추천")
        if self.sub_lines:
            parts.append(f"한 줄 자막 {len(self.sub_lines)}개 자동 생성")
        self._set_status(" · ".join(parts) + " — [✂ 컷 구간]·[💬 자막] 탭에서 확인하세요.")
        self._update_actions()

    def _on_transcribe_failed(self, message: str) -> None:
        self._set_busy(False)
        self._set_status("받아쓰지 못했습니다.")
        QMessageBox.warning(self, "받아쓰기", message)

    def set_cues(self, cues: list[Cue]) -> None:
        self.cues = sorted(cues, key=lambda c: (c.start, c.end))
        self._refresh_transcript_view()
        self._update_actions()

    def apply_pasted_script(self) -> None:
        if not self.info:
            return
        text = self.paste_edit.toPlainText().strip()
        if not text:
            self._set_status("붙여넣은 대본이 없습니다. 입력 칸에 SRT나 대본을 붙여넣어 주세요.")
            return
        if "-->" in text or "→" in text:
            cues = parse_srt(text)
            if not cues:
                self._set_status("SRT 형식을 읽지 못했습니다. '00:00:01,000 --> 00:00:03,000' 형식인지 확인해 주세요.")
                return
            message = f"SRT 자막 {len(cues)}개를 불러왔습니다"
        else:
            silence_cuts = [c for c in self.cuts if c.kind == "silence" and c.enabled]
            speech = kept_ranges(self.info.duration, silence_cuts) if silence_cuts else None
            cues = script_to_cues(text, self.info.duration, speech_ranges=speech)
            if not cues:
                self._set_status("대본에서 문장을 찾지 못했습니다.")
                return
            message = f"대본 {len(cues)}문장을 영상 길이에 맞춰 배치했습니다(시간은 추정)"
        self.set_cues(cues)
        repeat_n = self.apply_repeated_sentences(auto=True)
        if not self.sub_lines:
            self.make_subtitles(auto=True)
        extra = []
        if repeat_n:
            extra.append(f"반복 문장 {repeat_n}개 정리 추천")
        if self.sub_lines:
            extra.append(f"한 줄 자막 {len(self.sub_lines)}개 생성")
        self._set_status(message + (" · " + " · ".join(extra) if extra else "") + " — [✂ 컷 구간]·[💬 자막] 탭에서 확인하세요.")

    def apply_repeated_sentences(self, auto: bool = False) -> int:
        """받아쓴 문장에서 반복 문장을 찾아 앞부분 삭제 추천 컷을 만든다."""
        if not self.cues:
            if not auto:
                self._set_status("먼저 받아쓰기하거나 대본을 붙여넣어 주세요.")
            return 0
        threshold = self.repeat_threshold_spin.value() / 100.0
        hits = find_repeated_cues(self.cues, threshold=threshold)
        repeat_cuts = build_repeat_cuts(self.cues, hits)
        self.cuts = sorted(
            [c for c in self.cuts if c.kind != "repeat"] + repeat_cuts, key=lambda c: c.start
        )
        self._refresh_all()
        if not auto:
            if repeat_cuts:
                total = sum(c.duration for c in repeat_cuts)
                self._set_status(
                    f"반복 문장 {len(repeat_cuts)}개(약 {total:.1f}초)를 앞부분 삭제 추천으로 넣었습니다 — "
                    "[✂ 컷 구간] 탭에서 확인·조정하세요."
                )
            else:
                self._set_status("반복된 문장을 찾지 못했습니다. 유사도를 낮춰 다시 시도해 볼 수 있습니다.")
        return len(repeat_cuts)

    # ------------------------------------------------------------------
    # 자막
    # ------------------------------------------------------------------
    def make_subtitles(self, auto: bool = False) -> int:
        if not self.cues:
            if not auto:
                self._set_status("먼저 받아쓰기하거나 대본을 붙여넣어 주세요.")
            return 0
        max_chars = int(self.max_chars_spin.value())
        had_lines = bool(self.sub_lines)
        self.sub_lines = split_netflix(self.cues, max_chars=max_chars)
        self._refresh_sub_tab()
        self._update_canvas_overlay()
        self._update_actions()
        if not auto:
            extra = " (고친 글자는 새로 만들어집니다)" if had_lines else ""
            self._set_status(
                f"한 줄 자막 {len(self.sub_lines)}개를 만들었습니다 (한 줄 최대 {max_chars}자){extra} — "
                "[💬 자막] 탭에서 오타·고유명사를 고쳐 보세요."
            )
        return len(self.sub_lines)

    def clear_subtitles(self) -> None:
        self.sub_lines = []
        self._refresh_sub_tab()
        self._update_canvas_overlay()
        self._update_actions()
        self._set_status("자막을 모두 지웠습니다.")

    def _on_sub_text_edited(self, line_id: str, text: str) -> None:
        for line in self.sub_lines:
            if line.id == line_id:
                line.text = text
                break
        self._update_canvas_overlay()

    def _on_sub_toggled(self, line_id: str, enabled: bool) -> None:
        for line in self.sub_lines:
            if line.id == line_id:
                line.enabled = bool(enabled)
                break
        self._refresh_sub_summary()
        self._update_canvas_overlay()
        self._update_actions()

    # ------------------------------------------------------------------
    # 미리보기 · 내보내기
    # ------------------------------------------------------------------
    def _can_render(self, quiet: bool = False) -> bool:
        if not self.info:
            if not quiet:
                self._set_status("먼저 영상을 불러와 주세요.")
            return False
        if not self.ffmpeg:
            if not quiet:
                QMessageBox.warning(self, "FFmpeg 없음", "FFmpeg를 찾을 수 없어 내보낼 수 없습니다.")
            return False
        if self.timemap.total < 0.1:
            if not quiet:
                self._set_status("남길 구간이 없습니다. [✂ 컷 구간]에서 컷을 모두 유지로 바꿔 주세요.")
            return False
        return True

    def build_render_args(self, out_path: str, *, preview: bool, out_range: tuple[float, float] | None = None) -> dict:
        """RenderWorker 에 넘길 인자 묶음(자막 ASS·효과 포함)."""
        if not self.info:
            raise RuntimeError("영상이 없습니다.")
        style = self.current_style()
        effects = self.current_effects()
        events = map_lines_to_output(self.sub_lines, self.timemap)
        if out_range is not None:
            events = shift_events(events, out_range[0], out_range[1])
        ass_text = to_ass(events, style, self.info.width, self.info.height) if events else None
        sfx_joins = None
        if effects.sfx_mode == "transition" and len(self.kept) > 1 and self.info.has_audio:
            sfx_joins = self.timemap.join_times()
        zoom = effects.zoom_percent if effects.zoom_enabled else 0.0
        crf, preset, audio_bitrate = QUALITY_PRESETS.get(effects.quality, QUALITY_PRESETS["normal"])
        if preview:
            crf, preset, audio_bitrate = 30, "veryfast", "96k"
        return dict(
            source_path=self.info.path, info=self.info, kept=list(self.kept), out_path=out_path,
            ffmpeg=self.ffmpeg, subtitles_ass=ass_text, zoom_percent=zoom,
            sfx_joins=sfx_joins, sfx_volume=effects.sfx_volume, preview=preview,
            crf=crf, preset=preset, audio_bitrate=audio_bitrate, out_range=out_range,
        )

    def preview_range(self) -> tuple[float, float]:
        total = self.timemap.total
        out_t = self.timemap.map_time(self.playhead)
        if out_t is None:
            out_t = 0.0
        if total <= 30.0:
            return (0.0, round(total, 3))
        start = max(0.0, min(out_t - 0.5, total - 5.0))
        length = min(30.0, total - start)
        return (round(start, 3), round(start + length, 3))

    def play_preview(self, open_player: bool = True) -> bool:
        if self._busy_flag or not self._can_render():
            return False
        out_dir = app_data_dir() / "previews"
        try:
            out_dir.mkdir(parents=True, exist_ok=True)
        except OSError:
            out_dir = Path(os.environ.get("TEMP", ".")) / "AIVideoCutter_previews"
            out_dir.mkdir(parents=True, exist_ok=True)
        stem = Path(self.info.path).stem if self.info else "preview"
        out_path = str(out_dir / f"{stem}_미리보기.mp4")
        rng = self.preview_range()
        try:
            args = self.build_render_args(out_path, preview=True, out_range=rng)
        except Exception as exc:
            self._set_status(f"미리보기를 만들지 못했습니다: {exc}")
            return False
        self._open_player_after_preview = bool(open_player)
        self._last_preview_len = rng[1] - rng[0]
        self._start_render(args, kind="preview")
        return True

    def export_video_dialog(self) -> None:
        if self._busy_flag or not self._can_render():
            return
        default_dir = str(Path(self.info.path).parent) if self.info else str(Path.home())
        default_name = f"{Path(self.info.path).stem}_편집.mp4" if self.info else "편집.mp4"
        path, _selected = QFileDialog.getSaveFileName(
            self, "MP4로 저장", str(Path(default_dir) / default_name), "MP4 동영상 (*.mp4)"
        )
        if not path:
            return
        if not path.lower().endswith(".mp4"):
            path += ".mp4"
        self.start_export(path)

    def start_export(self, out_path: str, notify: bool = True) -> bool:
        if self._busy_flag or not self._can_render():
            return False
        try:
            args = self.build_render_args(out_path, preview=False)
        except Exception as exc:
            self._set_status(f"내보낼 수 없습니다: {exc}")
            return False
        self._notify_after_render = bool(notify)
        self._start_render(args, kind="export")
        return True

    def _start_render(self, args: dict, kind: str) -> None:
        self._render_kind = kind
        self._render_status_prefix = "▶ 미리보기 영상을 만드는 중…" if kind == "preview" else "🎬 영상으로 내보내는 중…"
        self._set_busy(True, self._render_status_prefix)
        worker = RenderWorker(parent=self, **args)
        self._render_worker = worker
        worker.progress.connect(self._on_render_progress)
        worker.done.connect(self._on_render_done)
        worker.failed.connect(self._on_render_failed)
        worker.start()

    def _on_render_progress(self, pct: int) -> None:
        self._set_progress(pct)
        self._set_status(f"{self._render_status_prefix} {pct}%")

    def _on_render_done(self, path: str) -> None:
        self._set_busy(False)
        if self._render_kind == "preview":
            self.last_preview_path = path
            self._set_status(
                f"미리보기가 준비됐습니다 — {format_duration(self._last_preview_len or 0)} 재생합니다."
            )
            if self._open_player_after_preview:
                self._open_preview_player(path)
        else:
            self.last_export_path = path
            size = Path(path).stat().st_size if Path(path).exists() else 0
            self._set_status(
                f"✅ 영상을 저장했습니다 — {path} ({human_size(size)} · 결과 길이 {format_duration(self.timemap.total)})"
            )
            if self._notify_after_render:
                QMessageBox.information(
                    self, "MP4 저장 완료",
                    f"영상을 저장했습니다.\n\n{path}\n\n"
                    f"결과 길이: {format_duration(self.timemap.total)} · 파일 크기: {human_size(size)}",
                )

    def _on_render_failed(self, message: str) -> None:
        self._set_busy(False)
        self._set_status(message or "내보내지 못했습니다.")
        if self._notify_after_render or self._render_kind == "preview":
            if "취소" in (message or ""):
                return
            QMessageBox.warning(self, "미리보기/내보내기", message)

    def _open_preview_player(self, path: str) -> None:
        if multimedia_available():
            try:
                dialog = PreviewPlayerDialog(path, "미리보기 재생 — 잘라낸 구간·자막 적용", self)
                dialog.exec()
                return
            except Exception:
                pass
        QDesktopServices.openUrl(QUrl.fromLocalFile(path))
        self._set_status(f"기본 동영상 플레이어로 미리보기를 열었습니다 — {path}")

    def export_srt_dialog(self) -> None:
        if not self.info or self._busy_flag:
            return
        default_dir = str(Path(self.info.path).parent) if self.info else str(Path.home())
        stem = Path(self.info.path).stem if self.info else "자막"
        path, _selected = QFileDialog.getSaveFileName(
            self, "자막(.srt) 저장", str(Path(default_dir) / f"{stem}.srt"), "SRT 자막 (*.srt)"
        )
        if path:
            if not path.lower().endswith(".srt"):
                path += ".srt"
            self.save_srt(path)

    def save_srt(self, path: str) -> int:
        events = map_lines_to_output(self.sub_lines, self.timemap)
        text = format_srt(events)
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_text(text, encoding="utf-8-sig")
        self._set_status(
            f"💬 자막 파일을 저장했습니다 — {path} ({len(events)}줄 · 편집된 영상 시간 기준)"
        )
        return len(events)

    # ------------------------------------------------------------------
    # 프로젝트 저장 / 불러오기
    # ------------------------------------------------------------------
    def project_data(self) -> ProjectData:
        return ProjectData(
            video_path=self.info.path if self.info else "",
            info=self.info,
            cuts=list(self.cuts),
            cues=list(self.cues),
            sub_lines=list(self.sub_lines),
            style=self.current_style(),
            effects=self.current_effects(),
            silence=self.current_silence_settings(),
            playhead=self.playhead,
        )

    def save_project_dialog(self) -> None:
        self.save_project(None)

    def save_project(self, path: str | None = None) -> str | None:
        if not self.info and not (self.cuts or self.cues):
            self._set_status("저장할 편집 내용이 없습니다. 먼저 영상을 불러와 주세요.")
            return None
        if path is None:
            base_dir = str(Path(self.info.path).parent) if self.info and self.info.path else str(Path.home())
            stem = Path(self.info.path).stem if self.info else "프로젝트"
            default = str(Path(base_dir) / f"{stem}{PROJECT_SUFFIX}")
            path, _selected = QFileDialog.getSaveFileName(
                self, "프로젝트 저장", default, "프로젝트 파일 (*.json)"
            )
            if not path:
                return None
        try:
            saved = save_project(path, self.project_data())
        except Exception as exc:
            QMessageBox.warning(self, "프로젝트 저장", f"프로젝트를 저장하지 못했습니다.\n{exc}")
            return None
        self.project_path = saved
        self._set_status(f"💾 프로젝트를 저장했습니다 — {saved}")
        return saved

    def open_project_dialog(self) -> None:
        start_dir = str(Path(self.project_path).parent) if self.project_path else (
            str(Path(self.info.path).parent) if self.info else str(Path.home())
        )
        path, _selected = QFileDialog.getOpenFileName(
            self, "프로젝트 열기", start_dir, "프로젝트 파일 (*.json)"
        )
        if path:
            self.load_project(path)

    def load_project(self, path: str) -> bool:
        try:
            data = load_project(path)
        except Exception as exc:
            QMessageBox.warning(self, "프로젝트 열기", f"프로젝트를 불러오지 못했습니다.\n{exc}")
            return False
        self.project_path = str(path)
        self.cues = sorted(data.cues, key=lambda c: (c.start, c.end))
        self.sub_lines = list(data.sub_lines)
        self.cuts = sorted(data.cuts, key=lambda c: c.start)
        self.waveform = []
        video_path = data.video_path or (data.info.path if data.info else "")
        info: VideoInfo | None = None
        video_exists = bool(video_path and Path(video_path).exists())
        if video_exists and self.ffmpeg:
            try:
                info = probe_video(video_path, self.ffmpeg)
            except Exception:
                info = data.info
        elif data.info:
            info = data.info
            if video_path:
                info.path = video_path
        self.info = info
        duration = info.duration if info else 0.0
        self.playhead = max(0.0, min(duration, float(data.playhead or 0.0)))
        self._apply_settings_to_widgets(data.silence, data.style, data.effects)
        self._refresh_all()
        if video_exists:
            self.seek_to(self.playhead, force=True)
        else:
            self.preview_canvas.clear_frame()
        suffix = "" if video_exists else " (영상 파일을 찾을 수 없습니다 — [📂 영상 열기]로 같은 영상을 골라 주세요)"
        self._set_status(f"📁 프로젝트를 불러왔습니다 — {Path(path).name}{suffix}")
        return True

    def _apply_settings_to_widgets(
        self, silence: SilenceSettings, style: SubtitleStyle, effects: EffectSettings
    ) -> None:
        self.noise_slider.setValue(int(round(silence.noise_db)))
        self.min_silence_slider.setValue(int(round(silence.min_duration * 10)))
        self.padding_slider.setValue(int(round(silence.padding * 20)))
        self._update_silence_labels()

        font_values = [value for _label, value in FONT_CHOICES]
        self.font_combo.setCurrentIndex(font_values.index(style.font) if style.font in font_values else 0)
        self.size_spin.setValue(int(style.size))
        text_values = [value for _label, value in TEXT_COLORS]
        self.color_combo.setCurrentIndex(text_values.index(style.color) if style.color in text_values else 0)
        outline_values = [value for _label, value in OUTLINE_COLORS]
        self.outline_color_combo.setCurrentIndex(
            outline_values.index(style.outline_color) if style.outline_color in outline_values else 0
        )
        self.outline_width_spin.setValue(float(style.outline_width))
        self.margin_spin.setValue(int(style.margin_bottom))
        self.bold_check.setChecked(bool(style.bold))
        self.max_chars_spin.setValue(int(style.max_chars))

        self.zoom_check.setChecked(bool(effects.zoom_enabled))
        self.zoom_slider.setValue(int(round(effects.zoom_percent)))
        self.sfx_combo.setCurrentIndex(1 if effects.sfx_mode == "transition" else 0)
        self.sfx_volume_slider.setValue(int(effects.sfx_volume))
        self.quality_combo.setCurrentIndex(["high", "normal", "small"].index(effects.quality)
                                           if effects.quality in ("high", "normal", "small") else 1)
        self._update_effect_labels()
        self._update_canvas_overlay()

    # ------------------------------------------------------------------
    # 끌어다 놓기 / 단축키
    # ------------------------------------------------------------------
    def dragEnterEvent(self, event) -> None:  # noqa: N802
        mime = event.mimeData()
        if mime is not None and mime.hasUrls():
            for url in mime.urls():
                local = url.toLocalFile()
                if not local:
                    continue
                if local.lower().endswith(".json") or Path(local).suffix.lower() in VIDEO_EXTENSIONS:
                    event.acceptProposedAction()
                    return
        super().dragEnterEvent(event)

    def dropEvent(self, event) -> None:  # noqa: N802
        mime = event.mimeData()
        if mime is not None and mime.hasUrls():
            for url in mime.urls():
                local = url.toLocalFile()
                if not local:
                    continue
                if local.lower().endswith(".json"):
                    self.load_project(local)
                    event.acceptProposedAction()
                    return
                if Path(local).suffix.lower() in VIDEO_EXTENSIONS:
                    self.open_video(local)
                    event.acceptProposedAction()
                    return
        super().dropEvent(event)

    def closeEvent(self, event) -> None:  # noqa: N802
        for worker in (self._analyze_worker, self._transcribe_worker, self._install_worker, self._render_worker):
            if worker is not None and worker.isRunning():
                try:
                    if hasattr(worker, "cancel"):
                        worker.cancel()
                    worker.wait(1500)
                except Exception:
                    pass
        for worker in list(self._frame_workers):
            try:
                worker.wait(300)
            except Exception:
                pass
        super().closeEvent(event)
