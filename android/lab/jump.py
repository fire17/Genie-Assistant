"""Locate both chevrons on the painted Android frame, independent of the hit target."""
import time
from PIL import ImageChops, ImageStat


def jump_center(image, bottom):
    scale = image.width / 390
    pixels = image.load()
    # Sample the dark disc, both arms of both strokes, and their negative
    # space. An empty panel, an occluded icon or one arrow must not pass.
    disc = [(x, y) for x in (-10, 0, 10) for y in (-9, 0, 9) if x or y]
    marks = [(x, y - abs(x)) for x in (-4, -2, 0, 2, 4) for y in (-1, 5.5)]
    gaps = [(0, -6), (-4, -1.5), (0, 2.2), (4, -1.5)]
    best = 0
    centers = []
    for side in (29, 361):
        for x in range(round((side - 3) * scale), round((side + 3) * scale) + 1):
            for y in range(round(bottom - 52 * scale), round(bottom - 15 * scale)):
                def sample(dx, dy):
                    return pixels[x + round(dx * scale), y + round(dy * scale)]
                if any(max(abs(a-b) for a, b in zip(sample(*p), (38, 52, 57))) > 15 for p in disc):
                    continue
                if any(min(sample(*p)) > 100 for p in gaps):
                    continue
                score = sum(min(sample(*p)) > 120 for p in marks)
                if score > best:
                    best = score
                    centers.clear()
                if score == best:
                    centers.append((x, y))
    if best < 9:
        raise AssertionError(f'Expected a visible dark double chevron above history ({best}/10 marks)')
    return tuple(round(sum(axis)/len(axis)) for axis in zip(*centers))


def history_delta(before, after, top, bottom):
    # Exclude the moving wave and header. Compare only the message area.
    pad = round(before.width * 20 / 390)
    box = (0, top + pad, before.width, bottom - pad)
    diff = ImageChops.difference(before.crop(box), after.crop(box))
    return round(sum(ImageStat.Stat(diff).mean) / 3, 2)


def reveal_jump(before, top, bottom, adb, settle, capture, evidence):
    # One deliberate drag in the empty gutter of the RTL demo, clear of
    # the centered call action, photo and keyboard. No retry on failure.
    x, pad = round(before.width * .16), round((bottom - top) * .12)
    evidence['swipe'] = (x, top + pad, x, bottom - pad, 550)
    start = time.monotonic()
    adb('input', 'swipe', *map(str, evidence['swipe']))
    evidence['inputMs'] = round(1000 * (time.monotonic() - start))
    state = settle()
    panels = state['panels']
    # Native geometry is sampled at layout. Preserve the actual pixels
    # too, even if Android never published the expected overlay.
    evidence.update(native=bool(panels.get('returnJump')), typing=state['typing'],
                    geometry=panels.get('geometry'), history=state['history'])
    image = capture('jump')
    evidence['scrolled'] = history_delta(before, image, top, bottom)
    if not evidence['native']:
        raise AssertionError('Missing native jump layer')
    if not state['typing'] or not panels.get('history'):
        raise AssertionError('History or keyboard disappeared while scrolling')
    evidence['center'] = jump_center(image, bottom)
