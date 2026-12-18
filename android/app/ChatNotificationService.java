package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import org.json.*;
import java.util.*;

/** An opt-in connection for the already linked device. No push relay, phone
 * identifiers or chat contents in Android notifications or PendingIntents. */
public final class ChatNotificationService extends Service {
    private static final int SYNC_ID=48101, CHAT_ID=48102, CALL_ID=48103;
    private static final String PREFS="chat.delivered";
    private volatile boolean running;
    private Thread watcher;
    private String call="";
    private NotificationManager manager;
    private boolean showing(String tag){
        for(android.service.notification.StatusBarNotification n:manager.getActiveNotifications()){
            if(n.getId()==CHAT_ID && tag.equals(n.getTag()))return true;
        }
        return false;
    }
    @Override public IBinder onBind(Intent i){return null;}
    private PendingIntent open(String ticket){
        Intent i=new Intent(this,GenieChat.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if(!ticket.isEmpty()){
            i.putExtra(ChatNotifications.TICKET,ticket);
            i.setIdentifier("genie.chat."+UUID.randomUUID());
        }
        return PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private Notification.Action callButton(boolean answer){
        String ticket=ChatNotifications.callTap.ticket(answer);
        Intent i=new Intent(this,GenieChat.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .setIdentifier("genie.chat.call."+ticket).putExtra(ChatNotifications.CALL_TAP,ticket);
        PendingIntent tap=PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_ONE_SHOT);
        Notification.Action.Builder b=new Notification.Action.Builder(
            answer?android.R.drawable.sym_action_call:android.R.drawable.ic_menu_close_clear_cancel,
            answer?"מענה":"דחייה",tap);
        if(Build.VERSION.SDK_INT>=31)b.setAuthenticationRequired(true);
        return b.build();
    }
    private Notification.Builder base(String channel,String title,String text,String ticket){
        return new Notification.Builder(this,channel).setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title).setContentText(text).setContentIntent(open(ticket))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setLocalOnly(true).setAutoCancel(true);
    }
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(!ChatNotifications.enabled(this)||!ChatNotifications.allowed(this)){stopSelf();return START_NOT_STICKY;}
        if(running)return START_STICKY;
        manager=getSystemService(NotificationManager.class);
        try{
            ChatNotifications.channels(this);
            Notification n=base(ChatNotifications.SYNC,"Genie Chat","חיבור WhatsApp ברקע פעיל","")
                .setCategory(Notification.CATEGORY_SERVICE).setOngoing(true).setAutoCancel(false).setShowWhen(false).build();
            if(Build.VERSION.SDK_INT>=34)startForeground(SYNC_ID,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            else startForeground(SYNC_ID,n);
        }catch(RuntimeException denied){
            ChatNotifications.disable(this);stopSelf();return START_NOT_STICKY;
        }
        running=true;
        watcher=new Thread(this::watch,"Genie incoming alerts");
        watcher.start();
        return START_STICKY;
    }
    private void watch(){
        String op="start";
        Handler main=new Handler(Looper.getMainLooper());
        while(running&&ChatNotifications.enabled(this)){
            try{
                JSONObject response=new JSONObject(WhatsApp.alerts(this,op));
                if(!running)return;
                if(response.optBoolean("unlinked")||!ChatNotifications.allowed(this)){
                    main.post(()->{if(running)ChatNotifications.disable(this);});return;
                }
                if(response.has("alerts")){
                    main.post(()->{
                        if(!running||!ChatNotifications.enabled(this))return;
                        try{apply(response);}catch(RuntimeException ignored){}
                    });
                    op="watch";continue;
                }
            }catch(JSONException|RuntimeException ignored){}
            op="start";
            try{Thread.sleep(5000);}catch(InterruptedException stopped){return;}
        }
    }
    private void apply(JSONObject packet){
        String incoming=packet.optString("incoming");
        if(!call.equals(incoming)){
            ChatNotifications.callTap.show(incoming);
            if(incoming.isEmpty())manager.cancel(CALL_ID);
            else manager.notify(CALL_ID,base(ChatNotifications.CALLS,"שיחת WhatsApp נכנסת","מענה או דחייה לאחר אישור ב־Genie Chat","")
                .setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_SECRET)
                .setTimeoutAfter(60000).addAction(callButton(false)).addAction(callButton(true)).build());
            call=incoming;
        }
        JSONArray rows=packet.optJSONArray("alerts");
        if(rows==null)return;
        SharedPreferences delivered=getSharedPreferences(PREFS,MODE_PRIVATE);
        Set<String> obsolete=new HashSet<>(delivered.getAll().keySet());
        SharedPreferences.Editor changes=delivered.edit();
        for(int i=0;i<rows.length();i++){
            JSONObject entry=rows.optJSONObject(i);
            if(entry==null)continue;
            String tag=entry.optString("ticket"),version=entry.optString("version");
            if(!tag.matches("[0-9a-f]{32}")||!version.matches("[0-9a-f]{32}"))continue;
            obsolete.remove(tag);
            int count=Math.max(1,entry.optInt("count"));
            String previous=delivered.getString(tag,""),current=version+":"+count;
            boolean fresh=!previous.equals(version)&&!previous.startsWith(version+":");
            if(ChatNotifications.reading(entry.optString("jid"))){
                manager.cancel(tag,CHAT_ID);
            }else if(fresh||(!current.equals(previous)&&showing(tag))){
                // A partial read on another device may change the badge
                // without a new message. Never ring or revive dismissed alerts.
                manager.notify(tag,CHAT_ID,base(ChatNotifications.CHANNEL,"Genie Chat",count==1?
                    "הודעה חדשה ב־WhatsApp":count+" הודעות חדשות ב־WhatsApp",tag)
                    .setOnlyAlertOnce(!fresh).setCategory(Notification.CATEGORY_MESSAGE).setNumber(count).build());
            }
            if(!current.equals(previous))changes.putString(tag,current);
        }
        for(String tag:obsolete){manager.cancel(tag,CHAT_ID);changes.remove(tag);}
        changes.apply();
    }
    static void clear(Context c){
        NotificationManager manager=c.getSystemService(NotificationManager.class);
        for(android.service.notification.StatusBarNotification n:manager.getActiveNotifications()){
            if(n.getId()==CALL_ID||n.getId()==CHAT_ID)manager.cancel(n.getTag(),n.getId());
        }
        c.getSharedPreferences(PREFS,MODE_PRIVATE).edit().clear().apply();
    }
    @Override public void onDestroy(){
        running=false;
        if(watcher!=null)watcher.interrupt();
        ChatNotifications.callTap.show("");
        if(manager!=null)manager.cancel(CALL_ID);
        ChatNotifications.stopped();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
