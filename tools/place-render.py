"""Draws the JSON from tools/place-render.mjs with the real pictures. Run: python tools/place-render.py list.json out.png"""
import json, sys, pathlib
from PIL import Image, ImageOps
ROOT = pathlib.Path(__file__).resolve().parent.parent
data = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
W, H = data['width'], data['height']
out = Image.new('RGBA', (W, H), (230, 236, 249, 255))
for e in data['list']:
    path = ROOT / 'place' / (e['item'] + '.webp')
    if not path.exists():
        continue
    pic = Image.open(path).convert('RGBA').resize((max(1, round(e['w'])), max(1, round(e['h']))), Image.LANCZOS)
    if e.get('flip'):
        pic = ImageOps.mirror(pic)
    out.alpha_composite(pic, (round(e['x']), round(e['y'])))
out.convert('RGB').save(sys.argv[2])
print('packed', data['packed'], 'words waiting', data['waiting'])
