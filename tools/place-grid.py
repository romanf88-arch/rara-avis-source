"""Draw a 5% grid over place pictures, to measure where held things stand (holds) and where spots go.

Run from rara-avis/:  python tools/place-grid.py desk bookshelf     (writes art/place/sheets/grid-<id>.png)
Lines every 5%; the darker lines every 10% are labelled with their fraction.
"""
import pathlib
import sys

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent


def grid(item_id, longest=900):
    pic = Image.open(ROOT / 'place' / (item_id + '.webp')).convert('RGBA')
    scale = longest / max(pic.size)
    pic = pic.resize((round(pic.width * scale), round(pic.height * scale)), Image.LANCZOS)
    pad = 40
    sheet = Image.new('RGBA', (pic.width + 2 * pad, pic.height + 2 * pad), (255, 255, 255, 255))
    sheet.alpha_composite(pic, (pad, pad))
    draw = ImageDraw.Draw(sheet)
    for i in range(21):
        f = i / 20
        strong = i % 2 == 0
        colour = (0, 120, 255, 255) if strong else (0, 200, 255, 160)
        x = pad + f * pic.width
        y = pad + f * pic.height
        draw.line([(x, pad), (x, pad + pic.height)], fill=colour, width=1)
        draw.line([(pad, y), (pad + pic.width, y)], fill=colour, width=1)
        if strong:
            draw.text((x - 8, 4), f'{f:.1f}', fill=(0, 0, 0, 255))
            draw.text((2, y - 6), f'{f:.1f}', fill=(0, 0, 0, 255))
    out = ROOT / 'art' / 'place' / 'sheets' / f'grid-{item_id}.png'
    sheet.convert('RGB').save(out)
    return out


if __name__ == '__main__':
    for item_id in sys.argv[1:]:
        print(grid(item_id))
