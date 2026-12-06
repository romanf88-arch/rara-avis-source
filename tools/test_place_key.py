"""Checks the background removal in place-key.py on a made-up picture. Run: python tools/test_place_key.py"""
import importlib.util
import pathlib

from PIL import Image

spec = importlib.util.spec_from_file_location('place_key', pathlib.Path(__file__).with_name('place-key.py'))
place_key = importlib.util.module_from_spec(spec)
spec.loader.exec_module(place_key)

MAGENTA = (255, 0, 255)


def made_up():
    """A 200 by 200 magenta picture with a 60 by 60 blue square and a one-pixel pinkish edge around it."""
    img = Image.new('RGB', (200, 200), MAGENTA)
    for x in range(69, 131):
        for y in range(69, 131):
            img.putpixel((x, y), (200, 60, 200))
    for x in range(70, 130):
        for y in range(70, 130):
            img.putpixel((x, y), (30, 60, 200))
    return img


def test_background_goes_and_the_object_stays():
    out = place_key.key_out(made_up(), MAGENTA, trim=False)
    assert out.mode == 'RGBA'
    assert out.getpixel((0, 0))[3] == 0, 'a corner is see-through'
    assert out.getpixel((100, 100)) == (30, 60, 200, 255), 'the middle keeps its colour'


def test_the_edge_loses_its_magenta():
    out = place_key.key_out(made_up(), MAGENTA, trim=False)
    r, g, b, a = out.getpixel((69, 100))
    assert 0 < a < 255, f'the edge is partly see-through, alpha {a}'
    assert min(r, b) - g <= 0.3 * 140, f'the edge kept its magenta: {(r, g, b)}'


def test_the_picture_is_trimmed_to_the_object():
    out = place_key.key_out(made_up(), MAGENTA)
    w, h = out.size
    assert 60 <= w <= 62 and 60 <= h <= 62, f'trimmed to {w} by {h}'


def test_green_works_the_same_way():
    img = Image.new('RGB', (50, 50), (0, 255, 0))
    for x in range(20, 30):
        for y in range(20, 30):
            img.putpixel((x, y), (180, 40, 160))
    out = place_key.key_out(img, (0, 255, 0))
    assert out.size == (10, 10)
    assert out.getpixel((5, 5)) == (180, 40, 160, 255)


def test_a_duller_background_is_found_from_the_edges():
    img = Image.new('RGB', (80, 80), (221, 78, 194))
    for x in range(30, 50):
        for y in range(30, 50):
            img.putpixel((x, y), (40, 120, 60))
    out = place_key.key_out(img, MAGENTA)
    assert out.size == (20, 20), f'trimmed to {out.size}'
    assert out.getpixel((10, 10)) == (40, 120, 60, 255)


def test_a_colour_inside_the_object_near_the_background_is_kept():
    img = Image.new('RGB', (80, 80), (221, 78, 194))
    for x in range(20, 60):
        for y in range(20, 60):
            img.putpixel((x, y), (220, 140, 120))  # a terracotta pot, about 96 from this background
    out = place_key.key_out(img, MAGENTA)
    assert out.size == (40, 40), f'trimmed to {out.size}'
    assert out.getpixel((20, 20)) == (220, 140, 120, 255), 'the inside of the pot stays solid'


def test_background_showing_through_a_hole_in_the_object_is_removed():
    img = Image.new('RGB', (80, 80), (230, 60, 220))
    for x in range(20, 60):
        for y in range(20, 60):
            inside = 30 <= x < 50 and 30 <= y < 50
            img.putpixel((x, y), (235, 55, 225) if inside else (60, 40, 30))  # a ring around a hole
    out = place_key.key_out(img, MAGENTA, trim=False)
    assert out.getpixel((40, 40))[3] == 0, 'the hole is see-through'
    assert out.getpixel((22, 40)) == (60, 40, 30, 255), 'the ring stays solid'


def test_a_picture_that_is_already_transparent_is_only_trimmed():
    img = Image.new('RGBA', (60, 60), (0, 0, 0, 0))
    for x in range(10, 30):
        for y in range(20, 50):
            img.putpixel((x, y), (255, 0, 255, 255))  # a magenta object must survive: no keying here
    out = place_key.prepare(img, MAGENTA)
    assert out.size == (20, 30), f'trimmed to {out.size}'
    assert out.getpixel((5, 5)) == (255, 0, 255, 255)


def test_a_drawn_picture_is_keyed():
    out = place_key.prepare(made_up(), MAGENTA)
    assert 60 <= out.size[0] <= 62


if __name__ == '__main__':
    tests = [value for name, value in sorted(globals().items()) if name.startswith('test_')]
    for fn in tests:
        fn()
        print('ok', fn.__name__)
    print(f'{len(tests)} passed')
