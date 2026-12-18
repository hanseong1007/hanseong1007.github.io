#!/usr/bin/env python3
"""교육원 출결OK 앱 아이콘 생성기 — 웹앱 아이콘(icons/) + 안드로이드 APK 아이콘(res/mipmap-*)

  python3 tools/make_icons.py [apk_res_dir]

- 남색 그라데이션(#1e36a0 → #4a6fe3) 바탕에 흰 출석 클립보드와 체크(출석OK)를 그립니다.
- 레거시(둥근 사각형)와 적응형 foreground(투명 바탕, 가운데 안전 영역)를 함께 만듭니다.
"""
import os
import sys
from PIL import Image, ImageDraw

C1 = (30, 54, 160)     # #1e36a0
C2 = (74, 111, 227)    # #4a6fe3
BRAND = (40, 70, 201)
ORANGE = (224, 122, 31)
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


def check(d, x, y, s, w, color=WHITE):
    d.line([(x, y + s * 0.52), (x + s * 0.34, y + s * 0.86), (x + s * 1.0, y + s * 0.14)], fill=color, width=w, joint='curve')
    r = w // 2
    for px, py in [(x, y + s * 0.52), (x + s * 0.34, y + s * 0.86), (x + s * 1.0, y + s * 0.14)]:
        d.ellipse([px - r, py - r, px + r, py + r], fill=color)


def glyph(img, cx, cy, w):
    d = ImageDraw.Draw(img)
    # 흰 클립보드
    bw, bh = w * 0.78, w * 0.96
    x0, y0 = cx - bw / 2, cy - bh / 2 + w * 0.04
    d.rounded_rectangle([x0, y0, x0 + bw, y0 + bh], radius=w * 0.12, fill=WHITE)
    # 클립(남색)
    cw = bw * 0.42
    d.rounded_rectangle([cx - cw / 2, y0 - w * 0.07, cx + cw / 2, y0 + w * 0.07], radius=w * 0.05, fill=BRAND)
    # 체크(남색)
    check(d, x0 + bw * 0.18, y0 + bh * 0.36, bw * 0.46, max(2, int(w * 0.075)), BRAND)
    # 주황 점(OK 표시)
    r = w * 0.11
    d.ellipse([x0 + bw - r * 1.2, y0 + bh - r * 1.7, x0 + bw + r * 0.8, y0 + bh + r * 0.3], fill=ORANGE)


def make_legacy(size):
    big = size * SS
    img = gradient_bg(big, rounded=True)
    glyph(img, big * 0.5, big * 0.5, big * 0.52)
    return img.resize((size, size), Image.LANCZOS)


def make_foreground(size):
    big = size * SS
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    glyph(img, big * 0.5, big * 0.5, big * 0.40)
    return img.resize((size, size), Image.LANCZOS)


def make_full(size):
    big = size * SS
    img = gradient_bg(big, rounded=False)
    glyph(img, big * 0.5, big * 0.5, big * 0.50)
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
