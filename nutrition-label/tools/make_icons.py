#!/usr/bin/env python3
"""제품영양성분 아이콘 생성기.

  python3 tools/make_icons.py                                   # 웹앱 icons/
  python3 tools/make_icons.py --android <APK프로젝트폴더>        # 안드로이드 mipmap 도 생성

- 초록 그라데이션 바탕 + 흰 라벨 카드(초록 머리띠 + 성분 줄) — index.html 의 SVG favicon 과 같은 모양
"""
import os
import sys
from PIL import Image, ImageDraw

TOP = (16, 118, 87, 255)      # #107657
BOTTOM = (7, 62, 45, 255)     # #073E2D
WHITE = (255, 255, 255, 255)
BAND = (52, 168, 132, 255)   # #34A884 (카드 머리띠 — 바탕과 구분)
LINE = (20, 110, 82, 255)
LINE_SOFT = (150, 190, 174, 255)
AMBER = (233, 168, 44, 255)

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS_DIR)
SS = 4


def bg(size, radius_ratio=0.235, circle=False, full=False):
    grad = Image.new("RGBA", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        grad.putpixel((0, y), tuple(int(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(4)))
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


def glyph(img, scale=1.0):
    """흰 라벨 카드 — 위쪽 초록 머리띠, 성분 줄 4개, 오른쪽 작은 노란 점."""
    S = img.size[0]
    d = ImageDraw.Draw(img)
    c = S / 2.0
    w = S * 0.46 * scale
    h = S * 0.52 * scale
    x0, y0, x1, y1 = c - w / 2, c - h / 2, c + w / 2, c + h / 2
    d.rounded_rectangle([x0, y0, x1, y1], radius=w * 0.16, fill=WHITE)
    # 머리띠
    band_h = h * 0.22
    d.rounded_rectangle([x0, y0, x1, y0 + band_h], radius=w * 0.16, fill=BAND)
    d.rectangle([x0, y0 + band_h * 0.5, x1, y0 + band_h], fill=BAND)
    # 성분 줄
    lx = x0 + w * 0.12
    lw = w * 0.76
    ly = y0 + band_h + h * 0.13
    gap = h * 0.155
    widths = [0.56, 0.76, 0.42, 0.64]
    thick = max(2, int(S * 0.030 * scale))
    for i, fr in enumerate(widths):
        col = LINE if i % 2 == 0 else LINE_SOFT
        d.rounded_rectangle([lx, ly + i * gap, lx + lw * fr, ly + i * gap + thick], radius=thick / 2, fill=col)
    # 오른쪽 아래 작은 노란 점(영양 표시)
    r = S * 0.055 * scale
    cx, cy = x1 - w * 0.19, y1 - h * 0.14
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=AMBER)


def legacy(size, circle=False):
    big = size * SS
    img = bg(big, circle=circle)
    glyph(img, 1.0)
    return img.resize((size, size), Image.LANCZOS)


def maskable(size):
    big = size * SS
    img = bg(big, full=True)
    glyph(img, 0.76)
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
