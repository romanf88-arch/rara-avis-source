"""Turn raw drawings for the place game into the app's pictures.

For each catalog item with a raw drawing in art/place/raw/<id>.*, remove the plain magenta or green
background (a picture that is already see-through, as ChatGPT draws them, is kept as it is), trim to the object, scale to twice its width in scene units (at most 600 pixels), and save
place/<id>.webp. Each picture's size and a short hash for its address go into src/place/art.json.

Run from rara-avis/:
  python tools/place-key.py globe map          (these items)
  python tools/place-key.py --all              (every item that has a raw drawing)
  python tools/place-key.py --all --sheet room-1   (also write art/place/sheets/room-1.png to check by eye)
"""
import hashlib
import json
import math
import pathlib
import sys

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
CATALOG = ROOT / 'src' / 'place' / 'catalog.json'
ART = ROOT / 'src' / 'place' / 'art.json'
RAW = ROOT / 'art' / 'place' / 'raw'
SHEETS = ROOT / 'art' / 'place' / 'sheets'
OUT = ROOT / 'place'
KEYS = {'magenta': (255, 0, 255), 'green': (0, 255, 0)}
HOLE = 45    # a pixel this near the background colour is removed wherever it is
FLOOD = 60   # background pixels within this of the background colour, connected to the edges, are removed
SOLID = 140  # a rim pixel farther than this stays solid; nearer, it is partly see-through


