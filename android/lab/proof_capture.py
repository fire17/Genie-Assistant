"""Capture synthetic lab evidence without accepting partial ADB transfers."""
from io import BytesIO
import subprocess
import time

from PIL import Image

# A complete screencap PNG must include the final, zero-length IEND chunk.
END = b'\0\0\0\0IEND\xaeB\x60\x82'


def capture_png(path):
    """Retry only malformed image bytes, never a UI assertion or ADB failure."""
    for attempt in range(3):
        data = subprocess.check_output(['adb', 'exec-out', 'screencap', '-p'], timeout=10)
        try:
            if not data.endswith(END):
                raise OSError('Incomplete PNG from adb screencap')
            with Image.open(BytesIO(data), formats=['PNG']) as image:
                image.verify()
            with Image.open(BytesIO(data), formats=['PNG']) as image:
                pixels = image.convert('RGB')
        except (OSError, SyntaxError):
            if attempt == 2:
                raise
            print('Incomplete emulator screenshot, recapturing', path.name, flush=True)
            time.sleep(.12)
            continue
        path.write_bytes(data)
        return pixels
