"""화면 조각들 — 미리보기 캔버스, 파형 타임라인, 컷 목록 표, 자막 표, 미리보기 재생 창."""
from __future__ import annotations

from PySide6.QtCore import QPointF, QRect, QRectF, QSize, Qt, QUrl, Signal
from PySide6.QtGui import (
    QBrush, QColor, QFont, QFontMetrics, QImage, QPainter, QPainterPath, QPen,
)
from PySide6.QtWidgets import (
    QAbstractItemView, QDialog, QHBoxLayout, QHeaderView, QLabel, QPushButton,
    QSizePolicy, QSlider, QTableWidget, QTableWidgetItem, QVBoxLayout, QWidget,
)

from .model import CutItem, SubtitleLine, SubtitleStyle
from .util import format_time

WAVEFORM_BUCKETS_PER_SECOND = 50.0


class QSliderWithRange(QSlider):
    """최소·최대·기본값을 한 번에 주는 가로 슬라이더."""

    def __init__(self, minimum: int, maximum: int, value: int, parent=None):
        super().__init__(Qt.Horizontal, parent)
        self.setRange(int(minimum), int(maximum))
        self.setValue(int(value))
        self.setMinimumWidth(120)


# ----------------------------------------------------------------------------
# 미리보기 캔버스 (프레임 + 자막 스타일 미리보기)
# ----------------------------------------------------------------------------

