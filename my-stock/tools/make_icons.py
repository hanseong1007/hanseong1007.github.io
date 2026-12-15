#!/usr/bin/env python3
"""내 주식 관리 앱 아이콘 — 남색 바탕에 민트 상승 꺾은선 + 빨간 점(신고가)."""
from PIL import Image, ImageDraw

NAVY = (15, 47, 74, 255)
NAVY2 = (23, 64, 95, 255)
MINT = (56, 201, 160, 255)
RED = (255, 143, 143, 255)


def rounded(size, radius_ratio=0.235):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=NAVY)
    # 살짝 위쪽 그라데이션 느낌
    top = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    td = ImageDraw.Draw(top)
    td.rounded_rectangle([0, 0, size - 1, int(size * 0.55)], radius=int(size * radius_ratio), fill=NAVY2)
    return Image.alpha_composite(img, top)


def glyph(img, size, pad_ratio=0.20):
    d = ImageDraw.Draw(img)
    w = size * (1 - pad_ratio * 2)
    x0, y0 = size * pad_ratio, size * pad_ratio
    pts = [(0.00, 0.78), (0.26, 0.46), (0.46, 0.63), (0.70, 0.24), (1.00, 0.44)]
    lw = max(2, int(size * 0.062))
    seq = [(x0 + px * w, y0 + py * w) for px, py in pts]
    d.line(seq, fill=MINT, width=lw, joint="curve")
    for p in (seq[0], seq[-1]):
        r = lw * 0.55
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=MINT)
    cx, cy = seq[-1]
    r = size * 0.062
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=RED)


def make(size, maskable=False):
    if maskable:
        img = Image.new("RGBA", (size, size), NAVY)
        glyph(img, size, pad_ratio=0.30)
        return img
    img = rounded(size)
    glyph(img, size)
    return img


if __name__ == "__main__":
    import os
    out = os.path.join(os.path.dirname(__file__), "..", "icons")
    os.makedirs(out, exist_ok=True)
    make(192).save(os.path.join(out, "icon-192.png"))
    make(512).save(os.path.join(out, "icon-512.png"))
    make(512, maskable=True).save(os.path.join(out, "icon-maskable-512.png"))
    make(180).save(os.path.join(out, "apple-touch-icon.png"))
    print("icons written to", os.path.abspath(out))
