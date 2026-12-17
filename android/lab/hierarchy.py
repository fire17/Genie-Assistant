"""Read a fresh emulator UI tree even when uiautomator dies on a window transition."""
import subprocess
import time
from xml.etree import ElementTree


def hierarchy(shell, path):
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
