"""Use the real update receipt, Live controller and choice policy with a synthetic Android host."""
from pathlib import Path
import subprocess
import tempfile

APP = Path(__file__).resolve().parents[1] / 'app'
STUBS = {
    'android.content.Context': '''
        public static final int MODE_PRIVATE=0;
        static final SharedPreferences phone=new SharedPreferences();
        public SharedPreferences getSharedPreferences(String name,int flags){return phone;}
        public <T>T getSystemService(Class<T> type){
            try{return type.getConstructor().newInstance();}catch(Exception e){throw new AssertionError(e);}
        }
        public static Intent launched;
        public void startActivity(Intent i){launched=i;}
        public Context getContentResolver(){return this;}
        public Context getResources(){return this;}
        public Context getConfiguration(){return this;}
        public int getLayoutDirection(){return 0;}
    ''',
    'android.content.SharedPreferences': '''
        private final java.util.Map<String,Object> data=new java.util.HashMap<>();
        public boolean contains(String k){return data.containsKey(k);}
        public int getInt(String k,int d){return (int)data.getOrDefault(k,d);}
        public long getLong(String k,long d){return (long)data.getOrDefault(k,d);}
        public String getString(String k,String d){return (String)data.getOrDefault(k,d);}
        public boolean getBoolean(String k,boolean d){return (boolean)data.getOrDefault(k,d);}
        public Editor edit(){return new Editor();}
        public class Editor {
            public Editor putInt(String k,int v){data.put(k,v);return this;}
            public Editor putLong(String k,long v){data.put(k,v);return this;}
            public Editor putBoolean(String k,boolean v){data.put(k,v);return this;}
            public Editor putString(String k,String v){data.put(k,v);return this;}
            public Editor remove(String k){data.remove(k);return this;}
            public boolean commit(){return true;}
            public void apply(){}
        }
    ''',
    'android.content.Intent': '''
        public static final String ACTION_MAIN="MAIN";
        public static final int FLAG_ACTIVITY_NEW_TASK=1;
        String id;
        public static Intent makeMainActivity(ComponentName n){return new Intent();}
        public Intent addFlags(int flags){return this;}
        public Intent setIdentifier(String val){id=val;return this;}
        public String getIdentifier(){return id;}
        public String getAction(){return ACTION_MAIN;}
    ''',
    'android.content.ComponentName': 'public ComponentName(Context c,Class<?> t){}',
    'android.content.pm.PackageManager': 'public static final int PERMISSION_GRANTED=0;',
    'android.app.Activity': 'public boolean hasWindowFocus(){return true;}',
    'android.app.KeyguardManager': 'public static boolean lock;public boolean isKeyguardLocked(){return lock;}',
    'android.os.PowerManager': 'public static boolean awake=true;public boolean isInteractive(){return awake;}',
    'android.os.SystemClock': 'public static long now=1000;public static long elapsedRealtime(){return now;}',
    'android.os.Looper': 'public static Looper getMainLooper(){return null;}',
    'android.os.Handler': '''
        public Handler(Looper l){}
        public void postDelayed(Runnable r,long t){}
        public void removeCallbacks(Runnable r){}
        public void removeCallbacksAndMessages(Object o){}
    ''',
    'android.Manifest': 'public static class permission {public static String RECORD_AUDIO="mic";}',
    'android.provider.Settings': '''
        public static class Global {
            public static int boot=1,BOOT_COUNT;
            public static int getInt(Object c,int k,int d){return boot;}
        }
    ''',
    'android.app.NotificationManager': '''
        public static final int IMPORTANCE_LOW=0;
        public boolean areNotificationsEnabled(){return false;}
        public void cancel(int id){}
        public void createNotificationChannel(Object c){}
        public void notify(int n,Object b){}
    ''',
    'android.app.NotificationChannel': 'public NotificationChannel(String c,String n,int i){}',
    'android.app.Notification': '''
        public static class Builder {
            public Builder(Object o,String n){}
            public Builder setSmallIcon(int i){return this;}
            public Builder setContentTitle(String s){return this;}
            public Builder setContentText(String s){return this;}
            public Builder setOnlyAlertOnce(boolean b){return this;}
            public Builder setAutoCancel(boolean b){return this;}
            public Builder setTimeoutAfter(int t){return this;}
            public Builder setContentIntent(Object o){return this;}
            public Object build(){return null;}
        }
    ''',
    'android.app.PendingIntent': '''
        public static final int FLAG_IMMUTABLE=0;
        public static Object getActivity(Object c,int n,Object i,int flags){return null;}
    ''',
    'android.R': 'public static class drawable {public static int stat_notify_chat;}',
    'android.view.View': 'public static int LAYOUT_DIRECTION_RTL=1;',
    'org.json.JSONObject': '''
        public static String quote(String s){return s;}
        public final java.util.Map<String,Object> fields=new java.util.HashMap<>();
        public JSONObject put(String s,Object o){fields.put(s,o);return this;}
    '''
}
TEST = '''
package io.akeyo.genie.qa;
import android.os.*;
import android.content.*;
import android.app.KeyguardManager;
import java.util.function.Consumer;

class AppUpdates {
    static SharedPreferences updates=new SharedPreferences();
    static boolean dev=true,enabled=true,idle=true;
    static boolean audioIdle(Context c){return idle;}
    static boolean enabled(Context c){return enabled;}
    static boolean development(Context c){return dev;}
    static SharedPreferences prefs(Context c){return updates;}
}
class UiUpdates {static int base;static int installed(Context c){return base;}}
class DeviceDevReturn {static String id;static String pair(Context c){return id;}}
class DeviceDev {
    static GenieSurface screen;
    static long token=1;
    static long lease(){return token;}
    static boolean ready(GenieSurface s){return screen==s;}
    static boolean linked(GenieSurface s){return screen==s;}
    static boolean active(GenieSurface s){return screen==s;}
    static GenieSurface surface(long token){return token==lease()?screen:null;}
    static void restore(GenieSurface s,int mask,String id){}
    static boolean talkEnabled(GenieSurface s){return true;}
    static void reportLive(long id,String a,String b){}
    static void clearObservations(GenieSurface s){}
    static void stopTalk(GenieSurface s){}
}
class GenieChat extends android.app.Activity {
    DevLiveReturn outgoingLive;
    boolean gesture;
    boolean consumeSmsGesture(){boolean ok=gesture;gesture=false;return ok;}
}
class GenieSurface extends Context {
    final GenieSurface devPage=this,web=this;
    final GenieChat host=new GenieChat();
    final PhoneProviders provider=new PhoneProviders();
    DeviceDevLive devLive;
    DevLiveReturn liveReturn;
    int page,offers;
    boolean focused=true,visible=true,permit=true,mic=true,safe=true;
    boolean base(){return true;}
    boolean releaseReady(){return visible;}
    boolean hasWindowFocus(){return focused;}
    boolean isShown(){return visible;}
    boolean reviewSafe(){return safe;}
    int currentPage(){return page;}
    int checkSelfPermission(String p){return mic?0:1;}
    Context getBaseContext(){return host;}
    String key;
    Runnable countdown;
    void evaluateJavascript(String code,Consumer<String> callback){
        if(callback==null)return;
        if(code.contains(",false)")){
            offers++;key=code.split("'")[1];
        }else assert code.contains(key)&&code.contains(",true)");
        callback.accept(permit?"true":"false");
    }
    void postDelayed(Runnable r,long t){assert countdown==null&&t==5000;countdown=r;}
    void resumeUpdatedLive(){DeviceDevLive.resumeUpdated(this,provider);}
}
class NativeVoiceSession {void mute(boolean value){} void hush(boolean value){}}
class PhoneProviders {
    interface DevListener {boolean autoLab();boolean pairedReplies();boolean longHandoff();}
    int starts;
    boolean devReady(){return true;}
    void devStart(String key,DevListener call){starts++;}
    void devStop(String key){}
    boolean devAudio(String key,DevLiveAudio audio){return true;}
    boolean devQuiet(String key){return true;}
    String notice="";int spoken;
    void devResult(String key,String text,boolean ok){notice=text;spoken++;}
    void devLabAnswer(String key,String text){}
    void devLabReceipt(String key,boolean he){}
}
class PhoneCodexProtocol {
    static final int SHORT_HANDOFF=400;
    static String cleanText(String s,int n){return s;}
    static boolean labIntent(String s){return false;}
    static boolean directLab(String s){return false;}
}
class DevMedia {
    DevMedia(GenieChat host,Consumer<String> changed){}
    void close(){} void open(){} void refresh(){} void volume(){}
}
class Check {
    static final String START="1234567890abcdef1234567890abcdef";
    static GenieSurface begin(){
        SystemClock.now+=1000;
        Context.launched=null;
        UiUpdates.base=100;
        AppUpdates.dev=AppUpdates.enabled=AppUpdates.idle=PowerManager.awake=true;
        KeyguardManager.lock=false;
        DeviceDevReturn.id="fixture";
        GenieSurface s=DeviceDev.screen=new GenieSurface();
        DeviceDevChoice.begin(s,16);
        DevLiveReturn.remember(s,false);
        assert DevLiveReturn.choice(s)==0;
        s.host.gesture=true;
        DeviceDevLive.start(s,s.provider,START,false,true,true,true,true);
        assert s.provider.starts==1&&s.devLive.autoLab()&&DevLiveReturn.choice(s)==1;
        assert DevLiveReturn.capture(s,101,false)==null; // connecting only
        s.devLive.event("started","gpt-live-1.1");
        return s;
    }
    static GenieSurface handoff(boolean page){
        GenieSurface s=begin();
        s.host.outgoingLive=DevLiveReturn.capture(s,101,page);
        assert s.host.outgoingLive!=null;
        DeviceDevLive.end(s,null);
        assert DevLiveReturn.capture(s,101,page)==null;
        if(!page)UpdateReturn.armDevelopment(s.host,101);
        return s;
    }
    static GenieSurface offer(boolean page){
        GenieSurface old=handoff(page),s=DeviceDev.screen=new GenieSurface();
        DeviceDev.token++;
        if(page){
            s.page=101;
            s.liveReturn=old.host.outgoingLive;
        }else{
            UiUpdates.base=101;
            UpdateReturn.replaced(old.host);
            assert Context.launched!=null;
            s.liveReturn=DevLiveReturn.claim(Context.launched);
            assert DevLiveReturn.claim(Context.launched)==null;
        }
        assert s.liveReturn!=null;
        DevLiveReturn.connected(s,DeviceDev.token);
        DevLiveReturn.connected(s,DeviceDev.token);
        s.resumeUpdatedLive();
        assert s.offers==1&&s.countdown!=null&&s.provider.starts==0;
        return s;
    }
    static void blocked(Consumer<GenieSurface> revoke){
        GenieSurface s=offer(false);
        revoke.accept(s);
        s.countdown.run();
        assert s.provider.starts==0&&s.liveReturn==null;
    }
    static void extended()throws Exception{
        GenieSurface s=begin();
        DeviceDevLive live=s.devLive;
        assert !live.longHandoff();
        live.command(DeviceDev.token,"handoff.poll");
        live.command(DeviceDev.token+1,"handoff.extended");
        assert !live.longHandoff();
        live.command(DeviceDev.token,"handoff.extended");
        assert live.longHandoff();
        String text=String.join("",java.util.Collections.nCopies(800,"א"));
        assert live.emoji("send_to_agent",text);
        assert "unsupported".equals(live.command(DeviceDev.token,"handoff.poll").fields.get("error"));
        assert "pending".equals(live.handoffPhase);
        assert text.equals(live.command(DeviceDev.token,"handoff.extended").fields.get("input"));
        assert "accepted".equals(live.handoffPhase);
        SystemClock.now+=10001;
        assert !live.longHandoff();
        DeviceDevLive.end(s,null);
        assert !begin().devLive.longHandoff();
    }
    public static void main(String[] args)throws Exception{
        extended();
        for(boolean page:new boolean[]{true,false}){
            GenieSurface s=offer(page);
            DeviceDevLive.end(s,START); // stale Stop cannot address the new session
            SystemClock.now+=5000;s.countdown.run();s.countdown.run();
            assert s.liveReturn==null&&s.provider.starts==1&&s.devLive!=null;
            assert s.devLive.pairedReplies()&&!s.devLive.autoLab();
            s.devLive.event("started","");
            assert DevLiveReturn.capture(s,102,false)!=null;
            DeviceDevLive.end(s,null);
            DevLiveReturn.connected(s,DeviceDev.token);
            assert s.provider.starts==1;
        }
        for(String source:new String[]{"mic","voice"}){
            GenieSurface muted=begin();
            muted.host.gesture=true;
            muted.devLive.mute(START,source,true);
            assert DevLiveReturn.capture(muted,101,true)==null;
            assert DevLiveReturn.capture(muted,101,false)==null;
        }
        GenieSurface updates=begin();
        DeviceDevLive call=updates.devLive;
        call.route="speaker";
        assert !call.canReadout();
        call.event("tool-status","checking");
        assert updates.provider.spoken==0;
        call.event("tool-status","too-long");
        assert updates.provider.spoken==1&&updates.provider.notice.contains("split");
        call.event("tool-status","invalid");
        assert updates.provider.spoken==1;
        updates.host.gesture=true;
        call.mute(START,"mic",true);
        assert call.canReadout();
        call.command(DeviceDev.lease(),"readout.4869");
        assert !call.canReadout();
        SystemClock.now+=120001;
        assert call.canReadout();
        updates.host.gesture=true;
        call.mute(START,"voice",true);
        call.event("tool-status","no-action");
        assert !call.canReadout()&&updates.provider.spoken==1;
        blocked(s->DeviceDevLive.end(s,s.key));
        blocked(s->s.permit=false);
        blocked(s->s.focused=false);
        blocked(s->s.visible=false);
        blocked(s->s.mic=false);
        blocked(s->s.safe=false);
        blocked(s->AppUpdates.dev=false);
        blocked(s->AppUpdates.enabled=false);
        blocked(s->AppUpdates.idle=false);
        blocked(s->KeyguardManager.lock=true);
        blocked(s->PowerManager.awake=false);
        blocked(s->DeviceDevChoice.stop(s));
        blocked(s->{DevLiveReturn.revoke(s);DeviceDevChoice.begin(s,16);});
        blocked(s->DeviceDevChoice.begin(s,2));
        blocked(s->DevLiveReturn.remember(s,false));
        blocked(s->DeviceDevReturn.id="changed");
        blocked(s->DeviceDev.token++);
        blocked(s->DeviceDev.screen=null);
        blocked(s->s.page=102);
        blocked(s->SystemClock.now+=120001);
        GenieSurface s=handoff(false);
        DevLiveReturn.revoke(s.host);
        UiUpdates.base=101;UpdateReturn.replaced(s.host);
        assert Context.launched!=null&&DevLiveReturn.claim(Context.launched)==null;
        s=handoff(false);
        UpdateReturn.resumed(s.host); // installer cancellation
        UiUpdates.base=101;UpdateReturn.replaced(s.host);assert Context.launched==null;
        s=handoff(false);
        android.provider.Settings.Global.boot++;
        UiUpdates.base=101;UpdateReturn.replaced(s.host);assert Context.launched==null;
        s=handoff(false);
        UiUpdates.base=102;UpdateReturn.replaced(s.host);assert Context.launched==null;
        s=handoff(false);
        UiUpdates.base=101;UpdateReturn.replaced(s.host);
        assert DevLiveReturn.claim(new Intent())==null; // normal launcher
        assert DevLiveReturn.claim(Context.launched)==null;
        s=begin();DeviceDevLive.end(s,null);
        DeviceDevLive.start(s,s.provider,START,false,true,true,false,true);
        assert s.devLive==null; // no gesture
        s.host.gesture=true;
        DeviceDevLive.start(s,s.provider,START,false,true,true,false);
        s.devLive.event("started","");
        assert DevLiveReturn.capture(s,101,false)==null; // older UI never opts in
        System.out.println("Live update handoff, cancellation, replay, repeated updates and grant checks passed");
    }
}
'''


def check(root):
    for full, source in STUBS.items():
        package, name = full.rsplit('.', 1)
        base = ' extends android.content.Context' if name == 'Activity' else ''
        (root / f'{name}.java').write_text(f'package {package}; public class {name}{base} {{ {source} }}')
    (root / 'Check.java').write_text(TEST)
    classes = ('DevLiveReturn', 'DevLiveAudio', 'DeviceDevLive', 'DevObservation', 'DevLiveProof', 'DevCaptions', 'DevBulletin',
               'UpdateReturn', 'UpdateReturnState', 'DeviceDevChoice', 'UpdateFeed')
    subprocess.run(['javac', '--release', '8', '-encoding', 'UTF-8', '-d', root,
                    *(APP / f'{name}.java' for name in classes), *root.glob('*.java')], cwd=root, check=True)
    subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.Check'], check=True)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        check(Path(temp))
