#!/usr/bin/env python3
"""케어허브 앱 아이콘 생성기 — 웹앱 아이콘(icons/) + 안드로이드 APK 아이콘(res/mipmap-*)

  python3 tools/make_icons.py [apk_res_dir]

- 청록 그라데이션(#0b5c56 → #2b9a8a) 바탕에 흰 하트와 십자(돌봄·건강)를 그립니다.
- 레거시(둥근 사각형)와 적응형 foreground(투명 바탕, 가운데 안전 영역)를 함께 만듭니다.
"""
import os
import sys
from PIL import Image, ImageDraw

C1 = (11, 92, 86)      # #0b5c56
C2 = (43, 154, 138)    # #2b9a8a
TEAL = (15, 118, 110)  # #0f766e
CORAL = (224, 109, 79) # #e06d4f
WHITE = (255, 255, 255)

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
ICONS = os.path.join(APP, 'icons')
SS = 4


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient_bg(size, rounded=True):
    grad = Image.new('RGB', (size, size))
    d = ImageDraw.Draw(grad)
    for y in range(size):
        d.line([(0, y), (size, y)], fill=lerp(C1, C2, y / max(1, size - 1)))
    mask = Image.new('L', (size, size), 0)
    md = ImageDraw.Draw(mask)
    if rounded:
        md.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=255)
    else:
        md.rectangle([0, 0, size, size], fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    return out


def draw_heart(d, cx, cy, w, color=WHITE):
    r = w / 4.0
    d.ellipse([cx - 2 * r, cy - r * 1.25, cx + 0.05 * r, cy + r * 0.85], fill=color)
    d.ellipse([cx - 0.05 * r, cy - r * 1.25, cx + 2 * r, cy + r * 0.85], fill=color)
    d.polygon([(cx - 1.93 * r, cy + 0.02 * r), (cx + 1.93 * r, cy + 0.02 * r), (cx, cy + 2.2 * r)], fill=color)


def draw_cross(d, cx, cy, arm, thick, color=TEAL):
    d.rounded_rectangle([cx - thick / 2, cy - arm / 2, cx + thick / 2, cy + arm / 2], radius=thick * 0.28, fill=color)
    d.rounded_rectangle([cx - arm / 2, cy - thick / 2, cx + arm / 2, cy + thick / 2], radius=thick * 0.28, fill=color)


def glyph(img, cx, cy, w):
    d = ImageDraw.Draw(img)
    draw_heart(d, cx, cy, w, WHITE)
    draw_cross(d, cx, cy + w * 0.03, w * 0.34, w * 0.12, TEAL)


def make_legacy(size):
    big = size * SS
    img = gradient_bg(big, rounded=True)
    glyph(img, big * 0.5, big * 0.47, big * 0.56)
    return img.resize((size, size), Image.LANCZOS)


def make_foreground(size):
    big = size * SS
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    glyph(img, big * 0.5, big * 0.49, big * 0.40)
    return img.resize((size, size), Image.LANCZOS)


def make_full(size):
    big = size * SS
    img = gradient_bg(big, rounded=False)
    glyph(img, big * 0.5, big * 0.47, big * 0.54)
    return img.resize((size, size), Image.LANCZOS)


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'PNG')


def main():
    apk_res = sys.argv[1] if len(sys.argv) > 1 else None
    save(make_legacy(192), os.path.join(ICONS, 'icon-192.png'))
    save(make_legacy(512), os.path.join(ICONS, 'icon-512.png'))
    save(make_full(512), os.path.join(ICONS, 'icon-maskable-512.png'))
    save(make_legacy(32), os.path.join(ICONS, 'favicon-32.png'))
    if apk_res:
        legacy = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
        fg = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}
        for k, s in legacy.items():
            save(make_legacy(s), os.path.join(apk_res, 'mipmap-' + k, 'ic_launcher.png'))
            save(make_legacy(s), os.path.join(apk_res, 'mipmap-' + k, 'ic_launcher_round.png'))
            save(make_foreground(fg[k]), os.path.join(apk_res, 'mipmap-' + k, 'ic_launcher_foreground.png'))
    print('icons done →', ICONS, ('+ ' + apk_res) if apk_res else '')


if __name__ == '__main__':
    main()
