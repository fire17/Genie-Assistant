package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;

/** Protect only a user-initiated WhatsApp handoff while its approval UI is on top. */
public final class PairingService extends Service {
    private static final String CHANNEL="genie.chat.pairing";
    private static final int ID=48105, READY_ID=48106;
    private static final String READY_CHANNEL="genie.chat.pairing.ready";
    private static final PairingReturn returning=new PairingReturn();
    // The normal QR approval window can reach 160 s. Stay below the
    // short-service timeout even if a delayed response never arrives.
    private static final int HOLD_MS=165000;
    private static long latest;
    private static boolean clearNotice=true; // also clean up after process recreation
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final Runnable timeout=this::stopSelf;

    static synchronized long begin(Context context){
        resumed(context);
        long token=++latest;
        try{
            // Called from the visible activity, before launching the external app.
            context.startForegroundService(new Intent(context,PairingService.class).putExtra("attempt",token));
        }catch(RuntimeException denied){DebugStory.event("wa_hold_failed");}
        return token;
    }
    static synchronized void end(Context context,long token){
        if(token==0||token!=latest)return;
        returning.clear();
        ++latest;
        try{context.stopService(new Intent(context,PairingService.class));}
        catch(RuntimeException ignored){} // still bounded by the local timeout
    }
    private static Intent chat(Context context){
        return new Intent(context,GenieChat.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
    }
    static synchronized void approved(GenieChat host,long token){
        if(token==0||token!=latest)return;
        Context app=host.getApplicationContext();
        // Make a single ordinary return request. Keep the short service
        // alive through the resume check, including silent launch denials.
        returning.approved(token,()->{
            KeyguardManager lock=host.getSystemService(KeyguardManager.class);
            PowerManager power=host.getSystemService(PowerManager.class);
            if(lock==null||lock.isKeyguardLocked()||lock.isDeviceLocked()||
                power==null||!power.isInteractive())return false;
            host.startActivity(chat(host));
            return true;
        },check->new Handler(Looper.getMainLooper()).postDelayed(check,PairingReturn.RESUME_GRACE_MS),()->{
            try{showReturn(app);}
            finally{end(app,token);}
        });
    }
    private static void showReturn(Context app){
        try{
            if(!ChatNotifications.allowed(app))return;
            NotificationManager manager=app.getSystemService(NotificationManager.class);
            NotificationChannel channel=new NotificationChannel(READY_CHANNEL,"Link complete",NotificationManager.IMPORTANCE_HIGH);
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
            manager.createNotificationChannel(channel);
            if(manager.getNotificationChannel(READY_CHANNEL).getImportance()==NotificationManager.IMPORTANCE_NONE)return;
            PendingIntent back=PendingIntent.getActivity(app,READY_ID,chat(app),PendingIntent.FLAG_IMMUTABLE);
            Notification note=new Notification.Builder(app,READY_CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("Connected").setContentText("Return to Genie Chat")
                .setContentIntent(back).setAutoCancel(true).setTimeoutAfter(300000)
                .setLocalOnly(true).setVisibility(Notification.VISIBILITY_SECRET).build();
            manager.notify(READY_ID,note);
            clearNotice=true;
        }catch(RuntimeException denied){ /* Permission or channel settings may have changed. */ }
    }
    static synchronized void resumed(Context context){
        end(context,returning.clear());
        if(!clearNotice)return;
        try{
            context.getSystemService(NotificationManager.class).cancel(READY_ID);
            clearNotice=false;
        }catch(RuntimeException ignored){}
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int id){
        synchronized(PairingService.class){
            if(intent==null||intent.getLongExtra("attempt",0)!=latest){stopSelf(id);return START_NOT_STICKY;}
        }
        try{
            NotificationChannel channel=new NotificationChannel(CHANNEL,"WhatsApp linking",NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
            Notification note=new Notification.Builder(this,CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("Genie Chat")
                .setContentText("Waiting for WhatsApp approval").setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this,ID,chat(this),PendingIntent.FLAG_IMMUTABLE))
                .setOnlyAlertOnce(true).setLocalOnly(true).setVisibility(Notification.VISIBILITY_SECRET).build();
            if(Build.VERSION.SDK_INT>=34)startForeground(ID,note,ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
            else startForeground(ID,note);
            timer.removeCallbacks(timeout);
            timer.postDelayed(timeout,HOLD_MS);
            DebugStory.event("wa_hold");
        }catch(RuntimeException denied){DebugStory.event("wa_hold_failed");stopSelf(id);}
        return START_NOT_STICKY;
    }
    @Override public void onTimeout(int id){stopSelf(id);}
    @Override public void onTimeout(int id,int type){stopSelf(id);}
    @Override public void onDestroy(){timer.removeCallbacks(timeout);stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
}
