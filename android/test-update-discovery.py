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
    public boolean commit(){writes++;return true;}
}''',
    'android.content.Context': '''
import android.content.pm.*;
public class Context {
    public static final int MODE_PRIVATE=0;
    final PackageManager pm=new PackageManager();
    final SharedPreferences prefs=new SharedPreferences();
    public Context getApplicationContext(){return this;}
    public static boolean marker;
    public static int reads;
    public Context getAssets(){return this;}
    public java.io.InputStream open(String name)throws java.io.IOException{
        assert name.equals("jerry-profile.txt");
        reads++;
        if(!marker)throw new java.io.FileNotFoundException();
        return new java.io.ByteArrayInputStream(new byte[]{1});
    }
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
    public boolean approved,invalid;
    public boolean canRequestPackageInstalls(){return approved;}
    public PackageInfo getPackageInfo(String name,int flags)throws NameNotFoundException{return installed;}
    public PackageInfo getPackageArchiveInfo(String file,int flags){
        PackageInfo info=new PackageInfo();info.version=invalid?103:102;return info;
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
    public boolean focus=true;
    public boolean hasWindowFocus(){return focus;}
    public android.view.WindowInsets getWindow(){return new android.view.WindowInsets();}
}''',
    'android.view.WindowInsets': '''
public class WindowInsets {
    public static class Type {public static int ime(){return 1;}}
    public WindowInsets getDecorView(){return this;}
    public WindowInsets getRootWindowInsets(){return this;}
    public static boolean keyboard;
    public boolean isVisible(int type){return keyboard;}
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
    public static boolean online=true,metered;
    public boolean isActiveNetworkMetered(){return metered;}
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
    public static final BlockingQueue<Runnable> tasks=new LinkedBlockingQueue<>();
    public Handler(Looper l){}
    public static Runnable pending;
    public static long after;
    public void removeCallbacks(Runnable r){if(pending==r)pending=null;}
    public void postDelayed(Runnable r,long ms){assert pending==null&&ms>0;pending=r;after=ms;}
    public static void tick(){
        assert pending!=null;
        Runnable r=pending;pending=null;SystemClock.now+=after;r.run();
    }
    public boolean post(Runnable r){return tasks.add(r);}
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

class DirectUpdates {static String key(Context c){return Discovery.directCode;}}
class Assistant {static boolean overlayActive(){return false;}}
class GeniePhone {static boolean busy;static boolean inCall(){return busy;}}
class ChatCallService extends GeniePhone {}
class UpdateJob {static void schedule(Context c,boolean on){}}
class DevelopmentReview {
    static int offers,permissions;
    static boolean waiting(UpdateFeed f){return false;}
    static void offer(Context app,UpdateFeed f){assert AppUpdates.acceptReview(app,f);offers++;}
    static void permission(Context app,UpdateFeed f){permissions++;}
    static void cancel(Context app){}
}
class UpdateReturn {
    static void armDevelopment(Context c,int v,boolean review){assert review;}
    static void resumed(Context c){} static void stopped(Context c){} static void clear(Context c){}
    static void focus(Context c,boolean x){} static void arm(Context c,int v,boolean a,boolean b){}
}
class UpdateProvider {
    static File directory(Context c){return new File("apk");}
    static String uri(String name){return name;}
}
class UiUpdates {
    static int attempts,activations,parked;
    static boolean page;
    static int livePage;
    static java.security.PublicKey key(Context app){return Discovery.keys.getPublic();}
    static boolean restoreBundled(Context app,int flagged){
        if(flagged==0||flagged!=livePage)return false;
        livePage=0;
        return true;
    }
    static class Pending implements AutoCloseable {
        void cache(File f){}
        boolean park(){parked++;return true;}
        boolean activate(Context c,int v){activations++;return true;}
        public void close(){}
    }
    static int version(Context c){return livePage;}
    static int installed(Context c){return 100;}
    static boolean stage(Context c,UpdateFeed f,long current,java.util.function.BooleanSupplier active,Pending pending){
        attempts++;return page;
    }
}
class DeviceDev {
    static boolean active(GenieSurface surface){return surface.sharing;}
    static boolean canUpdate(GenieSurface surface){return true;}
    static void handoff(GenieSurface surface,int target,boolean page){}
}
class DeviceDevReturn {static void cancel(Context c){}}
class GenieSurface {
    static class Panels {
        boolean awake;
        void setKeepScreenOn(boolean on){awake=on;}
    }
    final Panels panels=new Panels();
    String check,phase;
    boolean idle=true,safe=true,sharing;Object devLive;
    int offer,page;
    static boolean synthetic(){return false;}
    boolean updateSafe(){return safe;}
    boolean reviewSafe(){return safe&&(idle||otherScreen);}
    boolean otherScreen;
    boolean idleInbox(){return idle;}
    boolean releaseReady(){return true;}
    int currentPage(){return page;}
    void releaseState(int installed,int current,int available,String phase,int notes,String result,int previous){
        offer=available;check=result;this.phase=phase;
    }
}
class GenieChat extends android.app.Activity {
    boolean tap;
    int installs,recreates;
    UpdateFeed permission;
    final GenieSurface surface=new GenieSurface();
    boolean consumeSmsGesture(){boolean value=tap;tap=false;return value;}
    void requestInstallAccess(UpdateFeed feed,Intent intent){permission=feed;}
    void startActivity(Intent intent){installs++;}
    void recreate(){recreates++;}
}
class Discovery {
    static int version=101,checks,downloads,early,earlyChecks,earlyDownloads;
    static java.security.KeyPair keys;
    static byte[] control,interrupt,reserve,direct;
    static int reserveReads,directReads;
    static String directCode;
    static void target(int release)throws Exception{
        directCode="GDU1-"+UpdateFeed.hex(UpdateFeed.digest().digest(new byte[]{0,1,2}));
        String apk=" 1 "+UpdateFeed.SIGNER;
        String prefix="gd1 "+(now-60)+" "+(now+1800)+" "+"a".repeat(32)+"\\nqa1 "+release+apk+apk+"\\n";
        javax.crypto.Mac hmac=javax.crypto.Mac.getInstance("HmacSHA256");
        hmac.init(new javax.crypto.spec.SecretKeySpec(directCode.getBytes("US-ASCII"),"HmacSHA256"));
        direct=(prefix+UpdateFeed.hex(hmac.doFinal(prefix.getBytes("US-ASCII")))+"\\n").getBytes("US-ASCII");
    }
    static ReleaseControl policy;
    static long now=System.currentTimeMillis()/1000L;
    static byte[] change(String command)throws Exception{
        policy=ReleaseControlTool.edit(policy,command,policy==null?now-100:policy.issued+1);
        return ReleaseControlTool.sign(policy,keys.getPrivate());
    }
    static boolean advance,corrupt;
    static final GenieChat chat=new GenieChat();
    static final GenieSurface ui=chat.surface;
    static void manual(){chat.tap=true;AppUpdates.checkNow(chat);}
    static void install(){chat.tap=true;AppUpdates.install(chat,ui.offer);}
    static class Server extends HttpsURLConnection {
        Server(URL u){super(u);}
        public int getResponseCode(){
            if(url.getPath().endsWith("/genie-development/update.txt")){
                assert url.getQuery().matches("t=[0-9]+");
                earlyChecks++;
                return early==0?404:200;
            }
            if(url.getPath().endsWith("/control-v1-reserve.bin")){
                reserveReads++;
                return reserve==null?404:200;
            }
            return url.getPath().endsWith("/control-v1.bin")&&control==null?404:200;
        }
        public long getContentLengthLong(){return -1;}
        public String getCipherSuite(){return "";}
        public java.security.cert.Certificate[] getLocalCertificates(){return null;}
        public java.security.cert.Certificate[] getServerCertificates(){return null;}
        public void connect(){} public void disconnect(){} public boolean usingProxy(){return false;}
        public InputStream getInputStream(){
            if(url.getPath().endsWith("/control-v1.bin"))return new ByteArrayInputStream(control);
            if(url.getPath().endsWith("/control-v1-reserve.bin"))return new ByteArrayInputStream(reserve);
            if(url.getPath().endsWith("/genie-direct/offers.txt")){
                assert directCode!=null&&url.getQuery().matches("t=[0-9]+");
                directReads++;
                return new ByteArrayInputStream(direct);
            }
            if(url.getPath().endsWith("/genie-development/update.txt")){
                String apk=" 1 "+UpdateFeed.SIGNER;
                return new ByteArrayInputStream(("qa1 "+early+apk+apk+"\\n").getBytes());
            }
            if(url.getPath().endsWith("/update.txt")){
                checks++;
                String apk=" 1 "+UpdateFeed.SIGNER;
                return new ByteArrayInputStream(("qa1 "+version+apk+apk+"\\n").getBytes());
            }
            assert url.getPath().endsWith("/Genie-102-arm64.apk");
            downloads++;
            if(url.getPath().endsWith("/genie-development/Genie-102-arm64.apk"))earlyDownloads++;
            if(interrupt!=null)control=interrupt;
            if(advance)version=103;
            return new ByteArrayInputStream(new byte[]{(byte)(corrupt?2:1)});
        }
    }
    static void cycle()throws Exception{Handler.tick();Handler.complete();}
    static void resume(){AppUpdates.pause(chat);AppUpdates.resume(chat);}
    static void development(String phase)throws Exception{
        version=102;
        assert AppUpdates.enabled(chat);
        if(phase.equals("screen")){
            AppUpdates.resume(chat);assert !ui.panels.awake;
            AppUpdates.setDevelopment(chat,true);assert ui.panels.awake;
            chat.focus=false;AppUpdates.focus(chat,false);assert !ui.panels.awake;
            AppUpdates.pause(chat);AppUpdates.resume(chat);assert !ui.panels.awake;
            chat.focus=true;AppUpdates.focus(chat,true);assert ui.panels.awake;
            AppUpdates.pause(chat);assert !ui.panels.awake;
            AppUpdates.focus(chat,true);assert !ui.panels.awake;
            AppUpdates.resume(chat);assert ui.panels.awake;
            AppUpdates.setDevelopment(chat,false);assert !ui.panels.awake;
            resume();assert !ui.panels.awake;
            AppUpdates.setDevelopment(chat,true);
            GenieChat replacement=new GenieChat();
            AppUpdates.resume(replacement);assert !ui.panels.awake;
            AppUpdates.setDevelopment(replacement,true);
            AppUpdates.focus(chat,true);AppUpdates.pause(chat);
            assert !ui.panels.awake&&replacement.surface.panels.awake;
            return;
        }
        if(phase.equals("manual")){
            early=103;
            assert !AppUpdates.development(chat);
            assert AppUpdates.wakeFromLink(chat).equals("disabled");
            AppUpdates.resume(chat);cycle();
            assert earlyChecks==0&&ui.offer==102&&ui.phase.equals("available")&&UiUpdates.attempts==0&&downloads==0;
            AppUpdates.setDevelopment(chat,true);
            assert AppUpdates.development(chat)&&Handler.after<1500;
            AppUpdates.setEnabled(chat,false);
            assert !AppUpdates.enabled(chat)&&AppUpdates.development(chat)&&Handler.pending==null;
            resume();assert Handler.pending==null&&ui.offer==0;
            AppUpdates.setEnabled(chat,true);
            cycle();AppUpdates.setDevelopment(chat,false);Handler.complete();
            assert !AppUpdates.development(chat)&&chat.installs==0&&chat.recreates==0;
            return;
        }
        Context.marker=true;
        assert AppUpdates.development(chat)&&AppUpdates.prefs(chat).getBoolean("development",false);
        Context.marker=false;
        assert AppUpdates.development(chat)&&Context.reads==1;
        if(phase.startsWith("live-")){
            ui.sharing=true;ui.devLive=new Object();
            GeniePhone.busy=!phase.startsWith("live-update");
            UiUpdates.page=phase.equals("live-update-ota");
            UiUpdates.page|=phase.equals("live-ota");
            chat.getPackageManager().approved=true;
            AppUpdates.resume(chat);
            if(phase.startsWith("live-wake")){
                version=101;
                Handler.tick();
                Runnable previous=Handler.tasks.poll(5,java.util.concurrent.TimeUnit.SECONDS);
                assert previous!=null;
                version=102;
                assert AppUpdates.wakeFromLink(chat).equals("checking");
                assert AppUpdates.wakeFromLink(chat).equals("busy");
                if(phase.equals("live-wake-disabled"))AppUpdates.setEnabled(chat,false);
                previous.run();
                if(phase.equals("live-wake-disabled")){
                    assert Handler.tasks.isEmpty()&&checks==1&&downloads==0&&ui.offer==0;
                    return;
                }
                assert ui.offer==0;
                Handler.complete();
                assert checks==2;
            }else{
                assert AppUpdates.wakeFromLink(chat).equals("checking");Handler.complete();
            }
            if(phase.startsWith("live-update")){
                Handler.complete();
                assert ui.devLive!=null;
                assert UiUpdates.page?chat.recreates==1&&UiUpdates.activations==1:chat.installs==1&&downloads==1;
                return;
            }
            assert ui.offer==102&&ui.phase.equals("deferred");
            Handler.tick(); // An unsafe review cannot cancel a cache-only transfer.
            Handler.complete();
            assert chat.installs==0&&chat.recreates==0&&UiUpdates.activations==0;
            assert UiUpdates.page?UiUpdates.parked==1&&downloads==0:downloads==1;
            int before=checks;
            Handler.tick();assert checks==before&&Handler.tasks.isEmpty();
            if(phase.equals("live-replaced"))version=100;
            GeniePhone.busy=false;ui.devLive=null;
            cycle();
            if(phase.equals("live-replaced")){
                assert ui.offer==0&&chat.installs==0&&chat.recreates==0&&Handler.tasks.isEmpty();return;
            }
            Handler.complete();
            assert UiUpdates.page?UiUpdates.activations==1&&chat.recreates==1:downloads==1&&chat.installs==1;
            resume();cycle();assert chat.installs+chat.recreates==1&&Handler.tasks.isEmpty();
            return;
        }
        if(phase.equals("background")||phase.equals("wake")||phase.equals("cancel-job")||phase.equals("wake-ota")){
            boolean[] done={false},alive={true};
            boolean fromLink=phase.startsWith("wake");
            UiUpdates.page=phase.equals("wake-ota");
            chat.getPackageManager().approved=fromLink;
            if(fromLink){
                assert AppUpdates.wakeFromLink(chat).equals("checking");
                assert AppUpdates.wakeFromLink(chat).equals("busy");
            }else assert AppUpdates.background(chat,()->alive[0],()->done[0]=true);
            Handler.complete();
            assert !done[0]&&Handler.pending==null;
            if(phase.equals("cancel-job"))alive[0]=false;
            Handler.complete();
            assert done[0]!=fromLink;
            assert chat.installs==0&&chat.recreates==0;
            assert DevelopmentReview.offers==(phase.equals("wake")?1:0);
            assert DevelopmentReview.permissions==(phase.equals("background")?1:0);
            assert UiUpdates.activations==(UiUpdates.page?1:0);
            if(fromLink)assert AppUpdates.wakeFromLink(chat).equals("limited");
            version=100;
            AppUpdates.resume(chat);cycle();
            assert ui.offer==0;
            return;
        }
        AppUpdates.resume(chat);
        assert Handler.after<1500;
        if(phase.startsWith("early")){
            early=102;version=101;UiUpdates.page=true;
            chat.getPackageManager().approved=true;
            ui.idle=false;cycle();
            assert ui.offer==102&&earlyChecks==1&&!AppUpdates.prefs(chat).contains("releaseOffer");
            if(phase.equals("early-off")){
                AppUpdates.setDevelopment(chat,false);
                assert ui.offer==0;
                resume();cycle();
                assert ui.offer==101&&earlyChecks==1&&downloads==0;
                return;
            }
            if(phase.equals("early-master")){
                AppUpdates.setEnabled(chat,false);
                assert ui.offer==0&&!AppUpdates.prefs(chat).contains("releaseOffer")&&downloads==0;
                return;
            }
            ui.idle=true;cycle();
            if(phase.equals("early-cancel"))AppUpdates.setDevelopment(chat,false);
            Handler.complete();
            assert UiUpdates.attempts==0&&chat.recreates==0;
            if(phase.equals("early-cancel"))assert ui.offer==0&&chat.installs==0;
            else assert earlyDownloads==1&&earlyChecks==3&&chat.installs==1;
            return;
        }
        if(phase.equals("optout")){
            AppUpdates.setDevelopment(chat,false);
            resume();cycle();
            assert !AppUpdates.development(chat)&&ui.offer==102&&UiUpdates.attempts==0;
            assert Context.reads==1;
            return;
        }
        if(phase.equals("defer")){
            ui.idle=false;cycle();
            assert ui.phase.equals("deferred")&&UiUpdates.attempts==0;
            ui.idle=true;ui.safe=false;Handler.tick();ui.safe=true;
            android.view.WindowInsets.keyboard=true;Handler.tick();android.view.WindowInsets.keyboard=false;
            GeniePhone.busy=true;Handler.tick();GeniePhone.busy=false;
            chat.focus=false;Handler.tick();chat.focus=true;
            assert checks==1&&UiUpdates.attempts==0;
            UiUpdates.page=true;
            cycle();Handler.complete();
            assert checks==2&&chat.recreates==1&&chat.installs==0&&downloads==0&&UiUpdates.activations==1;
            resume();cycle();
            assert UiUpdates.attempts==1&&chat.recreates==1;
            return;
        }
        if(phase.equals("ota-optout")){
            UiUpdates.page=true;
            cycle();
            AppUpdates.setDevelopment(chat,false);
            Handler.complete();
            assert chat.recreates==0&&UiUpdates.activations==0;
            return;
        }
        if(phase.equals("permission")){
            cycle();Handler.complete();
            assert ui.phase.equals("ready")&&chat.permission==null&&chat.installs==0&&downloads==0;
            resume();cycle();
            assert UiUpdates.attempts==1&&chat.permission==null;
            chat.getPackageManager().approved=true;
            resume();cycle();Handler.complete();
            assert chat.installs==1&&chat.permission==null;
            return;
        }
        chat.getPackageManager().approved=true;
        if(phase.equals("other-screen")){
            ui.idle=false;ui.otherScreen=true;
            cycle();Handler.complete();
            assert chat.installs==1&&chat.recreates==0;
            return;
        }
        advance=phase.equals("changed");
        corrupt=phase.equals("digest");
        chat.getPackageManager().invalid=phase.equals("version");
        cycle();
        if(phase.equals("master"))AppUpdates.setEnabled(chat,false);
        if(phase.equals("channel"))AppUpdates.directChanged(chat);
        if(phase.equals("pause"))AppUpdates.pause(chat);
        if(phase.equals("late"))ui.idle=false;
        Handler.complete();
        assert chat.permission==null&&chat.recreates==0;
        if(phase.equals("master")||phase.equals("channel")||phase.equals("pause")){
            assert DevelopmentReview.offers==(phase.equals("pause")?1:0);
            assert chat.installs==0;
            return;
        }
        if(advance){
            assert ui.offer==103&&chat.installs==0;
            return;
        }
        if(corrupt||chat.getPackageManager().invalid){
            assert ui.phase.equals("error")&&chat.installs==0;
            resume();cycle();
            assert chat.installs==0&&downloads==1&&UiUpdates.attempts==1;
            return;
        }
        if(phase.equals("late")){
            assert chat.installs==0;
            ui.idle=true;
            cycle();Handler.complete();
        }
        assert chat.installs==1&&downloads==1&&checks>=2;
        // Returning from Android without replacing the package means cancel.
        resume();cycle();resume();cycle();
        assert chat.installs==1&&downloads==1;
        install();Handler.complete();
        assert chat.installs==2&&downloads==1;
    }
    static void controls(String phase)throws Exception{
        keys=java.security.KeyPairGenerator.getInstance("RSA").generateKeyPair();
        Context.marker=true;
        version=102;
        chat.getPackageManager().approved=true;
        byte[] initial=change("init");
        control=initial;
        if(phase.equals("reserve")){
            control=null;
            reserve=new byte[]{0,1,2};
            AppUpdates.resume(chat);cycle();
            assert ui.check.equals("offline")&&checks==0&&!ReleaseControlClient.enrolled(chat);
            reserve=change("freeze 102");
            resume();cycle();
            assert reserveReads==2&&ReleaseControlClient.enrolled(chat)&&ui.offer==0&&downloads==0;
            reserve=initial;resume();cycle();
            assert ui.check.equals("offline")&&checks==1&&downloads==0;
            reserve=null;resume();cycle();
            assert ui.check.equals("offline")&&checks==1&&downloads==0;
            control=change("open 102");resume();cycle();Handler.complete();
            assert reserveReads==4&&downloads==1&&chat.installs==1;
            return;
        }
        if(phase.equals("early")){
            version=101;early=102;ui.idle=false;
            control=change("freeze 102");
            AppUpdates.resume(chat);cycle();
            assert ui.offer==101&&downloads==0;
            control=change("open 102");interrupt=change("cancel 102");
            ui.idle=true;resume();cycle();Handler.complete();
            assert ui.offer==101&&earlyDownloads==1&&chat.installs==0;
            return;
        }
        if(phase.equals("audience")){
            target(102);
            version=103;
            ui.idle=false;
            control=change("freeze 103");
            AppUpdates.resume(chat);cycle();
            assert ui.offer==102&&downloads==0&&!AppUpdates.prefs(chat).contains("releaseOffer");
            control=change("open 103");resume();cycle();
            assert ui.offer==103;
            version=101;
            control=change("freeze 102");resume();cycle();
            assert ui.offer==101;
            control=change("roll 102 1 0 10000 "+(now+3600)+" 1");resume();cycle();
            assert ui.offer==101&&downloads==0;
            // An already installed public release must not mask a targeted preload.
            version=100;
            ui.idle=true;
            resume();cycle();Handler.complete();
            assert ui.offer==0&&downloads==1&&chat.installs==0&&UiUpdates.attempts==0;
            control=change("open 102");resume();cycle();Handler.complete();
            assert downloads==1&&chat.installs==1&&directReads>=7;
            return;
        }
        if(phase.equals("recover")){
            ui.idle=false;
            ui.page=UiUpdates.livePage=version;
            control=change("recover 102 100");
            AppUpdates.resume(chat);cycle();
            assert chat.recreates==0&&UiUpdates.livePage==0&&ui.offer==0;
            ui.idle=true;cycle();
            assert chat.recreates==1&&chat.installs==0;
            return;
        }
        if(phase.equals("live-freeze")){
            ui.devLive=new Object();GeniePhone.busy=true;interrupt=change("freeze 102");
            AppUpdates.resume(chat);cycle();Handler.complete();
            assert ui.offer==102&&downloads==1&&chat.installs==0;
            GeniePhone.busy=false;ui.devLive=null;cycle();
            assert ui.offer==0&&chat.installs==0&&Handler.tasks.isEmpty();
            return;
        }
        if(phase.equals("dev-live-freeze")){
            ui.devLive=new Object();interrupt=change("freeze 102");
            AppUpdates.resume(chat);cycle();Handler.complete();
            assert chat.installs==0&&ui.offer==0&&downloads==1&&ui.devLive!=null;
            return;
        }
        if(phase.equals("freeze")){
            interrupt=change("freeze 102");
            AppUpdates.resume(chat);cycle();Handler.complete();
            assert chat.installs==0&&ui.offer==0&&downloads==1;
            control=initial;resume();cycle();
            assert chat.installs==0&&ui.offer==0&&ui.check.equals("offline");
            control=null;resume();cycle();
            assert chat.installs==0&&ui.offer==0&&ui.check.equals("offline");
            control=change("cancel 102");resume();cycle();
            assert ui.offer==0&&!Files.exists(Path.of("apk/Genie-102-arm64.apk"));
            return;
        }
        control=change("roll 102 1 0 10000 "+(now+3600)+" 1");
        ConnectivityManager.metered=true;
        AppUpdates.resume(chat);cycle();
        assert ui.offer==0&&downloads==0&&Handler.tasks.isEmpty();
        ConnectivityManager.metered=false;resume();cycle();Handler.complete();
        assert downloads==1&&ui.offer==0&&chat.installs==0&&chat.recreates==0&&chat.permission==null;
        resume();cycle();assert downloads==1&&ui.offer==0&&Handler.tasks.isEmpty();
        control=change("open 102");resume();cycle();Handler.complete();
        assert downloads==1&&chat.installs==1;
    }
    static void run(String phase)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->new URLStreamHandler(){
            protected URLConnection openConnection(URL u){return new Server(u);}
        });
        if(phase.startsWith("control-")){controls(phase.substring(8));return;}
        if(phase.startsWith("dev-")){development(phase.substring(4));return;}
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
    subprocess.run(['javac', '-d', root, APP / 'AppUpdates.java', APP / 'DevelopmentChannel.java',
                    APP / 'ReleaseControl.java', APP / 'ReleaseControlClient.java', APP.parent / 'ReleaseControlTool.java',
                    *root.glob('*.java')], check=True)
    for phase in ('control-dev-live-freeze','control-live-freeze', 'control-early', 'control-freeze', 'control-preload', 'control-recover', 'control-reserve', 'control-audience'):
        with tempfile.TemporaryDirectory(dir=root) as sandbox:
            subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.Discovery', phase],
                           cwd=sandbox, check=True, timeout=15)
    for phase in ('discover', 'replacement', 'active', 'restart'):
        subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.Discovery', phase],
                       cwd=root, check=True, timeout=15)
    for phase in ('live-update','live-update-ota','live-call', 'live-ota', 'live-wake', 'live-wake-disabled', 'live-replaced', 'early', 'early-off', 'early-master', 'early-cancel', 'screen', 'manual', 'background', 'wake', 'cancel-job', 'wake-ota', 'other-screen', 'optout', 'defer', 'ota-optout', 'permission', 'changed', 'digest',
                  'version', 'master', 'channel', 'pause', 'late', 'cancel'):
        with tempfile.TemporaryDirectory(dir=root) as sandbox:
            subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.Discovery', 'dev-' + phase],
                           cwd=sandbox, check=True, timeout=15)
    print('Development idle activation, OTA, APK, channel, opt-out, permission, cancel and failure passed')
    print('Background discovery, restart, revalidation, throttling, cancellation and permission return passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        test_discovery(Path(tmp))
    import sys
    subprocess.run([sys.executable, '-B', APP.parent / 'tests' / 'DevLiveReturnCheck.py'], check=True)
