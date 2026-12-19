from io import BytesIO
from pathlib import Path
import subprocess
import tempfile
from unittest import TestCase
from unittest.mock import patch

from PIL import Image

from proof_capture import capture_png


class ProofCapture(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dest = Path(folder.name) / 'frame.png'
        data = BytesIO()
        Image.new('RGB', (4, 7), 'navy').save(data, format='PNG')
        self.png = data.getvalue()

    def test_rejects_partial_before_writing(self):
        with patch('proof_capture.subprocess.check_output',
                   side_effect=[self.png[:40], self.png[:-1], self.png]) as read, \
                patch('proof_capture.time.sleep'):
            image = capture_png(self.dest)
        self.assertEqual(read.call_count, 3)
        self.assertEqual(self.dest.read_bytes(), self.png)
        self.assertEqual(image.getpixel((0, 0)), (0, 0, 128))

    def test_repeated_bad_crc_fails(self):
        damaged = self.png[:-16] + b'\0' * 4 + self.png[-12:]
        with patch('proof_capture.subprocess.check_output', return_value=damaged) as read, \
                patch('proof_capture.time.sleep'), self.assertRaises((OSError, SyntaxError)):
            capture_png(self.dest)
        self.assertEqual(read.call_count, 3)
        self.assertFalse(self.dest.exists())

    def test_valid_frame_is_never_retried(self):
        with patch('proof_capture.subprocess.check_output', return_value=self.png) as read:
            capture_png(self.dest)
        read.assert_called_once()

    def test_disconnected_guest_fails_immediately(self):
        with patch('proof_capture.subprocess.check_output',
                   side_effect=subprocess.CalledProcessError(1, 'adb')) as read, \
                self.assertRaises(subprocess.CalledProcessError):
            capture_png(self.dest)
        read.assert_called_once()
        self.assertFalse(self.dest.exists())
