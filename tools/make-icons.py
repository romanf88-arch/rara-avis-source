"""Draws the app icon (four tiles, one in color) as icon-512.png and icon-192.png.
The shapes match icon.svg. Run: python tools/make-icons.py"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
S = 4  # draw at 4x and scale down for smooth edges


def rounded(draw, box, fill):
    draw.rounded_rectangle([v * S for v in box], radius=10 * S, fill=fill)


img = Image.new("RGB", (512 * S, 512 * S), "#D3DAE8")
d = ImageDraw.Draw(img)
rounded(d, (64, 64, 248, 248), "#1B3C9E")
rounded(d, (264, 64, 448, 248), "#FFFFFF")
rounded(d, (64, 264, 248, 448), "#FFFFFF")
rounded(d, (264, 264, 448, 448), "#F2C230")
# the check on the known tile
d.line([(310 * S, 358 * S), (344 * S, 392 * S), (406 * S, 318 * S)], fill="#131A2C", width=22 * S, joint="curve")
for x, y in ((310, 358), (406, 318)):
    d.ellipse([(x - 11) * S, (y - 11) * S, (x + 11) * S, (y + 11) * S], fill="#131A2C")
# a wing on the blue tile
wing = [(112, 196), (140, 140), (175, 118), (208, 112), (200, 154), (208, 196), (160, 184)]
d.polygon([(x * S, y * S) for x, y in wing], fill="#FFFFFF")

for size in (512, 192):
    img.resize((size, size), Image.LANCZOS).save(ROOT / f"icon-{size}.png", optimize=True)
    print("wrote", f"icon-{size}.png")
