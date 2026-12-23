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
 * Visible local capture. Only a confirmed in-app gesture enables automatic
 * recording. Boot may remind the user, never start a microphone service.
 */
@SuppressWarnings("deprecation")
public final class CallRecCapture extends Service {
    private static final String CHANNEL="genie.capture.active";
    private static final int NOTICE=48119,RESUME=48120;
    private static final String AUTO="automatic_calls_v1";
    private static volatile CallRecCapture monitor;
    private volatile boolean cellular;
    private volatile String lastError="";
    private WhatsApp.Sound queuedCall;
    private Runnable queuedPhone;
    private SubscriptionManager.OnSubscriptionsChangedListener subscriptions;
    private final Map<Integer,TelephonyManager> lines=new HashMap<>();
    private static final long RESERVE=64L*1024*1024;
    private static volatile CallRecSession current;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Map<TelephonyManager,PhoneStateListener> listeners=new HashMap<>();
    private CallRecSession request;
    private boolean writing,detached,phoneActive,audioCall;

    private volatile TelephonyManager bound;

    static String start(Activity host,boolean nextCall){return start(host,nextCall,false);}
    static String start(Activity host,boolean nextCall,boolean repeat){
        return repeat&&!nextCall?"invalid":launch(host,nextCall,repeat,null,"",false);
    }
    private static boolean enabled(Context c){
        return c.getSharedPreferences("callrec",MODE_PRIVATE).getBoolean(AUTO,false);
    }
    static boolean hasPhone(Context c){
        TelephonyManager t=c.getSystemService(TelephonyManager.class);
        return t!=null&&t.isVoiceCapable();
    }
    static String enable(Activity host){
        String problem=launch(host,true,true,null,"",true);
        if(problem.isEmpty())host.getSharedPreferences("callrec",MODE_PRIVATE).edit().putBoolean(AUTO,true).apply();
        return problem;
    }
    // Restore only from a visible activity, the selected voice assistant or
    // an existing foreground Genie call. Never request permissions on restore.
    static void restore(Context c){
        try{
            if(!c.getSystemService(UserManager.class).isUserUnlocked()||!enabled(c))return;
            if(c instanceof Assistant&&!android.service.voice.VoiceInteractionService.isActiveService(
                    c,new ComponentName(c,Assistant.class)))return;
            if(current!=null&&current.busy()){
                CallRecCapture owner=monitor;
                if(owner!=null&&!owner.cellular)owner.watchAvailablePhones();
                return;
            }
            if(!launch(c,true,true,null,"",true).isEmpty())remind(c);
        }catch(RuntimeException unavailable){/* Retry when the app is visible. */}
    }
    public static final class Restore extends BroadcastReceiver {
        @Override public void onReceive(Context context,Intent intent){
            String action=intent.getAction();
            if(Intent.ACTION_BOOT_COMPLETED.equals(action)||Intent.ACTION_MY_PACKAGE_REPLACED.equals(action))
                remind(context);
        }
    }
    private static void remind(Context c){
        try{
            if(!enabled(c)||monitor!=null)return;
            NotificationManager nm=c.getSystemService(NotificationManager.class);
            if(!nm.areNotificationsEnabled()||nm.getNotificationChannel(CHANNEL)==null)return;
            Intent open=c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
            if(open==null)return;
            PendingIntent tap=PendingIntent.getActivity(c,RESUME,open,PendingIntent.FLAG_IMMUTABLE);
            nm.notify(RESUME,new Notification.Builder(c,CHANNEL).setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setOnlyAlertOnce(true).setLocalOnly(true)
                .setContentTitle(label("Auto recording paused","הקלטה אוטומטית מושהית"))
                .setContentText(label("Open Genie to resume recording calls","פתיחת ג׳יני לחידוש הקלטת השיחות"))
                .setAutoCancel(true).setContentIntent(tap).build());
        }catch(RuntimeException ignored){}
    }
    private void ready(){
        monitor=this;
        getSystemService(NotificationManager.class).cancel(RESUME);
        WhatsApp.Sound live=WhatsApp.Sound.connected();
        if(live!=null)join(live);
    }
    private void join(WhatsApp.Sound sound){join(sound,false);}
    private void join(WhatsApp.Sound sound,boolean manual){
        if(!manual&&!sound.allowsAutoRecording())return;
        if(detached||sound!=WhatsApp.Sound.connected()||!request.persistent||!enabled(this))return;
        if(writing){
            // Handoff while the previous file is being finalized.
            if(request.phase.equals("stopping"))queuedCall=sound;
            return;
        }
        try{
            String denied=access(this,false);
            if(!denied.isEmpty()){abort(denied);return;}
            if(request.connectWhatsApp(sound,sound.displayName)){
                GenieSurface.interruptCallPlayback();refresh(false);begin();
            }
        }catch(RuntimeException failure){abort("unavailable");}
    }
    private void wakeCheck(){
        main.removeCallbacks(check);main.post(check);
    }
    static String startWhatsApp(Activity host,Object call,String title){
        CallRecCapture active=monitor;
        if(active!=null&&call instanceof WhatsApp.Sound&&"armed".equals(active.request.phase)){
            active.join((WhatsApp.Sound)call,true);
            return recording(call)?"":"unavailable";
        }
        return call==null?"unavailable":launch(host,false,false,call,title,false);
    }
    static boolean recording(Object call){
        CallRecSession s=current;
        return s!=null&&s.recording(call);
    }
    static void phoneAudioClaimed(WhatsApp.Sound sound){
        CallRecSession s=current;
        if(s!=null)s.phoneAudioClaimed();
        CallRecCapture owner=monitor;
        if(owner!=null)owner.main.post(()->owner.join(sound));
    }
    static void frame(Object call,byte[] up,int offset,byte[] down,boolean muted){
        CallRecSession s=current;
        if(s!=null)s.frame(call,up,offset,down,muted);
    }
    static void stopWhatsApp(Object call){
        CallRecSession s=current;
        if(s!=null)s.stopCall(call);
    }
    static void stop(Context c){
        c.getSharedPreferences("callrec",MODE_PRIVATE).edit().putBoolean(AUTO,false).apply();
        c.getSystemService(NotificationManager.class).cancel(RESUME);
        CallRecSession s=current;
        if(s!=null)s.stop("");
        CallRecCapture owner=monitor;
        if(owner!=null)owner.wakeCheck();
    }
    static boolean playbackAllowed(){
        CallRecSession s=current;
        return s==null||!s.busy()||"armed".equals(s.phase);
    }
    static JSONObject status(Context context){
        JSONObject result=new JSONObject();
        CallRecSession s=current;
        try{
            result.put("playbackAllowed",playbackAllowed()).put("phase",s==null?"idle":s.phase).put("repeat",s!=null&&s.repeat&&s.busy());
            CallRecCapture owner=monitor;
            result.put("automatic",enabled(context)).put("ready",owner!=null&&owner.request==s&&s.busy())
                .put("cellular",owner!=null&&owner.cellular).put("lastError",owner==null?"":owner.lastError);
            if(s!=null){
                if(!s.persistent&&s.repeat&&s.busy())result.put("until",deadline(s));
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
    private static synchronized String launch(Context host,boolean next,boolean repeat,Object call,String title,boolean persistent){
        if(current!=null&&current.busy())return "busy";
        if(host instanceof Activity&&(((Activity)host).isFinishing()||((Activity)host).isDestroyed()))return "unavailable";
        if(host.getSystemService(KeyguardManager.class).isDeviceLocked())return "unavailable";
        try{
            NotificationChannel ch=new NotificationChannel(CHANNEL,label("Call recording","הקלטת שיחה"),NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            host.getSystemService(NotificationManager.class).createNotificationChannel(ch);
            String problem=access(host,next&&(!persistent||hasPhone(host)&&!enabled(host)));
            if(!problem.isEmpty())return problem;
            if(next&&!persistent){
                TelephonyManager phone=host.getSystemService(TelephonyManager.class);
                if(phone==null||!phone.isVoiceCapable())return "phone";
                if(phone.getCallState()!=TelephonyManager.CALL_STATE_IDLE)return "active";
            }
            CallRecSession s=persistent?CallRecSession.automatic(SystemClock.elapsedRealtime(),System.currentTimeMillis()):
                new CallRecSession(next,repeat,SystemClock.elapsedRealtime(),System.currentTimeMillis());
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
        PendingIntent dismissed=stop;
        if(request.persistent){
            // Losing the visible controls pauses the service. Only an explicit
            // Turn off clears the preference, including across reboots.
            Intent pause=new Intent(this,CallRecCapture.class).setAction("pause").setIdentifier(request.ticket);
            dismissed=PendingIntent.getService(this,NOTICE,pause,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_ONE_SHOT);
        }
        String text=waiting?label("One phone call within 15 minutes","שיחת טלפון אחת ב־15 הדקות הקרובות"):
            label("Saving on this device","שמירה במכשיר הזה");
        String action=waiting?label("Cancel","ביטול"):label("Stop","עצירה");
        if(request.persistent){
            text=waiting?(cellular?label("Cellular and WhatsApp in Genie","סלולר ו־WhatsApp בג׳יני"):
                label("WhatsApp in Genie only","רק WhatsApp בג׳יני")):
                (request.mix!=null?"WhatsApp":label("Cellular call","שיחה סלולרית"));
            if(waiting&&!lastError.isEmpty())
                text=label("Last recording incomplete · ready for next call","ההקלטה האחרונה לא הושלמה · מוכן לשיחה הבאה");
            action=label("Turn off auto recording","כיבוי הקלטה אוטומטית");
        }else if(request.repeat){
            String end=android.text.format.DateFormat.getTimeFormat(this).format(new Date(deadline(request)));
            text=label("Cellular calls until ","שיחות סלולריות עד ")+end;
            action=label("Stop all","עצירת הכול");
        }
        Notification.Builder b=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now).setOngoing(true)
            .setOnlyAlertOnce(true).setLocalOnly(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentTitle(waiting?label("Waiting for the next call","ממתין לשיחה הבאה"):label("Recording audio","מקליט שמע"))
            .setContentText(text)
            .setDeleteIntent(dismissed)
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
        // A sticky restart is only valid for an already authorized service in
        // this boot. Neither a stale notification nor a boot intent can arm it.
        if(intent==null&&request==null&&s==null&&enabled(this))
            current=s=CallRecSession.automatic(SystemClock.elapsedRealtime(),System.currentTimeMillis());
        if(s==null||!s.busy()||intent!=null&&!s.ticket.equals(intent.getIdentifier())){
            if(request==null)stopSelf(startId);
            return START_NOT_STICKY;
        }
        if(intent!=null&&"pause".equals(intent.getAction())&&s.persistent){
            s.stop("");
            if(request!=null)wakeCheck();else stopSelf(startId);
            return START_NOT_STICKY;
        }
        if(intent!=null&&"stop".equals(intent.getAction())){
            if(s.persistent)stop(this);else s.stop("");
            if(request==null)stopSelf(startId);
            return START_NOT_STICKY;
        }
        if(request!=null)return request.persistent?START_STICKY:START_NOT_STICKY;
        request=s;
        try{
            String denied=access(this,s.next&&!s.persistent);
            if(s.persistent&&!enabled(this))s.stop("");
            if(!denied.isEmpty())s.stop(denied);
            if(SystemClock.elapsedRealtime()-s.requested>=15000)s.stop("unavailable");
            if(s.phase.equals("stopping")){finish(false,"");return START_NOT_STICKY;}
            foreground(s.next);
            if(s.next){
                if(!s.arm(SystemClock.elapsedRealtime()))s.stop("phone");
                else if(s.persistent){
                    watchAvailablePhones();
                    refresh(true);
                    ready();
                }else if(!watchPhones())s.stop("phone");
            }else begin();
            wakeCheck();
            if(s.persistent)return START_STICKY;
        }catch(RuntimeException denied){abort("unavailable");}
        return START_NOT_STICKY;
    }
    private void watchAvailablePhones(){
        try{
            if(!hasPhone(this)||!granted(this,Manifest.permission.READ_PHONE_STATE))return;
            boolean previous=cellular;
            cellular=watchPhones();
            if(previous!=cellular&&monitor==this&&"armed".equals(request.phase))refresh(true);
            // A SIM may become available only after unlock or a profile switch.
            if(subscriptions==null){
                SubscriptionManager.OnSubscriptionsChangedListener observer=new SubscriptionManager.OnSubscriptionsChangedListener(){
                    @Override public void onSubscriptionsChanged(){
                        if(!detached&&this==subscriptions)watchAvailablePhones();
                    }
                };
                getSystemService(SubscriptionManager.class).addOnSubscriptionsChangedListener(observer);
                subscriptions=observer;
            }
        }catch(RuntimeException unavailable){cellular=!listeners.isEmpty();}
    }
    // PhoneStateListener works on API 29 too. Do not request the call log,
    // inspect the number or use audio mode alone to start a recording.
    private boolean watchPhones(){
        TelephonyManager tm=getSystemService(TelephonyManager.class);
        List<SubscriptionInfo> sims=getSystemService(SubscriptionManager.class).getActiveSubscriptionInfoList();
        if(tm==null)return false;
        Set<Integer> active=new HashSet<>();
        if(sims!=null)for(SubscriptionInfo info:sims)active.add(info.getSubscriptionId());
        for(Integer sim:new ArrayList<>(lines.keySet())){
            if(active.contains(sim))continue;
            TelephonyManager removed=lines.remove(sim);
            PhoneStateListener old=listeners.remove(removed);
            try{removed.listen(old,PhoneStateListener.LISTEN_NONE);}catch(RuntimeException ignored){}
            request.disconnected(sim);
        }
        for(Integer sim:active){
            if(lines.containsKey(sim))continue;
            TelephonyManager phone=tm.createForSubscriptionId(sim);
            PhoneStateListener listener=new PhoneStateListener(){
                @Override public void onCallStateChanged(int state,String ignored){
                    if(detached||request==null||lines.get(sim)!=phone)return;
                    if(state!=TelephonyManager.CALL_STATE_IDLE)GenieSurface.interruptCallPlayback();
                    if(state==TelephonyManager.CALL_STATE_IDLE)request.disconnected(sim);
                    if(state!=TelephonyManager.CALL_STATE_OFFHOOK)return;
                    if(request.persistent&&writing&&"stopping".equals(request.phase)){
                        queuedPhone=()->{
                            if(lines.get(sim)==phone&&offHook(phone))onCallStateChanged(state,"");
                        };
                        return;
                    }
                    if(WhatsApp.Sound.talking()||!request.connected(sim,SystemClock.elapsedRealtime()))return;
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
            lines.put(sim,phone);
            try{
                phone.listen(listener,PhoneStateListener.LISTEN_CALL_STATE);
                listeners.put(phone,listener);
            }catch(RuntimeException unavailable){lines.remove(sim);}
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
        else if(audioCall&&mode==AudioManager.MODE_NORMAL)request.hangup();
    }
    private final Runnable check=new Runnable(){
        @Override public void run(){
            if(detached||request==null)return;
            try{
                String denied=access(CallRecCapture.this,request.next&&(!request.persistent||bound!=null));
                if(request.persistent&&!enabled(CallRecCapture.this))request.stop("");
                if(!denied.isEmpty())request.stop(denied);
                if((request.repeat||request.phase.equals("armed"))&&request.expired(SystemClock.elapsedRealtime()))
                    request.stop("timeout");
                if(request.phase.equals("recording"))checkCall();
            }catch(RuntimeException unavailable){request.stop("unavailable");}
            if(!writing&&request.phase.equals("stopping"))finish(false,"");
            else main.postDelayed(this,writing?600:request.persistent?30000:1000);
        }
    };
    private void begin(){
        CallRecSession s=request;
        if(!s.begin(System.currentTimeMillis()))return;
        lastError="";writing=true;wakeCheck();
        new Thread(()->capture(s),"Genie local recording").start();
    }
    private void abort(String reason){
        request.stop(reason);
        if(!writing)finish(false,"");
    }
    private void detach(){
        detached=true;queuedCall=null;queuedPhone=null;
        if(subscriptions!=null){
            try{getSystemService(SubscriptionManager.class).removeOnSubscriptionsChangedListener(subscriptions);}
            catch(RuntimeException ignored){}
            subscriptions=null;
        }
        lines.clear();
        if(monitor==this)monitor=null;
        main.removeCallbacks(check);
        for(Map.Entry<TelephonyManager,PhoneStateListener> e:listeners.entrySet())
            try{e.getKey().listen(e.getValue(),PhoneStateListener.LISTEN_NONE);}catch(RuntimeException ignored){}
        listeners.clear();
    }
    private void finish(boolean saved,String reason){
        writing=false;
        // Keep the same visible service and Stop ticket, never a scheduled
        // restart. The previous writer has released its mic and closed its file.
        if(!detached&&request.persistent&&enabled(this)){
            try{
                // A failed/short call is local to this file. No automatic retry
                // against its audio, even if the call is still connected.
                if("recording".equals(request.phase))request.hangup();
                if(access(this,false).isEmpty()&&request.rearm(saved,reason,SystemClock.elapsedRealtime(),System.currentTimeMillis())){
                    bound=null;phoneActive=false;audioCall=false;lastError=reason;
                    refresh(true);wakeCheck();
                    WhatsApp.Sound pending=queuedCall;queuedCall=null;
                    Runnable pendingSim=queuedPhone;queuedPhone=null;
                    if(pending!=null)join(pending);
                    if(pendingSim!=null&&!writing)pendingSim.run();
                    return;
                }
            }catch(RuntimeException unavailable){request.stop("unavailable");}
        }else if(!detached&&request.repeat&&!request.persistent&&saved&&reason.isEmpty()){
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
        if(request.persistent)remind(this);
    }
    @Override public void onTaskRemoved(Intent task){
        if(request!=null&&!request.persistent)abort("");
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
            // Roll before consuming a partial PCM frame. Keep the same mic
            // or WhatsApp stream while committing each bounded WAV part.
            if(s.persistent&&!wave.fits(block.length))break;
            long now=SystemClock.elapsedRealtime();
            if(!s.persistent&&(now-start>=CallRecSession.MAX_MS||s.repeat&&s.expired(now))){
                s.stop("");break;
            }
            if(now>=checkAt){
                if(s.next&&mix==null&&!offHook(bound)){s.hangup();break;}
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
        String reason="";
        try(Microphone mic=s.mix==null?new Microphone():null){
            do{
                partSaved=false;
                reason=writePart(s,mic);
            }while(reason.isEmpty()&&s.nextPart(System.currentTimeMillis()));
        }catch(RuntimeException failure){reason="unavailable";}
        final boolean saved=partSaved;
        final String result=reason;
        main.post(()->finish(saved,result));
    }
    // Owned by the single capture writer. Never used for authorization.
    private boolean partSaved;
    private String writePart(CallRecSession s,Microphone mic){
        File dir=directory(this),partial=new File(dir,s.id+".wav.part"),dest=new File(dir,s.id+".wav");
        File side=new File(dir,s.id+".source");
        boolean saved=false;
        String reason="";
        try{
            if((!dir.isDirectory()&&!dir.mkdirs()&&!dir.isDirectory())||dir.getUsableSpace()<RESERVE)throw new IOException();
            if(!s.phase.equals("recording")&&s.mix==null)return "short";
            String problem;
            try(CallRecSession.Wave wave=new CallRecSession.Wave(partial)){
                try{
                    if(mic!=null&&mic.input==null&&!mic.open(s))return "unsupported";
                    mark(side,s.source);
                    reason=stream(s,wave,dir,side,mic);
                }catch(SecurityException denied){reason="permission";}
                catch(RuntimeException lost){reason="unsupported";}
                catch(IOException full){reason="storage";}
                problem=wave.finish();
            }
            if(!problem.isEmpty())return reason.isEmpty()?problem:reason;
            // The local display name is optional. A failed title write must never lose a call.
            CallRecSession.Mix owner=s.mix;
            if(!s.title.isEmpty()||owner!=null){
                CallRecLibrary.Item e=new CallRecLibrary.Item(s.id,dest);
                e.title=s.title;e.at=s.since;e.ms=s.duration;
                if(owner!=null&&owner.call instanceof WhatsApp.Sound)
                    e.recordingKey=((WhatsApp.Sound)owner.call).recordingKey;
                try{new CallRecLibrary(getNoBackupFilesDir()).save(e);}catch(IOException ignored){}
            }
            if(!partial.renameTo(dest))throw new IOException();
            saved=true;partSaved=true;
            if(s.mix==null&&reason.isEmpty())getSharedPreferences("callrec",MODE_PRIVATE).edit()
                .putBoolean("mic",s.source.equals("mic")).apply();
        }catch(IOException failure){reason="storage";}
        catch(SecurityException denied){reason="permission";}
        catch(RuntimeException unavailable){reason="unavailable";}
        finally{
            if(!saved&&!(reason.equals("storage")&&s.duration>=300)){
                partial.delete();side.delete();
            }
        }
        return reason;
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
