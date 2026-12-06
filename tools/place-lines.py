"""Print where the dark outlines are along vertical and horizontal lines of a home picture, to measure its
rooms exactly: back wall top, floor back edge, floor front edge, windowsills, and wall edges.

Run from rara-avis/:
  python tools/place-lines.py apartment --x 0.25 0.75          (dark rows along those columns)
  python tools/place-lines.py apartment --y 0.6                (dark columns along that row)
Fractions of the picture (place/<id>.webp). Prints pixel positions of runs of dark pixels.
"""
import pathlib
import sys

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
DARK = 120


def lum(p):
    r, g, b, a = p
    return 255 if a < 128 else 0.3 * r + 0.59 * g + 0.11 * b


def runs(values):
    out, start = [], None
    for i, dark in enumerate(values + [False]):
        if dark and start is None:
            start = i
        elif not dark and start is not None:
            out.append((start, i - 1))
            start = None
    return out


def main(args):
    pic = Image.open(ROOT / 'place' / (args[0] + '.webp')).convert('RGBA')
    w, h = pic.size
    px = pic.load()
    print(f'{args[0]}: {w} x {h}')
    mode = None
    for a in args[1:]:
        if a in ('--x', '--y'):
            mode = a
            continue
        f = float(a)
        if mode == '--x':
            x = round(f * (w - 1))
            r = runs([lum(px[x, y]) < DARK for y in range(h)])
            print(f'x={x} ({f}): dark rows ' + ', '.join(f'{s}-{e}' if e > s else f'{s}' for s, e in r))
        else:
            y = round(f * (h - 1))
            r = runs([lum(px[x, y]) < DARK for x in range(w)])
            print(f'y={y} ({f}): dark cols ' + ', '.join(f'{s}-{e}' if e > s else f'{s}' for s, e in r))


if __name__ == '__main__':
    main(sys.argv[1:])
