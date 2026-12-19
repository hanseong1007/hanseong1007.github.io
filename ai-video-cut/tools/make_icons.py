#!/usr/bin/env python3
"""✂️ AI 영상편집기 아이콘 생성기.

  python3 tools/make_icons.py            # 웹앱 icons/ 생성
  python3 tools/make_icons.py --android <APK프로젝트폴더>   # 안드로이드 mipmap 도 생성

- 보라→청록 그라데이션 바탕 + 흰 필름 프레임 + 가위(컷)
"""
import os
import sys
from PIL import Image, ImageDraw

C1 = (139, 124, 255)   # #8b7cff
C2 = (34, 211, 238)    # #22d3ee
INK = (13, 18, 28, 255)  # #0d121c
WHITE = (255, 255, 255, 255)

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS_DIR)
SS = 4


def bg(size, radius_ratio=0.235, circle=False, full=False):
    grad = Image.new("RGBA", (size, size))
    px = grad.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / max(1, 2 * size - 2)
            px[x, y] = (int(C1[0] + (C2[0] - C1[0]) * t), int(C1[1] + (C2[1] - C1[1]) * t),
                        int(C1[2] + (C2[2] - C1[2]) * t), 255)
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
    """필름 프레임 + 가위. scale 작을수록 가운데 여백이 넓다(적응형)."""
    S = img.size[0]
    d = ImageDraw.Draw(img)
    c = S / 2.0

    # 필름 프레임 (왼쪽)
    fw, fh = S * 0.24 * scale, S * 0.30 * scale
    fx, fy = c - S * 0.11 * scale, c
    d.rounded_rectangle([fx - fw, fy - fh, fx + fw, fy + fh], radius=S * 0.055 * scale, fill=WHITE)
    # 필름 구멍 4개
    hr = S * 0.032 * scale
    for dx in (-fw * 0.55, fw * 0.55):
        for dy in (-fh * 0.55, fh * 0.55):
            d.ellipse([fx + dx - hr, fy + dy - hr, fx + dx + hr, fy + dy + hr], fill=C1)
    # 가운데 재생 삼각형
    tr = S * 0.085 * scale
    d.polygon([(fx - tr * 0.55, fy - tr * 0.75), (fx - tr * 0.55, fy + tr * 0.75), (fx + tr * 0.85, fy)], fill=INK)

    # 가위 (오른쪽 위 → 아래로 교차)
    w = int(max(2, S * 0.036 * scale))
    ax0, ay0 = c + S * 0.125 * scale, c - S * 0.30 * scale
    ax1, ay1 = c + S * 0.36 * scale, c + S * 0.22 * scale
    bx0, by0 = c + S * 0.125 * scale, c + S * 0.30 * scale
    bx1, by1 = c + S * 0.36 * scale, c - S * 0.22 * scale
    d.line([ax0, ay0, ax1, ay1], fill=INK, width=w)
    d.line([bx0, by0, bx1, by1], fill=INK, width=w)
    # 손잡이 고리 2개
    rr = S * 0.075 * scale
    for (hx, hy) in ((ax0 + S * 0.03 * scale, ay0 + S * 0.075 * scale), (bx0 + S * 0.03 * scale, by0 - S * 0.075 * scale)):
        d.ellipse([hx - rr, hy - rr, hx + rr, hy + rr], outline=INK, width=w)
    # 가운데 리벳
    rv = S * 0.035 * scale
    d.ellipse([c + S * 0.245 * scale - rv, c - rv, c + S * 0.245 * scale + rv, c + rv], fill=WHITE)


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
    legacy(512, circle=True).save(os.path.join(d, "icon-round-512.png"))
    print("웹앱 아이콘 생성:", d)


def make_android(apk_root):
    legacy_sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    fg_sizes = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
    for density, size in legacy_sizes.items():
        dd = os.path.join(apk_root, "app", "src", "main", "res", "mipmap-" + density)
        os.makedirs(dd, exist_ok=True)
        legacy(size).save(os.path.join(dd, "ic_launcher.png"))
        legacy(size, circle=True).save(os.path.join(dd, "ic_launcher_round.png"))
    for density, size in fg_sizes.items():
        dd = os.path.join(apk_root, "app", "src", "main", "res", "mipmap-" + density)
        os.makedirs(dd, exist_ok=True)
        foreground(size).save(os.path.join(dd, "ic_launcher_foreground.png"))
    print("안드로이드 아이콘 생성:", apk_root)


if __name__ == "__main__":
    make_web()
    if len(sys.argv) >= 3 and sys.argv[1] == "--android":
        make_android(sys.argv[2])
