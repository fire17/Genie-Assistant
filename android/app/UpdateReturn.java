package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.os.PowerManager;
import android.os.SystemClock;

/** One short-lived return ticket, exclusively for our own foreground install. */
final class UpdateReturn {
    private static final String VERSION="returnVersion", AT="returnAt", MANUAL="returnManual";
    private static final int NOTICE=0x7142;
    private static final String CHANNEL="update-return";
    private static boolean checked;

    static void arm(Context c,int version,boolean manual){
        // Package replacement can kill the process before an asynchronous write lands.
        AppUpdates.prefs(c).edit().putInt(VERSION,version).putLong(AT,SystemClock.elapsedRealtime())
            .putBoolean(MANUAL,manual).commit();
    }
    static void clear(Context c){
        SharedPreferences p=AppUpdates.prefs(c);
        if(p.contains(VERSION))p.edit().remove(VERSION).remove(AT).remove(MANUAL).commit();
    }
    static void paused(Context c){
        // The explicit Android review activity necessarily pauses Genie itself.
        if(!AppUpdates.prefs(c).getBoolean(MANUAL,false))clear(c);
    }
    static void resumed(Context c){
        clear(c);
        if(!checked){
            checked=true;
            c.getSystemService(NotificationManager.class).cancel(NOTICE);
        }
    }
    static void replaced(Context c){
        SharedPreferences p=AppUpdates.prefs(c);
        int target=p.getInt(VERSION,0);
        if(target==0)return;
        long at=p.getLong(AT,0);
        boolean manual=p.getBoolean(MANUAL,false);
        clear(c);
        if(!UpdateFeed.restore(target,UiUpdates.installed(c),at,SystemClock.elapsedRealtime(),manual,
                c.getSystemService(PowerManager.class).isInteractive(),
                c.getSystemService(KeyguardManager.class).isKeyguardLocked()))return;
        Intent chat=Intent.makeMainActivity(new ComponentName(c,GenieChat.class))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // Android can silently decline an activity launch. Leave a silent, short-lived
        // way back in that case. Normal onResume removes it immediately.
        checked=false;
        try{
            NotificationManager nm=c.getSystemService(NotificationManager.class);
            if(nm.areNotificationsEnabled()){
                nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Genie updates",NotificationManager.IMPORTANCE_LOW));
                boolean he=c.getResources().getConfiguration().getLayoutDirection()==android.view.View.LAYOUT_DIRECTION_RTL;
                nm.notify(NOTICE,new Notification.Builder(c,CHANNEL).setSmallIcon(android.R.drawable.stat_notify_chat)
                    .setContentTitle(he?"ג׳יני עודכנה":"Genie updated")
                    .setContentText(he?"חזרה לצ׳אט":"Return to chat")
                    .setAutoCancel(true).setTimeoutAfter(120000)
                    .setContentIntent(PendingIntent.getActivity(c,NOTICE,chat,PendingIntent.FLAG_IMMUTABLE)).build());
            }
        }catch(RuntimeException unavailable){}
        try{c.startActivity(chat);}catch(RuntimeException blocked){}
    }
}
