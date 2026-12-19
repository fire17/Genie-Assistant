from unittest import TestCase
from PIL import Image, ImageDraw
from magic_line import luminous, wave_at


class MagicLine(TestCase):
    def frame(self, left=40, right=40):
        image = Image.new('RGB', (540, 80), '#26355c')
        ink = ImageDraw.Draw(image)
        ink.rectangle((0, min(left, right), 539, max(left, right)), fill='#b0acc9')
        ink.line((0, left, 120, left), fill=(120, 174, 203))
        ink.line((420, right, 539, right), fill=(197, 186, 207))
        return image

    def test_straight_and_moving(self):
        self.assertTrue(luminous(40, self.frame()))
        self.assertTrue(wave_at(self.frame(), 40))
        for left, right in ((40, 37), (37, 40)):
            image = self.frame(left, right)
            self.assertFalse(any(luminous(y, image) for y in range(34, 47)))
            self.assertTrue(wave_at(image, 40))

    def test_missing_displaced_or_disconnected(self):
        self.assertFalse(wave_at(Image.new('RGB', (540, 80), 'white'), 40))
        self.assertFalse(wave_at(self.frame(47, 47), 40))
        self.assertFalse(wave_at(self.frame(37, 43), 40))
        broken = self.frame(37, 40)
        ImageDraw.Draw(broken).line((0, 38, 539, 38), fill='black')
        self.assertFalse(wave_at(broken, 40))
        for x in (90, 450):
            single = self.frame()
            single.putpixel((x, 40), (255, 255, 255))
            self.assertFalse(wave_at(single, 40))
