"""Exercise the real release signer and Android verifier using a disposable identity."""
from pathlib import Path
import os
import secrets
import subprocess
import tempfile

root = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as temp:
    folder = Path(temp)
    env = dict(os.environ, GENIE_QA_PASS=secrets.token_hex(16))
    def run(*args):
        subprocess.run(args, check=True, cwd=temp, env=env)
    host = subprocess.check_output(['python3', root/'ui-host.py'])
    assert len(host) == 64 and len(bytes.fromhex(host.decode())) == 32
    (folder/'ui-host.txt').write_bytes(host)
    (folder/'index.html').write_bytes(b'<html>' + b'Genie' * 10000 + b'</html>')
    run('keytool', '-genkeypair', '-keystore', 'qa.jks', '-alias', 'qa', '-keyalg', 'RSA',
        '-keysize', '2048', '-validity', '1', '-storepass:env', 'GENIE_QA_PASS', '-dname', 'CN=Disposable')
    run('keytool', '-exportcert', '-keystore', 'qa.jks', '-alias', 'qa',
        '-storepass:env', 'GENIE_QA_PASS', '-file', 'qa.der')
    run('java', root/'SignUI.java', 'qa.jks', '.', '218', 'Genie.ui')
    run('javac', '--release', '8', '-d', '.', root/'app/UpdateFeed.java', root/'app/UiBundle.java', root/'tests/UiBundleTest.java')
    run('java', '-cp', '.', 'io.akeyo.genie.qa.UiBundleTest')
