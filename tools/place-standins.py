"""Plain stand-in pictures for the place game, so the code can be built and checked before the real
drawings exist. A release build refuses them (tools/build.mjs).

For every catalog item that has no real picture in src/place/art.json, write place/<id>.webp: the room as
a floor and two walls with a desk and a shelf unit, a seated figure for the person, and an isometric block
for each thing, coloured by its topic. Run from rara-avis/:  python tools/place-standins.py
"""
import hashlib
import json
import pathlib

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
CATALOG = ROOT / 'src' / 'place' / 'catalog.json'
ART = ROOT / 'src' / 'place' / 'art.json'
OUT = ROOT / 'place'
COLOURS = [(196, 140, 92), (120, 156, 110), (110, 130, 180), (190, 120, 120), (170, 150, 90), (140, 120, 170), (100, 160, 160)]
S = 2  # pixels per scene unit


def colour_for(item):
    key = item['topic'] or item['id']
    return COLOURS[int(hashlib.md5(key.encode()).hexdigest(), 16) % len(COLOURS)]


def shade(c, f):
    return tuple(max(0, min(255, round(v * f))) for v in c)


def shell():
    """The stand-in room, in the geometry of src/place/room.js: floor corners and walls 230 high."""
    B, L, R, F = (500, 250), (80, 460), (920, 460), (500, 670)
    H = 230
    p = lambda pt, dy=0: (pt[0] * S, (pt[1] - dy) * S)
    img = Image.new('RGBA', (1000 * S, 800 * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([p(L, H), p(B, H), p(B), p(L)], fill=(236, 222, 200, 255), outline=(60, 50, 40, 255))
    d.polygon([p(B, H), p(R, H), p(R), p(B)], fill=(226, 210, 186, 255), outline=(60, 50, 40, 255))
    d.polygon([p(B), p(L), p(F), p(R)], fill=(190, 150, 110, 255), outline=(60, 50, 40, 255))
    # The window on the left wall, the desk under it, and the shelf unit on the right wall.
    lerp = lambda a, b, t: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    w0, w1 = lerp(B, L, 0.38), lerp(B, L, 0.62)
    d.polygon([p(w0, 190), p(w1, 190), p(w1, 100), p(w0, 100)], fill=(200, 225, 240, 255), outline=(60, 50, 40, 255))
    for u0, u1 in [(0.32, 0.64)]:
        a, b = lerp(B, L, u0), lerp(B, L, u1)
        a2 = (a[0] + 0.15 * (R[0] - B[0]), a[1] + 0.15 * (R[1] - B[1]))
        b2 = (b[0] + 0.15 * (R[0] - B[0]), b[1] + 0.15 * (R[1] - B[1]))
        d.polygon([p(a, 75), p(b, 75), p(b2, 75), p(a2, 75)], fill=(150, 100, 60, 255), outline=(60, 50, 40, 255))
        d.polygon([p(b, 75), p(b2, 75), p(b2), p(b)], fill=(120, 80, 50, 255), outline=(60, 50, 40, 255))
    s0, s1 = lerp(B, R, 0.58), lerp(B, R, 0.92)
    d.polygon([p(s0, 215), p(s1, 215), p(s1), p(s0)], fill=(170, 120, 80, 255), outline=(60, 50, 40, 255))
    for h in (190, 140, 90, 40):
        d.line([p(s0, h), p(s1, h)], fill=(60, 50, 40, 255), width=4)
    return img


def person(item):
    w = item['w'] * S
    img = Image.new('RGBA', (w, round(w * 1.3)), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([w * 0.35, 0, w * 0.65, w * 0.3], fill=(220, 180, 150, 255), outline=(40, 30, 30, 255), width=3)
    d.rounded_rectangle([w * 0.2, w * 0.3, w * 0.8, w * 1.3], radius=w * 0.15, fill=(110, 90, 140, 255), outline=(40, 30, 30, 255), width=3)
    return img


def block(item):
    """An isometric block: a top, a left face, and a right face."""
    w = item['w'] * S
    tall = {'floor': 0.9 + 0.3 * (item['weight'] - 1), 'wall': 0.8, 'table': 0.8, 'shelf': 0.8}[item['fits']]
    top = w * 0.5
    h = round(top + w * tall * 0.6)
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    c = colour_for(item)
    mid, quarter = w / 2, top / 2
    d.polygon([(0, quarter), (mid, 0), (w - 1, quarter), (mid, top)], fill=shade(c, 1.2) + (255,), outline=(40, 30, 30, 255))
    d.polygon([(0, quarter), (mid, top), (mid, h - 1), (0, h - 1 - quarter)], fill=c + (255,), outline=(40, 30, 30, 255))
    d.polygon([(mid, top), (w - 1, quarter), (w - 1, h - 1 - quarter), (mid, h - 1)], fill=shade(c, 0.75) + (255,), outline=(40, 30, 30, 255))
    return img


def main():
    catalog = json.loads(CATALOG.read_text(encoding='utf-8'))
    art = json.loads(ART.read_text(encoding='utf-8')) if ART.exists() else {}
    OUT.mkdir(exist_ok=True)
    made = 0
    for item in catalog['items']:
        if item['id'] in art and not art[item['id']].get('standin'):
            continue
        img = shell() if item['kind'] == 'shell' else person(item) if item['kind'] == 'person' else block(item)
        path = OUT / (item['id'] + '.webp')
        img.save(path, 'WEBP', quality=82, method=6)
        art[item['id']] = {'v': hashlib.sha256(path.read_bytes()).hexdigest()[:8], 'w': img.width, 'h': img.height, 'standin': True}
        made += 1
    ART.write_text(json.dumps(dict(sorted(art.items())), indent=2) + '\n', encoding='utf-8')
    print(f'{made} stand-in pictures written to place/')


if __name__ == '__main__':
    main()
