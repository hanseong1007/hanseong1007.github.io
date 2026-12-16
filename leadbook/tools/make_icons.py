#!/usr/bin/env python3
"""리드북 앱 아이콘 — 남색 바탕에 오선 5줄 + 황금빛 8분음표 두 개(붙임줄기)."""
from PIL import Image, ImageDraw

NAVY = (18, 37, 63, 255)
NAVY2 = (28, 58, 94, 255)
CREAM = (240, 232, 210, 255)
AMBER = (232, 150, 46, 255)
AMBER_L = (250, 196, 110, 255)


def rounded(size, radius_ratio=0.235):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=NAVY)
    top = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    td = ImageDraw.Draw(top)
    td.rounded_rectangle([0, 0, size - 1, int(size * 0.55)], radius=int(size * radius_ratio), fill=NAVY2)
    return Image.alpha_composite(img, top)


def glyph(img, size, pad_ratio=0.16):
    d = ImageDraw.Draw(img)
    w = size * (1 - pad_ratio * 2)
    x0, y0 = size * pad_ratio, size * pad_ratio

    def P(px, py):
        return (x0 + px * w, y0 + py * w)

    # 오선 5줄
    lw = max(2, int(size * 0.016))
    for i in range(5):
        y = 0.30 + i * 0.10
        d.line([P(0.00, y), P(1.00, y)], fill=CREAM, width=lw)

    # 음표 머리 두 개 (살짝 기울인 타원)
    rx, ry = w * 0.135, w * 0.095
    heads = [P(0.26, 0.66), P(0.72, 0.56)]
    for (cx, cy) in heads:
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=AMBER)

    # 기둥 두 개 + 윗줄(빔)
    stem_w = max(2, int(size * 0.045))
    for (cx, cy) in heads:
        sx = cx + rx * 0.82 - stem_w / 2
        d.line([(sx, cy + ry * 0.2), (sx, cy - w * 0.44)], fill=AMBER_L, width=stem_w)
        d.line([(sx, cy - w * 0.44), (sx + stem_w / 2, cy - w * 0.44)], fill=AMBER_L, width=stem_w)
    sx1 = heads[0][0] + rx * 0.82
    sx2 = heads[1][0] + rx * 0.82
    top1 = heads[0][1] - w * 0.44
    top2 = heads[1][1] - w * 0.44
    beam = max(3, int(size * 0.062))
    d.polygon([(sx1 - stem_w / 2, top1), (sx2 + stem_w / 2, top2), (sx2 + stem_w / 2, top2 + beam), (sx1 - stem_w / 2, top1 + beam)], fill=AMBER_L)


def make(size, maskable=False):
    if maskable:
        img = Image.new("RGBA", (size, size), NAVY)
        glyph(img, size, pad_ratio=0.26)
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
