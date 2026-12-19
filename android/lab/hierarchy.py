"""Read a fresh emulator UI tree even when uiautomator dies on a window transition."""
import base64
import json
import os
import subprocess
import time
from xml.etree import ElementTree


def hierarchy(shell, path):
    for attempt in range(4):
        if attempt:
            time.sleep(1)
        # The foreground package can change between the first observation
        # and an idle timeout. A moving WebView needs the guest reader on
        # every retry. Android settings still use a fresh UI Automator dump.
        if os.environ.get("GENIE_GUEST_TEST")=="1":
            result=shell('am','instrument','-w','-r','io.akeyo.genie.lab/.Layout')
            for line in result.splitlines():
                if line.startswith('INSTRUMENTATION_RESULT: layout='):
                    data=json.loads(base64.b64decode(line.split('=',1)[1]))
                    if data:return data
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
