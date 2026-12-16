"""Draws the invented product pictures as SVG (data/images/*.svg). tools/images_to_png.mjs turns them into
1200x1200 PNG files for the store and the preview. Shapes only; no photos, no other artwork."""
import math
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "images"
NAVY, PAPER, ORANGE, GOLD, INK = "#1d2645", "#f6f1e7", "#e8572a", "#d9a63a", "#141a2e"


def comet(x, y, s=1.0, color=ORANGE):
    return (f'<g transform="translate({x} {y}) scale({s})">'
            f'<path d="M0 0 L-150 -40 Q-110 0 -150 40 Z" fill="{color}" opacity=".55"/>'
            f'<path d="M0 0 L-95 -22 Q-70 0 -95 22 Z" fill="{color}" opacity=".8"/>'
            f'<circle cx="0" cy="0" r="26" fill="{color}"/></g>')


def star(cx, cy, r1, r2, n=9, color=GOLD):
    pts = []
    for i in range(n * 2):
        r = r1 if i % 2 == 0 else r2
        a = math.pi * i / n - math.pi / 2
        pts.append(f"{cx + r * math.cos(a):.1f},{cy + r * math.sin(a):.1f}")
    return f'<polygon points="{" ".join(pts)}" fill="{color}"/>'


def svg(body, bg="#efe9dc"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="{bg}"/>{body}</svg>\n'


SHIRT = "M190 120 L250 95 Q300 130 350 95 L410 120 L500 200 L450 255 L410 225 L410 500 L190 500 L190 225 L150 255 L100 200 Z"
HOODIE = "M200 130 Q300 60 400 130 L500 220 L455 275 L415 245 L415 510 L185 510 L185 245 L145 275 L100 220 Z"
images = {
    "comet-tail-tee": svg(f'<path d="{SHIRT}" fill="{NAVY}"/>' + comet(345, 300, 0.9)),
    "night-shift-hoodie": svg(f'<path d="{HOODIE}" fill="{INK}"/><path d="M250 125 Q300 190 350 125" fill="none" stroke="#2c3558" stroke-width="10"/>'
                              f'<rect x="235" y="400" width="130" height="60" rx="14" fill="#232b4d"/>' + comet(360, 250, 0.45)),
    "orbit-cap": svg(f'<path d="M150 360 Q150 190 300 180 Q450 190 450 360 Z" fill="{PAPER}" stroke="#d8cfbd" stroke-width="6"/>'
                     f'<path d="M140 360 Q300 330 520 395 Q330 420 140 380 Z" fill="#e4dccb"/>'
                     f'<ellipse cx="300" cy="280" rx="70" ry="26" fill="none" stroke="{ORANGE}" stroke-width="10"/><circle cx="300" cy="280" r="18" fill="{NAVY}"/>'),
    "tour-poster-2027": svg(f'<rect x="150" y="80" width="300" height="440" fill="{NAVY}"/>' + comet(380, 190, 0.8)
                            + "".join(f'<rect x="{170 + i * 28}" y="{430 - (i * 37 % 90)}" width="20" height="{70 + (i * 37 % 90)}" fill="#33406e"/>' for i in range(10))
                            + "".join(f'<circle cx="{180 + (i * 53) % 260}" cy="{110 + (i * 41) % 200}" r="3" fill="{PAPER}"/>' for i in range(14))),
    "sticker-pack": svg("".join(f'<circle cx="{cx}" cy="{cy}" r="78" fill="{c}" stroke="#fff" stroke-width="8"/>'
                                for cx, cy, c in [(190, 200, NAVY), (410, 200, ORANGE), (300, 330, PAPER), (180, 440, GOLD), (420, 440, INK)])
                        + comet(225, 200, 0.35) + star(300, 330, 46, 22, 9, ORANGE) + f'<circle cx="430" cy="440" r="26" fill="{PAPER}"/>'),
    "ninefold-pin": svg(star(300, 300, 190, 95, 9, GOLD) + star(300, 300, 150, 75, 9, ORANGE) + f'<circle cx="300" cy="300" r="48" fill="{NAVY}"/>'),
}

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, text in images.items():
        (OUT / f"{name}.svg").write_text(text)
    print(f"{len(images)} pictures in {OUT}")
