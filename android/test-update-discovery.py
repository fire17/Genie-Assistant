"""Exercise the real update controller with a synthetic Android host and no network or pairing."""
import hashlib
from pathlib import Path
import subprocess
import tempfile

APP = Path(__file__).resolve().parent / 'app'

# No SDK or credentials. Only the offer persists between JVM invocations.
STUBS = {
    'android.content.SharedPreferences': '''
import java.util.*;
public class SharedPreferences {
    final Map<String,Object> data=new HashMap<>();
    public int writes;
    public boolean contains(String k){return data.containsKey(k);}
    public String getString(String k,String d){return (String)data.getOrDefault(k,d);}
    public int getInt(String k,int d){return (int)data.getOrDefault(k,d);}
    public boolean getBoolean(String k,boolean d){return (boolean)data.getOrDefault(k,d);}
    public SharedPreferences edit(){return this;}
    public SharedPreferences putBoolean(String k,boolean v){data.put(k,v);return this;}
    public SharedPreferences putInt(String k,int v){data.put(k,v);return this;}
    public SharedPreferences putString(String k,String v){data.put(k,v);return this;}
    public SharedPreferences remove(String k){data.remove(k);return this;}
    public void apply(){writes++;}
}''',
    'android.content.Context': '''
import android.content.pm.*;
public class Context {
    public static final int MODE_PRIVATE=0;
    final PackageManager pm=new PackageManager();
    final SharedPreferences prefs=new SharedPreferences();
    public Context getApplicationContext(){return this;}
    public PackageManager getPackageManager(){return pm;}
    public String getPackageName(){return "io.akeyo.genie.qa";}
    public <T>T getSystemService(Class<T> type){
        try{return type.getConstructor().newInstance();}catch(Exception e){throw new AssertionError(e);}
    }
    public SharedPreferences getSharedPreferences(String name,int mode){return prefs;}
}''',
    'android.content.pm.PackageManager': '''
public class PackageManager {
    public static final int GET_SIGNING_CERTIFICATES=1;
    public static class NameNotFoundException extends Exception {}
    public final PackageInfo installed=new PackageInfo();
    public boolean approved;
    public boolean canRequestPackageInstalls(){return approved;}
    public PackageInfo getPackageInfo(String name,int flags)throws NameNotFoundException{return installed;}
    public PackageInfo getPackageArchiveInfo(String file,int flags){
        PackageInfo info=new PackageInfo();info.version=102;return info;
    }
}''',
    'android.content.pm.PackageInfo': '''
public class PackageInfo {
    public String packageName="io.akeyo.genie.qa";
    public long version=100,firstInstallTime=10,lastUpdateTime=20;
    public long getLongVersionCode(){return version;}
    public final PackageInfo signingInfo=this;
    public Signature[] getApkContentsSigners(){return new Signature[]{new Signature()};}
}''',
    'android.content.pm.Signature': 'public class Signature {public byte[] toByteArray(){return new byte[]{1};}}',
    'android.app.Activity': '''
public class Activity extends android.content.Context {
    public boolean isFinishing(){return false;}
    public boolean isDestroyed(){return false;}
    public boolean hasWindowFocus(){return true;}
    public android.view.WindowInsets getWindow(){return new android.view.WindowInsets();}
}''',
    'android.view.WindowInsets': '''
public class WindowInsets {
    public static class Type {public static int ime(){return 1;}}
    public WindowInsets getDecorView(){return this;}
    public WindowInsets getRootWindowInsets(){return this;}
    public boolean isVisible(int type){return false;}
    public int getSystemWindowInsetBottom(){return 0;}
    public int getStableInsetBottom(){return 0;}
}''',
    'android.content.Intent': '''
public class Intent {
    public static final int FLAG_GRANT_READ_URI_PERMISSION=1,ACTION_INSTALL_PACKAGE=1;
    public Intent(int action,Object uri){}
    public Intent addFlags(int flags){return this;}
}''',
    'android.provider.Settings': 'public class Settings {public static int ACTION_MANAGE_UNKNOWN_APP_SOURCES;}',
    'android.net.Uri': 'public class Uri {public static String parse(String v){return v;}}',
    'android.net.ConnectivityManager': '''
public class ConnectivityManager {
    public static boolean online=true;
    public Object getActiveNetwork(){return online?this:null;}
}''',
    'android.media.AudioManager': '''
public class AudioManager {
    public static final int MODE_NORMAL=0;
    public static int mode;
    public int getMode(){return mode;}
}''',
    'android.os.SystemClock': 'public class SystemClock {public static long now; public static long elapsedRealtime(){return now;}}',
    'android.os.Build': '''
public class Build {
    public static final String[] SUPPORTED_ABIS={"arm64-v8a"};
    public static class VERSION {public static final int SDK_INT=35;}
}''',
    'android.os.Looper': '''
public class Looper {
    public static Looper myLooper(){return null;}
    public static Looper getMainLooper(){return null;}
}''',
    'android.os.Handler': '''
import java.util.concurrent.*;
public class Handler {
    static final BlockingQueue<Runnable> tasks=new LinkedBlockingQueue<>();
    public Handler(Looper l){}
    public void removeCallbacks(Runnable r){}
    public void postDelayed(Runnable r,long ms){}
    public void post(Runnable r){tasks.add(r);}
    public static void complete()throws Exception{tasks.poll(5,TimeUnit.SECONDS).run();}
}''',
}

