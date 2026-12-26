"""Check the actual callback and receiver declarations without a network or device."""
from pathlib import Path
import subprocess
import tempfile
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[1]
manifest = ElementTree.parse(root / 'AndroidManifest.xml')
key = '{http://schemas.android.com/apk/res/android}'
receiver = next(n for n in manifest.iter('receiver') if n.get(key+'name') == '.ChatNotifications$Restore')
assert receiver.get(key+'exported') == 'false'
assert {a.get(key+'name') for a in receiver.iter('action')} == {
    'android.intent.action.BOOT_COMPLETED', 'android.intent.action.MY_PACKAGE_REPLACED'}

stubs = {
    'android.content.Context': '''
public class Context {
    public android.net.ConnectivityManager cm = new android.net.ConnectivityManager();
    public Context getApplicationContext(){return this;}
    public <T>T getSystemService(Class<T> cls){return cls.cast(cm);}
}''',
    'android.net.Network': 'public class Network {}',
    'android.net.ConnectivityManager': '''
public class ConnectivityManager {
    public static class NetworkCallback {
        public void onAvailable(Network n){}
        public void onLost(Network n){}
        public void onBlockedStatusChanged(Network n,boolean blocked){}
    }
    public NetworkCallback callback;
    public boolean denied;
    public Network getActiveNetwork(){return null;}
    public void registerDefaultNetworkCallback(NetworkCallback next,android.os.Handler h){
        if(denied)throw new SecurityException();
        assert callback==null;
        callback=next;
    }
    public void unregisterNetworkCallback(NetworkCallback last){assert callback==last;callback=null;}
}''',
    'android.os.Handler': 'public class Handler {public Handler(Looper l){}}',
    'android.os.Looper': 'public class Looper {public static Looper getMainLooper(){return null;}}',
    'io.akeyo.genie.qa.WhatsApp': '''
import android.content.Context;
import android.net.Network;
import java.util.concurrent.*;

public class WhatsApp {
    static final BlockingQueue<Boolean> events=new LinkedBlockingQueue<>();
    static void connection(Context app,boolean available){events.add(available);}
    static void expect(boolean value)throws Exception {assert events.poll(2,TimeUnit.SECONDS)==value;}
    public static void main(String[] args)throws Exception {
        Context c=new Context();
        ChatConnectivity.observe(c,true,true);
        expect(false);
        var callback=c.cm.callback;
        Network wifi=new Network(),mobile=new Network();
        callback.onAvailable(wifi);
        callback.onAvailable(wifi);
        expect(true);
        ChatConnectivity.observe(c,true,false);
        assert c.cm.callback==callback;
        callback.onBlockedStatusChanged(wifi,true);
        expect(false);
        callback.onAvailable(mobile);
        expect(true);
        callback.onLost(wifi);
        callback.onBlockedStatusChanged(wifi,true);
        callback.onBlockedStatusChanged(mobile,true);
        expect(false);
        callback.onBlockedStatusChanged(mobile,false);
        expect(true);
        ChatConnectivity.observe(c,true,true);
        expect(true);
        ChatConnectivity.observe(c,false,false);
        assert c.cm.callback==null;
        expect(false);
        callback.onAvailable(wifi);
        c.cm.denied=true;
        ChatConnectivity.observe(c,true,true);
        expect(true);
        ChatConnectivity.observe(c,false,false);
        expect(false);
        assert events.isEmpty();
        System.exit(0);
    }
}'''
}

with tempfile.TemporaryDirectory(prefix='genie-recovery-') as tmp:
    files = [root/'app/ChatConnectivity.java']
    for name, body in stubs.items():
        package, cls = name.rsplit('.', 1)
        target = Path(tmp) / (cls+'.java')
        target.write_text('package '+package+';\n'+body)
        files.append(target)
    subprocess.run(['javac', '-d', tmp, *files], check=True)
    subprocess.run(['java', '-ea', '-cp', tmp, 'io.akeyo.genie.qa.WhatsApp'], check=True, timeout=15)
print('Chat recovery: private restore, handover, blocking, resume, stale callbacks and fallback passed')