class PreviewCanvas(QWidget):
    """현재 위치의 영상 프레임 위에 자막을 실제 스타일대로 그려 보여 준다."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setMinimumSize(420, 236)
        self.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Expanding)
        self._image: QImage | None = None
        self._subtitle: str = ""
        self._style: SubtitleStyle = SubtitleStyle()
        self._cut_here: bool = False
        self._placeholder_title = "🎬  영상을 여기에 끌어다 놓으세요"
        self._placeholder_body = (
            "또는 위의 [📂 영상 열기] 버튼을 누르세요\n"
            "MP4 · MOV · MKV · AVI · WEBM 파일을 지원합니다"
        )

    # --- 상태 ---
    def set_frame(self, image: QImage | None) -> None:
        self._image = image
        self.update()

    def clear_frame(self) -> None:
        self._image = None
        self._subtitle = ""
        self._cut_here = False
        self.update()

    def set_subtitle_state(self, subtitle: str, style: SubtitleStyle, cut_here: bool = False) -> None:
        self._subtitle = subtitle or ""
        self._style = style
        self._cut_here = bool(cut_here)
        self.update()

    def has_frame(self) -> bool:
        return self._image is not None and not self._image.isNull()

    def subtitle_text(self) -> str:
        return self._subtitle

    def is_cut_here(self) -> bool:
        return self._cut_here

    # --- 그리기 ---
    def paintEvent(self, event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing, True)
        painter.setRenderHint(QPainter.TextAntialiasing, True)
        rect = self.rect()
        clip = QPainterPath()
        clip.addRoundedRect(QRectF(rect), 10, 10)
        painter.setClipPath(clip)
        painter.fillRect(rect, QColor("#0E1318"))

        if not self.has_frame():
            self._paint_placeholder(painter, rect)
            painter.end()
            return

        assert self._image is not None
        img_size = self._image.size()
        img_size.scale(rect.size(), Qt.KeepAspectRatio)
        target = QRect(
            rect.x() + (rect.width() - img_size.width()) // 2,
            rect.y() + (rect.height() - img_size.height()) // 2,
            img_size.width(), img_size.height(),
        )
        painter.drawImage(target, self._image)

        if self._cut_here:
            painter.fillRect(target, QColor(20, 10, 10, 150))
            font = QFont(self.font())
            font.setPixelSize(max(13, target.height() // 26))
            font.setBold(True)
            painter.setFont(font)
            painter.setPen(QColor("#FFB4B4"))
            painter.drawText(target, Qt.AlignCenter, "✂  여기는 잘라낼 구간 — 결과 영상에서 빠집니다")

        if self._subtitle:
            self._paint_subtitle(painter, target, self._subtitle, self._style)
        painter.end()

    def _paint_placeholder(self, painter: QPainter, rect: QRect) -> None:
        pen = QPen(QColor("#2C3B4A"))
        pen.setWidth(2)
        pen.setStyle(Qt.DashLine)
        painter.setPen(pen)
        painter.setBrush(Qt.NoBrush)
        painter.drawRoundedRect(rect.adjusted(10, 10, -10, -10), 10, 10)

        title_font = QFont(self.font())
        title_font.setPixelSize(19)
        title_font.setBold(True)
        painter.setFont(title_font)
        painter.setPen(QColor("#D7E4F2"))
        title_rect = QRect(rect.x(), rect.y(), rect.width(), rect.height() // 2 - 4)
        painter.drawText(title_rect, Qt.AlignHCenter | Qt.AlignBottom, self._placeholder_title)

        body_font = QFont(self.font())
        body_font.setPixelSize(13)
        painter.setFont(body_font)
        painter.setPen(QColor("#8FA3B8"))
        body_rect = QRect(rect.x(), rect.y() + rect.height() // 2 + 2, rect.width(), rect.height() // 2)
        painter.drawText(body_rect, Qt.AlignHCenter | Qt.AlignTop, self._placeholder_body)

    def _paint_subtitle(self, painter: QPainter, target: QRect, text: str, style: SubtitleStyle) -> None:
        short_side = max(1, min(target.width(), target.height()))
        px = max(10, int(round(style.size * short_side / 1080.0)))
        font = QFont(style.font or self.font().family())
        font.setPixelSize(px)
        font.setBold(bool(style.bold))
        metrics = QFontMetrics(font)
        text_w = metrics.horizontalAdvance(text)
        max_w = target.width() * 0.94
        if text_w > max_w and text_w > 0:
            px = max(8, int(px * max_w / text_w))
            font.setPixelSize(px)
            metrics = QFontMetrics(font)
            text_w = metrics.horizontalAdvance(text)
        outline_w = float(style.outline_width) * short_side / 1080.0
        margin = max(4, int(round(style.margin_bottom * target.height() / 1080.0)))
        baseline_y = target.bottom() - margin - metrics.descent()
        x = target.x() + (target.width() - text_w) / 2.0
        path = QPainterPath()
        path.addText(QPointF(x, baseline_y), font, text)
        outline_pen = QPen(QColor(style.outline_color or "#000000"))
        outline_pen.setWidthF(max(1.0, outline_w * 2.0))
        outline_pen.setJoinStyle(Qt.RoundJoin)
        outline_pen.setCapStyle(Qt.RoundCap)
        # ASS 자막처럼 ‘바깥쪽 외곽선’만 보이게: 외곽선을 먼저 긋고 그 위에 글자색을 채운다
        if outline_w > 0.05:
            painter.strokePath(path, outline_pen)
        painter.fillPath(path, QColor(style.color or "#FFFFFF"))


# ----------------------------------------------------------------------------
# 타임라인 (파형 + 컷 구간 + 재생 위치)
# ----------------------------------------------------------------------------

class TimelineWidget(QWidget):
    seek_requested = Signal(float)     # 원본 영상 시간(초)

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setMinimumHeight(122)
        self.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Fixed)
        self.setCursor(Qt.PointingHandCursor)
        self.setToolTip("클릭하거나 끌어서 영상 위치를 옮길 수 있습니다. 빨간 영역 = 잘라낼 무음, 보라 영역 = 잘라낼 반복 문장")
        self.duration: float = 0.0
        self.waveform: list[float] = []
        self.cuts: list[CutItem] = []
        self.kept: list[tuple[float, float]] = []
        self.playhead: float = 0.0
        self._dragging = False
        self._margin = 10

    # --- 상태 ---
    def set_data(self, duration: float, waveform: list[float], cuts: list[CutItem],
                 kept: list[tuple[float, float]]) -> None:
        self.duration = max(0.0, float(duration or 0.0))
        self.waveform = list(waveform or [])
        self.cuts = list(cuts or [])
        self.kept = list(kept or [])
        self.update()

    def set_playhead(self, t: float) -> None:
        self.playhead = max(0.0, min(self.duration if self.duration > 0 else 0.0, float(t)))
        self.update()

    # --- 좌표 ---
    def _inner_width(self) -> int:
        return max(1, self.width() - 2 * self._margin)

    def time_to_x(self, t: float) -> float:
        if self.duration <= 0:
            return float(self._margin)
        return self._margin + self._inner_width() * max(0.0, min(1.0, t / self.duration))

    def x_to_time(self, x: float) -> float:
        if self.duration <= 0:
            return 0.0
        ratio = (x - self._margin) / self._inner_width()
        return max(0.0, min(1.0, ratio)) * self.duration

    def _cut_at(self, t: float) -> CutItem | None:
        for cut in self.cuts:
            if cut.enabled and cut.start <= t < cut.end:
                return cut
        return None

    # --- 그리기 ---
    def paintEvent(self, event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing, True)
        rect = self.rect()
        painter.setPen(QPen(QColor("#E1E6EC"), 1))
        painter.setBrush(QColor("#F7F9FB"))
        painter.drawRoundedRect(rect.adjusted(0, 0, -1, -1), 10, 10)
        if self.duration <= 0:
            painter.setPen(QColor("#8A98A8"))
            f = QFont(self.font())
            f.setPixelSize(13)
            painter.setFont(f)
            painter.drawText(rect, Qt.AlignCenter, "영상을 불러오면 오디오 파형과 잘라낼 구간이 여기에 표시됩니다")
            painter.end()
            return

        top = 24
        bottom = rect.height() - 10
        wave_h = max(10, bottom - top)

        # 시간 눈금
        ruler_font = QFont(self.font())
        ruler_font.setPixelSize(10)
        painter.setFont(ruler_font)
        painter.setPen(QColor("#6B7A8A"))
        for i in range(5):
            ratio = i / 4.0
            t = self.duration * ratio
            x = self.time_to_x(t)
            text = format_time(t, 0) if i < 4 else format_time(t, 1)
            if i == 0:
                painter.drawText(QPointF(x, 14), text)
            elif i == 4:
                fm = QFontMetrics(ruler_font)
                painter.drawText(QPointF(x - fm.horizontalAdvance(text), 14), text)
            else:
                fm = QFontMetrics(ruler_font)
                painter.drawText(QPointF(x - fm.horizontalAdvance(text) / 2, 14), text)
            pen = QPen(QColor("#E6EBF1"))
            pen.setWidth(1)
            painter.setPen(pen)
            painter.drawLine(QPointF(x, top - 4), QPointF(x, bottom))

        # 잘라낼 구간 배경
        for cut in self.cuts:
            if not cut.enabled:
                continue
            x0 = self.time_to_x(cut.start)
            x1 = self.time_to_x(cut.end)
            color = QColor(232, 111, 111, 46) if cut.kind == "silence" else QColor(139, 104, 255, 46)
            painter.fillRect(QRectF(x0, top - 4, max(1.0, x1 - x0), wave_h + 4), color)
            bar_color = QColor("#D66A6A") if cut.kind == "silence" else QColor("#7E5CE6")
            painter.fillRect(QRectF(x0, top - 4, max(1.0, x1 - x0), 3), bar_color)

        # 파형 (화면 픽셀마다 최대값)
        if self.waveform:
            bps = len(self.waveform) / self.duration if self.duration > 0 else WAVEFORM_BUCKETS_PER_SECOND
            inner_w = self._inner_width()
            mid_y = top + wave_h / 2.0
            half = wave_h / 2.0 - 1
            bucket_count = len(self.waveform)
            painter.setPen(Qt.NoPen)
            for px in range(int(inner_w)):
                t0 = (px / inner_w) * self.duration
                t1 = ((px + 1) / inner_w) * self.duration
                b0 = int(t0 * bps)
                b1 = max(b0 + 1, int(t1 * bps + 0.999))
                if b0 >= bucket_count:
                    break
                peak = max(self.waveform[b0:min(b1, bucket_count)] or [0.0])
                if peak <= 0.005:
                    continue
                t_mid = (t0 + t1) / 2.0
                cut = self._cut_at(t_mid)
                if cut is None:
                    color = QColor("#4B8FD9")
                elif cut.kind == "repeat":
                    color = QColor("#7E5CE6")
                else:
                    color = QColor("#D66A6A")
                h = max(1.0, peak * half)
                x = self._margin + px
                painter.fillRect(QRectF(x, mid_y - h, 1.0, h * 2), color)

        # 남는 구간 아래쪽 초록 선
        pen = QPen(QColor("#39A86B"))
        pen.setWidth(2)
        painter.setPen(pen)
        for s, e in self.kept:
            x0 = self.time_to_x(s)
            x1 = self.time_to_x(e)
            painter.drawLine(QPointF(x0 + 1, bottom + 3), QPointF(max(x0 + 1, x1 - 1), bottom + 3))

        # 재생 위치 선
        if 0 <= self.playhead <= self.duration:
            x = self.time_to_x(self.playhead)
            pen = QPen(QColor("#FF8A00"))
            pen.setWidth(2)
            painter.setPen(pen)
            painter.drawLine(QPointF(x, top - 6), QPointF(x, bottom + 4))
            painter.setPen(Qt.NoPen)
            painter.setBrush(QColor("#FF8A00"))
            handle = QPainterPath()
            handle.moveTo(x - 5, top - 8)
            handle.lineTo(x + 5, top - 8)
            handle.lineTo(x, top - 1)
            handle.closeSubpath()
            painter.drawPath(handle)
        painter.end()

    # --- 마우스 ---
    def mousePressEvent(self, event) -> None:  # noqa: N802
        if event.button() == Qt.LeftButton and self.duration > 0:
            self._dragging = True
            self.seek_requested.emit(self.x_to_time(event.position().x()))
        super().mousePressEvent(event)

    def mouseMoveEvent(self, event) -> None:  # noqa: N802
        if self._dragging and self.duration > 0:
            self.seek_requested.emit(self.x_to_time(event.position().x()))
        super().mouseMoveEvent(event)

    def mouseReleaseEvent(self, event) -> None:  # noqa: N802
        self._dragging = False
        super().mouseReleaseEvent(event)


# ----------------------------------------------------------------------------
# 컷 구간 표
# ----------------------------------------------------------------------------

class CutTable(QTableWidget):
    toggled_cut = Signal(str, bool)   # cut_id, enabled(잘라내기)
    seek_to = Signal(float)

    def __init__(self, parent=None):
        super().__init__(0, 6, parent)
        self.setHorizontalHeaderLabels(["컷", "유형", "시작", "끝", "길이", "내용"])
        self.verticalHeader().setVisible(False)
        self.verticalHeader().setDefaultSectionSize(28)
        self.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.setSelectionMode(QAbstractItemView.SingleSelection)
        self.setEditTriggers(QAbstractItemView.NoEditTriggers)
        self.setAlternatingRowColors(True)
        header = self.horizontalHeader()
        header.setSectionResizeMode(0, QHeaderView.Fixed)
        header.setSectionResizeMode(1, QHeaderView.Fixed)
        header.setSectionResizeMode(2, QHeaderView.Fixed)
        header.setSectionResizeMode(3, QHeaderView.Fixed)
        header.setSectionResizeMode(4, QHeaderView.Fixed)
        header.setSectionResizeMode(5, QHeaderView.Stretch)
        self.setColumnWidth(0, 40)
        self.setColumnWidth(1, 46)
        self.setColumnWidth(2, 66)
        self.setColumnWidth(3, 66)
        self.setColumnWidth(4, 54)
        self.setToolTip("체크 = 자르기(결과에서 삭제) · 체크 해제 = 유지 · 행을 두 번 누르면 그 위치로 이동")
        self._cuts: list[CutItem] = []
        self._loading = False
        self.itemChanged.connect(self._on_item_changed)
        self.cellDoubleClicked.connect(self._on_double_clicked)

    def set_cuts(self, cuts: list[CutItem]) -> None:
        self._loading = True
        self._cuts = list(cuts)
        self.clearContents()
        self.setRowCount(len(self._cuts))
        for row, cut in enumerate(self._cuts):
            check = QTableWidgetItem()
            check.setFlags(Qt.ItemIsUserCheckable | Qt.ItemIsEnabled | Qt.ItemIsSelectable)
            check.setCheckState(Qt.Checked if cut.enabled else Qt.Unchecked)
            check.setData(Qt.UserRole, cut.id)
            check.setToolTip("체크하면 이 구간을 잘라냅니다(결과에서 삭제)")
            self.setItem(row, 0, check)

            kind_item = QTableWidgetItem(cut.kind_label)
            kind_item.setTextAlignment(Qt.AlignCenter)
            if cut.kind == "repeat":
                kind_item.setForeground(QColor("#5B3FD1"))
            else:
                kind_item.setForeground(QColor("#A34A4A"))
            self.setItem(row, 1, kind_item)
            self.setItem(row, 2, QTableWidgetItem(format_time(cut.start, 1)))
            self.setItem(row, 3, QTableWidgetItem(format_time(cut.end, 1)))
            self.setItem(row, 4, QTableWidgetItem(f"{cut.duration:.1f}초"))
            label_item = QTableWidgetItem(cut.label)
            label_item.setToolTip(cut.label)
            self.setItem(row, 5, label_item)
        self._loading = False

    def _on_item_changed(self, item: QTableWidgetItem) -> None:
        if self._loading or item.column() != 0:
            return
        cut_id = item.data(Qt.UserRole)
        if not cut_id:
            return
        self.toggled_cut.emit(str(cut_id), item.checkState() == Qt.Checked)

    def _on_double_clicked(self, row: int, _column: int) -> None:
        if 0 <= row < len(self._cuts):
            self.seek_to.emit(self._cuts[row].start)

    def cut_at(self, row: int) -> CutItem | None:
        if 0 <= row < len(self._cuts):
            return self._cuts[row]
        return None


# ----------------------------------------------------------------------------
# 자막 표
# ----------------------------------------------------------------------------

class SubtitleTable(QTableWidget):
    edited_text = Signal(str, str)      # line_id, new text
    toggled_line = Signal(str, bool)

    def __init__(self, parent=None):
        super().__init__(0, 4, parent)
        self.setHorizontalHeaderLabels(["사용", "시작", "끝", "자막 (두 번 눌러 고치기)"])
        self.verticalHeader().setVisible(False)
        self.verticalHeader().setDefaultSectionSize(28)
        self.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.setSelectionMode(QAbstractItemView.SingleSelection)
        self.setEditTriggers(
            QAbstractItemView.DoubleClicked | QAbstractItemView.EditKeyPressed | QAbstractItemView.SelectedClicked
        )
        self.setAlternatingRowColors(True)
        header = self.horizontalHeader()
        header.setSectionResizeMode(0, QHeaderView.Fixed)
        header.setSectionResizeMode(1, QHeaderView.Fixed)
        header.setSectionResizeMode(2, QHeaderView.Fixed)
        header.setSectionResizeMode(3, QHeaderView.Stretch)
        self.setColumnWidth(0, 40)
        self.setColumnWidth(1, 66)
        self.setColumnWidth(2, 66)
        self.setToolTip("자막 글자를 두 번 눌러 바로 고칠 수 있습니다. 체크를 끄면 그 자막은 넣지 않습니다.")
        self._lines: list[SubtitleLine] = []
        self._loading = False
        self.itemChanged.connect(self._on_item_changed)

    def set_lines(self, lines: list[SubtitleLine]) -> None:
        self._loading = True
        self._lines = list(lines)
        self.clearContents()
        self.setRowCount(len(self._lines))
        for row, line in enumerate(self._lines):
            check = QTableWidgetItem()
            check.setFlags(Qt.ItemIsUserCheckable | Qt.ItemIsEnabled | Qt.ItemIsSelectable)
            check.setCheckState(Qt.Checked if line.enabled else Qt.Unchecked)
            check.setData(Qt.UserRole, line.id)
            self.setItem(row, 0, check)

            start_item = QTableWidgetItem(format_time(line.start, 1))
            start_item.setFlags(Qt.ItemIsEnabled | Qt.ItemIsSelectable)
            start_item.setTextAlignment(Qt.AlignCenter)
            self.setItem(row, 1, start_item)
            end_item = QTableWidgetItem(format_time(line.end, 1))
            end_item.setFlags(Qt.ItemIsEnabled | Qt.ItemIsSelectable)
            end_item.setTextAlignment(Qt.AlignCenter)
            self.setItem(row, 2, end_item)

            text_item = QTableWidgetItem(line.text)
            text_item.setFlags(Qt.ItemIsEnabled | Qt.ItemIsSelectable | Qt.ItemIsEditable)
            text_item.setToolTip("두 번 눌러 오타·고유명사를 고칠 수 있습니다")
            self.setItem(row, 3, text_item)
        self._loading = False

    def _on_item_changed(self, item: QTableWidgetItem) -> None:
        if self._loading:
            return
        row = item.row()
        id_item = self.item(row, 0)
        if id_item is None:
            return
        line_id = str(id_item.data(Qt.UserRole) or "")
        if not line_id:
            return
        if item.column() == 0:
            self.toggled_line.emit(line_id, item.checkState() == Qt.Checked)
        elif item.column() == 3:
            self.edited_text.emit(line_id, item.text())

    def line_at(self, row: int) -> SubtitleLine | None:
        if 0 <= row < len(self._lines):
            return self._lines[row]
        return None


# ----------------------------------------------------------------------------
# 미리보기 재생 창 (QtMultimedia 가 있는 빌드에서만)
# ----------------------------------------------------------------------------

def multimedia_available() -> bool:
    try:
        from PySide6.QtMultimedia import QAudioOutput, QMediaPlayer  # noqa: F401
        from PySide6.QtMultimediaWidgets import QVideoWidget  # noqa: F401
        return True
    except Exception:
        return False


class PreviewPlayerDialog(QDialog):
    """만들어 둔 미리보기 mp4 를 앱 안에서 재생."""

    def __init__(self, path: str, title: str = "미리보기 재생", parent=None):
        super().__init__(parent)
        from PySide6.QtMultimedia import QAudioOutput, QMediaPlayer
        from PySide6.QtMultimediaWidgets import QVideoWidget

        self.setWindowTitle(title)
        self.resize(960, 620)
        self.setStyleSheet("QDialog { background: #0E1318; } QPushButton { background:#FFFFFF; }")
        layout = QVBoxLayout(self)
        self.video = QVideoWidget(self)
        self.video.setMinimumSize(640, 360)
        layout.addWidget(self.video, 1)

        row = QHBoxLayout()
        self.play_btn = QPushButton("⏸ 일시정지", self)
        self.play_btn.clicked.connect(self._toggle)
        self.time_label = QLabel("00:00 / 00:00", self)
        self.time_label.setStyleSheet("color: #D7E4F2;")
        close_btn = QPushButton("닫기", self)
        close_btn.clicked.connect(self.accept)
        row.addWidget(self.play_btn)
        row.addWidget(self.time_label)
        row.addStretch(1)
        row.addWidget(close_btn)
        layout.addLayout(row)

        self.player = QMediaPlayer(self)
        self.audio = QAudioOutput(self)
        self.player.setAudioOutput(self.audio)
        self.player.setVideoOutput(self.video)
        self.player.positionChanged.connect(self._on_position)
        self.player.durationChanged.connect(self._on_duration)
        self.player.setSource(QUrl.fromLocalFile(path))
        self._paused = False
        self.player.play()

    def _toggle(self) -> None:
        if self._paused:
            self.player.play()
            self.play_btn.setText("⏸ 일시정지")
        else:
            self.player.pause()
            self.play_btn.setText("▶ 계속 재생")
        self._paused = not self._paused

    def _on_position(self, pos: int) -> None:
        self.time_label.setText(
            f"{format_time(pos / 1000.0, 0)} / {format_time(self.player.duration() / 1000.0, 0)}"
        )

    def _on_duration(self, _dur: int) -> None:
        self._on_position(self.player.position())

    def closeEvent(self, event) -> None:  # noqa: N802
        try:
            self.player.stop()
        except Exception:
            pass
        super().closeEvent(event)
