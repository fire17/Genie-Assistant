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
    private static final int DIGEST_ID=48104;
    private static final String DIGEST_MEMBERS="members";
    private static final String GROUP="genie.whatsapp.messages";
    private static final java.util.concurrent.atomic.AtomicLong styleRevision=new java.util.concurrent.atomic.AtomicLong();
    private final ChatAlertDelivery.Burst sounds=new ChatAlertDelivery.Burst();
    private long renderedStyle=styleRevision.get(), contacts=-1;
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
        if("enable-previews".equals(id)){
            if(unlocked()&&ChatNotifications.enabled(this)&&ChatAlertOptions.legacy(this))
                ChatAlertOptions.choose(this,2);
            return;
        }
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
                    if(success){
                        manager.cancel(tag,CHAT_ID);
                        if(ChatAlertOptions.style(this)==0&&getSharedPreferences(PREFS,MODE_PRIVATE)
                                .getStringSet(DIGEST_MEMBERS,Collections.emptySet()).equals(Collections.singleton(tag)))
                            manager.cancel(DIGEST_ID);
                    }else failure(tag);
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
    private Notification.Action previewButton(){
        Intent action=new Intent(this,ChatNotificationService.class).setAction(ACTION).setIdentifier("enable-previews");
        PendingIntent tap=PendingIntent.getForegroundService(this,0,action,PendingIntent.FLAG_IMMUTABLE);
        Notification.Action.Builder button=new Notification.Action.Builder(android.R.drawable.ic_menu_view,
            label("Show names & messages","הצגת שמות והודעות"),tap);
        if(Build.VERSION.SDK_INT>=31)button.setAuthenticationRequired(true);
        return button.build();
    }
    private Notification.Builder messageBase(String summary,String tag,int count,boolean sound,boolean grouped){
        Notification.Builder builder=base(ChatNotifications.CHANNEL,"WhatsApp",summary,tag)
            .setOnlyAlertOnce(!sound).setCategory(Notification.CATEGORY_MESSAGE).setNumber(count)
            .setColor(0xff007c74).setAllowSystemGeneratedContextualActions(false)
            .setPublicVersion(base(ChatNotifications.CHANNEL,"Genie Chat",summary,tag).setVisibility(Notification.VISIBILITY_PUBLIC).build());
        // OnlyAlertOnce alone cannot silence the first post for a new chat.
        if(grouped||!sound)builder.setGroup(grouped?GROUP:"genie.whatsapp.quiet")
            .setGroupAlertBehavior(sound?Notification.GROUP_ALERT_CHILDREN:Notification.GROUP_ALERT_SUMMARY);
        return builder;
    }
    private Notification message(Row row,int style,boolean sound,boolean grouped){
        String summary=ChatAlertDelivery.counts(row.count,1,english());
        Notification.Builder b=messageBase(summary,row.tag,row.count,sound,grouped).setWhen(row.time);
        if(row.card!=null){
            row.card.render(b,style,summary);
            b.setSubText(row.count>1?"WhatsApp · "+row.count:"WhatsApp");
            b.addAction(messageButton(row.tag,row.version,true));
        }
        if(ChatNotifications.receiptMode(this)==0)b.addAction(messageButton(row.tag,row.version,false));
        return b.build();
    }
    private Notification digest(List<Row> rows,int total,boolean rich,boolean sound){
        String text=ChatAlertDelivery.counts(total,rows.size(),english());
        Row first=rows.get(0);
        Notification.Builder b=messageBase(text,rows.size()==1?first.tag:"",total,sound,rich).setWhen(first.time);
        if(rich){
            Notification.InboxStyle lines=new Notification.InboxStyle().setBigContentTitle(text);
            for(Row row:rows)if(row.card!=null)lines.addLine(row.card.title+" · "+row.card.body);
            b.setGroupSummary(true).setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN).setStyle(lines);
        }else{
            if(ChatAlertOptions.legacy(this))b.addAction(previewButton());
            if(rows.size()==1&&ChatNotifications.receiptMode(this)==0)b.addAction(messageButton(first.tag,first.version,false));
        }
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
    static void styleChanged(Context c){
        styleRevision.incrementAndGet();
        Context app=c.getApplicationContext();
        clearMessages(app);
        new Thread(()->WhatsApp.alerts(app,"refreshAndroid"),"Chat preview preference").start();
    }
    static void clearMessages(Context c){
        NotificationManager manager=c.getSystemService(NotificationManager.class);
        for(android.service.notification.StatusBarNotification n:manager.getActiveNotifications()){
            if(n.getId()==CHAT_ID||n.getId()==DIGEST_ID)manager.cancel(n.getTag(),n.getId());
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
    private static final class Row {
        final String tag,version,jid;
        final int count;
        final long time;
        final ChatAlertDelivery change;
        ChatAlertCard card;
        Row(JSONObject entry,SharedPreferences delivered){
            jid=entry.optString("jid");tag=entry.optString("ticket");version=entry.optString("version");
            count=Math.max(1,entry.optInt("count"));
            time=entry.optLong("time",0);
            change=new ChatAlertDelivery(delivered.getString(tag,""),version,count,entry.optString("event"));
        }
    }
    private void watch(){
        String op="start";
        Handler main=new Handler(Looper.getMainLooper());
        while(running&&ChatNotifications.enabled(this)){
            try{
                JSONObject response=new JSONObject(WhatsApp.alerts(this,op));
                if(!running){
                    // A retiring JNI wait may have consumed the signal during
                    // service replacement. Pass it on to the next watcher.
                    WhatsApp.alerts(this,"refreshAndroid");
                    return;
                }
                if(response.optBoolean("unlinked")||!ChatNotifications.allowed(this)){
                    main.post(()->{if(running)ChatNotifications.disable(this);});return;
                }
                JSONArray alerts=response.optJSONArray("alerts");
                if(alerts!=null){
                    restored.countDown();
                    String incoming=response.optString("incoming");
                    main.post(()->{
                        if(!running||!ChatNotifications.enabled(this)||call.equals(incoming))return;
                        try{
                            ChatNotifications.callTap.show(incoming);
                            if(incoming.isEmpty())manager.cancel(CALL_ID);
                            else manager.notify(CALL_ID,incoming());
                            call=incoming;
                        }catch(RuntimeException ignored){}
                    });
                    prepare(main,alerts,response.optLong("contacts"),op.equals("start"));
                    op="watchAndroid";continue;
                }
            }catch(InterruptedException stopped){return;}
            catch(JSONException|RuntimeException ignored){}
            op="start";
            try{Thread.sleep(5000);}catch(InterruptedException stopped){return;}
        }
    }
    // Keep IPC, SQL, JSON and thumbnail decoding off the activity thread.
    // A single in-flight snapshot also prevents an old revision overtaking a new one.
    private void prepare(Handler main,JSONArray alerts,long names,boolean start)throws JSONException,InterruptedException{
        long revision=styleRevision.get();
        int style=ChatAlertOptions.style(this);
        SharedPreferences delivered=getSharedPreferences(PREFS,MODE_PRIVATE);
        List<Row> rows=new ArrayList<>();
        Set<String> obsolete=new HashSet<>(delivered.getAll().keySet());
        obsolete.remove(DIGEST_MEMBERS);
        Set<String> folded=delivered.getStringSet(DIGEST_MEMBERS,Collections.emptySet());
        boolean changed=start||names!=contacts||revision!=renderedStyle;
        for(int i=0;i<alerts.length();i++){
            Row row=new Row(alerts.getJSONObject(i),delivered);
            if(!row.tag.matches("[0-9a-f]{32}")||!row.version.matches("[0-9a-f]{32}"))continue;
            obsolete.remove(row.tag);changed|=row.change.changed;
            rows.add(row);
        }
        if(!changed&&obsolete.isEmpty())return;
        Set<String> showing=new HashSet<>();
        boolean oldDigest=false;
        for(android.service.notification.StatusBarNotification n:manager.getActiveNotifications()){
            if(n.getId()==CHAT_ID&&n.getTag()!=null)showing.add(n.getTag());
            if(n.getId()==DIGEST_ID)oldDigest=true;
        }
        // Only explicit style changes can repopulate existing unread cards.
        // A startup, edit or late contact update never revives a dismissed chat.
        boolean restyle=revision!=renderedStyle;
        boolean visibleDigest=oldDigest;
        List<Row> visible=new ArrayList<>();
        JSONArray keys=new JSONArray();
        for(Row row:rows){
            if(ChatNotifications.reading(row.jid))continue;
            if(!row.change.visible(restyle,showing.contains(row.tag),visibleDigest&&folded.contains(row.tag)))continue;
            visible.add(row);
            if(style!=0&&keys.length()<ChatAlertDelivery.MAX_CARDS)
                keys.put(new JSONObject().put("ticket",row.tag).put("version",row.version));
        }
        if(keys.length()>0){
            String request=new JSONObject().put("action","previews").put("keys",keys).toString();
            JSONObject previews=new JSONObject(WhatsApp.alerts(this,request));
            for(Row row:visible){
                JSONObject preview=previews.optJSONObject(row.tag);
                if(preview!=null)row.card=new ChatAlertCard(preview,ChatAlertDelivery.counts(row.count,1,english()));
            }
        }
        java.util.concurrent.CountDownLatch applied=new java.util.concurrent.CountDownLatch(1);
        main.post(()->{
            try{
                if(!running||!ChatNotifications.enabled(this)||!ChatNotifications.allowed(this)
                        ||revision!=styleRevision.get()||style!=ChatAlertOptions.style(this))return;
                visible.removeIf(row->ChatNotifications.reading(row.jid));
                apply(visible,style,showing,visibleDigest,restyle||start||names!=contacts);
                SharedPreferences.Editor changes=delivered.edit();
                for(Row row:rows)if(row.change.changed)changes.putString(row.tag,row.change.marker);
                for(String tag:obsolete)changes.remove(tag);
                Set<String> members=new HashSet<>();
                for(int i=style==0?0:ChatAlertDelivery.MAX_CARDS;i<visible.size();i++)members.add(visible.get(i).tag);
                changes.putStringSet(DIGEST_MEMBERS,members);
                changes.apply();
                contacts=names;renderedStyle=revision;
            }catch(RuntimeException ignored){}
            finally{applied.countDown();}
        });
        applied.await();
    }
    private void apply(List<Row> rows,int style,Set<String> showing,boolean oldDigest,boolean refresh){
        boolean rich=style!=0,grouped=rich&&rows.size()>1;
        boolean showDigest=grouped||!rich&&!rows.isEmpty();
        boolean sounded=false;
        int total=0;
        for(int i=0;i<rows.size();i++){
            Row row=rows.get(i);
            total+=row.count;
            boolean audible=!sounded&&sounds.alert(row.change.fresh,row.time,System.currentTimeMillis(),SystemClock.elapsedRealtime());
            sounded|=audible;
            if(!rich||i>=ChatAlertDelivery.MAX_CARDS)continue;
            boolean wasShowing=showing.remove(row.tag);
            if(refresh||row.change.changed||!wasShowing||oldDigest!=grouped)
                manager.notify(row.tag,CHAT_ID,message(row,style,audible,grouped));
        }
        for(String tag:showing)manager.cancel(tag,CHAT_ID);
        if(showDigest)manager.notify(DIGEST_ID,digest(rows,total,rich,!rich&&sounded));
        else if(oldDigest)manager.cancel(DIGEST_ID);
    }
    static void clear(Context c){
        NotificationManager manager=c.getSystemService(NotificationManager.class);
        for(android.service.notification.StatusBarNotification n:manager.getActiveNotifications()){
            if(n.getId()==CALL_ID||n.getId()==CHAT_ID||n.getId()==DIGEST_ID)manager.cancel(n.getTag(),n.getId());
        }
        c.getSharedPreferences(PREFS,MODE_PRIVATE).edit().clear().apply();
    }
    @Override public void onDestroy(){
        running=false;
        restored.countDown();
        if(watcher!=null){
            watcher.interrupt();
            Context app=getApplicationContext();
            new Thread(()->WhatsApp.alerts(app,"refreshAndroid"),"Release chat alert wait").start();
        }
        ChatNotifications.callTap.show("");
        if(manager!=null)manager.cancel(CALL_ID);
        ChatNotifications.stopped(this);
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
