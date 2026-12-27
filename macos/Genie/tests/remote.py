"""Temporary synthetic Mac and Android pairing. No account or invite supplied by the user."""
import importlib.metadata, os, runpy, subprocess, sys, tempfile
from pathlib import Path
import iroh
assert importlib.metadata.version('iroh')=='1.1.0'
driver=Path(sys.argv[1]).resolve()
assert driver.is_file()
mode=sys.argv[2] if len(sys.argv)>2 else '--local'
assert mode in ('--internet','--local')
helper=runpy.run_path('android/test-friend-native.py')
with tempfile.TemporaryDirectory() as tmp:
 t=Path(tmp)
 home=t/'home'
 home.mkdir()
 rows=[r.split() for r in Path('android/native.lock').read_text().splitlines()]
 jars=[helper['dependency'](row,t) for row in rows if row[1].endswith('.jar') and row[1] not in ('native/luaj-jme.jar','native/kotlinx-coroutines-android.jar')]
 jars.append(helper['dependency'](helper['DESKTOP'][0],t,True))
 cp=os.pathsep.join([str(t),*jars])
 subprocess.run(['java','-cp',cp,'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler','-no-stdlib','-no-reflect','-jvm-target','1.8','-classpath',cp,'-d',t,'android/app/MacNetwork.kt'],check=True,timeout=80)
 subprocess.run(['javac','-cp',cp,'-d',t,'android/app/MacWire.java','macos/Genie/tests/Remote.java'],check=True)
 subprocess.run(['java','-cp',cp,'-Djna.library.path='+str(Path(iroh.__file__).parent),'-Djava.io.tmpdir='+tmp,'io.akeyo.genie.qa.Remote',driver,home,mode],check=True,timeout=115)
 if mode=='--local':
  second=t/'personal'
  second.mkdir()
  subprocess.run(['java','-cp',cp,'-Djna.library.path='+str(Path(iroh.__file__).parent),'-Djava.io.tmpdir='+tmp,'io.akeyo.genie.qa.Remote',driver,second,mode,"personal"],check=True,timeout=115)
