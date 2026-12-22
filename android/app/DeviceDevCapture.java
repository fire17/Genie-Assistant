package io.akeyo.genie.qa;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.ArrayList;

/** One local, foreground consent ceremony. No grants or projection tokens
 * enter the web UI, persistent state, service intents or developer link. */
final class DeviceDevCapture {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static volatile DeviceDevCapture current;
    private static int next=17999;
    private static volatile boolean speaking;
    private final GenieChat host;
    private final int code;
    private final long until=SystemClock.elapsedRealtime()+90000;
    private final boolean wantMic,wantMedia;
    private Runnable approved;
    private final Runnable resume=this::advance;
    private final Runnable expire=this::timeout;
    private final Runnable startup=()->{
        if(current==this&&this.service==null)failed();
    };
    private boolean asked,projected,permitted;
    private Intent token;
    private long lease;
    private volatile DeviceDevCaptureService service;
    private volatile boolean mic,media;

    private DeviceDevCapture(GenieChat host,boolean mic,boolean media,Runnable approved){
        this.host=host;wantMic=mic;wantMedia=media;this.approved=approved;
        // Ignore stale activity results even if the owner starts a new session.
        next=next>=24999?18000:next+1;code=next;
    }
    private static void ui(Runnable job){
        if(Looper.myLooper()==Looper.getMainLooper())job.run();
        else main.post(job);
    }
    static boolean pending(GenieChat host){
        DeviceDevCapture c=current;
        return c!=null&&c.host==host&&c.approved!=null;
    }
    static void request(GenieChat host,boolean mic,boolean media,Runnable approved){
        ui(()->{
            if(current!=null)stop(current.host);
            DeviceDevCapture c=new DeviceDevCapture(host,mic,media,approved);
            current=c;main.postDelayed(c.expire,90000);c.advance();
        });
    }
    private boolean granted(String permission){
        return host.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;
    }
    private void advance(){
        if(current!=this||approved==null)return;
        if(host.isFinishing()||host.isDestroyed()||SystemClock.elapsedRealtime()>=until){timeout();return;}
        // Runtime permission results can arrive before Activity.onResume().
        if(!host.hasWindowFocus()||host.surface==null||!host.surface.releaseReady()){
            main.postDelayed(resume,100);return;
        }
        if((wantMic||wantMedia)&&!asked){
            asked=true;
            ArrayList<String> need=new ArrayList<>();
            if(!granted(Manifest.permission.RECORD_AUDIO))need.add(Manifest.permission.RECORD_AUDIO);
            if(Build.VERSION.SDK_INT>=33&&!granted(Manifest.permission.POST_NOTIFICATIONS))
                need.add(Manifest.permission.POST_NOTIFICATIONS);
            if(!need.isEmpty()){
                try{host.requestPermissions(need.toArray(new String[0]),code);return;}
                catch(RuntimeException denied){permitted=false;}
            }else permitted=true;
        }
        permitted=permitted&&granted(Manifest.permission.RECORD_AUDIO)&&ChatNotifications.allowed(host);
        if(wantMedia&&permitted&&!projected){
            projected=true;
            try{
                MediaProjectionManager manager=host.getSystemService(MediaProjectionManager.class);
                host.startActivityForResult(manager.createScreenCaptureIntent(),code);return;
            }catch(RuntimeException denied){token=null;}
        }
        mic=wantMic&&permitted;media=wantMedia&&permitted&&token!=null;
        if(wantMic&&!mic)DeviceDevChoice.disable(host,DeviceDevChoice.MIC);
        if(wantMedia&&!media)DeviceDevChoice.disable(host,DeviceDevChoice.MEDIA);
        Runnable proceed=approved;approved=null;
        proceed.run();
    }
    static boolean permission(GenieChat host,int code,int[] grants){
        DeviceDevCapture c=current;
        if(c==null||c.host!=host||c.code!=code||!c.asked||c.projected||c.approved==null)return false;
        c.permitted=grants!=null&&grants.length>0;
        if(c.permitted)for(int grant:grants)if(grant!=PackageManager.PERMISSION_GRANTED)c.permitted=false;
        main.post(c.resume);return true;
    }
    static boolean chosen(GenieChat host,int code,int result,Intent data){
        DeviceDevCapture c=current;
        if(c==null||c.host!=host||c.code!=code||!c.projected||c.approved==null)return false;
        c.token=result==Activity.RESULT_OK?data:null;
        main.post(c.resume);return true;
    }
    static void start(GenieChat host,long lease){
        ui(()->{
            DeviceDevCapture c=current;
            if(c==null||c.host!=host||c.approved!=null||c.lease!=0||lease==0)return;
            main.removeCallbacks(c.expire);c.lease=lease;
            if(c.wantMic&&!c.mic)DeviceDev.unavailable(lease,"mic");
            if(c.wantMedia&&!c.media)DeviceDev.unavailable(lease,"media");
            c.mic&=DeviceDev.allow(lease,"mic");c.media&=DeviceDev.allow(lease,"media");
            if(!c.mic&&!c.media){c.token=null;return;}
            if(!host.hasWindowFocus()||host.isFinishing()||host.isDestroyed()){c.timeout();return;}
            try{
                host.startForegroundService(new Intent(host,DeviceDevCaptureService.class).putExtra("session",c.code));
                main.postDelayed(c.startup,4500);
            }catch(RuntimeException denied){c.failed();}
        });
    }
    private void failed(){
        token=null;
        if(mic){mic=false;DeviceDev.unavailable(lease,"mic");}
        if(media){media=false;DeviceDev.unavailable(lease,"media");}
    }
    static boolean attach(DeviceDevCaptureService service,int id){
        DeviceDevCapture c=current;
        if(c==null||c.code!=id||c.lease==0||c.service!=null)return false;
        main.removeCallbacks(c.startup);
        if(!c.host.hasWindowFocus()||c.host.isDestroyed()||c.host.isFinishing()){c.failed();return false;}
        Intent grant=c.token;c.token=null;
        c.service=service;
        return service.begin(id,c.lease,c.mic,c.media?grant:null,speaking);
    }
    static void detached(DeviceDevCaptureService service){
        DeviceDevCapture c=current;
        if(c!=null&&c.service==service){c.service=null;c.failed();}
    }
    static void cancel(int id){
        DeviceDevCapture c=current;
        if(c!=null&&c.code==id)DeviceDev.stop(c.host);
    }
    private void timeout(){
        if(current!=this)return;
        stop(host);DeviceDev.interrupted(host);
    }
    static void stop(GenieChat host){
        DeviceDevCapture c=current;
        if(c==null||c.host!=host)return;
        ui(()->{
            if(current!=c)return;
            current=null;main.removeCallbacks(c.expire);main.removeCallbacks(c.resume);main.removeCallbacks(c.startup);
            c.token=null;c.approved=null;c.mic=false;c.media=false;
            if(c.service!=null)c.service.finish();
        });
    }
    static void disable(String source){
        DeviceDevCapture c=current;
        if(c==null)return;
        if("media".equals(source)){c.media=false;c.token=null;}
        if("mic".equals(source))c.mic=false;
        ui(()->{if(current==c&&c.service!=null)c.service.disable(source);});
    }
    // Yield immediately before the foreground owner opens its microphone.
    static void jerry(boolean starting){
        speaking=starting;
        DeviceDevCapture c=current;
        DeviceDevCaptureService s=c==null?null:c.service;
        if(s!=null)s.jerry(starting);
    }
    static void relinquish(){
        DeviceDevCapture c=current;
        if(c==null||!c.mic||c.lease==0)return;
        c.mic=false;
        if(c.service!=null)c.service.disable("mic");
        DeviceDev.unavailable(c.lease,"mic");
    }
}
