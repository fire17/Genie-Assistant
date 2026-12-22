package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.View;

/** Only a verified in-process offer can open Android review. No package data comes from an Intent. */
public final class DevelopmentReview extends Activity {
    private static final String CHANNEL="development-updates";
    private static final int NOTICE=0x7143;
    private static UpdateFeed verified;
    private static long started;

    static boolean waiting(UpdateFeed feed){
        return feed.sameApk(verified)&&UpdateFeed.fresh(started,SystemClock.elapsedRealtime(),true);
    }
    static void cancel(Context app){
        verified=null;
        try{app.getSystemService(NotificationManager.class).cancel(NOTICE);}
        catch(RuntimeException ignored){}
    }
    static void permission(Context app,UpdateFeed feed){
        notice(app,feed,Intent.makeMainActivity(new ComponentName(app,GenieChat.class)),true);
    }
    static void offer(Context app,UpdateFeed feed){
        if(!app.getPackageManager().canRequestPackageInstalls()){permission(app,feed);return;}
        verified=feed;
        started=SystemClock.elapsedRealtime();
        Intent review=new Intent(app,DevelopmentReview.class).setIdentifier(Long.toString(started))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // Android may silently decline a background start. The same one-shot
        // handoff remains available by tap, with no full-screen intent.
        notice(app,feed,review,false);
        if(unlocked(app))try{app.startActivity(review);}catch(RuntimeException blocked){}
    }
    private static boolean unlocked(Context app){
        try{return app.getSystemService(PowerManager.class).isInteractive()&&
            !app.getSystemService(KeyguardManager.class).isKeyguardLocked();}
        catch(RuntimeException unavailable){return false;}
    }
    private static void notice(Context app,UpdateFeed feed,Intent review,boolean permission){
        try{
            NotificationManager nm=app.getSystemService(NotificationManager.class);
            if(!nm.areNotificationsEnabled())return;
            boolean he=app.getResources().getConfiguration().getLayoutDirection()==View.LAYOUT_DIRECTION_RTL;
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,
                he?"עדכוני פיתוח":"Development updates",NotificationManager.IMPORTANCE_HIGH));
            PendingIntent tap=PendingIntent.getActivity(app,NOTICE,review,
                PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_CANCEL_CURRENT);
            nm.notify(NOTICE,new Notification.Builder(app,CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle((he?"עדכון ג׳יני ":"Genie update ")+feed.version)
                .setContentText(permission?(he?"פתיחת ג׳יני לאישור מקור ההתקנה":"Open Genie to allow installation"):
                    (he?"פתיחת מתקין Android":"Open Android installer"))
                .setOnlyAlertOnce(true).setAutoCancel(true).setTimeoutAfter(120000)
                .setContentIntent(tap).build());
        }catch(RuntimeException ignored){}
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        try{
            // A stale tap after process eviction can only reopen the normal updater.
            if(verified==null){
                if(started==0&&unlocked(this)&&AppUpdates.enabled(this)&&AppUpdates.development(this))
                    startActivity(Intent.makeMainActivity(new ComponentName(this,GenieChat.class)));
                return;
            }
            if(state!=null||!Long.toString(started).equals(getIntent().getIdentifier())||
                    !waiting(verified)||!unlocked(this)||!AppUpdates.acceptReview(this,verified))return;
            UpdateFeed feed=verified;
            cancel(this);
            UpdateReturn.armDevelopment(this,feed.version,true);
            startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE,UpdateProvider.uri(feed.name))
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        }catch(RuntimeException blocked){
            UpdateReturn.clear(this);
        }finally{finish();}
    }
}
