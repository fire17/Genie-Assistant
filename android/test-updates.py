"""Offline update checks. No production signing key, phone, repository writes or network."""
from pathlib import Path
import gzip
import hashlib
import os
import ssl
import struct
import subprocess
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from unittest.mock import patch
import publish_updates as updates

ROOT = Path(__file__).resolve().parent


def digest(data):
    return 'sha256:'+hashlib.sha256(data).hexdigest()


class Channel(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for folder, name in [('arm64', 'Genie-arm64.apk'), ('universal', 'Genie.apk'), ('ui', 'Genie.ui')]:
            (self.root/folder).mkdir()
            (self.root/folder/name).write_bytes(folder.encode())
        self.assets = {'Genie-8.apk': b'8', 'Genie-9.apk': b'9', 'Genie-8.ui': b'8', 'Genie-9.ui': b'9',
                       'update.txt': b'prior', 'other': b'other'}
        self.ops = []
        self.fault = ''
        self.corrupt = ''
        self.probe = self.enterContext(patch.object(updates, 'check_channel'))

    def release(self):
        return {name: {'digest': digest(data)} for name, data in self.assets.items()}

    def github(self, command, op, tag, *args):
        self.assertEqual((command, tag), ('release', 'genie-qa'))
        if op == 'download':
            (Path(args[-1])/'update.txt').write_bytes(self.assets['update.txt'])
        elif op == 'upload':
            path = Path(args[0])
            self.ops.append(path.name)
            if '--clobber' in args:
                self.assets.pop(path.name, None)
            if self.fault == path.name:
                self.fault = ''
                raise subprocess.CalledProcessError(1, 'upload')
            self.assets[path.name] = b'corrupt' if self.corrupt == path.name else path.read_bytes()
        elif op == 'delete-asset':
            del self.assets[args[0]]
        else:
            self.fail('Unexpected operation')

    def publish(self, tested_apk=hashlib.sha256(b'universal').hexdigest(), *, checks=None):
        def verify(apk, version, arm64):
            return hashlib.sha256(apk.read_bytes()).hexdigest(), 'test'
        def verify_ui(ui, version, cert, apks):
            self.assertEqual((version, cert, len(apks)), (10, 'test', 2))
            return hashlib.sha256(ui.read_bytes()).hexdigest()
        with patch.object(updates, 'gh', self.github), patch.object(updates, 'release', self.release), \
                patch.object(updates, 'verify', verify), patch.object(updates, 'verify_ui', verify_ui):
            updates.publish(self.root, 10, tested_apk, checks=checks)

    def test_checks_changed_during_download(self):
        with patch.object(updates, 'recheck', side_effect=ValueError('superseded')), \
                self.assertRaisesRegex(ValueError, 'superseded'):
            self.publish(checks=('revision', 'approval'))
        self.assertFalse(self.ops)

    def test_checks_changed_while_staging(self):
        with patch.object(updates, 'recheck', side_effect=[None, ValueError('superseded')]) as gate, \
                self.assertRaisesRegex(ValueError, 'superseded'):
            self.publish(checks=('revision', 'approval'))
        gate.assert_called_with('revision', 'approval')
        self.assertEqual(self.ops, ['Genie-10-arm64.apk', 'Genie-10.apk', 'Genie-10.ui'])
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_lab_exercised_different_bytes(self):
        with self.assertRaisesRegex(ValueError, 'device lab'):
            self.publish(hashlib.sha256(b'another attempt').hexdigest())
        self.assertFalse(self.ops)
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_no_lab_result(self):
        with self.assertRaisesRegex(ValueError, 'device lab'):
            self.publish('')
        self.assertFalse(self.ops)

    def test_only_full_automatic_device_lab_can_publish(self):
        workflows = ROOT.parent/'.github/workflows'
        lab = workflows/'android-lab.yml'
        publishers = [file for file in workflows.glob('*.y*ml') if 'android/publish_updates.py' in file.read_text()]
        self.assertEqual(publishers, [lab])
        device, publisher = lab.read_text().split('\n  publish:\n')
        self.assertNotIn('contents: write', device)
        self.assertIn('needs: device', publisher)
        self.assertIn('tested_apk: ${{ steps.proof.outputs.apk }}', device)
        self.assertIn('.apkSha256', device)
        self.assertIn("inputs.ticket && '0' || inputs.agent_only && 'only' || '1'", device)
        guard = publisher.split('if: >-')[1].split('runs-on:')[0]
        self.assertNotIn('||', guard)
        checks = {clause.strip() for clause in guard.split('&&')}
        self.assertTrue({
            "needs.device.result == 'success'",
            "github.event_name == 'workflow_run'",
            "github.repository == 'fire17/Genie-Assistant'",
            "github.event.repository.private == false",
            "github.ref == 'refs/heads/main'",
            "github.event.workflow_run.actor.login == github.repository_owner",
            "github.event.workflow_run.conclusion == 'success'",
            "github.event.workflow_run.event == 'push'",
            "github.event.workflow_run.head_repository.full_name == github.repository",
            "github.event.workflow_run.head_branch == 'main'",
            "github.event.workflow_run.path == '.github/workflows/android-build.yml'"
        } <= checks)
        self.assertEqual(publisher.count('run-id: ${{ github.event.workflow_run.id }}'), 3)
        self.assertNotIn('promotion_checks.py', device)
        self.assertIn('ref: ${{ github.sha }}', publisher)
        self.assertIn('BUILD_SHA: ${{ github.event.workflow_run.head_sha }}', publisher)
        self.assertIn('CHECKS_APPROVAL: ${{ steps.checks.outputs.approval }}', publisher)
        self.assertLess(publisher.index('promotion_checks.py'), publisher.index('actions/download-artifact'))
        self.assertIn('.head_sha==$sha', publisher)
        self.assertIn('TESTED_APK: ${{ needs.device.outputs.tested_apk }}', publisher)
        self.assertLess(publisher.index('.run_attempt==$attempt'), publisher.index('android/publish_updates.py'))
        self.assertIn('"$VERSION" "$TESTED_APK"', publisher)

    def test_publication(self):
        self.publish()
        self.assertEqual(self.ops, ['Genie-10-arm64.apk', 'Genie-10.apk', 'Genie-10.ui', 'update.txt'])
        self.assertEqual(self.assets['update.txt'].decode(),
                         'qa1 10 5 '+digest(b'arm64')[7:]+' 9 '+digest(b'universal')[7:]+'\n')
        self.assertEqual(set(self.assets), set(self.ops) | {'Genie-9.apk', 'Genie-9.ui', 'other'})

    def test_anonymous_checks_guard_both_sides_of_the_switch(self):
        def staged(feed, ui, ui_digest):
            self.assertEqual(self.assets['update.txt'], b'prior')
            self.assertEqual((ui.name, ui_digest), ('Genie-10.ui', digest(b'ui')[7:]))
            self.assertEqual(self.assets[ui.name], ui.read_bytes())
            self.assertIn('Genie-10.apk', self.assets)
            self.assertIn('Genie-10-arm64.apk', self.assets)
            self.assertTrue(feed.read_text().startswith('qa1 10 '))
        def published(feed):
            self.assertEqual(self.assets['update.txt'], feed.read_bytes())
            self.assertIn('Genie-8.apk', self.assets)
        self.probe.check_assets.side_effect = staged
        self.probe.check_feed.side_effect = published
        self.publish()
        self.probe.check_assets.assert_called_once()
        self.probe.check_feed.assert_called_once()

    def test_private_only_asset_never_advances_feed(self):
        self.probe.check_assets.side_effect = OSError('unavailable')
        with self.assertRaises(OSError):
            self.publish()
        self.assertEqual(self.assets['update.txt'], b'prior')
        self.assertIn('Genie-8.apk', self.assets)
        self.probe.check_feed.assert_not_called()

    def test_unconfirmed_feed_retains_previous_downloads(self):
        self.probe.check_feed.side_effect = OSError('stale')
        with self.assertRaises(OSError):
            self.publish()
        self.assertIn('Genie-8.apk', self.assets)
        self.assertIn('Genie-9.apk', self.assets)

    def test_retry_does_not_clobber_an_identical_feed(self):
        self.assets['update.txt'] = ('qa1 10 5 '+digest(b'arm64')[7:]+' 9 '+digest(b'universal')[7:]+'\n').encode()
        self.publish()
        self.assertNotIn('update.txt', self.ops)
        self.probe.check_feed.assert_called_once()

    def test_existing_advertised_version_cannot_be_rebound(self):
        old = b'qa1 10 1 '+b'0'*64+b' 1 '+b'1'*64+b'\n'
        self.assets['update.txt'] = old
        with self.assertRaisesRegex(ValueError, 'advertised version'):
            self.publish()
        self.assertEqual(self.assets['update.txt'], old)
        self.probe.check_feed.assert_not_called()

    def test_skipped_candidate_does_not_evict_previous_release(self):
        self.assets['update.txt'] = ('qa1 8 1 '+digest(b'8')[7:]+' 1 '+digest(b'8')[7:]+'\n').encode()
        self.publish()
        self.assertIn('Genie-8.apk', self.assets)
        self.assertIn('Genie-8.ui', self.assets)
        self.assertNotIn('Genie-9.apk', self.assets)

    def test_temporary_cleanup_failure_rechecks_and_retries(self):
        before = self.release()
        with patch.object(updates, 'gh', side_effect=[subprocess.CalledProcessError(1, 'delete'), '', '']) as gh, \
                patch.object(updates, 'release', self.release), patch.object(updates.time, 'sleep'):
            updates.prune(before, {9}, digest(b'prior'))
        self.assertEqual([call.args[3] for call in gh.call_args_list], ['Genie-8.apk', 'Genie-8.apk', 'Genie-8.ui'])

    def test_delete_can_succeed_despite_timeout(self):
        before = self.release()
        self.assets.pop('Genie-8.apk')
        with patch.object(updates, 'gh', side_effect=[subprocess.TimeoutExpired('delete', 1), '']) as gh, \
                patch.object(updates, 'release', self.release), patch.object(updates.time, 'sleep'):
            updates.prune(before, {9}, digest(b'prior'))
        self.assertEqual([call.args[3] for call in gh.call_args_list], ['Genie-8.apk', 'Genie-8.ui'])

    def test_cleanup_failure_does_not_delete_after_a_channel_change(self):
        before = self.release()
        self.assets['update.txt'] = b'new channel'
        with patch.object(updates, 'gh', side_effect=subprocess.TimeoutExpired('delete', 1)) as gh, \
                patch.object(updates, 'release', self.release), patch.object(updates.time, 'sleep'), \
                patch('builtins.print') as warning:
            updates.prune(before, {9}, digest(b'prior'))
        gh.assert_called_once()
        warning.assert_called_once()

    def test_persistent_cleanup_failure_preserves_live_channel(self):
        with patch.object(updates, 'gh', side_effect=subprocess.CalledProcessError(1, 'delete')) as gh, \
                patch.object(updates, 'release', self.release), patch.object(updates.time, 'sleep'), \
                patch('builtins.print') as warning:
            updates.prune(self.release(), {9}, digest(b'prior'))
        self.assertEqual(gh.call_count, 3)
        warning.assert_called_once()
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_stale(self):
        self.assets['Genie-11-arm64.apk'] = b'11'
        self.publish()
        self.assertFalse(self.ops)

    def test_no_replacement(self):
        self.assets['Genie-10-arm64.apk'] = b'other'
        with self.assertRaises(ValueError):
            self.publish()
        self.assertFalse(self.ops)

    def test_no_ui_replacement(self):
        self.assets['Genie-10.ui'] = b'other'
        with self.assertRaises(ValueError):
            self.publish()
        self.assertFalse(self.ops)

    def test_bad_ui_download_digest(self):
        self.corrupt = 'Genie-10.ui'
        with self.assertRaises(ValueError):
            self.publish()
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_interrupted_ui_upload(self):
        self.fault = 'Genie-10.ui'
        with self.assertRaises(subprocess.CalledProcessError):
            self.publish()
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_partial(self):
        self.fault = 'Genie-10.apk'
        with self.assertRaises(subprocess.CalledProcessError):
            self.publish()
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_restore(self):
        self.fault = 'update.txt'
        with self.assertRaises(subprocess.CalledProcessError):
            self.publish()
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_signer_and_package(self):
        path = self.root/'arm64/Genie-arm64.apk'
        pin = hashlib.sha256(b'synthetic').hexdigest()
        pem = ssl.DER_cert_to_PEM_cert(b'synthetic').strip()
        cert = 'Signer #1 certificate SHA-256 digest: '+pin+'\n'+pem
        info = "package: name='io.akeyo.genie.qa' versionCode='10' versionName='QA'\nnative-code: 'arm64-v8a'"
        def check(signature, manifest):
            with patch.dict(os.environ, ANDROID_HOME='sdk'), patch.object(updates, 'QA_CERT', pin), \
                    patch.object(subprocess, 'check_output', side_effect=[signature, manifest]):
                return updates.verify(path, 10, True)
        self.assertEqual(check(cert, info), (digest(b'arm64')[7:], pem))
        for bad, invalid in [(cert.replace(pin, pin+'x'), info), (cert+'\n'+cert, info),
                             (cert.replace(pem, ssl.DER_cert_to_PEM_cert(b'other')), info),
                             (cert, info.replace('qa', 'other')),
                             (cert, info.replace('10', '11')), (cert, info.replace('arm64-v8a', 'x86'))]:
            with self.assertRaises(ValueError):
                check(bad, invalid)

    def test_signed_ui(self):
        key, cert = self.root/'test.key', self.root/'test.crt'
        subprocess.run(['openssl', 'req', '-newkey', 'rsa:2048', '-nodes', '-x509', '-days', '1',
                        '-subj', '/CN=TemporaryTest', '-keyout', key, '-out', cert],
                       check=True, capture_output=True)
        host = hashlib.sha256(b'host').digest()
        html = b'<html>synthetic test</html>'
        head = b'GENIEUI1'+struct.pack('>I', 10)+host+hashlib.sha256(html).digest()
        sig = subprocess.check_output(['openssl', 'dgst', '-sha256', '-sign', key], input=head)
        signed = head+struct.pack('>I', len(sig))+sig
        bundle = signed+gzip.compress(html)
        file = self.root/'ui'/'Genie.ui'
        apks = [self.root/'arm64/Genie-arm64.apk', self.root/'universal/Genie.apk']
        def pack(apk, native=host, markup=html):
            with zipfile.ZipFile(apk, 'w') as archive:
                archive.writestr('assets/index.html', markup)
                archive.writestr('assets/ui-host.txt', native.hex())
        for apk in apks:
            pack(apk)
        def check(data):
            file.write_bytes(data)
            return updates.verify_ui(file, 10, cert.read_text(), apks)
        self.assertEqual(check(bundle), digest(bundle)[7:])
        for invalid in [b'', b'X'+bundle[1:], head[:11]+b'\x0b'+bundle[12:],
                        head+struct.pack('>I', 1025)+bundle[80:],
                        bundle[:80]+bytes([bundle[80]^1])+bundle[81:],
                        signed+gzip.compress(b'other'), bundle[:-1], bundle+b'extra']:
            with self.assertRaises(ValueError):
                check(invalid)
        pack(apks[1], markup=b'other')
        with self.assertRaises(ValueError):
            check(bundle)
        pack(apks[1], native=hashlib.sha256(b'other').digest())
        with self.assertRaises(ValueError):
            check(bundle)
        with patch.object(updates, 'MAX_HTML', len(html)-1), self.assertRaises(ValueError):
            check(bundle)

    def test_background_and_default_checks_never_install(self):
        source = (ROOT/'app/AppUpdates.java').read_text()
        discovery, tap = source.split('static void install(')
        installer = (ROOT/'app/UpdateInstaller.java').read_text()
        job = (ROOT/'app/UpdateJob.java').read_text()
        self.assertIn('getBoolean("automatic",true)', discovery)
        self.assertIn('generation++', discovery)
        self.assertIn('if(origin==screen&&screen instanceof GenieChat)autoInstall', discovery)
        self.assertIn('!enabled(chat)||!development(chat)||ready==null||held(chat,ready)', tap)
        self.assertIn('chat.surface.idleInbox()&&quiet(chat)', discovery)
        self.assertIn('!feed.direct&&UiUpdates.stage(', tap)
        self.assertIn('if(automaticTransfer&&!pm.canRequestPackageInstalls()&&!ReleaseControlClient.mayStage(app,feed.version))return Result.PERMISSION;', tap)
        self.assertIn('ReleaseControlClient.mayStage(chat,feed.version)&&idle(chat)', tap)
        self.assertIn('if(!ReleaseControlClient.recover(chat,chat.surface.currentPage())||!idle(chat)', tap)
        self.assertIn('if(feed!=null&&!ReleaseControlClient.offered(app,feed.version))', tap)
        self.assertIn('if(automatic){permissionNeeded=feed.version;', tap)
        self.assertIn('UpdateFeed.latest(', discovery)
        for forbidden in ['prepare(', 'UiUpdates.stage(', '.download(', 'startActivity(',
                          'PackageInstaller', 'UpdateReturn.arm(', '.recreate()', 'AppUpdates.install(']:
            self.assertNotIn(forbidden, discovery + installer + job)
        self.assertNotIn('UPDATE_PACKAGES_WITHOUT_USER_ACTION', (ROOT/'AndroidManifest.xml').read_text())
        for required in ['setPersisted(true)', 'JobInfo.getMinPeriodMillis()', 'jobs.cancel(ID)', 'running==params']:
            self.assertIn(required, job)
        for guard in ['.surface.updateSafe()', 'WindowInsets.Type.ime()', 'ChatCallService.inCall()']:
            self.assertIn(guard, discovery)
        self.assertIn('AppUpdates.pause(this)', (ROOT/'app/GenieChat.java').read_text())

    def test_tap_binds_the_exact_offer_and_rechecks_focus(self):
        source = (ROOT/'app/AppUpdates.java').read_text().split('static void install(')[1]
        for guard in ['if(chat.consumeSmsGesture())begin(chat,ready,revision)', '!enabled(chat)', '!request.matches(revision,',
                      '!chat.surface.releaseReady()', '!automatic&&!quiet(chat)', 'automatic&&(!development(chat)||!reviewReady(chat))', '!request.sameApk(feed)']:
            self.assertLess(source.index(guard), source.index('prepare(app,feed,active,pending)'))
        self.assertLess(source.index('feed.verify(apk)'), source.index('validate(pm,apk,feed,current)'))
        self.assertLess(source.index('validate(pm,part,feed,current)'), source.index('part.renameTo(apk)'))
        finish = source.split('private static void finish(')[1]
        for guard in ['token!=generation', '!quiet(screen)', '!chat.surface.releaseReady()', 'feed.matches(']:
            self.assertLess(finish.index(guard), finish.index('chat.recreate()'))
            self.assertLess(finish.index(guard), finish.index('chat.startActivity('))
        self.assertIn('request==ready&&chat.getPackageManager().canRequestPackageInstalls()', source)
        self.assertIn('UpdateFeed.fresh(requestedAt', (ROOT/'app/GenieChat.java').read_text())
        self.assertIn('FLAG_GRANT_READ_URI_PERMISSION', finish)
        self.assertIn('canRequestPackageInstalls()', finish)
        self.assertIn('ACTION_INSTALL_PACKAGE', finish)

    def test_notes_require_active_healthy_page(self):
        source = (ROOT/'app/AppUpdates.java').read_text()
        surface = (ROOT/'app/GenieSurface.java').read_text()
        self.assertIn('foreground&&healthyPage==pageVersion&&chatOrigin()', surface)
        self.assertIn('if(healthy&&getBaseContext() instanceof GenieChat)AppUpdates.publish()', surface)
        self.assertIn('current=Math.max(base,chat.surface.currentPage())', source)
        self.assertIn('current>state.getInt(SEEN,0)?current:0', source)
        self.assertIn('revision!=Math.max(UiUpdates.installed(chat),chat.surface.currentPage())', source)
        self.assertIn('!chat.surface.releaseReady()', source)

    def test_resume_only_after_foreground_replacement(self):
        source = (ROOT/'app/AppUpdates.java').read_text()
        installer = (ROOT/'app/UpdateInstaller.java').read_text()
        restore = (ROOT/'app/UpdateReturn.java').read_text()
        activity = (ROOT/'app/GenieChat.java').read_text()
        self.assertIn('UpdateReturn.focus(activity,false)', source)
        self.assertIn('if(screen==activity)UpdateReturn.focus(activity,focused)', source)
        self.assertIn('AppUpdates.focus(this,focus)', activity)
        self.assertIn('AppUpdates.stopped(this)', activity)
        self.assertIn('UpdateReturn.resumed(activity)', source)
        self.assertIn('UpdateReturn.arm(chat,feed.version,true,true)', source)
        self.assertIn('target<=UiUpdates.installed(c)', restore)
        self.assertEqual(restore.count('putLong(AT,'), 1)
        self.assertLess(installer.index('Intent.ACTION_MY_PACKAGE_REPLACED'), installer.index('UpdateReturn.replaced(context)'))
        body = restore.split('static void replaced(Context c){')[1]
        self.assertLess(body.index('clear(c)'), body.index('UpdateFeed.restore('))
        self.assertLess(body.index('UpdateFeed.restore('), body.index('startActivity('))
        self.assertLess(body.index('!state.notifyUser()'), body.index('nm.notify('))
        self.assertLess(body.index('if(state.launch())'), body.index('startActivity('))
        self.assertIn('PendingIntent.FLAG_IMMUTABLE', body)
        self.assertIn('new ComponentName(c,GenieChat.class)', body)

    def test_updates_over_mobile_data(self):
        app = (ROOT/'app/AppUpdates.java').read_text()
        paths = app + (ROOT/'app/UpdateFeed.java').read_text() + (ROOT/'app/UiUpdates.java').read_text()
        for blocker in ['isActiveNetworkMetered', 'NET_CAPABILITY_NOT_METERED', 'TRANSPORT_WIFI', 'downloadAllowed']:
            self.assertNotIn(blocker, paths)
        # The same cancellation token follows both paths on any connected network.
        self.assertLess(app.index('network.getActiveNetwork()==null'), app.index('UpdateFeed.latest('))
        self.assertLess(app.index('UiUpdates.stage(app,feed,current,active,pending)'), app.index('feed.download(part,active)'))
        settings = (ROOT/'app/home.js').read_text()
        self.assertIn('Wi-Fi and mobile data', settings)
        self.assertIn('גלישה סלולרית', settings)

    def test_migrate_scheduled_updates(self):
        android = '{http://schemas.android.com/apk/res/android}'
        app = ET.parse(ROOT/'AndroidManifest.xml').find('application')
        receiver = next(r for r in app.findall('receiver') if r.get(android+'name') == '.UpdateInstaller')
        self.assertEqual(receiver.get(android+'exported'), 'false')
        self.assertIn('android.intent.action.MY_PACKAGE_REPLACED',
                      [action.get(android+'name') for action in receiver.findall('intent-filter/action')])
        installer = (ROOT/'app/UpdateInstaller.java').read_text()
        self.assertIn('Intent.ACTION_MY_PACKAGE_REPLACED', installer)
        self.assertIn('AppUpdates.schedule(context)', installer)
        job = (ROOT/'app/UpdateJob.java').read_text()
        self.assertNotIn('NETWORK_TYPE_UNMETERED', job)
        self.assertIn('pending.getNetworkType()==JobInfo.NETWORK_TYPE_ANY', job)
        self.assertIn('setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)', job)

    def test_policy(self):
        self.assertIn(updates.QA_CERT, (ROOT/'app/UpdateFeed.java').read_text())
        subprocess.run(['javac', '--release', '8', '-d', self.root, ROOT/'app/UpdateFeed.java', ROOT/'app/UpdateReturnState.java',
                        ROOT/'app/UiBundle.java', ROOT/'tests/PublicUpdates.java', ROOT/'tests/UpdateFeedTest.java'], check=True)
        subprocess.run(['java', '-cp', self.root, 'io.akeyo.genie.qa.UpdateFeedTest'], check=True)


if __name__ == '__main__':
    unittest.main()
