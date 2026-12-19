from unittest import TestCase
from PIL import Image, ImageDraw
from jump import jump_center, history_delta


class NativeJump(TestCase):
    def frame(self, x, strokes=2):
        image = Image.new('RGB', (540, 1170), '#26355c')
        ink = ImageDraw.Draw(image)
        ink.ellipse((x-23, 620, x+23, 666), fill='#263439')
        for y in (642, 651)[:strokes]:
            ink.line([(x-7, y-7), (x, y), (x+7, y-7)], fill='#b5c0c5', width=4)
        return image

    def test_both_sides(self):
        for x in (40, 500):
            center = jump_center(self.frame(x), 677)
            self.assertLessEqual(abs(center[0]-x), 1)
            self.assertLessEqual(abs(center[1]-643), 1)

    def test_incomplete_button(self):
        for arrows in (0, 1):
            with self.assertRaises(AssertionError):
                jump_center(self.frame(40, arrows), 677)
        hidden = self.frame(40)
        ImageDraw.Draw(hidden).rectangle((0, 646, 120, 700), fill='#a0daff')
        with self.assertRaises(AssertionError):
            jump_center(hidden, 677)

    def test_compare_only_messages(self):
        base = self.frame(40)
        edited = base.copy()
        ink = ImageDraw.Draw(edited)
        ink.rectangle((0, 677, 539, 1169), fill='#ffffff')
        self.assertEqual(history_delta(base, edited, 137, 677), 0)
        ink.rectangle((0, 280, 539, 400), fill='#ffffff')
        self.assertGreater(history_delta(base, edited, 137, 677), 8)
