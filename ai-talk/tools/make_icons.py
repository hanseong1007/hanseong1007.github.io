#!/usr/bin/env python3
"""💬 AI 단톡방 아이콘 생성기.

  python3 tools/make_icons.py            # 웹앱 icons/ 생성
  python3 tools/make_icons.py --android <APK프로젝트폴더>   # 안드로이드 mipmap 도 생성

- 카카오 옐로우 바탕 + 짙은 말풍선(점 3개) + 파란 반짝이(AI)
"""
import math
import os
import sys
from PIL import Image, ImageDraw

Y1 = (255, 233, 77, 255)      # #FFE94D
Y2 = (246, 201, 0, 255)       # #F6C900
INK = (31, 31, 31, 255)       # #1F1F1F
BLUE = (59, 130, 246, 255)    # #3B82F6
BLUE_D = (37, 99, 235, 255)   # #2563EB
WHITE = (255, 255, 255, 255)

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS_DIR)          # ai-talk/
SS = 4


def bg(size, radius_ratio=0.235, circle=False, full=False):
    grad = Image.new("RGBA", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        grad.putpixel((0, y), tuple(int(Y1[i] + (Y2[i] - Y1[i]) * t) for i in range(4)))
    grad = grad.resize((size, size))
    if full:
        return grad
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    if circle:
        d.ellipse([0, 0, size - 1, size - 1], fill=255)
    else:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    return out


def star(d, cx, cy, r, fill):
    """네 갈래 반짝이."""
    pts = []
    for i in range(8):
        ang = -math.pi / 2 + i * math.pi / 4.0
        rr = r if i % 2 == 0 else r * 0.38
        pts.append((cx + rr * math.cos(ang), cy + rr * math.sin(ang)))
    d.polygon(pts, fill=fill)


def glyph(img, scale=1.0):
    """말풍선 + 점 3개 + 반짝이. scale 작을수록 가운데 여백이 넓다(적응형)."""
    S = img.size[0]
    d = ImageDraw.Draw(img)
    c = S / 2.0
    w = S * 0.30 * scale          # 말풍선 반폭
    h = S * 0.235 * scale         # 말풍선 반높이

    # 말풍선 둥근 사각형
    x0, y0, x1, y1 = c - w, c - h - h * 0.12, c + w, c + h - h * 0.12
    rad = h * 0.95
    d.rounded_rectangle([x0, y0, x1, y1], radius=rad, fill=INK)
    # 꼬리
    tail = [(c - w * 0.34, y1 - rad * 0.30), (c - w * 0.70, y1 + h * 0.62), (c - w * 0.05, y1 - rad * 0.30)]
    d.polygon(tail, fill=INK)

    # 점 3개 (노란색)
    cy = (y0 + y1) / 2.0
    r = h * 0.155
    xs = [c - w * 0.47, c, c + w * 0.47]
    for xx in xs:
        d.ellipse([xx - r, cy - r, xx + r, cy + r], fill=Y1)

    # AI 반짝이 (말풍선 오른쪽 위)
    sx, sy, sr = c + w * 0.86, y0 - h * 0.10, S * 0.105 * scale
    d.ellipse([sx - sr * 1.18, sy - sr * 1.18, sx + sr * 1.18, sy + sr * 1.18], fill=BLUE)
    star(d, sx, sy, sr * 0.86, WHITE)


def legacy(size, circle=False):
    big = size * SS
    img = bg(big, circle=circle)
    glyph(img, 1.0)
    return img.resize((size, size), Image.LANCZOS)


def maskable(size):
    big = size * SS
    img = bg(big, full=True)
    glyph(img, 0.80)
    return img.resize((size, size), Image.LANCZOS)


def foreground(size):
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    glyph(img, 0.72)
    return img.resize((size, size), Image.LANCZOS)


def make_web():
    d = os.path.join(ROOT, "icons")
    os.makedirs(d, exist_ok=True)
    legacy(512).save(os.path.join(d, "icon-512.png"))
    legacy(192).save(os.path.join(d, "icon-192.png"))
    maskable(512).save(os.path.join(d, "icon-maskable-512.png"))
    legacy(180).save(os.path.join(d, "apple-touch-icon.png"))
    print("웹앱 아이콘 생성:", d)


def make_android(apk_root):
    legacy_sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    fg_sizes = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
    for density, size in legacy_sizes.items():
        dd = os.path.join(apk_root, "app", "src", "main", "res", "mipmap-" + density)
        os.makedirs(dd, exist_ok=True)
        legacy(size).save(os.path.join(dd, "ic_launcher.png"))
        legacy(size, circle=True).save(os.path.join(dd, "ic_launcher_round.png"))
        foreground(fg_sizes[density]).save(os.path.join(dd, "ic_launcher_foreground.png"))
    print("안드로이드 아이콘 생성:", apk_root)


if __name__ == "__main__":
    make_web()
    if "--android" in sys.argv:
        i = sys.argv.index("--android")
        make_android(sys.argv[i + 1])
