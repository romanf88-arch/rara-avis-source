"""Have ChatGPT draw pictures for the place game, through the Codex CLI (it uses your ChatGPT plan).

Every picture is drawn straight from the front (design Revision 2), with the small room
(art/place/raw/room.png) attached as the reference for view and style. One item at a time; each is saved
to art/place/raw/<id>.png. It stops at the first failure and says which item failed and why. Then run
tools/place-key.py, and node tools/place/make-catalog.mjs again so widths follow the new pictures.

Run from rara-avis/:
  python tools/place-draw.py globe map     (these items, drawn again if they exist)
  python tools/place-draw.py --missing     (every catalog item with no raw drawing yet)
"""
import json
import pathlib
import shutil
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
CATALOG = ROOT / 'src' / 'place' / 'catalog.json'
RAW = ROOT / 'art' / 'place' / 'raw'
WAIT_S = 600


CHATGPT_DIR = ROOT / 'art' / 'place' / 'chatgpt'
# Every picture is drawn straight from the front (design Revision 2), with the small room as the reference.
FRONT_SHELL_BRIEF = ROOT / 'tools' / 'place' / 'brief-front-shell.txt'
FRONT_THING_BRIEF = ROOT / 'tools' / 'place' / 'brief-front-thing.txt'
FRONT_ROOM = ROOT / 'art' / 'place' / 'raw' / 'room.png'
READER = ROOT / 'art' / 'place' / 'raw' / 'chair.png'  # the reader, so the floor reader is the same man


# The street (design Revision 3): drawn with the house as the reference, so buildings share its roofs and windows.
HOUSE = ROOT / 'art' / 'place' / 'raw' / 'house.png'
FLOOR_READER = ROOT / 'art' / 'place' / 'raw' / 'reader-floor.png'
STYLE = 'soft warm colours, thin dark brown outlines, the same clean hand-drawn look, the same light from the upper left'
STREET_BRIEFS = {
    'building': (
        'The attached image is a house from a set of pictures, drawn straight from the front like a dollhouse with its front wall taken away. '
        f'Draw another building for the same street, in exactly the same drawing style: {STYLE}, the same kind of windows, roof tiles, and woodwork. '
        'This building is seen from outside, with its front wall on: one flat front facade facing the viewer squarely, with no turn to either side, '
        'no perspective, and no isometric angle. Its bottom edge is one straight horizontal line where it stands on the pavement.\n\n'
        'The building: {SUBJECT}\n\n'
        'Only the building: no pavement, no ground, no people, no plants in front of it, no lettering or text anywhere, no shadow outside the building.'
    ),
    'thing': (
        'The attached image is a house from a set of pictures, drawn straight from the front. '
        'Draw one object for the street in front of it, in exactly the same view and drawing style: seen straight from the front and a little from above, '
        f'facing the viewer squarely, with no turn to either side and no isometric angle; {STYLE}. '
        'The bottom of the object (its feet, wheels, or base) sits on one straight horizontal line.\n\n'
        'The object: {SUBJECT}. One object only, alone, with nothing around it: no ground, no wall, no shadow outside the object, no text.'
    ),
    'person': (
        'The attached images are from a set of pictures drawn straight from the front: a house, and the reader who lives in it, a man in a yellow sweater. '
        f'Draw one person who walks along the street in front of the house, in exactly the same drawing style: {STYLE}. '
        'The person walks to the right and is seen exactly from the side (in profile), mid-stride, the whole body from head to feet, '
        'with the feet on one straight horizontal line.\n\n'
        'The person: {SUBJECT}. One person only, alone: no ground, no shadow, no text.'
    ),
    'ground': (
        'The attached image is a house from a set of pictures, drawn straight from the front. Draw the ground of the street it stands on, '
        f'in exactly the same view and drawing style: {STYLE}. The ground is a long strip seen straight from the front and a little from above, '
        'like the floors in the attached house. From top to bottom: a pavement of pale stone slabs, a stone kerb, and a cobbled road. '
        'The stones are small, because the strip is a long stretch of street: about 14 pavement slabs across the width of the image, '
        'and about 45 small cobbles across it in each row of the road. '
        'The strip runs the full width of the image from the left edge to the right edge, with no end at either side, and fills only the bottom '
        'third of the image. Its top edge, the back of the pavement where house fronts will stand, is one straight horizontal line. '
        'Nothing stands on it: no buildings, lamps, people, plants, or vehicles. Everything above the strip is fully transparent.'
    ),
}
STREET_TAIL = '\n\nThe background must be fully transparent (a PNG with an alpha channel).\n\nSave the image as {ID}.png in the current working folder. Then reply with the full path of the file you saved.'


