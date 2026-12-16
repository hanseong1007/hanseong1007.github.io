#!/usr/bin/env python3
"""사장님 세무·절세 계산기 아이콘 생성기.

  python3 tools/make_icons.py            # 웹앱 icons/ 생성
  python3 tools/make_icons.py --android <APK프로젝트폴더>   # 안드로이드 mipmap 도 생성

- 딥그린 바탕 + 크림색 계산기 + 금색 표시창/동전 (index.html SVG favicon 과 같은 모양)
"""
import os
import sys
from PIL import Image, ImageDraw

GREEN_TOP = (15, 96, 73, 255)     # #0F6049
GREEN_BOTTOM = (8, 60, 48, 255)   # #083C30
CREAM = (255, 248, 231, 255)      # #FFF8E7
GOLD = (201, 138, 26, 255)        # #C98A1A
GOLD_LIGHT = (226, 169, 59, 255)  # #E2A93B
DOT = (14, 90, 70, 255)           # #0E5A46
WHITE = (255, 255, 255, 255)

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS_DIR)          # tax-calc/
SS = 4


def bg(size, radius_ratio=0.235, circle=False, full=False):
    grad = Image.new("RGBA", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        grad.putpixel((0, y), tuple(int(GREEN_TOP[i] + (GREEN_BOTTOM[i] - GREEN_TOP[i]) * t) for i in range(4)))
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
    """계산기 + 금색 동전. scale 작을수록 가운데 여백이 넓다(적응형 아이콘)."""
    S = img.size[0]
    d = ImageDraw.Draw(img)
    c = S / 2.0
    half = S * 0.30 * scale          # 계산기 반폭/반높이 기준
    # 계산기 몸통
    x0, y0, x1, y1 = c - half * 0.92, c - half * 1.18, c + half * 0.92, c + half * 1.18
    d.rounded_rectangle([x0, y0, x1, y1], radius=half * 0.34, fill=CREAM)
    # 표시창 (금색)
    dx0, dy0, dx1, dy1 = x0 + half * 0.28, y0 + half * 0.26, x1 - half * 0.28, y0 + half * 0.78
    d.rounded_rectangle([dx0, dy0, dx1, dy1], radius=half * 0.12, fill=GOLD)
    # 버튼 3 x 2
    r = half * 0.15
    ys = [y0 + half * 1.42, y0 + half * 1.98]
    xs = [c - half * 0.52, c, c + half * 0.52]
    for yy in ys:
        for xx in xs:
            d.ellipse([xx - r, yy - r, xx + r, yy + r], fill=DOT)
    # 금색 동전 (오른쪽 아래)
    cx, cy, cr = c + half * 0.82, c + half * 0.80, half * 0.40
    d.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=GOLD_LIGHT)
    ir = cr * 0.72
    d.ellipse([cx - ir, cy - ir, cx + ir, cy + ir], outline=GOLD, width=max(2, int(S * 0.012)))
    # 동전 가운데 ₩ 모양 막대 (간단한 선)
    bw = max(2, int(S * 0.010))
    d.line([cx - ir * 0.45, cy - ir * 0.55, cx, cy + ir * 0.1], fill=GOLD, width=bw)
    d.line([cx + ir * 0.45, cy - ir * 0.55, cx, cy + ir * 0.1], fill=GOLD, width=bw)
    d.line([cx, cy + ir * 0.1, cx, cy + ir * 0.58], fill=GOLD, width=bw)
    d.line([cx - ir * 0.42, cy + ir * 0.22, cx + ir * 0.42, cy + ir * 0.22], fill=GOLD, width=bw)


def legacy(size, circle=False):
    big = size * SS
    img = bg(big, circle=circle)
    glyph(img, 1.0)
    return img.resize((size, size), Image.LANCZOS)


def maskable(size):
    big = size * SS
    img = bg(big, full=True)
    glyph(img, 0.78)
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
