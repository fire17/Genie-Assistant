"""Pixel checks for the straight Magic Line and its animated chat waveform."""


def _cyan(pixel):
    r, g, b = pixel[:3]
    return g - r > 20 and g > 160 and b > 155


def _pink(pixel):
    r, g, b = pixel[:3]
    return r - g > 9 and r > 170 and b > 145


def _bright(image, y):
    return sum(max(image.getpixel((x, y))[:3]) > 175
               for x in range(4, image.width - 4, 4)) > image.width * .21


def luminous(y, image):
    return (_cyan(image.getpixel((image.width // 6, y)))
            and _pink(image.getpixel((image.width * 5 // 6, y)))
            and _bright(image, y))


def wave_at(image, center):
    # The two coloured crests can be out of phase. Both must still lie in the
    # measured band, on a continuous bright strip at most three rows apart.
    low, high = max(0, center - 6), min(image.height - 1, center + 6)
    cyan = pink = None
    for y in range(low, high + 1):
        if not _bright(image, y):
            cyan = pink = None
            continue
        if _cyan(image.getpixel((image.width // 6, y))):
            cyan = y
        if _pink(image.getpixel((image.width * 5 // 6, y))):
            pink = y
        if cyan is not None and pink is not None and abs(cyan - pink) <= 3:
            return True
    return False