def edge_colour(img, key):
    """The background colour as drawn: the middle value of the outer ring of pixels, when it is near the key
    colour asked for. Gemini often draws a duller magenta, such as (221, 78, 194)."""
    w, h = img.size
    px = img.load()
    ring = [px[x, y] for x in range(0, w, 4) for y in (0, 1, h - 2, h - 1)] + [px[x, y] for y in range(0, h, 4) for x in (0, 1, w - 2, w - 1)]
    mid = tuple(sorted(c[i] for c in ring)[len(ring) // 2] for i in range(3))
    return mid if math.dist(mid, key) < 160 else key


def key_out(img, key, trim=True):
    """Remove the background: the pixels near its colour that connect to the picture's edges. A colour
    inside the object that happens to be near the background (a terracotta pot on dull magenta) is kept.
    The object's outer rim fades by its distance from the background and loses the background's tint."""
    img = img.convert('RGB')
    key = edge_colour(img, key)
    w, h = img.size
    src = img.load()
    dist = [[math.dist(src[x, y], key) for x in range(w)] for y in range(h)]
    clear = [[False] * w for _ in range(h)]
    stack = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
    # Background showing through a hole in the object (inside a ring, between branches) is not connected
    # to the edges, but it is nearer the background colour than any colour the drawings use.
    for y in range(h):
        for x in range(w):
            if dist[y][x] < HOLE:
                stack.append((x, y))
    while stack:
        x, y = stack.pop()
        if clear[y][x] or dist[y][x] >= FLOOD:
            continue
        clear[y][x] = True
        if x > 0: stack.append((x - 1, y))
        if x < w - 1: stack.append((x + 1, y))
        if y > 0: stack.append((x, y - 1))
        if y < h - 1: stack.append((x, y + 1))
    out = Image.new('RGBA', img.size)
    dst = out.load()
    magenta = key[0] > 128 and key[2] > 128
    for y in range(h):
        row, drow = clear[y], dist[y]
        for x in range(w):
            if row[x]:
                dst[x, y] = (0, 0, 0, 0)
                continue
            r, g, b = src[x, y]
            rim = any(0 <= x + dx < w and 0 <= y + dy < h and clear[y + dy][x + dx] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            if rim and drow[x] < SOLID:
                a = round(255 * (drow[x] - FLOOD) / (SOLID - FLOOD))
                if magenta:
                    spill = min(r, b) - g
                    if spill > 0:
                        r, b = r - spill, b - spill
                else:
                    spill = g - max(r, b)
                    if spill > 0:
                        g -= spill
                dst[x, y] = (r, g, b, max(1, a))
            else:
                dst[x, y] = (r, g, b, 255)
    if trim:
        box = out.getchannel('A').getbbox()
        if box:
            out = out.crop(box)
    return out


def prepare(img, key):
    """A picture drawn with a see-through background (ChatGPT) is only trimmed; one drawn on a plain
    colour (Gemini) has that colour removed first."""
    if img.mode in ('RGBA', 'LA', 'P') and 'A' in img.convert('RGBA').getbands():
        rgba = img.convert('RGBA')
        w, h = rgba.size
        corners = [rgba.getpixel(p)[3] for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
        if max(corners) < 16:
            box = rgba.getchannel('A').point(lambda a: 255 if a >= 16 else 0).getbbox()
            return rgba.crop(box) if box else rgba
    return key_out(img, key)


def raw_for(item_id):
    found = sorted(p for p in RAW.glob(item_id + '.*') if p.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp'))
    return found[-1] if found else None


def save_webp(img, item_id):
    OUT.mkdir(exist_ok=True)
    path = OUT / (item_id + '.webp')
    img.save(path, 'WEBP', quality=82, method=6)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()[:8]
    return path, digest


def fit_width(img, width, cap=600):
    width = min(width, cap, img.width)
    if img.width == width:
        return img
    height = max(1, round(img.height * width / img.width))
    return img.resize((width, height), Image.LANCZOS)


def load_json(path, default):
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default


def write_art(art):
    ART.write_text(json.dumps(dict(sorted(art.items())), indent=2) + '\n', encoding='utf-8')


def contact_sheet(ids, name):
    """Every picture on a light checkerboard with its id under it."""
    SHEETS.mkdir(parents=True, exist_ok=True)
    cell_w, cell_h, cols = 220, 250, 6
    rows = max(1, math.ceil(len(ids) / cols))
    sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), (255, 255, 255))
    draw = ImageDraw.Draw(sheet)
    for i, item_id in enumerate(ids):
        x0, y0 = (i % cols) * cell_w, (i // cols) * cell_h
        for cy in range(0, 200, 10):
            for cx in range(0, 200, 10):
                if (cx // 10 + cy // 10) % 2:
                    draw.rectangle([x0 + 10 + cx, y0 + 10 + cy, x0 + 19 + cx, y0 + 19 + cy], fill=(228, 228, 228))
        pic = Image.open(OUT / (item_id + '.webp')).convert('RGBA')
        pic.thumbnail((200, 200))
        sheet.paste(pic, (x0 + 10 + (200 - pic.width) // 2, y0 + 10 + (200 - pic.height) // 2), pic)
        draw.text((x0 + 10, y0 + 220), item_id, fill=(20, 20, 20))
    path = SHEETS / (name + '.png')
    sheet.save(path)
    return path


def main(args):
    catalog = load_json(CATALOG, {'items': []})
    by_id = {item['id']: item for item in catalog['items']}
    sheet = None
    if '--sheet' in args:
        sheet = args[args.index('--sheet') + 1]
        args = args[:args.index('--sheet')] + args[args.index('--sheet') + 2:]
    ids = [i for i in by_id if raw_for(i)] if '--all' in args else args
    art = load_json(ART, {})
    done = []
    for item_id in ids:
        item = by_id.get(item_id)
        raw = raw_for(item_id)
        if not item or not raw:
            print(f'skipped {item_id}: ' + ('not in the catalog' if not item else 'no raw drawing in art/place/raw'))
            continue
        # The room itself is the whole scene, so it keeps up to 2000 pixels; a building on the street up to
        # 900, because it is seen large when zoomed in; a thing at most 600.
        if item_id == 'street-sky':  # a gradient made by tools/place-sky.py, kept as it is
            img = Image.open(raw).convert('RGBA')
        elif item_id == 'street-ground':
            # The ground reaches the picture's bottom corners, so the corner test in prepare() would not trim
            # it: crop to what is drawn, and make it solid (drawn about 2% see-through), so the sky never
            # shows through the street.
            img = Image.open(raw).convert('RGBA')
            img = img.crop(img.getchannel('A').point(lambda a: 255 if a >= 16 else 0).getbbox())
            img.putalpha(img.getchannel('A').point(lambda a: 255 if a > 200 else a))
            img = fit_width(img, 1536, 1536)
        else:
            cap = 2000 if item['kind'] == 'shell' else 900 if item['fits'] == 'plot' else 600
            img = fit_width(prepare(Image.open(raw), KEYS[item['key']]), 2 * item['w'], cap)
        _, digest = save_webp(img, item_id)
        art[item_id] = {'v': digest, 'w': img.width, 'h': img.height, 'standin': False}
        done.append(item_id)
        print(f'keyed {item_id}: {img.width} x {img.height}')
    # Pictures of items no longer in the catalog (the isometric set, the front test) are removed, so the
    # site never ships them. Their raw drawings stay in art/place/.
    for item_id in [i for i in art if i not in by_id]:
        del art[item_id]
        (OUT / (item_id + '.webp')).unlink(missing_ok=True)
        print(f'removed {item_id}: not in the catalog')
    write_art(art)
    if sheet:
        print('contact sheet:', contact_sheet(done or [i for i in by_id if (OUT / (i + '.webp')).exists()], sheet))


if __name__ == '__main__':
    main(sys.argv[1:])
