"""Exercise the production link scheduler and service in a disposable offline JVM."""
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

root = Path(__file__).resolve().parent
dependency = runpy.run_path(str(root / 'test-friend-native.py'))['dependency']
entries = [line.split() for line in (root / 'native.lock').read_text().splitlines()]
# Use only previously cached, hash-checked compiler and coroutine jars. No
# Android transport, JNA, device, persistent compiler daemon or network.
jars = [dependency(row, None, download=False) for row in entries
        if row[1].startswith('tooling/') or row[1] in ('native/annotations.jar',
           'native/kotlin-stdlib.jar', 'native/kotlinx-coroutines-core-jvm.jar')]
cp = os.pathsep.join(jars)
host = (root / 'app/GenieSurface.java').read_text()
assert host.count('CompanionLink.visible(storyHost,true)') == 1
assert host.count('CompanionLink.visible(storyHost,false)') == 2
with tempfile.TemporaryDirectory() as temp:
    directory = Path(temp)
    sources = sorted((root / 'tests/link').glob('*.kt'))
    for package, code in {
        'android': 'object R { object drawable { const val stat_notify_sync=1; const val ic_menu_close_clear_cancel=2 } }',
        'android.content.pm': 'object ServiceInfo { const val FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE=1 }',
        'android.os': '''
interface IBinder
object Process { fun isIsolated() = false }
object SystemClock { fun elapsedRealtime() = 1L }
object Looper { fun getMainLooper() = this }
class Handler(looper: Looper) { fun post(task: Runnable) = task.run() }
''',
        'android.service.voice': 'object VoiceInteractionService { fun isActiveService(app: Any, name: Any) = true }',
        'computer.iroh': 'object IrohAndroid { fun installAndroidContext(app: Any) {} }',
        'org.json': '''
class JSONObject {
    fun optJSONObject(key: String): JSONObject? = this
    fun getString(key: String) = "a".repeat(64)
    fun put(key: String, value: Any) = this
    fun length() = 0
}
'''
    }.items():
        f = directory / (package + '.kt')
        f.write_text(f'package {package}\n{code}\n')
        sources.append(f)
    java = [root / 'app/GenieLinkService.java', root / 'app/StoryClock.java']
    subprocess.run(['java', '-Xmx320m', '-XX:ActiveProcessorCount=2', '-cp', cp,
                    'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-reflect', '-no-stdlib',
                    '-jvm-target', '1.8', '-classpath', cp, '-d', temp, root / 'app/GenieApp.kt',
                    *sources, *java], check=True, timeout=90)
    cp = temp + os.pathsep + cp
    subprocess.run(['javac', '-J-Xmx96m', '-J-XX:ActiveProcessorCount=2', '--release', '8',
                    '-classpath', cp, '-d', temp, *java], check=True, timeout=25)
    for start in ['enabled', 'paused', 'opt-out', 'fresh']:
        subprocess.run(['java', '-Xmx48m', '-XX:ActiveProcessorCount=2', '-cp', cp,
                        'io.akeyo.genie.qa.LinkLifecycleTestKt', start], check=True, timeout=20)
