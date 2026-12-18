package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;

/** Protect only a user-initiated WhatsApp handoff while its approval UI is on top. */
public final class PairingService extends Service {
    private static final String CHANNEL="genie.chat.pairing";
    private static final int ID=48105;
    private static long latest;
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final Runnable timeout=this::stopSelf;

    static synchronized long begin(Context context){
        long token=++latest;
        try{
            // Called from the visible activity, before launching the external app.
            context.startForegroundService(new Intent(context,PairingService.class).putExtra("attempt",token));
        }catch(RuntimeException denied){DebugStory.event("wa_hold_failed");}
        return token;
    }
    static synchronized void end(Context context,long token){
        if(token==0||token!=latest)return;
        ++latest;
        try{context.stopService(new Intent(context,PairingService.class));}
        catch(RuntimeException ignored){} // still bounded by the local timeout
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
            Intent open=new Intent(this,GenieChat.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
            Notification note=new Notification.Builder(this,CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("Genie Chat")
                .setContentText("Waiting for WhatsApp approval").setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this,ID,open,PendingIntent.FLAG_IMMUTABLE))
                .setOnlyAlertOnce(true).setLocalOnly(true).setVisibility(Notification.VISIBILITY_PRIVATE).build();
            if(Build.VERSION.SDK_INT>=34)startForeground(ID,note,ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
            else startForeground(ID,note);
            timer.removeCallbacks(timeout);
            timer.postDelayed(timeout,145000);
            DebugStory.event("wa_hold");
        }catch(RuntimeException denied){DebugStory.event("wa_hold_failed");stopSelf(id);}
        return START_NOT_STICKY;
    }
    @Override public void onTimeout(int id){stopSelf(id);}
    @Override public void onTimeout(int id,int type){stopSelf(id);}
    @Override public void onDestroy(){timer.removeCallbacks(timeout);stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
}
