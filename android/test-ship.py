"""Exercise overlapping build completions without contacting a paired phone."""
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from ship import QA_CERT, main, send_to_phone

def cleanup_test():
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp).resolve()
        runs=[]
        def download(*args):
            directory=Path(args[-1])
            assert args[:3]==('run','download','42')
            apk=directory/'Genie-arm64.apk'
            apk.write_bytes(b'synthetic')
            runs.append(apk)
        def transfer(apk):
            assert apk==runs[-1] and apk.read_bytes()==b'synthetic'
        signature='Signer #1 certificate SHA-256 digest: '+QA_CERT
        manifest="package: name='io.akeyo.genie.qa' versionCode='23'\nnative-code: 'arm64-v8a'"
        argv=['ship.py','--run','42','--dest',temp,'--phone']
        with patch('sys.argv',argv),patch.dict('os.environ',ANDROID_HOME=temp), \
            patch('ship.gh',side_effect=download),patch('ship.wait_for_build',return_value={'run_number':23}), \
            patch('ship.subprocess.check_output',side_effect=[signature,manifest]*3+['bad signature']), \
            patch('ship.send_to_phone',side_effect=transfer) as send:
            main()
            assert not list(root.iterdir())
            argv.append('--keep-apk')
            main()
            manual=runs[-1]
            assert manual.is_file() and manual.parent==root/'42'
            argv.pop()
            send.side_effect=RuntimeError('offline')
            try:main()
            except RuntimeError as err:assert str(err)=='offline'
            else:raise AssertionError('transfer failure was hidden')
            try:main()
            except SystemExit as err:assert 'certificate' in str(err)
            else:raise AssertionError('invalid APK was accepted')
            assert list(root.iterdir())==[manual.parent] and manual.read_bytes()==b'synthetic'
            assert send.call_count==3 and len(set(runs))==4
    print('Phone staging cleared on success, transfer failure and invalid signature. Explicit download preserved.')

def check():
    cleanup_test()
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
