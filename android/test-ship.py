"""Exercise overlapping build completions without contacting a paired phone."""
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from ship import send_to_phone

def check():
    with tempfile.TemporaryDirectory() as root:
        gate=threading.Barrier(3,timeout=5)
        offered=[]
        def fake(command,check):
            assert command[0]=='apk2phone' and check
            offered.append(command[1])
            time.sleep(.08)
            assert offered.pop(0)==command[1] and not offered, 'Concurrent phone offer'
        def deliver(i):
            path=Path(root)/str(i)/'fixture.apk'
            path.parent.mkdir()
            gate.wait()
            send_to_phone(path)
        with patch('ship.subprocess.run',side_effect=fake) as send:
            with ThreadPoolExecutor(max_workers=3) as pool:
                list(pool.map(deliver,range(3)))
            assert send.call_count==3
        print('Three overlapping transfers completed one at a time')

if __name__=='__main__':
    check()