def street_brief(item):
    """The brief and reference pictures for a street item, or None for the homes' items."""
    if (item.get('from') or 0) < 4:
        return None
    kind = 'ground' if item['id'] == 'street-ground' else 'person' if item['kind'] == 'person' else 'building' if item['fits'] == 'plot' else 'thing'
    prompt = ('Use your image generation tool to make one image. Do not search the web and do not write code.\n\n'
              + STREET_BRIEFS[kind].replace('{SUBJECT}', item['draw']) + STREET_TAIL.replace('{ID}', item['id']))
    refs = [HOUSE] + ([FLOOR_READER] if kind == 'person' else [])
    return prompt, refs


def draw_chatgpt(item):
    """ChatGPT through the Codex CLI. It sees the
    small room (the street: the house) as the reference for view and style and saves a PNG with a
    see-through background."""
    CHATGPT_DIR.mkdir(parents=True, exist_ok=True)
    RAW.mkdir(parents=True, exist_ok=True)
    if not FRONT_ROOM.exists():
        raise RuntimeError(f'the reference room is missing: {FRONT_ROOM}')
    street = street_brief(item)
    if street:
        prompt, refs = street
    else:
        brief = FRONT_SHELL_BRIEF if item['kind'] == 'shell' else FRONT_THING_BRIEF
        prompt = brief.read_text(encoding='utf-8').replace('{SUBJECT}', item['draw']).replace('{ID}', item['id'])
        refs = [FRONT_ROOM]
    prompt_file = CHATGPT_DIR / (item['id'] + '.txt')
    prompt_file.write_text(prompt, encoding='utf-8')
    out = CHATGPT_DIR / (item['id'] + '.png')
    if out.exists():
        out.unlink()
    began = time.time()
    extra = ['-i', str(READER)] if item['kind'] == 'reader' and READER.exists() else []
    extra = [arg for ref in refs[1:] for arg in ('-i', str(ref))] + extra
    codex = shutil.which('codex') or shutil.which('codex.cmd')
    with open(prompt_file, encoding='utf-8') as stdin, open(CHATGPT_DIR / (item['id'] + '.out'), 'w', encoding='utf-8') as so, open(CHATGPT_DIR / (item['id'] + '.err'), 'w', encoding='utf-8') as se:
        run = subprocess.run([codex, 'exec', '--skip-git-repo-check', '-s', 'workspace-write', '-c', 'windows.sandbox=unelevated',
                              '-C', str(CHATGPT_DIR), '-i', str(refs[0]), *extra, '-'], stdin=stdin, stdout=so, stderr=se, timeout=WAIT_S)
    if not out.exists():
        err = (CHATGPT_DIR / (item['id'] + '.err')).read_text(encoding='utf-8', errors='replace')
        credits = 'out of credits' in err
        tail = ' | '.join(err.strip().splitlines()[-3:])
        raise RuntimeError(('THE WORKSPACE IS OUT OF CREDITS. ' if credits else '') + f'no picture (exit {run.returncode}): {tail[-300:]}')
    for old in RAW.glob(item['id'] + '.*'):
        old.unlink()
    target = RAW / (item['id'] + '.png')
    shutil.copyfile(out, target)
    return target, round(time.time() - began), 'chatgpt'


def main(args):
    use = draw_chatgpt
    args = [a for a in args if a != '--chatgpt']
    items = json.loads(CATALOG.read_text(encoding='utf-8'))['items']
    by_id = {item['id']: item for item in items}
    if '--missing' in args:
        # The street's sky is made by tools/place-sky.py, not drawn.
        todo = [item for item in items if item['id'] != 'street-sky' and not any(RAW.glob(item['id'] + '.*'))]
    else:
        unknown = [a for a in args if a not in by_id]
        if unknown:
            sys.exit('not in the catalog: ' + ', '.join(unknown))
        todo = [by_id[a] for a in args]
    for n, item in enumerate(todo, 1):
        try:
            target, seconds, _ = use(item)
        except Exception as error:  # stop at the first failure, as the plan says
            sys.exit(f"stopped at {item['id']} ({n} of {len(todo)}): {error}")
        print(f"drew {item['id']} in {seconds} s -> {target.relative_to(ROOT)}", flush=True)
    print(f'{len(todo)} drawn')


if __name__ == '__main__':
    main(sys.argv[1:])
