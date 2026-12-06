"""The street's sky: a soft gradient from pale blue to warm cream, made here rather than drawn.

Writes art/place/raw/street-sky.png; tools/place-key.py turns it into place/street-sky.webp.
Run from rara-avis/:  python tools/place-sky.py
"""
import pathlib

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
TOP, LOW = (196, 222, 240), (247, 238, 222)

img = Image.new('RGBA', (8, 256))
for y in range(256):
    t = (y / 255) ** 1.4
    img.paste(tuple(round(a + (b - a) * t) for a, b in zip(TOP, LOW)) + (255,), (0, y, 8, y + 1))
img.save(ROOT / 'art' / 'place' / 'raw' / 'street-sky.png')
print('wrote art/place/raw/street-sky.png')
