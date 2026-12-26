package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import org.json.*;
import java.util.*;
import static io.akeyo.genie.qa.ChatNotifications.english;
import static io.akeyo.genie.qa.ChatNotifications.label;

/** An opt-in connection for the already linked device. No external push relay.
 * Pending intents identify a revision, never a phone number or message body. */
public final class ChatNotificationService extends Service {
    private static final int SYNC_ID=48101, CHAT_ID=48102, CALL_ID=48103;
    private static final String PREFS="chat.delivered";
    private volatile boolean running;
    private Thread watcher;
    // A cold notification action can arrive before WhatsApp has restored its
    // device store. Never persist a RemoteInput or retry a submitted reply.
    private final java.util.concurrent.CountDownLatch restored=new java.util.concurrent.CountDownLatch(1);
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
            answer?label("Answer","מענה"):label("Decline","דחייה"),tap);
        if(Build.VERSION.SDK_INT>=31)b.setAuthenticationRequired(true);
        return b.build();
    }
    private Notification.Builder base(String channel,String title,String text,String ticket){
        return new Notification.Builder(this,channel).setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title).setContentText(text).setContentIntent(open(ticket))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setLocalOnly(true).setAutoCancel(true);
    }
    private static final String REPLY="genie.reply";
    private static final String ACTION="genie.alert.action";
    private boolean unlocked(){
        KeyguardManager k=getSystemService(KeyguardManager.class);
        return k!=null&&!k.isDeviceLocked()&&!k.isKeyguardLocked();
    }
    private Notification.Action messageButton(String tag,String version,boolean reply){
        // The only mutable field consumed from SystemUI is RemoteInput text.
        // Address and action are pinned to the explicit intent identifier.
        Intent i=new Intent(this,ChatNotificationService.class).setAction(ACTION)
            .setIdentifier((reply?"reply":"read")+"."+tag+"."+version);
        int flags=PendingIntent.FLAG_ONE_SHOT|(reply?PendingIntent.FLAG_MUTABLE:PendingIntent.FLAG_IMMUTABLE);
        PendingIntent tap=PendingIntent.getForegroundService(this,0,i,flags);
        String title=reply?label("Reply","מענה"):label("Mark read","סימון כנקרא");
        Notification.Action.Builder button=new Notification.Action.Builder(
            reply?android.R.drawable.ic_menu_send:android.R.drawable.checkbox_on_background,title,tap)
            .setSemanticAction(reply?Notification.Action.SEMANTIC_ACTION_REPLY:Notification.Action.SEMANTIC_ACTION_MARK_AS_READ)
            .setAllowGeneratedReplies(false);
        if(reply)button.addRemoteInput(new RemoteInput.Builder(REPLY).setLabel(title).build());
        if(Build.VERSION.SDK_INT>=31)button.setAuthenticationRequired(true);
        return button.build();
    }
    private boolean mayAct(String action,String tag,String version){
        return running&&ChatNotifications.enabled(this)&&ChatNotifications.allowed(this)&&unlocked()
            &&(!"reply".equals(action)||ChatAlertOptions.style(this)!=0)
            &&getSharedPreferences(PREFS,MODE_PRIVATE).getString(tag,"").startsWith(version+":");
    }
    private boolean awaitReady(String action,String tag,String version) throws InterruptedException{
        if(!restored.await(10,java.util.concurrent.TimeUnit.SECONDS))return false;
        long deadline=SystemClock.elapsedRealtime()+12000;
        while(mayAct(action,tag,version)){
            if(!"reply".equals(action)||WhatsApp.alertOnline(this))return mayAct(action,tag,version);
            if(SystemClock.elapsedRealtime()>=deadline)break;
            Thread.sleep(300);
        }
        return false;
    }
    private void act(Intent intent){
        String id=intent.getIdentifier();
        if(id==null||!id.matches("(read|reply)[.][0-9a-f]{32}[.][0-9a-f]{32}"))return;
        String[] parts=id.split("[.]");
        String action=parts[0],tag=parts[1],version=parts[2];
        // An old notification can still contain a previously enabled action.
        int privacy=ChatNotifications.receiptMode(this);
        if("read".equals(action)&&privacy!=0)return;
        String delivered=getSharedPreferences(PREFS,MODE_PRIVATE).getString(tag,"");
        if(!delivered.startsWith(version+":"))return;
        if(!unlocked()){failure(tag);return;}
        try{
            JSONObject request=new JSONObject().put("action",action).put("ticket",tag).put("version",version);
            if("reply".equals(action)){
                if(ChatAlertOptions.style(this)==0)return;
                Bundle remote=RemoteInput.getResultsFromIntent(intent);
                CharSequence text=remote==null?null:remote.getCharSequence(REPLY);
                if(text==null||text.toString().trim().isEmpty()){failure(tag);return;}
                request.put("text",text.toString());
            }
            new Thread(()->{
                boolean ok=false;
                try{if(awaitReady(action,tag,version)){
                    int policy=privacy|ChatNotifications.receiptMode(this);
                    if("read".equals(action)&&policy!=0)return;
                    if((policy&1)!=0)request.put("skipRead",true);
                    ok=new JSONObject(WhatsApp.alerts(this,request.toString())).optBoolean("ok");
                }}catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
                catch(JSONException|RuntimeException ignored){}
                boolean success=ok;
                new Handler(Looper.getMainLooper()).post(()->{
                    if(!running||!delivered.equals(getSharedPreferences(PREFS,MODE_PRIVATE).getString(tag,"")))return;
                    if(success)manager.cancel(tag,CHAT_ID);else failure(tag);
                });
            },"Chat notification action").start();
        }catch(RuntimeException|JSONException ignored){failure(tag);}
    }
    private void failure(String tag){
        if(!running||!ChatNotifications.allowed(this))return;
        try{manager.notify(tag,CHAT_ID,base(ChatNotifications.CHANNEL,"Genie Chat",
            label("Action unconfirmed. Check the conversation before retrying.","אין אישור לפעולה. בדקו את השיחה לפני ניסיון נוסף."),tag)
            .setOnlyAlertOnce(true).build());}catch(RuntimeException ignored){}
    }
    private Notification message(String tag,String version,int count,boolean fresh,JSONObject entry){
        String summary=english()?(count==1?"New WhatsApp message":count+" new WhatsApp messages"):
            (count==1?"הודעה חדשה ב־WhatsApp":count+" הודעות חדשות ב־WhatsApp");
        Notification.Builder b=base(ChatNotifications.CHANNEL,"Genie Chat",summary,tag)
            .setOnlyAlertOnce(!fresh).setCategory(Notification.CATEGORY_MESSAGE).setNumber(count)
            .setColor(0xff007c74).setAllowSystemGeneratedContextualActions(false);
        int style=ChatAlertOptions.style(this);
        JSONObject p=entry.optJSONObject("preview");
        if(style!=0&&p!=null&&p.has("name")){
            String name=p.optString("name"),body=p.optString("text");
            String author=p.optBoolean("group")?p.optString("sender"):name;
            if(author.isEmpty())author=name;
            if(body.isEmpty())body=ChatAlertDelivery.attachment(p.optString("kind"),english(),summary);
            long when=p.optLong("time",System.currentTimeMillis());
            b.setContentTitle(name).setContentText(body).setWhen(when)
                .setPublicVersion(base(ChatNotifications.CHANNEL,"Genie Chat",summary,tag).build());
            if(style==2){
                Notification.MessagingStyle thread=new Notification.MessagingStyle(new Person.Builder().setName(label("You","אני")).build());
                if(p.optBoolean("group"))thread.setGroupConversation(true).setConversationTitle(name);
                b.setStyle(thread.addMessage(body,when,new Person.Builder().setName(author).build()));
            }else if(style==3)b.setStyle(new Notification.BigTextStyle().bigText(body).setSummaryText(summary));
            b.addAction(messageButton(tag,version,true));
        }
        if(ChatNotifications.receiptMode(this)==0)b.addAction(messageButton(tag,version,false));
        return b.build();
    }
    private Notification incoming(){
        String title=label("Incoming WhatsApp call","שיחת WhatsApp נכנסת");
        Notification.Builder b=base(ChatNotifications.CALLS,title,label("Confirm in Genie Chat","מענה או דחייה לאחר אישור ב־Genie Chat"),"")
            .setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_SECRET).setTimeoutAfter(60000);
        Notification.Action decline=callButton(false),answer=callButton(true);
        if(Build.VERSION.SDK_INT>=31)b.setStyle(Notification.CallStyle.forIncomingCall(
            new Person.Builder().setName(title).setImportant(true).build(),decline.actionIntent,answer.actionIntent));
        else b.addAction(decline).addAction(answer);
        return b.build();
    }
    static void clearMessages(Context c){
        NotificationManager manager=c.getSystemService(NotificationManager.class);
        for(android.service.notification.StatusBarNotification n:manager.getActiveNotifications()){
            if(n.getId()==CHAT_ID)manager.cancel(n.getTag(),CHAT_ID);
        }
    }
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(!ChatNotifications.enabled(this)||!ChatNotifications.allowed(this)){stopSelf();return START_NOT_STICKY;}
        boolean action=intent!=null&&ACTION.equals(intent.getAction());
        if(running){
            if(action)act(intent);
            return START_STICKY;
        }
        manager=getSystemService(NotificationManager.class);
        try{
            ChatNotifications.channels(this);
            Notification n=base(ChatNotifications.SYNC,"Genie Chat",label("WhatsApp connected in the background","חיבור WhatsApp ברקע פעיל"),"")
                .setCategory(Notification.CATEGORY_SERVICE).setOngoing(true).setAutoCancel(false).setShowWhen(false).build();
            if(Build.VERSION.SDK_INT>=34)startForeground(SYNC_ID,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            else startForeground(SYNC_ID,n);
        }catch(RuntimeException denied){
            ChatNotifications.deferred(this);stopSelf();return START_NOT_STICKY;
        }
        ChatNotifications.running(this);
        running=true;
        watcher=new Thread(this::watch,"Genie incoming alerts");
        watcher.start();
        if(action)act(intent);
        return START_STICKY;
    }
    private ChatAlertDelivery delivery(JSONObject row,String previous){
        return new ChatAlertDelivery(previous,row.optString("version"),Math.max(1,row.optInt("count")),row.optString("event"));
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
                    restored.countDown();
                    JSONArray rows=response.optJSONArray("alerts");
                    if(rows!=null&&ChatAlertOptions.style(this)!=0){
                        SharedPreferences delivered=getSharedPreferences(PREFS,MODE_PRIVATE);
                        for(int i=0;i<rows.length()&&running;i++){
                            JSONObject e=rows.getJSONObject(i);
                            String tag=e.getString("ticket"),version=e.getString("version");
                            if(!delivery(e,delivered.getString(tag,"")).changed)continue;
                            String request=new JSONObject().put("action","preview").put("ticket",tag).put("version",version).toString();
                            e.put("preview",new JSONObject(WhatsApp.alerts(this,request)));
                        }
                    }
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
            else manager.notify(CALL_ID,incoming());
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
            ChatAlertDelivery change=delivery(entry,delivered.getString(tag,""));
            if(ChatNotifications.reading(entry.optString("jid"))){
                manager.cancel(tag,CHAT_ID);
            }else if(change.post(()->showing(tag))){
                // Correct edited previews and partial read counts silently.
                manager.notify(tag,CHAT_ID,message(tag,version,count,change.fresh,entry));
            }
            if(change.changed)changes.putString(tag,change.marker);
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
        restored.countDown();
        if(watcher!=null)watcher.interrupt();
        ChatNotifications.callTap.show("");
        if(manager!=null)manager.cancel(CALL_ID);
        ChatNotifications.stopped(this);
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
