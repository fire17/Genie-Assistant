"""Read a fresh emulator UI tree even when uiautomator dies on a window transition."""
import base64
import json
import os
import subprocess
import time
from xml.etree import ElementTree


def hierarchy(shell, path):
    # Only the disposable pre-session emulator has this fixture. Android's
    # own settings and share chooser still use the regular UI Automator tree.
    if os.environ.get("GENIE_GUEST_TEST")=="1":
        result=shell('am','instrument','-w','-r','io.akeyo.genie.lab/.Layout')
        for line in result.splitlines():
            if line.startswith('INSTRUMENTATION_RESULT: layout='):
                data=json.loads(base64.b64decode(line.split('=',1)[1]))
                if data:return data
    for attempt in range(4):
        if attempt:
            time.sleep(1)
        # Some Android images exit successfully without replacing a stale file.
        shell('rm','-f',path)
        try:
            shell('uiautomator','dump',path)
            xml=shell('cat',path)
            nodes=list(ElementTree.fromstring(xml).iter('node'))
            if any(node.get('text') for node in nodes):
                return nodes
        except (subprocess.CalledProcessError, ElementTree.ParseError):
            continue
        finally:
            shell('rm','-f',path)
    raise RuntimeError('Android view hierarchy unavailable')