LIFECYCLE = '''
package io.akeyo.genie.qa;
import android.content.*;
import android.net.ConnectivityManager;
import android.os.*;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import javax.net.ssl.HttpsURLConnection;

class Assistant {static boolean overlayActive(){return false;}}
class GeniePhone {static boolean inCall(){return false;}}
class ChatCallService extends GeniePhone {}
class UpdateJob {static void schedule(Context c,boolean on){}}
class UpdateReturn {
    static void resumed(Context c){} static void stopped(Context c){} static void clear(Context c){}
    static void focus(Context c,boolean x){} static void arm(Context c,int v,boolean a,boolean b){}
}
class UpdateProvider {
    static File directory(Context c){return new File("apk");}
    static String uri(String name){return name;}
}
class UiUpdates {
    static int attempts;
    static int version(Context c){return 0;}
    static int installed(Context c){return 100;}
    static boolean stage(Context c,UpdateFeed f,long current,java.util.function.BooleanSupplier active){
        attempts++;return false;
    }
}
class GenieSurface {
    String check;
    int offer,page;
    static boolean synthetic(){return false;}
    boolean updateSafe(){return true;}
    boolean releaseReady(){return true;}
    int currentPage(){return page;}
    void releaseState(int installed,int current,int available,String phase,int notes,String result){
        offer=available;check=result;
    }
}
class GenieChat extends android.app.Activity {
    boolean tap;
    int installs;
    UpdateFeed permission;
    final GenieSurface surface=new GenieSurface();
    boolean consumeSmsGesture(){boolean value=tap;tap=false;return value;}
    void requestInstallAccess(UpdateFeed feed,Intent intent){permission=feed;}
    void startActivity(Intent intent){installs++;}
    void recreate(){throw new AssertionError();}
}
class Discovery {
    static int version=101,checks;
    static final GenieChat chat=new GenieChat();
    static final GenieSurface ui=chat.surface;
    static void manual(){chat.tap=true;AppUpdates.checkNow(chat);}
    static void install(){chat.tap=true;AppUpdates.install(chat,ui.offer);}
    static class Server extends HttpsURLConnection {
        Server(URL u){super(u);}
        public int getResponseCode(){return 200;}
        public long getContentLengthLong(){return -1;}
        public String getCipherSuite(){return "";}
        public java.security.cert.Certificate[] getLocalCertificates(){return null;}
        public java.security.cert.Certificate[] getServerCertificates(){return null;}
        public void connect(){} public void disconnect(){} public boolean usingProxy(){return false;}
        public InputStream getInputStream(){
            if(url.getPath().endsWith("/update.txt")){
                checks++;
                String apk=" 1 "+UpdateFeed.SIGNER;
                return new ByteArrayInputStream(("qa1 "+version+apk+apk+"\\n").getBytes());
            }
            assert url.getPath().endsWith("/Genie-102-arm64.apk");
            return new ByteArrayInputStream(new byte[]{1});
        }
    }
    static void run(String phase)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->new URLStreamHandler(){
            protected URLConnection openConnection(URL u){return new Server(u);}
        });
        SharedPreferences prefs=AppUpdates.prefs(chat);
        Path cache=Paths.get("cache");
        String key="releaseOffer";
        if(phase.equals("discover")){
            assert AppUpdates.background(chat,()->true,()->{});
            Handler.complete();
            assert checks==1&&UiUpdates.attempts==0;
            Files.writeString(cache,prefs.getString(key,null));
            return;
        }
        String saved=Files.readString(cache);
        assert UpdateFeed.cached(saved,100,20,false)==null;
        assert UpdateFeed.cached(saved+"x",100,20,true)==null;
        prefs.edit().putString(key,saved).apply();
        if(phase.equals("replacement"))chat.getPackageManager().installed.lastUpdateTime++;
        if(phase.equals("active"))ui.page=101;
        AppUpdates.resume(chat);
        if(!phase.equals("restart")){
            assert ui.offer==0&&!prefs.contains(key);
            if(phase.equals("active")){
                int before=prefs.writes;
                manual();Handler.complete();
                assert ui.check.equals("current")&&prefs.writes==before;
            }
            return;
        }
        assert ui.offer==101&&ui.check.equals("available")&&checks==0;
        AppUpdates.checkNow(chat);
        assert ui.check.equals("available"); // No native gesture.
        android.media.AudioManager.mode=1;manual();assert ui.check.equals("busy");
        android.media.AudioManager.mode=0;
        ConnectivityManager.online=false;
        manual();assert ui.check.equals("checking");
        Handler.complete();assert ui.check.equals("offline")&&ui.offer==101;
        ConnectivityManager.online=true;
        manual();assert ui.check.equals("offline"); // Throttled.
        SystemClock.now+=5000;manual();manual();Handler.complete();
        assert checks==1&&ui.check.equals("available")&&UiUpdates.attempts==0;
        version=102;install();Handler.complete();
        assert ui.offer==102&&UiUpdates.attempts==0&&chat.permission==null;
        install();Handler.complete();
        assert UiUpdates.attempts==1&&chat.permission!=null&&chat.installs==0;
        chat.getPackageManager().approved=true;
        AppUpdates.granted(chat,chat.permission);Handler.complete();
        assert checks==4&&chat.installs==1;
        version=100;SystemClock.now+=5000;manual();Handler.complete();
        assert ui.check.equals("current")&&!prefs.contains(key);
        version=103;SystemClock.now+=5000;manual();AppUpdates.setEnabled(chat,false);Handler.complete();
        assert ui.check.equals("disabled")&&ui.offer==0&&!prefs.contains(key);
    }
    public static void main(String[] args){
        try{run(args[0]);System.exit(0);}catch(Throwable t){t.printStackTrace();System.exit(1);}
    }
}
'''


def test_discovery(root):
    for qualified, code in STUBS.items():
        package, name = qualified.rsplit('.', 1)
        (root / f'{name}.java').write_text(f'package {package};\n' + code)
    # Pin the test package to the synthetic signature in this temporary copy.
    feed = (APP / 'UpdateFeed.java').read_text()
    pin = feed.split('String SIGNER="')[1].split('"')[0]
    (root / 'UpdateFeed.java').write_text(feed.replace(pin, hashlib.sha256(bytes([1])).hexdigest()))
    (root / 'Discovery.java').write_text(LIFECYCLE)
    subprocess.run(['javac', '-d', root, APP / 'AppUpdates.java', *root.glob('*.java')], check=True)
    for phase in ('discover', 'replacement', 'active', 'restart'):
        subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.Discovery', phase],
                       cwd=root, check=True, timeout=15)
    print('Background discovery, restart, revalidation, throttling, cancellation and permission return passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        test_discovery(Path(tmp))
