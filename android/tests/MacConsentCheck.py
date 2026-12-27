"""Offline Android consent and compatibility checks."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

android = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as out:
    subprocess.run(['javac', '--release', '8', '-d', out, str(android/'app/MacWire.java'),
                    str(android/'app/MacInboxConsent.java'), str(android/'app/MacReplies.java'),
                    str(android/'app/MacPhotoQuery.java'), str(android/'tests/MacPhotoQueryTest.java'),
                    str(android/'tests/MacPortraitTest.java'), str(android/'tests/MacMediaPreviewTest.java'), str(android/'tests/MacClipPartsTest.java'),
                    str(android/'tests/MacRepliesTest.java'), str(android/'tests/MacConsentTest.java')], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacConsentTest'], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacRepliesTest'], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacPhotoQueryTest'], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacMediaPreviewTest'], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacPortraitTest'], check=True)
    subprocess.run(['java', '-Xmx64m', '-cp', out, 'io.akeyo.genie.qa.MacClipPartsTest'], check=True)
