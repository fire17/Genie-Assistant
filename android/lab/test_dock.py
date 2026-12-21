from unittest import TestCase
from unittest.mock import patch
from dock import search_dock


def view(typing, native, edge=300, contacts=True):
    return dict(panels=dict(contacts=contacts, dock=native), typing=typing,
                dock=[0, 0, 0 if typing else 390, 0], line=[0, edge, 390, 40], inbox=[0, 0, 390, edge])


class DockTransition(TestCase):
    def setUp(self):
        self.elapsed = 0
        def advance(seconds):
            self.elapsed += seconds
        clock = patch('dock.time')
        self.addCleanup(clock.stop)
        mocked = clock.start()
        mocked.monotonic.side_effect = lambda: self.elapsed
        mocked.sleep.side_effect = advance

    def test_both_layers_and_geometry_must_settle_in_both_directions(self):
        for typing in (True, False):
            last = view(typing, not typing)
            frames = iter([view(typing, typing), view(typing, not typing, 299),
                           view(typing, not typing), last])
            report = {}
            self.assertIs(search_dock(lambda: next(frames), typing, report), last)
            self.assertEqual(report['splitSamples'], 1)
            self.assertEqual(report['nativeDock'], not typing)

    def test_shared_gestures_need_a_hittable_list_and_native_header_and_search(self):
        for typing in (True, False):
            frame = view(typing, not typing, contacts=False)
            frame['panels'].update(header=True, search=True)
            frame['dragList'] = [280, 640]
            self.assertIs(search_dock(lambda: frame, typing, {}), frame)
            for wrong in [dict(dragList=[0, 0]), dict(dragList=None),
                          dict(panels={'dock': not typing}), dict(panels=dict(frame['panels'], contacts=True))]:
                with self.assertRaisesRegex(AssertionError, 'did not settle'):
                    search_dock(lambda: dict(frame, **wrong), typing, {})

    def test_stale_or_missing_targets_fail(self):
        for typing in (True, False):
            with self.assertRaisesRegex(AssertionError, 'out of sync'):
                search_dock(lambda: view(typing, typing), typing, {})

    def test_missing_native_scene_cannot_pass_as_hidden(self):
        with self.assertRaisesRegex(AssertionError, 'did not settle'):
            search_dock(lambda: view(True, False, contacts=False), True, {})
