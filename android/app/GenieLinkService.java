package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.IBinder;

/** Keep the app's existing CompanionLink available for this paired computer.
 * No second transport, polling loop, alarm, wake lock or audio capture. */
public final class GenieLinkService extends Service {
    public static final class Restore extends BroadcastReceiver {
        @Override public void onReceive(Context context,Intent intent){
            if(Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())||
               Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))sync(context.getApplicationContext());
        }
    }
    private static final int ID=48104;
    private static final String CHANNEL="genie.link", STOP="genie.link.stop", BACKGROUND="keepConnected";
    private static volatile boolean running,failed;

    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("phone.link",MODE_PRIVATE);}
    static String pairing(Context c){
        SharedPreferences p=prefs(c);
        return p.contains("box")?p.getString("alias",""):"";
    }
    private static boolean enabled(Context c){
        String alias=pairing(c);
        return !alias.isEmpty()&&prefs(c).getBoolean(BACKGROUND,StoryClock.testBuild(c.getPackageName()));
    }
    static String state(Context c){
        if(!enabled(c))return "off";
        if(failed)return "failed";
        if(prefs(c).getBoolean("paused",false))return "paused";
        return running?"on":"starting";
    }
    static void choose(Context c,boolean on){
        String alias=pairing(c);
        if(on&&(alias.isEmpty()||prefs(c).getBoolean("paused",false)))return;
        failed=false;
        prefs(c).edit().putBoolean(BACKGROUND,on).apply();
        sync(c);
    }
    // Foreground app or package restore. Pausing preserves the preference.
    static void sync(Context c){
        Intent service=new Intent(c,GenieLinkService.class);
        if(!enabled(c)||prefs(c).getBoolean("paused",false)){
            if(running)c.stopService(service);
            return;
        }
        try{
            if(!running)c.startForegroundService(service);
        }catch(RuntimeException denied){unavailable(c);}
    }
    private static void unavailable(Context c){
        failed=true;
        if(running)c.stopService(new Intent(c,GenieLinkService.class));
    }

    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&STOP.equals(intent.getAction()))choose(this,false);
        if(!enabled(this)||prefs(this).getBoolean("paused",false)){
            stopSelf();return START_NOT_STICKY;
        }
        try{
            NotificationManager manager=getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Genie Link",NotificationManager.IMPORTANCE_LOW));
            PendingIntent stop=PendingIntent.getService(this,ID,new Intent(this,GenieLinkService.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE);
            Intent settings=ChatShortcut.intent(this).setAction("io.akeyo.genie.qa.LINK_SETTINGS");
            PendingIntent open=PendingIntent.getActivity(this,ID,settings,PendingIntent.FLAG_IMMUTABLE);
            Notification n=new Notification.Builder(this,CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("Genie Link")
                .setContentText("Keeping the link to your computer available")
                .setContentIntent(open).setCategory(Notification.CATEGORY_SERVICE)
                .setLocalOnly(true).setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true)
                .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,
                    "Turn off background mode",stop).build()).build();
            startForeground(ID,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
            failed=false;running=true;
            return START_STICKY;
        }catch(RuntimeException denied){
            unavailable(this);stopSelf();return START_NOT_STICKY;
        }
    }
    @Override public void onDestroy(){
        running=false;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
