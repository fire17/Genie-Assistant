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

/** Owns one connected call. No exported entry point, no restart on process
 * death and no access to incoming offers or to call initiation. */
public final class ChatCallService extends Service {
    private static final String CHANNEL="genie.voice.active";
    private static final int NOTICE=48104;
    private static volatile String owner="";
    static boolean inCall(){return !owner.isEmpty();}
    private static String failed="";
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private String token="";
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
            NotificationChannel calls=new NotificationChannel(CHANNEL,"Genie Chat · Active voice call",NotificationManager.IMPORTANCE_LOW);
            calls.setSound(null,null);calls.setShowBadge(false);
            context.getSystemService(NotificationManager.class).createNotificationChannel(calls);
            if(!permitted(context))return false;
            owner=id;
            Intent start=new Intent(context,ChatCallService.class).setAction("active")
                .putExtra("ticket",id).putExtra("muted",info.optBoolean("muted")).putExtra("since",info.optLong("since"));
            if(context.startForegroundService(start)==null)throw new IllegalStateException();
            return true;
        }catch(RuntimeException denied){
            owner="";failed=id;return false;
        }
    }
    private PendingIntent control(String action){
        Intent intent=new Intent(this,ChatCallService.class).setAction(action)
            .setIdentifier(token+"."+action).putExtra("ticket",token);
        return PendingIntent.getService(this,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private Notification notification(){
        Intent chat=new Intent(this,GenieChat.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open=PendingIntent.getActivity(this,NOTICE,chat,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.sym_action_call).setCategory(Notification.CATEGORY_CALL)
            .setContentTitle("Genie Chat · WhatsApp").setContentText(muted?"Microphone muted":"Voice call in progress")
            .setWhen(since).setUsesChronometer(true).setShowWhen(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setLocalOnly(true).setOngoing(true)
            .setOnlyAlertOnce(true).setContentIntent(open)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_btn_speak_now,muted?"Unmute":"Mute",control(muted?"unmute":"mute")).build())
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,"End call",control("hangup")).build());
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        String id=intent==null?"":intent.getStringExtra("ticket");
        if(stopped||!owns(id)){
            if(token.isEmpty())stopSelf(startId);
            return START_NOT_STICKY;
        }
        String op=intent.getAction();
        if("active".equals(op)&&token.isEmpty()){
            token=id;since=intent.getLongExtra("since",System.currentTimeMillis());muted=intent.getBooleanExtra("muted",false);
            try{
                if(!permitted(this))throw new IllegalStateException();
                if(Build.VERSION.SDK_INT>=30)startForeground(NOTICE,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                else startForeground(NOTICE,notification());
                worker.scheduleWithFixedDelay(()->check("state"),0,450,TimeUnit.MILLISECONDS);
            }catch(RuntimeException denied){
                failed=id;finish(true);
            }
        }else if(token.equals(id)){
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
                    audio=new WhatsApp.Sound(getApplicationContext(),token,()->finish(true));
                    audio.start();
                }
                if(muted!=status.optBoolean("muted")){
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
        if(owns(token))owner="";
        super.onDestroy();
    }
}
