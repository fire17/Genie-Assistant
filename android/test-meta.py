"""Run the Android Meta boundary tests without a provider or login."""
import os
from pathlib import Path
import subprocess
import tempfile
from xml.etree import ElementTree

root = Path(__file__).resolve().parent
a = '{http://schemas.android.com/apk/res/android}'
app = ElementTree.parse(root / 'AndroidManifest.xml').find('application')
login, = [row for row in app.findall('activity') if row.get(a+'name') == '.MetaLogin']
assert login.get(a+'exported') == 'false' and login.get(a+'process') == ':meta_login'
policy = (root / 'app/MetaLogin.java').read_text()
for feature in ['addJavascriptInterface', 'evaluateJavascript', 'SslErrorHandler', 'setWebContentsDebuggingEnabled']:
    assert feature not in policy
assert 'WebView.setDataDirectorySuffix' in policy and 'FLAG_SECURE' in policy
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(['javac','--release','8','-d',tmp,root/'app/MetaPolicy.java',root/'tests/MetaPolicyTest.java'],check=True)
    subprocess.run(['java','-ea','-cp',tmp,'io.akeyo.genie.qa.MetaPolicyTest'],check=True)
    sdk = Path(os.environ['ANDROID_HOME']) / 'platforms/android-35/android.jar'
    subprocess.run(['javac','--release','8','-encoding','UTF-8','-d',tmp,'-cp',sdk,
                    *sorted((root/'app').glob('Meta*.java')),root/'app/ChatMeta.java'],check=True)
