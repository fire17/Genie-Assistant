package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.function.UnaryOperator;

/** Track only our own install, including focus changes while Android commits it. */
final class UpdateReturn {
    private static final String VERSION="returnVersion", AT="returnAt", MANUAL="returnManual";
    private static final String FOREGROUND="returnForeground";
    private static final String DEV="returnDeveloper",BOOT="returnBoot";
    private static final String INBOX="io.akeyo.genie.qa.updated-inbox";
    private static final int NOTICE=0x7142;
    private static final String CHANNEL="update-return";
    private static boolean checked;

    static void arm(Context c,int version,boolean manual,boolean foreground){
        write(c,version,manual,foreground,false);
    }
    static void armDevelopment(Context c,int version){armDevelopment(c,version,true);}
    // Only the verified Genie installer calls this, immediately before Android review.
    // A download, discovery, or background check alone must never arm a return.
    static void armDevelopment(Context c,int version,boolean review){
        if(version<=UiUpdates.installed(c)||!AppUpdates.enabled(c)||!AppUpdates.development(c)){
            clear(c);return;
        }
        write(c,version,review,true,true);
    }
    private static int boot(Context c){
        try{return android.provider.Settings.Global.getInt(c.getContentResolver(),
            android.provider.Settings.Global.BOOT_COUNT,-1);}
        catch(RuntimeException unavailable){return -1;}
    }
    static boolean inbox(Intent intent){
        // A public Intent can only request a clean inbox, never grant any access.
        return Intent.ACTION_MAIN.equals(intent.getAction())&&INBOX.equals(intent.getIdentifier());
    }
    private static void write(Context c,int version,boolean manual,boolean foreground,boolean dev){
        // Package replacement can kill the process before an asynchronous write lands.
        DevLiveReturn live=DevLiveReturn.takeApk(c,version);
        dev|=live!=null;
        DevLiveReturn.write(AppUpdates.prefs(c).edit(),live).putInt(VERSION,version).putLong(AT,SystemClock.elapsedRealtime())
            .putBoolean(MANUAL,manual).putBoolean(FOREGROUND,foreground)
            .putBoolean(DEV,dev).putInt(BOOT,dev?boot(c):-1).commit();
    }
    static boolean clear(Context c){
        SharedPreferences p=AppUpdates.prefs(c);
        return !p.contains(VERSION)||DevLiveReturn.write(p.edit(),null).remove(VERSION).remove(AT).remove(MANUAL)
            .remove(FOREGROUND).remove(DEV).remove(BOOT).commit();
    }
    private static UpdateReturnState state(SharedPreferences p){
        // Older APKs recorded a ticket only for a foreground submission.
        return UpdateReturnState.pending(p.getBoolean(MANUAL,false),p.getBoolean(FOREGROUND,true));
    }
    private static void update(Context c,UnaryOperator<UpdateReturnState> change){
        SharedPreferences p=AppUpdates.prefs(c);
        int target=p.getInt(VERSION,0);
        if(target==0)return;
        UpdateReturnState before=state(p),after=change.apply(before);
        if(after==UpdateReturnState.NONE||target<=UiUpdates.installed(c)||
                !UpdateFeed.fresh(p.getLong(AT,0),SystemClock.elapsedRealtime(),p.getBoolean(MANUAL,false))){
            clear(c);return;
        }
        if(after!=before)p.edit().putBoolean(FOREGROUND,after.launch()).commit();
    }
    static void focus(Context c,boolean focused){update(c,s->s.focus(focused));}
    static void stopped(Context c){update(c,UpdateReturnState::stop);}
    static void resumed(Activity c){
        update(c,s->s.resume(c.hasWindowFocus()));
        if(!checked){
            checked=true;
            try{c.getSystemService(NotificationManager.class).cancel(NOTICE);}
            catch(RuntimeException unavailable){}
        }
    }
    static void replaced(Context c){
        SharedPreferences p=AppUpdates.prefs(c);
        int target=p.getInt(VERSION,0);
        if(target==0)return;
        long at=p.getLong(AT,0);
        boolean manual=p.getBoolean(MANUAL,false);
        UpdateReturnState state=state(p);
        boolean dev=p.getBoolean(DEV,false);
        int armedBoot=p.getInt(BOOT,-1);
        DevLiveReturn live=dev?DevLiveReturn.read(p,target,at):null;
        // Consume before any launch or notification. Never retry a replacement.
        if(!clear(c))return;
        try{
            if(!state.notifyUser()||!UpdateFeed.restore(target,UiUpdates.installed(c),at,SystemClock.elapsedRealtime(),manual,
                    c.getSystemService(PowerManager.class).isInteractive(),
                    c.getSystemService(KeyguardManager.class).isKeyguardLocked()))return;
            if(dev){
                if(!AppUpdates.enabled(c)||!AppUpdates.development(c)||armedBoot!=boot(c))return;
                // The installer or its fingerprint sheet can fully cover Genie.
                // Only a fresh, exact replacement following development review
                // may return from that state. Calls still get the quiet fallback.
                if(!AppUpdates.audioIdle(c)||armedBoot<0)state=UpdateReturnState.HIDDEN_REVIEW;
                else if(manual&&state==UpdateReturnState.HIDDEN_REVIEW)state=UpdateReturnState.REVIEW;
            }
        }catch(RuntimeException unavailable){return;}
        Intent chat=Intent.makeMainActivity(new ComponentName(c,GenieChat.class))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if(dev)chat.setIdentifier(INBOX);
        boolean returning=live!=null&&state.launch()&&live.bind(c,chat);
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
                    .setContentText(returning?(he?"חזרה ל־Live עם מיקרופון אחרי 5 שניות":"Return to Live with microphone after 5 seconds"):dev?(he?"חזרה לתיבת השיחות":"Return to inbox"):(he?"חזרה לצ׳אט":"Return to chat"))
                    .setOnlyAlertOnce(true).setAutoCancel(true).setTimeoutAfter(120000)
                    .setContentIntent(PendingIntent.getActivity(c,NOTICE,chat,PendingIntent.FLAG_IMMUTABLE)).build());
            }
        }catch(RuntimeException unavailable){}
        if(state.launch())try{c.startActivity(chat);}catch(RuntimeException blocked){}
    }
}
