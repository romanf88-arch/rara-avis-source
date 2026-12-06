"""Draw each home's spot boxes (from tools/place-boxes.mjs) on its picture: art/place/sheets/boxes-<home>.png.
Red: tall things; orange: low things and furniture; blue: wall; green: sills, counters, and word spots.
A design aid for setting spots, not proof of how the app looks.
"""
import json
import pathlib

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
COLOURS = {'big': (220, 30, 30), 'shelf': (220, 30, 30), 'wall': (30, 80, 230), 'top': (20, 150, 60), 'word': (20, 150, 60), 'rug': (150, 0, 150)}
for home in json.loads((ROOT / 'art' / 'place' / 'sheets' / 'boxes.json').read_text(encoding='utf-8')):
    pic = Image.open(ROOT / 'place' / (home['shell'] + '.webp')).convert('RGBA')
    k = pic.width / home['width']
    sheet = Image.new('RGBA', pic.size, (255, 255, 255, 255))
    sheet.alpha_composite(pic)
    draw = ImageDraw.Draw(sheet)
    for room in home['rooms']:
        draw.line([(room['x0'] * k, room['back'] * k), (room['x1'] * k, room['back'] * k)], fill=(0, 0, 0, 255), width=1)
    for b in home['boxes']:
        colour = COLOURS.get(b['kind'], (230, 130, 0))
        draw.rectangle([b['x0'] * k, b['y0'] * k, b['x1'] * k, b['y1'] * k], outline=colour + (255,), width=3)
        draw.text((b['x0'] * k + 4, b['y0'] * k + 3), b['id'], fill=colour + (255,))
    out = ROOT / 'art' / 'place' / 'sheets' / f"boxes-{home['shell']}.png"
    sheet.convert('RGB').save(out)
    print(out)
