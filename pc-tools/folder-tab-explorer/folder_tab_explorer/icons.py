"""내비게이션 바 버튼용 아이콘을 직접 그린다(이모지 글꼴이 없어도 또렷하게)."""
from __future__ import annotations

import math

from PySide6.QtCore import QPointF, QRectF, Qt
from PySide6.QtGui import QColor, QIcon, QPainter, QPainterPath, QPen, QPixmap, QPolygonF

NORMAL_COLOR = "#2B2B2B"
DISABLED_COLOR = "#C2C2C2"
SCALE = 3  # 고해상도 화면에서도 또렷하도록


def _draw(name: str, color: QColor) -> QPixmap:
    size = 16
    pixmap = QPixmap(size * SCALE, size * SCALE)
    pixmap.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    painter.scale(SCALE, SCALE)

    pen = QPen(color, 1.6, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap, Qt.PenJoinStyle.RoundJoin)
    painter.setPen(pen)
    painter.setBrush(Qt.BrushStyle.NoBrush)
    s = float(size)

    if name in ("left", "right", "up"):
        if name == "left":
            painter.drawLine(QPointF(0.74 * s, 0.5 * s), QPointF(0.3 * s, 0.5 * s))
            painter.drawLine(QPointF(0.46 * s, 0.34 * s), QPointF(0.3 * s, 0.5 * s))
            painter.drawLine(QPointF(0.46 * s, 0.66 * s), QPointF(0.3 * s, 0.5 * s))
        elif name == "right":
            painter.drawLine(QPointF(0.26 * s, 0.5 * s), QPointF(0.7 * s, 0.5 * s))
            painter.drawLine(QPointF(0.54 * s, 0.34 * s), QPointF(0.7 * s, 0.5 * s))
            painter.drawLine(QPointF(0.54 * s, 0.66 * s), QPointF(0.7 * s, 0.5 * s))
        else:
            painter.drawLine(QPointF(0.5 * s, 0.74 * s), QPointF(0.5 * s, 0.3 * s))
            painter.drawLine(QPointF(0.34 * s, 0.46 * s), QPointF(0.5 * s, 0.3 * s))
            painter.drawLine(QPointF(0.66 * s, 0.46 * s), QPointF(0.5 * s, 0.3 * s))
    elif name == "refresh":
        cx = cy = 0.5 * s
        radius = 0.27 * s
        painter.drawArc(
            QRectF(cx - radius, cy - radius, radius * 2, radius * 2), 60 * 16, 320 * 16
        )
        angle = math.radians(20)
        end = QPointF(cx + radius * math.cos(angle), cy - radius * math.sin(angle))
        tangent = QPointF(math.sin(angle), math.cos(angle))
        normal = QPointF(math.cos(angle), -math.sin(angle))
        tip = QPointF(end.x() + tangent.x() * 0.18 * s, end.y() + tangent.y() * 0.18 * s)
        base1 = QPointF(end.x() - normal.x() * 0.11 * s, end.y() - normal.y() * 0.11 * s)
        base2 = QPointF(end.x() + normal.x() * 0.11 * s, end.y() + normal.y() * 0.11 * s)
        painter.setBrush(color)
        painter.setPen(Qt.PenStyle.NoPen)
        painter.drawPolygon(QPolygonF([tip, base1, base2]))
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(pen)
    elif name == "home":
        roof = QPainterPath()
        roof.moveTo(0.14 * s, 0.5 * s)
        roof.lineTo(0.5 * s, 0.17 * s)
        roof.lineTo(0.86 * s, 0.5 * s)
        painter.drawPath(roof)
        body = QPainterPath()
        body.moveTo(0.24 * s, 0.46 * s)
        body.lineTo(0.24 * s, 0.84 * s)
        body.lineTo(0.76 * s, 0.84 * s)
        body.lineTo(0.76 * s, 0.46 * s)
        painter.drawPath(body)
        painter.drawLine(QPointF(0.43 * s, 0.84 * s), QPointF(0.43 * s, 0.62 * s))
        painter.drawLine(QPointF(0.43 * s, 0.62 * s), QPointF(0.57 * s, 0.62 * s))
        painter.drawLine(QPointF(0.57 * s, 0.62 * s), QPointF(0.57 * s, 0.84 * s))
    elif name == "preview":
        painter.drawRoundedRect(QRectF(0.13 * s, 0.22 * s, 0.74 * s, 0.56 * s), 2, 2)
        painter.drawLine(QPointF(0.6 * s, 0.22 * s), QPointF(0.6 * s, 0.78 * s))
        painter.drawLine(QPointF(0.22 * s, 0.42 * s), QPointF(0.5 * s, 0.42 * s))
        painter.drawLine(QPointF(0.22 * s, 0.58 * s), QPointF(0.44 * s, 0.58 * s))
    elif name == "pencil":
        painter.drawLine(QPointF(0.26 * s, 0.74 * s), QPointF(0.7 * s, 0.3 * s))
        painter.drawLine(QPointF(0.62 * s, 0.24 * s), QPointF(0.76 * s, 0.38 * s))
        painter.drawLine(QPointF(0.26 * s, 0.74 * s), QPointF(0.24 * s, 0.82 * s))
        painter.drawLine(QPointF(0.24 * s, 0.82 * s), QPointF(0.32 * s, 0.8 * s))
    elif name == "plus":
        painter.drawLine(QPointF(0.5 * s, 0.26 * s), QPointF(0.5 * s, 0.74 * s))
        painter.drawLine(QPointF(0.26 * s, 0.5 * s), QPointF(0.74 * s, 0.5 * s))
    elif name == "pin":
        # 압정 모양: 머리 · 몸통 · 바늘
        painter.setBrush(color)
        painter.setPen(Qt.PenStyle.NoPen)
        painter.drawRoundedRect(QRectF(0.28 * s, 0.18 * s, 0.44 * s, 0.12 * s), 2, 2)
        painter.drawPolygon(
            QPolygonF(
                [
                    QPointF(0.38 * s, 0.3 * s),
                    QPointF(0.62 * s, 0.3 * s),
                    QPointF(0.5 * s, 0.58 * s),
                ]
            )
        )
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(pen)
        painter.drawLine(QPointF(0.5 * s, 0.56 * s), QPointF(0.5 * s, 0.82 * s))
    elif name == "folder":
        path = QPainterPath()
        path.moveTo(0.14 * s, 0.32 * s)
        path.lineTo(0.42 * s, 0.32 * s)
        path.lineTo(0.5 * s, 0.42 * s)
        path.lineTo(0.86 * s, 0.42 * s)
        path.lineTo(0.86 * s, 0.78 * s)
        path.lineTo(0.14 * s, 0.78 * s)
        path.closeSubpath()
        painter.drawPath(path)
    painter.end()
    pixmap.setDevicePixelRatio(SCALE)
    return pixmap


def make_icon(name: str, color: str = NORMAL_COLOR, disabled_color: str = DISABLED_COLOR) -> QIcon:
    """이름으로 아이콘을 만든다(left/right/up/refresh/home/preview/pencil/plus/pin/folder)."""
    icon = QIcon()
    normal = _draw(name, QColor(color))
    icon.addPixmap(normal, QIcon.Mode.Normal)
    icon.addPixmap(normal, QIcon.Mode.Active)
    icon.addPixmap(_draw(name, QColor(disabled_color)), QIcon.Mode.Disabled)
    icon.addPixmap(_draw(name, QColor(color)), QIcon.Mode.Selected)
    return icon
