package io.akeyo.genie.qa;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;

/** Pair-local preferences and a single short handoff. No credentials, frames or Android grants. */
final class DeviceDevReturn {
    private static final String PREVIEW="previewPair", TICKET="devReturnPair";
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("phone.link",Context.MODE_PRIVATE);}
    static String pair(Context c){return prefs(c).getString("alias","");}
    static boolean previews(Context c){
        String id=pair(c);
        return !id.isEmpty()&&id.equals(prefs(c).getString(PREVIEW,""));
    }
    static void select(GenieSurface s,boolean on){
        if(!DeviceDev.ready(s)||!s.releaseReady()||!s.web.hasWindowFocus()||
                !((GenieChat)s.getBaseContext()).consumeSmsGesture())return;
        remember(s,on);
    }
    static void remember(Context s,boolean on){
        prefs(s).edit().putString(PREVIEW,on?pair(s):"").apply();
    }
    private static int boot(Context s){
        try{return Settings.Global.getInt(s.getContentResolver(),Settings.Global.BOOT_COUNT,-1);}
        catch(RuntimeException failure){return -1;}
    }
    private static boolean unlocked(Context s){
        try{return !s.getSystemService(KeyguardManager.class).isKeyguardLocked();}
        catch(RuntimeException failure){return false;}
    }
    private static boolean consume(SharedPreferences p){
        return p.edit().remove(TICKET).remove("devFrom").remove("devTarget").remove("devBoot")
            .remove("devFlags").remove("devAt").remove("devUntil").remove("devPage").commit();
    }
    static void cancel(Context s){
        DevLiveReturn.revoke(s);
        SharedPreferences p=prefs(s);
        if(p.contains(TICKET))consume(p);
    }
    static void arm(GenieSurface s,int target,boolean page,long until,int mask){
        int boot=boot(s);
        if(boot<0||!unlocked(s)||!DeviceDev.ready(s)||pair(s).isEmpty())return;
        // Persist before Android can terminate this process. The original deadline never moves.
        prefs(s).edit().putString(TICKET,pair(s)).putInt("devFrom",UiUpdates.installed(s))
            .putInt("devTarget",target).putInt("devBoot",boot).putBoolean("devPage",page)
            .putLong("devAt",SystemClock.elapsedRealtime()).putLong("devUntil",until)
            .putInt("devFlags",mask).commit();
    }
    // Main thread, after both page readiness and window focus. No ordinary launch
    // has a ticket. Returning to the old version after cancellation consumes it.
    static void resume(GenieSurface s){
        if(!(s.getBaseContext() instanceof GenieChat)||!s.releaseReady()||!s.web.hasWindowFocus())return;
        SharedPreferences p=prefs(s);
        if(!p.contains(TICKET))return;
        long now=SystemClock.elapsedRealtime(),until=p.getLong("devUntil",0);
        int flags=p.getInt("devFlags",0),base=UiUpdates.installed(s),target=p.getInt("devTarget",0);
        int from=p.getInt("devFrom",0);
        boolean page=p.getBoolean("devPage",false);
        String id=p.getString(TICKET,"");
        boolean valid=from>0&&target>from&&(page?base==from&&s.currentPage()==target:base==target&&s.currentPage()==0)&&
            !id.isEmpty()&&id.equals(pair(s))&&p.getInt("devBoot",-2)==boot(s)&&
            UpdateFeed.fresh(p.getLong("devAt",0),now,true)&&until>now&&until-now<=900000;
        if(!consume(p)||!valid||!unlocked(s)||!DeviceDev.ready(s)||!AppUpdates.enabled(s)||DeviceDev.active(s))return;
        boolean record=s.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED&&
            (Build.VERSION.SDK_INT<33||s.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED)&&
            ChatNotifications.allowed(s);
        // DeviceDevCapture requests new Android playback consent as necessary.
        DeviceDev.continueSharing(s,(flags&1)!=0&&previews(s),(flags&2)!=0,record&&(flags&4)!=0,
                record&&(flags&8)!=0,until,id);
    }
}
