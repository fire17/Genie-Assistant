"""Exercise overlapping build completions without contacting a paired phone."""
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from ship import QA_CERT, main, send_to_phone, download_apk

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

def availability_test():
    missing=subprocess.CalledProcessError(1,'gh',stderr='error downloading artifact: HTTP 404: Not Found')
    denied=subprocess.CalledProcessError(1,'gh',stderr='HTTP 403: Forbidden')
    with patch('ship.time.sleep') as delay,patch('ship.subprocess.check_output',side_effect=[missing,'ok']) as fetch:
        assert download_apk('42','Genie-APK-arm64','stage')=='ok'
        delay.assert_called_once_with(1)
        assert fetch.call_count==2 and fetch.call_args_list[0]==fetch.call_args_list[1]
        assert fetch.call_args.kwargs['stderr']==subprocess.PIPE
    for failure,attempts in ((missing,5),(denied,1)):
        with patch('ship.time.sleep') as delay,patch('ship.gh',side_effect=failure) as fetch:
            try:download_apk('42','Genie-APK-arm64','stage')
            except subprocess.CalledProcessError as error:assert error is failure
            else:raise AssertionError('missing archive accepted')
            assert fetch.call_count==attempts and delay.call_count==attempts-1
    print('Newly listed archive retries are bounded, keep the same build and preserve permission errors')

def check():
    availability_test()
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
