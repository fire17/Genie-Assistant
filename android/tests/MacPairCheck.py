"""Check the camera entry and real parser without a Mac, account or network."""
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
import subprocess

android = Path(__file__).resolve().parents[1]
ns = '{http://schemas.android.com/apk/res/android}'
app = ElementTree.parse(android / 'AndroidManifest.xml').getroot().find('application')
activities = {a.get(ns+'name'): a for a in app.findall('activity')}
for name in ('.MacPairActivity$Settings', '.MacPhotoViewer'):
    assert activities[name].get(ns+'exported') == 'false'
entry = activities['.MacPairActivity']
assert entry.get(ns+'exported') == 'true'
assert {'orientation', 'screenSize'} <= set(entry.get(ns+'configChanges').split('|'))
intent = entry.find('intent-filter')
assert intent.find('action').get(ns+'name') == 'android.intent.action.VIEW'
assert {c.get(ns+'name') for c in intent.findall('category')} == {
    'android.intent.category.DEFAULT', 'android.intent.category.BROWSABLE'}
assert {(d.get(ns+'scheme'), d.get(ns+'host'), d.get(ns+'pathPrefix'))
        for d in intent.findall('data')} == {('genie-mac', 'connect', '/v1/'), ('genie-mac', 'connect', '/v2/'), ('genie-mac', 'connect', '/v3/')}

with TemporaryDirectory() as out:
    src = Path(out) / 'MacCameraTest.java'
    src.write_text('''
package io.akeyo.genie.qa;
public class MacCameraTest {
    public static void main(String[] args) throws Exception {
        String key = MacWire.newKey(), pin = "a".repeat(64);
        String root = "genie-mac://connect/";
        String lan = root + "v1/192.168.1.2/54321/" + pin;
        String remote = root + "v2/" + pin;
        if (new MacWire(lan, key).remote() || !new MacWire(remote, key).remote())
            throw new AssertionError();
        for (String invalid : new String[]{
                remote + "?extra", remote + "#extra", remote + "/", remote.substring(0, remote.length()-1),
                remote.replace("connect", "other"), remote.replace("v2", "v3"), remote.replace("a", "A"),
                lan.replace("192.168.1.2", "127.0.0.1"), lan.replace("192.168.1.2", "8.8.8.8"),
                lan.replace("54321", "65536"), lan.replace("54321", "80")}) {
            try { new MacWire(invalid, key); throw new AssertionError(); }
            catch (java.io.IOException expected) {}
        }
    }
}
''', encoding='utf-8')
    subprocess.run(['javac', '-d', out, str(android/'app/MacWire.java'),
                    str(android/'app/MacPairApproval.java'),
                    str(android/'app/MacInboxConsent.java'),
                    str(android/'app/MacInboxTransfer.java'),
                    str(android/'tests/MacInboxTransferTest.java'),
                    str(android/'tests/MacHistoryTransferTest.java'),
                    str(android/'tests/MacPairApprovalTest.java'), str(src)], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacCameraTest'], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacPairApprovalTest'], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacInboxTransferTest'], check=True)
    subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.MacHistoryTransferTest'], check=True)
print('Mac text history, snapshot transport, camera routes, private settings, QR parser, direct and two-sided approval passed')
