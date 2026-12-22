package io.akeyo.genie.qa;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;

/** A local Start authorizes foreground returns for this pairing until Stop.
 * This is a preference, never a transport lease or an Android permission. */
final class DeviceDevChoice {
    static final int VOICE=2, MIC=4, MEDIA=8, APP=16;
    private static final int AUDIO=VOICE|MIC|MEDIA;
    private static final String PAIR="devChoicePair", ON="devChoiceOn", MASK="devChoiceMask";
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("phone.link",Context.MODE_PRIVATE);}
    private static boolean same(Context c){
        String id=DeviceDevReturn.pair(c);
        return !id.isEmpty()&&id.equals(prefs(c).getString(PAIR,""));
    }
    static int settings(Context c){
        if(!same(c))return AUDIO;
        int bits=prefs(c).getInt(MASK,0);
        return bits&((bits&APP)!=0?APP|VOICE|MIC:AUDIO);
    }
    static int selected(Context c){
        return same(c)&&prefs(c).getBoolean(ON,false)?settings(c):-1;
    }
    static void begin(Context c,int mask){
        String id=DeviceDevReturn.pair(c);
        if(id.isEmpty())return;
        prefs(c).edit().putString(PAIR,id).putInt(MASK,mask).putBoolean(ON,true).apply();
    }
    static void stop(Context c){
        if(prefs(c).contains(ON))prefs(c).edit().remove(ON).commit();
    }
    static void disable(Context c,int bit){
        if(same(c))prefs(c).edit().putInt(MASK,settings(c)&~(bit&AUDIO)).apply();
    }
    static boolean unlocked(Context c){
        try{return !c.getSystemService(KeyguardManager.class).isKeyguardLocked();}
        catch(RuntimeException unavailable){return false;}
    }
    static void resume(GenieSurface s){
        int mask=selected(s);
        if(mask<0||!DeviceDev.ready(s)||DeviceDev.active(s)||!s.releaseReady()||
                !s.web.hasWindowFocus()||!unlocked(s))return;
        DeviceDev.restore(s,mask,DeviceDevReturn.pair(s));
    }
}
