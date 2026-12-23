package io.akeyo.genie.qa;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.JSONObject;
import static io.akeyo.genie.qa.ChatNotifications.label;

/** Owns one connected call. No exported entry point, no restart on process
 * death and no access to incoming offers or to call initiation. */
public final class ChatCallService extends Service {
    private static final String CHANNEL="genie.voice.active";
    private static final int NOTICE=48104;
    private static volatile String owner="";
    // Foreground-only calls have a sound owner but no notification service.
    static boolean inCall(){return !owner.isEmpty()||WhatsApp.Sound.talking();}
    private static String failed="";
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private final ChatCallTap.Ongoing controls=new ChatCallTap.Ongoing();
    private String token="",recordingKey="",displayName="";
    private boolean muted,stopped;
    private long since;
    private WhatsApp.Sound audio;
    @Override public IBinder onBind(Intent intent){return null;}

    static boolean owns(String id){return !owner.isEmpty()&&owner.equals(id);}
    private static boolean permitted(Context context){
        if(context.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED||
           !ChatNotifications.allowed(context))return false;
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        NotificationChannel channel=manager.getNotificationChannel(CHANNEL);
        return channel!=null&&channel.getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }

    /** Called by the foreground activity only after a user-confirmed call connects. */
    static boolean acquire(Context context,JSONObject info){
        String id=info.optString("id");
        if(id.isEmpty()||!"active".equals(info.optString("phase")))return false;
        if(owns(id))return true;
        if(!owner.isEmpty()||id.equals(failed))return false;
        try{
            if(!ChatNotifications.allowed(context))return false;
            NotificationChannel calls=new NotificationChannel(CHANNEL,label("Genie Chat · Active voice call","Genie Chat · שיחה פעילה"),NotificationManager.IMPORTANCE_LOW);
            calls.setSound(null,null);calls.setShowBadge(false);
            context.getSystemService(NotificationManager.class).createNotificationChannel(calls);
            if(!permitted(context))return false;
            owner=id;GenieDial.changed();
            Intent start=new Intent(context,ChatCallService.class).setAction("active")
                .putExtra("ticket",id).putExtra("displayName",info.optString("name")).putExtra("recordingKey",info.optString("recordingKey")).putExtra("muted",info.optBoolean("muted")).putExtra("since",info.optLong("since"));
            if(context.startForegroundService(start)==null)throw new IllegalStateException();
            return true;
        }catch(RuntimeException denied){
            owner="";GenieDial.changed();failed=id;return false;
        }
    }
    private PendingIntent control(String ticket){
        Intent intent=new Intent(this,ChatCallService.class).setAction("control").setIdentifier(ticket);
        return PendingIntent.getService(this,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_ONE_SHOT);
    }
    private Notification notification(){
        Intent chat=new Intent(this,GenieChat.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open=PendingIntent.getActivity(this,NOTICE,chat,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        String title="Genie Chat · WhatsApp";
        PendingIntent end=control(controls.endTicket());
        Notification.Builder b=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.sym_action_call).setCategory(Notification.CATEGORY_CALL)
            .setContentTitle(title).setContentText(muted?label("Microphone muted","המיקרופון מושתק"):label("Voice call in progress","שיחה פעילה"))
            .setWhen(since).setUsesChronometer(true).setShowWhen(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setLocalOnly(true).setOngoing(true)
            .setOnlyAlertOnce(true).setContentIntent(open)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_btn_speak_now,
                muted?label("Unmute","ביטול השתקה"):label("Mute","השתקה"),control(controls.microphoneTicket(muted))).build());
        if(Build.VERSION.SDK_INT>=31){
            // CallStyle supplies its own end button. Keep caller details out of System UI.
            Person person=new Person.Builder().setName(title).build();
            b.setStyle(Notification.CallStyle.forOngoingCall(person,end)).addPerson(person)
                .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }else b.addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,label("End call","סיום שיחה"),end).build());
        return b.build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        boolean control=intent!=null&&"control".equals(intent.getAction());
        String id=control?token:intent==null?"":intent.getStringExtra("ticket");
        if(stopped||!owns(id)){
            if(token.isEmpty())stopSelf(startId);
            return START_NOT_STICKY;
        }
        String op=control?controls.take(intent.getIdentifier()):intent.getAction();
        if("active".equals(op)&&token.isEmpty()){
            token=id;displayName=intent.getStringExtra("displayName");recordingKey=intent.getStringExtra("recordingKey");since=intent.getLongExtra("since",System.currentTimeMillis());muted=intent.getBooleanExtra("muted",false);
            try{
                if(!permitted(this))throw new IllegalStateException();
                if(Build.VERSION.SDK_INT>=30)startForeground(NOTICE,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                else startForeground(NOTICE,notification());
                // Only after Android allows this foreground call.
                CallRecCapture.restore(this);
                worker.scheduleWithFixedDelay(()->check("state"),0,450,TimeUnit.MILLISECONDS);
            }catch(RuntimeException denied){
                failed=id;finish(true);
            }
        }else if(control&&token.equals(id)){
            if("hangup".equals(op))finish(true);
            else if("mute".equals(op)||"unmute".equals(op))worker.execute(()->check(op));
        }
        return START_NOT_STICKY;
    }
    private JSONObject command(String op){
        try{
            byte[] data=new JSONObject().put("id",token).put("op",op).toString().getBytes(StandardCharsets.UTF_8);
            return new JSONObject(new String(WhatsApp.callControl(this,data),StandardCharsets.UTF_8));
        }catch(Exception|LinkageError unavailable){return new JSONObject();}
    }
    private void check(String op){
        JSONObject status=command(op);
        main.post(()->{
            if(stopped)return;
            try{
                if(!status.optBoolean("active")||!permitted(this)){finish(true);return;}
                if(audio==null){
                    audio=new WhatsApp.Sound(getApplicationContext(),token,recordingKey,displayName,()->finish(true));
                    audio.start();
                }
                if(!"state".equals(op)||muted!=status.optBoolean("muted")){
                    muted=status.optBoolean("muted");
                    getSystemService(NotificationManager.class).notify(NOTICE,notification());
                }
            }catch(RuntimeException failure){finish(true);}
        });
    }
    private void finish(boolean hangup){
        if(stopped)return;
        stopped=true;
        if(audio!=null)audio.running=false;
        if(hangup&&!token.isEmpty())worker.execute(()->command("hangup"));
        worker.shutdown();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }
    @Override public void onDestroy(){
        if(!stopped)finish(true);
        if(owns(token)){owner="";GenieDial.changed();}
        super.onDestroy();
    }
}
