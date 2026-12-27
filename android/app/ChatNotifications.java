package io.akeyo.genie.qa;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import java.util.Locale;
import org.json.JSONObject;

/** Only the installed Chat task offers background delivery. The local service
 * respects the saved preview choice and never needs the companion. */
final class ChatNotifications {
    static final int PERMISSION=137;
    static final String CHANNEL="genie.chats", CALLS="genie.incoming", SYNC="genie.connected";
    static final ChatCallTap callTap=new ChatCallTap();
    static final String CALL_TAP="genie.chat.call.tap";
    static final String TICKET="genie.chat.ticket";
    private static final String PREFS="chat.notifications";
    private static volatile String ticket="", current="";
    private static volatile boolean visible, started;
    private static long retryAfter;
    // Receiver, Activity and Service lifecycle methods all run on the main thread.
    public static final class Restore extends BroadcastReceiver {
        @Override public void onReceive(Context c,Intent intent){
            String action=intent.getAction();
            if(Intent.ACTION_BOOT_COMPLETED.equals(action)||Intent.ACTION_MY_PACKAGE_REPLACED.equals(action))start(c);
        }
    }

    private static SharedPreferences options(Context c){return c.getSharedPreferences(PREFS,Context.MODE_PRIVATE);}
    static boolean english(){
        String language=Locale.getDefault().getLanguage();
        return !"he".equals(language)&&!"iw".equals(language);
    }
    static String label(String en,String he){return english()?en:he;}
    // Bit 0 disables read and play reports, bit 1 shares reads on reply.
    // A single private visit dies with its page. Never persist its chat ID
    // or keep an Activity reference in the background service.
    private static volatile Object privateVisit;
    static int savedReceiptMode(Context c){
        return c.getSharedPreferences("chat.privacy",Context.MODE_PRIVATE).getInt("receipts",0);
    }
    static int receiptMode(Context c){return savedReceiptMode(c)|(privateVisit!=null?1:0);}
    static synchronized void visit(Object owner,boolean active){
        if(active)privateVisit=owner;
        else if(privateVisit==owner)privateVisit=null;
    }
    static void setReceiptMode(Context c,Object owner,int mode,boolean active){
        if(mode<0||mode>3)return;
        if(active)visit(owner,true);
        if(mode!=savedReceiptMode(c))
            c.getSharedPreferences("chat.privacy",Context.MODE_PRIVATE).edit().putInt("receipts",mode).apply();
        if(!active)visit(owner,false);
    }
    static boolean enabled(Context c){return options(c).getBoolean("enabled",false);}
    static boolean allowed(Context c){
        if(Build.VERSION.SDK_INT>=33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return false;
        return c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }
    static boolean reading(String jid){return visible && !jid.isEmpty() && jid.equals(current);}
    static void focus(String jid){current=jid==null?"":jid;}
    static void visible(Context c,boolean state){
        visible=state;
        if(state){
            retryAfter=0;
            start(c);
        }
        ChatConnectivity.observe(c,state||started,state);
    }
    static void accept(Intent intent){
        if(intent==null)return;
        try{
            String key=intent.getStringExtra(CALL_TAP);
            if(key!=null){
                intent.removeExtra(CALL_TAP);
                if(callTap.choose(key))ticket="";
                return;
            }
            String value=intent.getStringExtra(TICKET);
            if(value!=null && value.matches("[0-9a-f]{32}"))ticket=value;
        }catch(RuntimeException ignored){}
    }
    static void channels(Context c){
        NotificationManager m=c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(CHANNEL,label("Messages · Genie Chat","הודעות · Genie Chat"),NotificationManager.IMPORTANCE_DEFAULT));
        m.createNotificationChannel(new NotificationChannel(CALLS,label("Incoming calls · Genie Chat","שיחות · Genie Chat"),NotificationManager.IMPORTANCE_HIGH));
        m.createNotificationChannel(new NotificationChannel(SYNC,label("Background connection · Genie Chat","חיבור ברקע · Genie Chat"),NotificationManager.IMPORTANCE_LOW));
    }
    static void running(Context c){
        started=true;
        ChatConnectivity.observe(c,true,false);
    }
    static void stopped(Context c){
        started=false;
        ChatConnectivity.observe(c,visible,false);
    }
    static void deferred(Context c){
        retryAfter=SystemClock.elapsedRealtime()+60000;
        stopped(c);
    }
    static void disable(Context c){
        current=ticket="";stopped(c);
        callTap.show("");
        options(c).edit().remove("enabled").apply();
        if(!ChatAlertOptions.live(c))ChatSourceAlerts.clear(c);
        c.stopService(new Intent(c,ChatNotificationService.class));
        ChatNotificationService.clear(c);
        Context app=c.getApplicationContext();
        new Thread(()->WhatsApp.alerts(app,"disable"),"Chat alert cleanup").start();
    }
    static boolean start(Context c){
        if(!enabled(c)||!allowed(c))return false;
        if(started)return true;
        if(SystemClock.elapsedRealtime()<retryAfter)return false;
        try{
            channels(c);
            c.startForegroundService(new Intent(c,ChatNotificationService.class));
            started=true;
            return true;
        }catch(RuntimeException denied){deferred(c);return false;}
    }
    static void setEnabled(Context c,boolean on){
        if(!on||!allowed(c)){disable(c);return;}
        options(c).edit().putBoolean("enabled",true).apply();
        retryAfter=0;
        if(!start(c))disable(c);
    }
    // A tap can only resolve a still-unread item owned by the active link.
    // Never use a recipient, URI or message text from a launcher intent.
    static String decorate(Context c,String raw){
        String value=ticket;
        if(value.isEmpty()||!enabled(c)||!visible)return raw;
        try{
            JSONObject state=new JSONObject(raw);
            if(!state.optBoolean("linked")||!state.isNull("call"))return raw;
            JSONObject chat=new JSONObject(WhatsApp.alerts(c,value));
            if(chat.optBoolean("expired")&&value.equals(ticket))consumed();
            if(chat.has("jid")&&value.equals(ticket))return state.put("alertChat",chat).toString();
        }catch(Exception ignored){}
        return raw;
    }
    // Android inputs never supply an operation, call ID or recipient. Resolve
    // only the engine's current offer, with an unlocked activity in front.
    static JSONObject incomingPrompt(Context c,JSONObject state)throws org.json.JSONException{
        if(!visible||!callTap.waiting()||!state.optBoolean("linked"))return null;
        if(!enabled(c)||!allowed(c)){callTap.show("");return null;}
        JSONObject info=state.optJSONObject("call");
        if(info==null||!"incoming".equals(info.optString("phase")))return null;
        KeyguardManager screen=c.getSystemService(KeyguardManager.class);
        String op=callTap.take(info.optString("id"),screen!=null&&!screen.isKeyguardLocked()&&!screen.isDeviceLocked());
        if(op.isEmpty())return null;
        return new JSONObject().put("op",op).put("id",info.getString("id"))
            .put("jid",info.getString("jid")).put("name",info.optString("name"));
    }
    static void consumed(){ticket="";}
    static void state(Context c,JSONObject state,boolean foreground){
        if(state.has("alertChat")&&foreground)consumed();
        if(!state.has("linked"))return;
        if(!state.optBoolean("linked")){
            if(enabled(c))disable(c);
            return;
        }
        if(enabled(c)&&foreground){
            if(!allowed(c))disable(c);else start(c);
        }
    }
}
