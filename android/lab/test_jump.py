from unittest import TestCase
from unittest.mock import Mock
from PIL import Image, ImageDraw
from jump import jump_center, history_delta, reveal_jump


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

    def test_one_gutter_drag_keeps_evidence_when_native_layer_missing(self):
        before = Image.new('RGB', (540, 1170), '#000000')
        state = dict(typing=True, history=[0, 100, 393, 400],
                     panels=dict(history=True, geometry=[550, 1208, 657, 21, 1208, 48]))
        for painted in (before, self.frame(40)):
            evidence, adb, capture = {}, Mock(), Mock(return_value=painted)
            with self.assertRaisesRegex(AssertionError, 'Missing native'):
                reveal_jump(before, 137, 677, adb, lambda:state, capture, evidence)
            adb.assert_called_once_with('input', 'swipe', '86', '202', '86', '612', '550')
            capture.assert_called_once_with('jump')
            self.assertEqual(evidence['scrolled'] > 8, painted is not before)
            self.assertEqual(evidence['geometry'], state['panels']['geometry'])
            self.assertNotIn('center', evidence)

    def test_native_layer_requires_visible_chevrons_and_keyboard(self):
        before = Image.new('RGB', (540, 1170))
        state = dict(typing=True, history=[0, 100, 393, 400], panels=dict(history=True, returnJump=True))
        def run(image):
            evidence = {}
            reveal_jump(before, 137, 677, Mock(), lambda:state, lambda name:image, evidence)
            return evidence['center']
        self.assertEqual(run(self.frame(40)), jump_center(self.frame(40), 677))
        with self.assertRaisesRegex(AssertionError, 'double chevron'):
            run(self.frame(40, 1))
        state['typing'] = False
        with self.assertRaisesRegex(AssertionError, 'keyboard'):
            run(self.frame(40))
