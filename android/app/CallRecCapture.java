package io.akeyo.genie.qa;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.*;
import android.os.*;
import android.telephony.*;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.util.*;

/**
 * One visible, explicitly requested local capture. Neither the notification nor
 * phone events can create a request. No boot, sticky restart or cloud access.
 */
@SuppressWarnings("deprecation")
public final class CallRecCapture extends Service {
    private static final String CHANNEL="genie.capture.active";
    private static final int NOTICE=48119;
    private static final long RESERVE=64L*1024*1024;
    private static volatile CallRecSession current;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Map<TelephonyManager,PhoneStateListener> listeners=new HashMap<>();
    private CallRecSession request;
    private boolean writing,detached,phoneActive,audioCall;

    private volatile TelephonyManager bound;

    static String start(Activity host,boolean nextCall){return start(host,nextCall,false);}
    static String start(Activity host,boolean nextCall,boolean repeat){
        return repeat&&!nextCall?"invalid":launch(host,nextCall,repeat,null,"");
    }
    static String startWhatsApp(Activity host,Object call,String title){
        return call==null?"unavailable":launch(host,false,false,call,title);
    }
    static boolean recording(Object call){
        CallRecSession s=current;
        return s!=null&&s.recording(call);
    }
    static void phoneAudioClaimed(){
        CallRecSession s=current;
        if(s!=null)s.phoneAudioClaimed();
    }
    static void frame(Object call,byte[] up,int offset,byte[] down,boolean muted){
        CallRecSession s=current;
        if(s!=null)s.frame(call,up,offset,down,muted);
    }
    static void stopWhatsApp(Object call){
        CallRecSession s=current;
        if(s!=null)s.stopCall(call);
    }
    static void stop(){CallRecSession s=current;if(s!=null)s.stop("");}
    static JSONObject status(){
        JSONObject result=new JSONObject();
        CallRecSession s=current;
        try{
            result.put("phase",s==null?"idle":s.phase).put("repeat",s!=null&&s.repeat&&s.busy());
            if(s!=null){
                if(s.repeat&&s.busy())result.put("until",deadline(s));
                result.put("id",s.id).put("since",s.since).put("level",s.level)
                    .put("source",s.source).put("duration",s.duration).put("error",s.error);
            }
        }catch(org.json.JSONException ignored){}
        return result;
    }
    private static String label(String en,String he){
        String lang=Locale.getDefault().getLanguage();
        return ("he".equals(lang)||"iw".equals(lang))?he:en;
    }
    private static boolean granted(Context c,String permission){
        return c.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;
    }
    private static String access(Context c,boolean next){
        if(!granted(c,Manifest.permission.RECORD_AUDIO))return "permission";
        if(next&&!granted(c,Manifest.permission.READ_PHONE_STATE))return "phone";
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        NotificationChannel ch=nm.getNotificationChannel(CHANNEL);
        if(!nm.areNotificationsEnabled()||ch==null||ch.getImportance()==NotificationManager.IMPORTANCE_NONE||
           Build.VERSION.SDK_INT>=33&&!granted(c,Manifest.permission.POST_NOTIFICATIONS))return "notifications";
        return "";
    }
    private static synchronized String launch(Activity host,boolean next,boolean repeat,Object call,String title){
        if(current!=null&&current.busy())return "busy";
        if(host.isFinishing()||host.isDestroyed()||host.getSystemService(KeyguardManager.class).isDeviceLocked())return "unavailable";
        try{
            NotificationChannel ch=new NotificationChannel(CHANNEL,label("Call recording","הקלטת שיחה"),NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            host.getSystemService(NotificationManager.class).createNotificationChannel(ch);
            String problem=access(host,next);
            if(!problem.isEmpty())return problem;
            if(next){
                TelephonyManager phone=host.getSystemService(TelephonyManager.class);
                if(phone==null||!phone.isVoiceCapable())return "phone";
                if(phone.getCallState()!=TelephonyManager.CALL_STATE_IDLE)return "active";
            }
            CallRecSession s=new CallRecSession(next,repeat,SystemClock.elapsedRealtime(),System.currentTimeMillis());
            if(call!=null){s.source="whatsapp";s.title=title.length()<=100?title.trim():"";s.mix=new CallRecSession.Mix(call);}
            current=s;
            Intent intent=new Intent(host,CallRecCapture.class).setAction("start").setIdentifier(s.ticket);
            if(host.startForegroundService(intent)==null)throw new IllegalStateException();
            return "";
        }catch(RuntimeException failure){
            if(current!=null)current.finish(false,"unavailable");
            return "unavailable";
        }
    }
    private static long deadline(CallRecSession s){
        return System.currentTimeMillis()+s.remaining(SystemClock.elapsedRealtime());
    }
    private Notification notice(boolean waiting){
        Intent cancel=new Intent(this,CallRecCapture.class).setAction("stop").setIdentifier(request.ticket);
        PendingIntent stop=PendingIntent.getService(this,NOTICE,cancel,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_ONE_SHOT);
        String text=waiting?label("One phone call within 15 minutes","שיחת טלפון אחת ב־15 הדקות הקרובות"):
            label("Saving on this device","שמירה במכשיר הזה");
        String action=waiting?label("Cancel","ביטול"):label("Stop","עצירה");
        if(request.repeat){
            String end=android.text.format.DateFormat.getTimeFormat(this).format(new Date(deadline(request)));
            text=label("Cellular calls until ","שיחות סלולריות עד ")+end;
            action=label("Stop all","עצירת הכול");
        }
        Notification.Builder b=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now).setOngoing(true)
            .setOnlyAlertOnce(true).setLocalOnly(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentTitle(waiting?label("Waiting for the next call","ממתין לשיחה הבאה"):label("Recording audio","מקליט שמע"))
            .setContentText(text)
            .setDeleteIntent(stop)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,
                action,stop).build());
        if(!waiting)b.setUsesChronometer(true).setWhen(System.currentTimeMillis());
        Intent open=getPackageManager().getLaunchIntentForPackage(getPackageName());
        if(open!=null)b.setContentIntent(PendingIntent.getActivity(this,NOTICE,open,PendingIntent.FLAG_IMMUTABLE));
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }
    private void foreground(boolean waiting){
        if(Build.VERSION.SDK_INT>=30)startForeground(NOTICE,notice(waiting),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        else startForeground(NOTICE,notice(waiting));
    }
    private void refresh(boolean waiting){
        getSystemService(NotificationManager.class).notify(NOTICE,notice(waiting));
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        CallRecSession s=current;
        if(intent==null||s==null||!s.busy()||!s.ticket.equals(intent.getIdentifier())){
            if(request==null)stopSelf(startId);
            return START_NOT_STICKY;
        }
        if("stop".equals(intent.getAction())){
            s.stop("");
            if(request==null)stopSelf(startId);
            return START_NOT_STICKY;
        }
        if(request!=null)return START_NOT_STICKY;
        request=s;
        try{
            String denied=access(this,s.next);
            if(!denied.isEmpty())s.stop(denied);
            if(SystemClock.elapsedRealtime()-s.requested>=15000)s.stop("unavailable");
            if(s.phase.equals("stopping")){finish(false,"");return START_NOT_STICKY;}
            foreground(s.next);
            if(s.next){
                if(!s.arm(SystemClock.elapsedRealtime())||!watchPhones())s.stop("phone");
            }else begin();
            check.run();
        }catch(RuntimeException denied){abort("unavailable");}
        return START_NOT_STICKY;
    }
    // PhoneStateListener works on API 29 too. Do not request the call log,
    // inspect the number or use audio mode alone to start a recording.
    private boolean watchPhones(){
        TelephonyManager tm=getSystemService(TelephonyManager.class);
        List<SubscriptionInfo> sims=getSystemService(SubscriptionManager.class).getActiveSubscriptionInfoList();
        if(sims==null||tm==null)return false;
        for(SubscriptionInfo info:sims){
            int sim=info.getSubscriptionId();
            TelephonyManager phone=tm.createForSubscriptionId(sim);
            PhoneStateListener listener=new PhoneStateListener(){
                @Override public void onCallStateChanged(int state,String ignored){
                    if(detached||request==null)return;
                    if(state==TelephonyManager.CALL_STATE_IDLE)request.disconnected(sim);
                    if(state!=TelephonyManager.CALL_STATE_OFFHOOK||!request.connected(sim,SystemClock.elapsedRealtime()))return;
                    try{
                        String denied=access(CallRecCapture.this,true);
                        if(!denied.isEmpty()){abort(denied);return;}
                        if(!offHook(phone)||tm.getCallState()!=TelephonyManager.CALL_STATE_OFFHOOK){
                            abort("phone");return;
                        }
                        bound=phone;
                        request.title=label("Cellular call","שיחה סלולרית");
                        phoneActive=true;refresh(false);begin();
                    }catch(RuntimeException unavailable){abort("phone");}
                }
            };
            phone.listen(listener,PhoneStateListener.LISTEN_CALL_STATE);
            listeners.put(phone,listener);
        }
        return !listeners.isEmpty();
    }
    private static boolean offHook(TelephonyManager line){
        return line!=null&&(Build.VERSION.SDK_INT>=31?line.getCallStateForSubscription():line.getCallState())
            ==TelephonyManager.CALL_STATE_OFFHOOK;
    }
    private void checkCall(){
        if(request.mix!=null)return;
        if(request.next&&!offHook(bound)){request.hangup();return;}
        if(granted(this,Manifest.permission.READ_PHONE_STATE)){
            TelephonyManager phone=getSystemService(TelephonyManager.class);
            if(phone!=null&&phone.isVoiceCapable()){
                int state=phone.getCallState();
                if(state==TelephonyManager.CALL_STATE_OFFHOOK)phoneActive=true;
                if(phoneActive&&state==TelephonyManager.CALL_STATE_IDLE)request.hangup();
            }
        }else if(phoneActive)request.stop("phone");
        int mode=getSystemService(AudioManager.class).getMode();
        if(mode==AudioManager.MODE_IN_CALL||mode==AudioManager.MODE_IN_COMMUNICATION)audioCall=true;
        else if(audioCall&&mode==AudioManager.MODE_NORMAL)request.stop("");
    }
    private final Runnable check=new Runnable(){
        @Override public void run(){
            if(detached||request==null)return;
            try{
                String denied=access(CallRecCapture.this,request.next);
                if(!denied.isEmpty())request.stop(denied);
                if((request.repeat||request.phase.equals("armed"))&&request.expired(SystemClock.elapsedRealtime()))
                    request.stop("timeout");
                if(request.phase.equals("recording"))checkCall();
            }catch(RuntimeException unavailable){request.stop("unavailable");}
            if(!writing&&request.phase.equals("stopping"))finish(false,"");
            else main.postDelayed(this,writing?600:1000);
        }
    };
    private void begin(){
        CallRecSession s=request;
        if(!s.begin(System.currentTimeMillis()))return;
        writing=true;
        new Thread(()->capture(s),"Genie local recording").start();
    }
    private void abort(String reason){
        request.stop(reason);
        if(!writing)finish(false,"");
    }
    private void detach(){
        detached=true;
        main.removeCallbacks(check);
        for(Map.Entry<TelephonyManager,PhoneStateListener> e:listeners.entrySet())
            try{e.getKey().listen(e.getValue(),PhoneStateListener.LISTEN_NONE);}catch(RuntimeException ignored){}
        listeners.clear();
    }
    private void finish(boolean saved,String reason){
        writing=false;
        // Keep the same visible service and Stop ticket, never a scheduled
        // restart. The previous writer has released its mic and closed its file.
        if(!detached&&request.repeat&&saved&&reason.isEmpty()){
            try{
                String denied=access(this,true);
                if(!denied.isEmpty())request.stop(denied);
                else if(getSystemService(TelephonyManager.class).getCallState()!=TelephonyManager.CALL_STATE_IDLE)
                    request.stop("busy");
                else if(request.rearm(true,reason,SystemClock.elapsedRealtime(),System.currentTimeMillis())){
                    bound=null;phoneActive=false;audioCall=false;
                    refresh(true);return;
                }
            }catch(RuntimeException unavailable){request.stop("unavailable");}
        }
        if(!detached){
            detach();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
        }
        request.finish(saved,reason);
    }
    @Override public void onTaskRemoved(Intent task){
        if(request!=null)abort("");
        super.onTaskRemoved(task);
    }
    @Override public void onDestroy(){
        detach();
        if(request!=null){
            request.stop("");
            if(!writing)request.finish(false,"");
        }
        super.onDestroy();
    }

    // Ordinary microphone sources only. Never open a second microphone for a
    // Genie WhatsApp call, change speaker routing or request call output.
    private final class Microphone implements AutoCloseable {
        private final int vr=MediaRecorder.AudioSource.VOICE_RECOGNITION,mic=MediaRecorder.AudioSource.MIC;
        private final boolean preferMic=getSharedPreferences("callrec",MODE_PRIVATE).getBoolean("mic",false);
        private AudioRecord input;
        private int tried;
        boolean open(CallRecSession s){
            close();
            if(s.next&&(!offHook(bound)||s.repeat&&s.expired(SystemClock.elapsedRealtime())))return false;
            int channel=AudioFormat.CHANNEL_IN_MONO,pcm=AudioFormat.ENCODING_PCM_16BIT;
            int rate=CallRecSession.RATE,min=AudioRecord.getMinBufferSize(rate,channel,pcm);
            if(min<=0)return false;
            while(tried<2&&s.phase.equals("recording")){
                boolean useMic=tried++==0?preferMic:!preferMic;
                int source=useMic?mic:vr;
                try{
                    input=new AudioRecord(source,rate,channel,pcm,Math.max(min,rate));
                    if(input.getState()==AudioRecord.STATE_INITIALIZED){
                        input.startRecording();
                        if(input.getRecordingState()==AudioRecord.RECORDSTATE_RECORDING){
                            s.source=source==mic?"mic":"vr";
                            return true;
                        }
                    }
                }catch(IllegalStateException|IllegalArgumentException failed){}
                close();
            }
            return false;
        }
        @Override public void close(){
            if(input!=null){
                try{input.release();}catch(RuntimeException ignored){}
                input=null;
            }
        }
    }
    private static void mark(File side,String source)throws IOException{
        try(FileOutputStream out=new FileOutputStream(side)){
            out.write(source.getBytes(StandardCharsets.UTF_8));
        }
    }
    private String stream(CallRecSession s,CallRecSession.Wave wave,File dir,File side,Microphone mic)throws IOException{
        AudioRecord input=mic==null?null:mic.input;
        CallRecSession.Mix mix=s.mix;
        byte[] block=new byte[input==null?CallRecSession.Mix.SIZE:3200];
        long start=SystemClock.elapsedRealtime(),last=start,checkAt=start;
        while(s.phase.equals("recording")&&!wave.full()){
            long now=SystemClock.elapsedRealtime();
            if(now-start>=CallRecSession.MAX_MS||s.repeat&&s.expired(now)){
                s.stop("");break;
            }
            if(now>=checkAt){
                if(s.next&&!offHook(bound)){s.hangup();break;}
                if(dir.getUsableSpace()<RESERVE)return "storage";
                if(input!=null){
                    AudioRecordingConfiguration cfg=input.getActiveRecordingConfiguration();
                    if(cfg!=null&&cfg.isClientSilenced())return "unsupported";
                    // An opened but flat profile can be device-specific. Only
                    // try the other ordinary mic if the OS permits capture.
                    if(cfg!=null&&mic.tried<2&&wave.flatStart()){
                        if(!mic.open(s))return "unsupported";
                        input=mic.input;
                        mark(side,s.source);
                        last=now;
                    }
                }
                checkAt=now+500;
            }
            int n=input==null?(mix.poll(block)?block.length:0):
                input.read(block,0,block.length,AudioRecord.READ_NON_BLOCKING);
            if(n<0)return "unsupported";
            if(n==0){
                if(input!=null&&now-last>3000)return "unsupported";
                if(mix!=null&&s.duration==0&&now-start>10000)return "unavailable";
                SystemClock.sleep(30);
                continue;
            }
            if(!s.phase.equals("recording")&&(input!=null||!s.error.isEmpty()))break;
            last=now;
            wave.write(block,n);
            s.duration=wave.duration();s.level=wave.level;
            if(input!=null&&wave.silent())return "unsupported";
        }
        // A short call can end between two disk polls. Finalize frames
        // already accepted from that call, never read another mic block.
        if(mix!=null&&s.phase.equals("stopping")&&!wave.full()&&s.error.isEmpty()){
            while(!wave.full()&&mix.poll(block))wave.write(block,block.length);
            s.duration=wave.duration();
        }
        return "";
    }
    private static File directory(Context c){return new File(c.getNoBackupFilesDir(),"callrec");}
    private void capture(CallRecSession s){
        File dir=directory(this),partial=new File(dir,s.id+".wav.part"),dest=new File(dir,s.id+".wav");
        File side=new File(dir,s.id+".source");
        boolean saved=false;
        String reason="";
        try{
            if((!dir.isDirectory()&&!dir.mkdirs()&&!dir.isDirectory())||dir.getUsableSpace()<RESERVE)throw new IOException();
            if(!s.phase.equals("recording")&&s.mix==null)return;
            String problem;
            try(CallRecSession.Wave wave=new CallRecSession.Wave(partial)){
                try(Microphone mic=s.mix==null?new Microphone():null){
                    if(mic!=null&&!mic.open(s)){
                        if(s.phase.equals("recording"))reason="unsupported";
                        return;
                    }
                    mark(side,s.source);
                    reason=stream(s,wave,dir,side,mic);
                }catch(SecurityException denied){reason="permission";}
                catch(RuntimeException lost){reason="unsupported";}
                catch(IOException full){reason="storage";}
                problem=wave.finish();
            }
            if(!problem.isEmpty()){
                if(reason.isEmpty())reason=problem;
                return;
            }
            // The local display name is optional. A failed title write must never lose a call.
            if(!s.title.isEmpty()){
                CallRecLibrary.Item e=new CallRecLibrary.Item(s.id,dest);
                e.title=s.title;e.at=s.since;e.ms=s.duration;
                try{new CallRecLibrary(getNoBackupFilesDir()).save(e);}catch(IOException ignored){}
            }
            if(!partial.renameTo(dest))throw new IOException();
            saved=true;
            if(s.mix==null&&reason.isEmpty())getSharedPreferences("callrec",MODE_PRIVATE).edit()
                .putBoolean("mic",s.source.equals("mic")).apply();
        }catch(IOException failure){reason="storage";}
        catch(SecurityException denied){reason="permission";}
        catch(RuntimeException unavailable){reason="unavailable";}
        finally{
            if(!saved&&!(reason.equals("storage")&&s.duration>=300)){
                partial.delete();side.delete();
            }
            final boolean ok=saved;
            final String result=reason;
            main.post(()->finish(ok,result));
        }
    }

    /** Library worker only. Ignore imports and the writer's live file. */
    private static final Object recoveryLock=new Object();
    static void recover(Context context){
        synchronized(recoveryLock){recoverInterrupted(context);}
    }
    private static void recoverInterrupted(Context context){
        File dir=directory(context);
        File[] parts=dir.listFiles((base,name)->name.endsWith(".wav.part"));
        if(parts==null)return;
        for(File part:parts){
            String id=part.getName().substring(0,part.getName().length()-9);
            try{if(!UUID.fromString(id).toString().equals(id))continue;}
            catch(IllegalArgumentException invalid){continue;}
            CallRecSession s=current;
            if(s!=null&&s.busy()&&s.id.equals(id))continue;
            File dest=new File(dir,id+".wav"),side=new File(dir,id+".source");
            try{
                if(dest.exists()){part.delete();continue;}
                long stamp=part.lastModified();
                if(!Files.isRegularFile(part.toPath(),LinkOption.NOFOLLOW_LINKS)||
                   !Files.isRegularFile(side.toPath(),LinkOption.NOFOLLOW_LINKS)||
                   !CallRecSession.Wave.recover(part)){part.delete();side.delete();continue;}
                if(stamp>0)part.setLastModified(stamp);
                part.renameTo(dest);
            }catch(IOException unavailable){/* Retry on a later library open. */}
        }
    }
}
