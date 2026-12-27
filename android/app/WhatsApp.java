package io.akeyo.genie.qa;

import android.Manifest;
import android.content.Intent;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.os.PersistableBundle;
import android.net.Uri;
import android.os.SystemClock;
import android.content.pm.PackageManager;
import android.media.*;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Build;
import android.telephony.*;
import android.webkit.*;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;
import org.json.JSONArray;

/** Only installed on the bundled, navigation-locked Genie Chat page. */
final class WhatsApp {
    private static native byte[] exchange(String path,int channel,byte[] input);
    static byte[] documentBytes(android.content.Context context,byte[] input){
        try {return exchange(new File(context.getNoBackupFilesDir(),"whatsapp").getAbsolutePath(),8,input);}
        catch(LinkageError|RuntimeException unavailable){return null;}
    }
    byte[] noteBytes(byte[] input) {
        try { return exchange(path, 8, input); }
        catch (LinkageError | RuntimeException e) { return null; }
    }
    // A slow profile CDN must never queue control or call requests behind thumbnails.
    private static final ExecutorService portraits=Executors.newFixedThreadPool(3);
    private static final ExecutorService thumbnails=Executors.newFixedThreadPool(2);
    private static final ExecutorService tasks=Executors.newFixedThreadPool(3);
    // Local foreground reads must make progress even with slow uploads,
    // media and contact requests in every general worker. Keep a separate
    // inbox lane so a long scroll never queues the open room behind it.
    private static ExecutorService readLane(){
        return new ThreadPoolExecutor(0,1,15,TimeUnit.SECONDS,new ArrayBlockingQueue<Runnable>(8),
            (job,pool)->tasks.execute(job));
    }
    private static final ExecutorService roomReads=readLane(),inboxReads=readLane();
    // Keep chat state ordered and independent of long uploads. Bound the
    // queue and release the sole worker when the user stops typing.
    private static final ExecutorService presence=new ThreadPoolExecutor(
        0,1,15,TimeUnit.SECONDS,new ArrayBlockingQueue<Runnable>(4));
    private static final ExecutorService activityWaiter=new ThreadPoolExecutor(
        0,1,15,TimeUnit.SECONDS,new ArrayBlockingQueue<Runnable>(1));
    private final ChatTyping typing=new ChatTyping();
    private final ChatTyping.Watch activityWatch=new ChatTyping.Watch();
    private final GenieChat host;
    final ChatExport files;
    private final WebView web;
    private final String path;
    private volatile boolean destroyed,visible;
    private boolean prompting,dialing,resumeNumber,started;
    private int pending;
    private volatile int handoff;
    private long pairingToken;
    private static final String CLIP_OWNER="io.akeyo.genie.link";
    private String clipOwner;
    private long clipUntil;
    private int heldId;
    private String heldApproval;
    private static final String[] PACKAGES={"com.whatsapp","com.whatsapp.w4b"};
    private JSONObject call;
    private Sound sound;
    private String permissionHold;
    private long soundGeneration;
    private final ChatVideo video;
    private String connected="";
    private long callEpoch;
    private boolean resumeCall;
    private final ChatSendTap sendTap=new ChatSendTap();
    private String conferenceTicket="";
    private long actionEpoch;
    private void clearActions(){typing.clear();watchTyping(false);actionEpoch++;conferenceTicket="";sendTap.clear();}
    private static final int NUMBER=81,MIC=82;
    private static final Set<String> allowed=new HashSet<>(Arrays.asList(
        "friendSignals","quickReply","refreshButtons",
        "earlier","saveDraft","statusUpdates","openAudio","openVisual","pollAudio","closeAudio","reactionPeople","receiptPeople","sendReadReceipt","readThrough","played","stickers","favoriteSticker","forwardMedia","sendSticker","sendMadeSticker","createPoll","votePoll","state","watchPair","answer","reject","addressBook","sendPlace","sendContact","sendMention","mentionRoster","startContact","reviewConference","cancelConference","dialGroup","pickGroupPeople","reviewGroup","createGroup","cancelGroup","group","groupInvite","groupAdd","groupRemove","groupPromote","groupDemote","groupSubject","groupTopic","groupAnnounce","groupLock","pair","pairQR","cancel","logout","list","channels","channelPosts","findPosts","around","quoteWindow","thread","media","preview","avatar","document","pollDocument","closeDocument","documentSave","documentOpen","documentText","uploadPart","uploadCancel","upload","uploadVisualPart","uploadVisualOnce","calls","pin","chatmute","star","hide","react","revise","revoke","recover","send","dial","mute","hangup","fav","archive","seen","retry"));
    WhatsApp(GenieChat host,WebView web){
        this.host=host;this.web=web;
        files=new ChatExport(host,web,tasks,this::invoke,this::noteBytes,this::reply,()->visible&&!destroyed);
        path=new File(host.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
        video=new ChatVideo(host,tasks,(channel,input)->exchange(path,channel,input));
        web.addJavascriptInterface(this,"GenieWhatsApp");
    }
    private void reply(int id,String result){
        if(id==0){
            if(visible&&!destroyed){
                try{
                    String failure=new JSONObject(result).optString("error");
                    if(!failure.isEmpty()&&!"cancelled".equals(failure))android.widget.Toast.makeText(host,
                        "microphone".equals(failure)?"נדרשת הרשאה למיקרופון":"השיחה כבר אינה זמינה",android.widget.Toast.LENGTH_SHORT).show();
                }catch(Exception ignored){}
            }
            return;
        }
        if(!destroyed)web.evaluateJavascript("window.waReply?.("+id+","+JSONObject.quote(result)+")",null);
    }
    private void error(int id){reply(id,"{\"error\":\"cancelled\"}");}
    // The alert watcher has loaded the native library and restored the link.
    // Only readiness leaves this helper. Never pass account state to Android.
    static boolean alertOnline(android.content.Context c){
        try{
            String path=new File(c.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            byte[] state=exchange(path,0,"{\"op\":\"state\"}".getBytes(StandardCharsets.UTF_8));
            JSONObject status=new JSONObject(new String(state,StandardCharsets.UTF_8));
            return status.optBoolean("linked")&&"online".equals(status.optString("phase"));
        }catch(LinkageError|RuntimeException|org.json.JSONException unavailable){return false;}
    }
    // A platform reachability hint only. No page action or account is exposed.
    static void connection(android.content.Context app,boolean usable){
        try{
            System.loadLibrary("geniewa");
            String path=new File(app.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            exchange(path,15,new byte[]{(byte)(usable?1:0)});
            if(usable)MacInbox.reachable();
        }catch(LinkageError|RuntimeException unavailable){}
    }
    // Private JNI route only. There is no page command to export the inbox.
    static byte[] macSnapshot(android.content.Context c,byte[] request){
        try{
            String path=new File(c.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            return exchange(path,16,request);
        }catch(LinkageError|RuntimeException unavailable){return null;}
    }
    // Native only. Never create or reconnect a WhatsApp account from a Mac request.
    static byte[] macReply(android.content.Context c,byte[] request){
        try{
            String path=new File(c.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            return exchange(path,17,request);
        }catch(LinkageError|RuntimeException unavailable){return null;}
    }
    // Only the separate media grant may request audio or video.
    static byte[] macMedia(android.content.Context c,byte[] request){
        try{
            String path=new File(c.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            return exchange(path,19,request);
        }catch(LinkageError|RuntimeException unavailable){return null;}
    }
    // Private native route for a foreground, approved single photo request.
    static byte[] macPhoto(android.content.Context c,byte[] request){
        try{
            String path=new File(c.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            return exchange(path,18,request);
        }catch(LinkageError|RuntimeException unavailable){return null;}
    }
    static String alerts(android.content.Context c,String op){
        try{
            System.loadLibrary("geniewa");
            String path=new File(c.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            return new String(exchange(path,7,op.getBytes(StandardCharsets.UTF_8)),StandardCharsets.UTF_8);
        }catch(LinkageError|RuntimeException unavailable){return "{}";}
    }
    @JavascriptInterface public void notificationOptions(boolean english){
        host.runOnUiThread(()->{
            if(visible&&!destroyed&&!prompting)ChatAlertOptions.show(host,english);
        });
    }
    @JavascriptInterface public boolean alertsEnabled(){return ChatNotifications.enabled(host);}
    private final Object receiptOwner=new Object();
    @JavascriptInterface public int savedReceiptMode(){return ChatNotifications.savedReceiptMode(host);}
    @JavascriptInterface public void setReceiptMode(int mode,boolean privateVisit){
        if(destroyed)return;
        if(privateVisit||(mode&1)!=0||(ChatNotifications.receiptMode(host)&1)!=0)typing.clear();
        ChatNotifications.setReceiptMode(host,receiptOwner,mode,privateVisit);
    }
    @JavascriptInterface public void alertFocus(String jid){ChatNotifications.focus(jid);}
    private void changeAlerts(int id){
        if(prompting){error(id);return;}
        boolean on=!alertsEnabled();
        prompting=true;
        boolean en=ChatNotifications.english();
        int style=ChatAlertOptions.style(host);
        android.app.AlertDialog.Builder dialog=GenieDialogs.builder(host).setTitle(on?
            (en?"Keep WhatsApp connected in the background?":"להשאיר את WhatsApp מחובר ברקע?"):
            (en?"Turn off WhatsApp alerts?":"כיבוי התראות WhatsApp"));
        if(on){
            String[] choices=en?new String[]{"Show names and messages","Show counts only"}:
                new String[]{"הצגת שמות והודעות","הצגת מספר ההודעות בלבד"};
            dialog.setSingleChoiceItems(choices,style==0?1:0,null);
        }else dialog.setMessage(en?"Stop the background service and remove its alerts?":"להפסיק את שירות ההתראות ברקע ולהסיר את ההתראות הקיימות?");
        dialog.setNegativeButton(android.R.string.cancel,(d,w)->{prompting=false;error(id);})
            .setOnCancelListener(d->{prompting=false;error(id);})
            .setPositiveButton(on?(en?"Enable":"הפעלה"):(en?"Turn off":"כיבוי"),(d,w)->{
                prompting=false;
                if(!visible||destroyed){error(id);return;}
                if(on){
                    int choice=((android.app.AlertDialog)d).getListView().getCheckedItemPosition();
                    ChatAlertOptions.choose(host,choice==0?(style==0?2:style):0);
                }
                if(on&&Build.VERSION.SDK_INT>=33&&!granted(Manifest.permission.POST_NOTIFICATIONS)){
                    pending=id;prompting=true;
                    host.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},ChatNotifications.PERMISSION);
                    return;
                }
                ChatNotifications.setEnabled(host,on);
                reply(id,on&&!alertsEnabled()?"{\"error\":\"blocked\"}":"{}");
            }).show();
    }
    @JavascriptInterface public boolean singleTapUploads(){return true;}
    private void actOnOffer(int id,JSONObject r)throws org.json.JSONException{
        if(prompting||r.optString("id").isEmpty()){error(id);return;}
        r.put("phase","confirmed");
        if("answer".equals(r.optString("op")))approveAudio(id,r);
        else if("reject".equals(r.optString("op")))run(id,r);
        else error(id);
    }
    // The waiter never holds a call, upload or typing worker. It only asks
    // the page to refresh its existing state snapshot. No JID crosses here.
    private void watchTyping(boolean active){
        if(!active){
            if(activityWatch.stop())tasks.execute(()->{
                try{exchange(path,13,new byte[]{1});}catch(LinkageError|RuntimeException ignored){}
            });
            return;
        }
        if(!activityWatch.start())return;
        try{
            activityWaiter.execute(()->{
                try{
                    while(true){
                        long token=activityWatch.current();
                        if(token<0)return;
                        byte[] pulse=exchange(path,13,new byte[]{0});
                        if(pulse==null||pulse.length!=1||pulse[0]==2)return;
                        if(pulse[0]==1&&activityWatch.queue(token)){
                            web.postDelayed(()->{
                                if(activityWatch.deliver(token)&&visible&&!destroyed)
                                    web.evaluateJavascript("window.waChat?.activity?.wake?.()",null);
                            },50);
                        }
                    }
                }catch(LinkageError|RuntimeException unavailable){
                    // The normal snapshot poll remains the fallback.
                }finally{activityWatch.done();}
            });
        }catch(RejectedExecutionException busy){activityWatch.done();}
    }
    private void sendTyping(int id,JSONObject r,long generation,long at)throws org.json.JSONException{
        long ticket=typing.start(generation,visible&&!destroyed,ChatNotifications.receiptMode(host));
        if(ticket==0){reply(id,"{\"error\":\"privacy\"}");return;}
        if(r.length()!=4){error(id);return;}
        String phase=r.getString("phase");
        String packet=new JSONObject().put("op","typing").put("account",r.getString("account"))
            .put("jid",r.getString("jid")).put("phase",phase).toString();
        try{
            presence.execute(()->{
                boolean permitted=typing.dispatch(generation,ticket,"paused".equals(phase),visible&&!destroyed,
                    ChatNotifications.receiptMode(host),SystemClock.elapsedRealtime()-at);
                String result=permitted?invoke(packet):"{\"error\":\"privacy\"}";
                host.runOnUiThread(()->reply(id,result));
            });
        }catch(RejectedExecutionException busy){error(id);}
    }
    @JavascriptInterface public void request(int id,String data){
        if(id<=0||data==null||data.length()>100000)return;
        long generation=typing.epoch(),at=SystemClock.elapsedRealtime();
        host.runOnUiThread(()->{
            if(destroyed||!visible){error(id);return;}
            try{
                JSONObject r=new JSONObject(data);
                String op=r.getString("op");
                if("typing".equals(op)){sendTyping(id,r,generation,at);return;}
                if("alertSettings".equals(op)){changeAlerts(id);return;}
                if("readThrough".equals(op)||"played".equals(op)||"sendReadReceipt".equals(op)||"seen".equals(op)){
                    int privacy=ChatNotifications.receiptMode(host);
                    if((privacy&1)!=0||privacy!=0&&!"readThrough".equals(op)){error(id);return;}
                }
                if("number".equals(op)){
                    if(prompting){error(id);return;}
                    if(granted(Manifest.permission.READ_PHONE_NUMBERS))number(id);
                    else if(r.optBoolean("silent"))reply(id,"{\"phone\":\"\"}");
                    else ask(id,Manifest.permission.READ_PHONE_NUMBERS,NUMBER);
                    return;
                }
                if("openQR".equals(op)||"openCode".equals(op)||"copyCode".equals(op)){
                    openWhatsApp(id,op,r.optBoolean("qrOnly"));return;
                }
                if("pairQR".equals(op)||"pair".equals(op)||"cancel".equals(op)||"logout".equals(op)){
                    clearActions();handoff++;PairingService.end(host,pairingToken);clearLinkClip();
                }
                if("speaker".equals(op)){changeSpeaker(id,r);return;}
                String jid=r.optString("jid"),transfer=r.optString("transfer");
                long now=SystemClock.elapsedRealtime();
                if("beginUpload".equals(op)){
                    String kind=r.optString("kind");
                    if(!"upload".equals(kind)&&!"uploadVisualOnce".equals(kind)&&!"sticker".equals(kind)){error(id);return;}
                    if(prompting||!host.consumeSmsGesture()||!sendTap.start(kind,jid,transfer,now)){error(id);return;}
                    reply(id,"{}");return;
                }
                if(!allowed.contains(op)){error(id);return;}
                if("uploadPart".equals(op)||"uploadVisualPart".equals(op)){
                    if(!sendTap.part("uploadPart".equals(op)?"upload":"uploadVisualOnce",jid,transfer,now)){error(id);return;}
                }else if("uploadCancel".equals(op)){
                    if(!sendTap.take("upload",jid,transfer,now))sendTap.take("uploadVisualOnce",jid,transfer,now);
                }else if("upload".equals(op)||"uploadVisualOnce".equals(op)){
                    if(prompting||!sendTap.take(op,jid,transfer,now)){error(id);return;}
                    if("uploadVisualOnce".equals(op))r.put("phase","confirmed");
                    run(id,r);return;
                }
                if("createGroup".equals(op)){confirmGroup(id,r.optString("id"));return;}
                if("dialGroup".equals(op)){
                    String ticket=conferenceTicket;
                    conferenceTicket="";
                    if(prompting||ticket.isEmpty()||!ticket.equals(r.optString("id"))){error(id);return;}
                    approveAudio(id,new JSONObject().put("op","dialGroup").put("id",ticket).put("phase","confirmed"));return;
                }
                if("cancelConference".equals(op)&&conferenceTicket.equals(r.optString("id")))conferenceTicket="";
                switch(op){
                    case "reviewConference":case "dial":case "answer":case "reject":
                    case "react":case "revise":case "sendReadReceipt":case "createPoll":case "votePoll":
                    case "sendSticker":case "forwardMedia":case "sendPlace":case "sendContact":
                        if(prompting||!host.consumeSmsGesture()){error(id);return;}
                        break;
                }
                // Consume one foreground gesture for sending or requesting
                // the original options, including taps on native panels.
                boolean choose="quickReply".equals(op),buttons=choose||"refreshButtons".equals(op);
                if("send".equals(op)||"sendMention".equals(op)||buttons){
                    if(prompting||!host.consumeSmsGesture()){error(id);return;}
                    // Only the linked store can supply reply text and wire IDs.
                    if(buttons&&(r.length()!=(choose?5:3)||
                        !(r.opt("jid") instanceof String)||r.optString("jid").isEmpty()||
                        !(r.opt("id") instanceof String)||r.optString("id").isEmpty())){
                        error(id);return;
                    }
                    // An omitted offset would otherwise select the first option.
                    if(choose&&(!(r.opt("offset") instanceof Integer)||r.optInt("offset")<0||
                        !(r.opt("revision") instanceof String)||!r.optString("revision").matches("[0-9a-f]{64}"))){
                        error(id);return;
                    }
                    if("sendMention".equals(op))confirmMentions(id,r);else run(id,r);
                    return;
                }
                if("sendContact".equals(op)||"sendPlace".equals(op)){confirmShare(id,r,"sendPlace".equals(op));return;}
                if("forwardMedia".equals(op)){confirmForward(id,r);return;}
                if("document".equals(op)){
                    boolean open="open".equals(r.optString("phase"));
                    if(open&&!host.consumeSmsGesture()){error(id);return;}
                    files.prepare(id,r,open);return;
                }
                if("documentSave".equals(op)||"documentOpen".equals(op)){files.start(id,r);return;}
                if("logout".equals(op))files.discard();
                if("answer".equals(op)||"reject".equals(op)){actOnOffer(id,r);return;}
                if("createPoll".equals(op)||"votePoll".equals(op)){
                    org.json.JSONArray options=r.optJSONArray("options");
                    if(options==null||options.length()>12){error(id);return;}
                    r.put("phase","confirmed");run(id,r);return;
                }
                if("sendSticker".equals(op)||"sendMadeSticker".equals(op)){
                    boolean made="sendMadeSticker".equals(op);
                    if(!made&&(r.optString("id").isEmpty()||r.optString("before").isEmpty())){error(id);return;}
                    if(made){
                        if(prompting||!sendTap.take("sticker",jid,transfer,now)){error(id);return;}
                        r.remove("transfer");
                        byte[] bytes=android.util.Base64.decode(r.getString("sticker"),android.util.Base64.DEFAULT);
                        android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();
                        options.inJustDecodeBounds=true;
                        android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
                        if(options.outWidth!=512||options.outHeight!=512||!"image/webp".equals(options.outMimeType)){error(id);return;}
                        android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length);
                        if(bitmap==null){error(id);return;}
                        bitmap.recycle();
                    }
                    r.put("phase","confirmed");run(id,r);return;
                }
                if("earlier".equals(op)){
                    if(!visible||prompting||r.optString("id").isEmpty()){error(id);return;}
                    String peer=r.optString("jid").split("@")[0].replaceAll("[^0-9-]","");
                    prompting=true;
                    GenieDialogs.builder(host).setTitle("Request older WhatsApp messages?")
                        .setMessage(peer+"\n"+r.optString("name")+"\n\nAsk your primary phone for earlier messages in this chat. They will be saved on this device.")
                        .setNegativeButton(android.R.string.cancel,(d,w)->{prompting=false;error(id);})
                        .setOnCancelListener(d->{prompting=false;error(id);})
                        .setPositiveButton("Request",(d,w)->{
                            prompting=false;
                            if(!visible||destroyed){error(id);return;}
                            try{r.put("phase","confirmed");run(id,r);}catch(Exception invalid){error(id);}
                        }).show();
                    return;
                }
                if("sendReadReceipt".equals(op)){
                    if(r.optString("id").isEmpty()){error(id);return;}
                    r.put("phase","confirmed");run(id,r);return;
                }
                if(op.startsWith("group")&&!"group".equals(op)){
                    if(prompting){error(id);return;}
                    String groupAction;
                    switch(op){
                        case "groupInvite":groupAction="Show the existing group invite link";break;
                        case "groupAdd":groupAction="Add member";break;
                        case "groupRemove":groupAction="Remove member";break;
                        case "groupPromote":groupAction="Make group admin";break;
                        case "groupDemote":groupAction="Remove admin privileges";break;
                        case "groupSubject":groupAction="Change group name";break;
                        case "groupTopic":groupAction=r.optString("text").isEmpty()?"Clear description":"Change description";break;
                        case "groupLock":groupAction=r.optBoolean("flag")?"Only admins can edit group info":"Everyone can edit group info";break;
                        case "groupAnnounce":groupAction=r.optBoolean("flag")?"Only admins can send messages":"Everyone can send messages";break;
                        default:error(id);return;
                    }
                    String member=r.optString("id").split("@")[0].replaceAll("[^0-9-]","");
                    String group=r.optString("jid").split("@")[0].replaceAll("[^0-9-]","");
                    String details=group+"\n"+r.optString("name")+"\n\n"+(member.isEmpty()?"":"Member "+member+"\n")+r.optString("text");
                    prompting=true;
                    GenieDialogs.builder(host).setTitle(groupAction+" on WhatsApp?").setMessage(details)
                        .setNegativeButton(android.R.string.cancel,(d,w)->{prompting=false;error(id);})
                        .setOnCancelListener(d->{prompting=false;error(id);})
                        .setPositiveButton("Confirm",(d,w)->{
                            prompting=false;
                            if(!visible||destroyed){error(id);return;}
                            try{r.put("phase","confirmed");run(id,r);}catch(Exception invalid){error(id);}
                        }).show();
                    return;
                }
                if("dial".equals(op)){approveAudio(id,r);return;}
                boolean revoke="revoke".equals(op);
                if("logout".equals(op)||revoke){
                    if(prompting){error(id);return;}
                    prompting=true;
                    String target=jid.split("@")[0].replaceAll("[^0-9-]","");
                    String title=revoke?"Delete for everyone on WhatsApp?":"Unlink WhatsApp?";
                    String body=revoke?target+"\n"+r.optString("name"):
                        "Remove this linked device and its synced chats from Genie Chat.";
                    GenieDialogs.builder(host).setTitle(title).setMessage(body)
                        .setNegativeButton(android.R.string.cancel,(d,w)->{prompting=false;error(id);})
                        .setOnCancelListener(d->{prompting=false;error(id);})
                        .setPositiveButton(revoke?"Delete":"Unlink",(d,w)->{
                            prompting=false;
                            if(!visible||destroyed){error(id);return;}
                            run(id,r);
                        }).show();
                }else run(id,r);
            }catch(Exception e){prompting=false;error(id);}
        });
    }
    // Only put a code issued for the active device on the clipboard. Never
    // accept clipboard contents from the page or read other apps' clip text.
    private boolean ours(ClipDescription desc,String owner){
        PersistableBundle extras=desc==null?null:desc.getExtras();
        return extras!=null&&owner!=null&&owner.equals(extras.getString(CLIP_OWNER));
    }
    private void copyLinkCode(int id,int ticket,String code,Uri target,String pkg,int retries){
        if(destroyed||!visible||ticket!=handoff){error(id);return;}
        // A SIM permission dialog can return before Android restores window focus.
        if(!host.hasWindowFocus()){
            if(retries>0)web.postDelayed(()->copyLinkCode(id,ticket,code,target,pkg,retries-1),50);
            else reply(id,"{\"error\":\"clipboard\"}");
            return;
        }
        try{
            ClipboardManager manager=host.getSystemService(ClipboardManager.class);
            String owner=writeLinkCode(manager,code);
            // Confirm our own clip before leaving Genie. Never overwrite a newer copy.
            web.postDelayed(()->{
                if(destroyed||!visible||ticket!=handoff){error(id);return;}
                boolean verified=false;
                try{
                    if(owner.equals(clipOwner)&&ours(manager.getPrimaryClipDescription(),owner)){
                        ClipData saved=manager.getPrimaryClip();
                        verified=saved!=null&&ours(saved.getDescription(),owner)&&saved.getItemCount()==1
                            &&code.equals(String.valueOf(saved.getItemAt(0).getText()));
                    }
                }catch(RuntimeException ignored){}
                if(!verified){reply(id,"{\"error\":\"clipboard\"}");return;}
                DebugStory.event("wa_copy");
                if(pkg==null)reply(id,"{\"copied\":true}");
                else launchWhatsApp(id,ticket,target,pkg,true);
            },80);
        }catch(RuntimeException unavailable){reply(id,"{\"error\":\"clipboard\"}");}
    }
    // Write and verify while Genie still owns the foreground.
    private String writeLinkCode(ClipboardManager manager,String code){
        ClipData clip=ClipData.newPlainText("Genie Chat",code);
        String owner=UUID.randomUUID().toString();
        PersistableBundle extras=new PersistableBundle();
        extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE,true);
        extras.putString(CLIP_OWNER,owner);
        clip.getDescription().setExtras(extras);
        manager.setPrimaryClip(clip);
        clipOwner=owner;clipUntil=SystemClock.elapsedRealtime()+60000;
        web.postDelayed(()->{if(owner.equals(clipOwner))clearLinkClip();},60000);
        return owner;
    }
    private String currentCode(){
        String code=new String(exchange(path,3,new byte[1]),StandardCharsets.UTF_8).replace("-","");
        return code.matches("[A-Z0-9]{8}")?code:"";
    }
    private void clearLinkClip(){
        if(clipOwner==null)return;
        clipUntil=0;
        if(!visible||!host.hasWindowFocus())return;
        try{
            ClipboardManager manager=host.getSystemService(ClipboardManager.class);
            if(ours(manager.getPrimaryClipDescription(),clipOwner))manager.clearPrimaryClip();
            clipOwner=null;
        }catch(RuntimeException ignored){}
    }
    private void openWhatsApp(int id,String op,boolean qrOnly){
        if(prompting){error(id);return;}
        // Copy alone has no destination and keeps the active approval watcher.
        if("copyCode".equals(op)){prepareLink(id,handoff,false,false,null);return;}
        int ticket=++handoff;
        boolean qr="openQR".equals(op);
        ArrayList<String> installed=new ArrayList<>();
        for(String pkg:PACKAGES){
            try{
                if(host.getPackageManager().getApplicationInfo(pkg,0).enabled)installed.add(pkg);
            }catch(PackageManager.NameNotFoundException|SecurityException unavailable){}
        }
        if(installed.isEmpty()){reply(id,"{\"error\":\"unavailable\"}");return;}
        if(installed.size()==1){prepareLink(id,ticket,qr,qrOnly,installed.get(0));return;}
        // Ask before reading the rotating link or writing anything to the clipboard.
        // This is an in-app choice. Never give the link to a system share sheet.
        prompting=true;
        GenieDialogs.builder(host).setTitle("Which app has your WhatsApp number?")
            .setItems(new String[]{"WhatsApp","WhatsApp Business"},(d,index)->{
                if(destroyed||!visible||ticket!=handoff){error(id);return;}
                prepareLink(id,ticket,qr,qrOnly,installed.get(index));
            })
            .setNegativeButton(android.R.string.cancel,(d,w)->error(id))
            .setOnCancelListener(d->error(id))
            .setOnDismissListener(d->prompting=false).show();
    }
    private void prepareLink(int id,int ticket,boolean qr,boolean qrOnly,String pkg){
        tasks.execute(()->{
            Uri link=null;
            String code="";
            try{
                if(qr){
                    // Request the current code and rotated link together. A
                    // missing code must never silently downgrade to QR-only.
                    String raw;
                    if(qrOnly){
                        raw=new String(exchange(path,2,new byte[1]),StandardCharsets.UTF_8);
                    }else{
                        JSONObject pair=new JSONObject(new String(exchange(path,4,new byte[1]),StandardCharsets.UTF_8));
                        code=pair.optString("code").replace("-","");
                        raw=code.matches("[A-Z0-9]{8}")?pair.optString("link"):"";
                    }
                    if(raw.startsWith("https://wa.me/settings/linked_devices#"))link=Uri.parse(raw);
                }else{
                    code=currentCode();
                    if(!code.isEmpty())link=Uri.parse("https://wa.me/settings/linked_devices");
                }
            }catch(LinkageError|Exception ignored){}
            final Uri target=link;
            final String pendingCode=code;
            host.runOnUiThread(()->{
                if(destroyed||!visible||ticket!=handoff){error(id);return;}
                if(target==null){reply(id,"{\"error\":\"expired\"}");return;}
                if(qr&&qrOnly)launchWhatsApp(id,ticket,target,pkg,false);
                else copyLinkCode(id,ticket,pendingCode,target,pkg,24);
            });
        });
    }
    // A local, package-pinned Android conversation intent only. No URL
    // fallback, contacts lookup, message body, call action or account data.
    @JavascriptInterface public void openWeb(String address){
        host.runOnUiThread(()->{
            if(destroyed||!visible||prompting||address==null)return;
            java.net.URI target;
            try{target=new java.net.URI(address);}catch(Exception invalid){return;}
            if(!("https".equals(target.getScheme())||"http".equals(target.getScheme()))||
                target.getHost()==null||target.getRawUserInfo()!=null)return;
            prompting=true;
            GenieDialogs.builder(host).setTitle("Open website?").setMessage(target.getHost()+"\n\n"+target.toASCIIString())
                .setNegativeButton(android.R.string.cancel,null)
                .setPositiveButton("Open",(d,w)->{
                    if(destroyed||!visible)return;
                    Intent external=new Intent(Intent.ACTION_VIEW,android.net.Uri.parse(target.toASCIIString()));
                    external.addCategory(Intent.CATEGORY_BROWSABLE);
                    try{host.startActivity(external);}catch(RuntimeException unavailable){
                        android.widget.Toast.makeText(host,"Unable to open website",android.widget.Toast.LENGTH_SHORT).show();
                    }
                }).setOnDismissListener(d->prompting=false).show();
        });
    }

    @JavascriptInterface public void videoApp(String jid){
        host.runOnUiThread(()->{
            if(destroyed||!visible||prompting||dialing||ChatCallService.owns(connected))return;
            String phone=jid!=null&&jid.matches("[1-9][0-9]{6,14}@s[.]whatsapp[.]net")?"+"+jid.substring(0,jid.indexOf('@')):"";
            ArrayList<Intent> apps=new ArrayList<>();
            ArrayList<String> labels=new ArrayList<>();
            PackageManager manager=host.getPackageManager();
            for(String pkg:PACKAGES){
                Intent app=null;
                if(!phone.isEmpty()){
                    Intent target=new Intent(Intent.ACTION_SENDTO,Uri.fromParts("smsto",phone,null)).setPackage(pkg);
                    android.content.ComponentName receiver=target.resolveActivity(manager);
                    if(receiver!=null&&pkg.equals(receiver.getPackageName()))app=target.setComponent(receiver);
                }
                boolean direct=app!=null;
                if(!direct)app=manager.getLaunchIntentForPackage(pkg);
                if(app==null||app.getComponent()==null||!pkg.equals(app.getComponent().getPackageName()))continue;
                apps.add(app);
                String name=pkg.equals("com.whatsapp")?"WhatsApp":"WhatsApp Business";
                labels.add(name+(direct?" · "+phone:" · choose chat in app"));
            }
            if(apps.isEmpty()){
                android.widget.Toast.makeText(host,"WhatsApp is not installed",android.widget.Toast.LENGTH_SHORT).show();return;
            }
            if(!host.consumeSmsGesture())return;
            if(apps.size()==1){
                try{host.startActivity(apps.get(0));}
                catch(RuntimeException unavailable){android.widget.Toast.makeText(host,"Unable to open WhatsApp",android.widget.Toast.LENGTH_SHORT).show();}
                return;
            }
            prompting=true;
            GenieDialogs.builder(host).setTitle("Open WhatsApp, then tap Video call in the chat")
                .setItems(labels.toArray(new String[0]),(dialog,index)->{
                    if(!visible||destroyed||dialing||ChatCallService.owns(connected))return;
                    try{host.startActivity(apps.get(index));}
                    catch(RuntimeException unavailable){
                        android.widget.Toast.makeText(host,"Unable to open WhatsApp",android.widget.Toast.LENGTH_SHORT).show();
                    }
                }).setOnDismissListener(d->prompting=false)
                .setNegativeButton(android.R.string.cancel,null).show();
        });
    }
    private void launchWhatsApp(int id,int ticket,Uri target,String pkg,boolean copied){
        if(destroyed||!visible||ticket!=handoff){error(id);return;}
        if(!Arrays.asList(PACKAGES).contains(pkg)){reply(id,"{\"error\":\"unavailable\"}");return;}
        boolean qr=target.getFragment()!=null;
        long token=pairingToken=PairingService.begin(host);
        // A failed launch must never send this account's link to the other app.
        try{
            host.startActivity(new Intent(Intent.ACTION_VIEW,target).setPackage(pkg));
        }catch(RuntimeException unavailable){
            if(qr){PairingService.end(host,token);reply(id,"{\"error\":\"unavailable\"}");return;}
            try{
                Intent launch=host.getPackageManager().getLaunchIntentForPackage(pkg);
                if(launch==null||launch.getComponent()==null||!pkg.equals(launch.getComponent().getPackageName())){
                    PairingService.end(host,token);reply(id,"{\"error\":\"unavailable\"}");return;
                }
                host.startActivity(launch);
            }catch(RuntimeException missing){PairingService.end(host,token);reply(id,"{\"error\":\"unavailable\"}");return;}
        }
        reply(id,copied?"{\"copied\":true}":"{}");
        DebugStory.event("wa_open");
        watchApproval(ticket,qr?"qr":"code",token);
    }
    // Watch only for approval while the page is suspended. No clipboard
    // writes, repeat code requests or relaunches on QR rotation.
    private void watchApproval(int ticket,String phase,long token){
        tasks.execute(()->{
          boolean approved=false;
          try{
            long until=SystemClock.elapsedRealtime()+180000;
            String request="{\"op\":\"watchPair\",\"phase\":\""+phase+"\"}";
            while(handoff==ticket&&SystemClock.elapsedRealtime()<until){
                try{
                    JSONObject result=new JSONObject(invoke(request));
                    if(ticket!=handoff)return;
                    if(result.optBoolean("linked")){
                        DebugStory.event("wa_approved");
                        approved=true;
                        return;
                    }
                    if(!phase.equals(result.optString("phase"))){
                        DebugStory.event("finish".equals(result.optString("phoneIssue"))?"wa_finish":
                            "expired".equals(result.optString("phase"))?"wa_expired":"wa_unavailable");
                        return;
                    }
                }catch(LinkageError|Exception ignored){return;}
            }
          }finally{
            final boolean linked=approved;
            host.runOnUiThread(()->{
                if(linked&&ticket==handoff&&!destroyed&&!host.isFinishing()){
                    clearLinkClip();
                    if(!visible){
                        handoff++;
                        PairingService.approved(host,token);
                        return;
                    }
                }
                PairingService.end(host,token);
            });
          }
        });
    }
    private boolean granted(String s){return host.checkSelfPermission(s)==PackageManager.PERMISSION_GRANTED;}
    private void ask(int id,String permission,int code){
        DebugStory.event(code==NUMBER?"number_request":"mic_request");
        pending=id;prompting=true;host.requestPermissions(new String[]{permission},code);
    }
    // The notification service and the foreground Activity use the same audio
    // owner. Only the Sound thread for this exact live call can change routes.
    private void changeSpeaker(int id,JSONObject r){
        String token=r.optString("id");
        Sound owner=Sound.current;
        if(prompting||owner==null||!connected.equals(token)||!owner.token.equals(token)
                ||!(r.opt("flag") instanceof Boolean)||!host.consumeSmsGesture()){error(id);return;}
        tasks.execute(()->{
            String result;
            try{
                JSONObject info=new JSONObject(invoke("{\"op\":\"state\"}")).getJSONObject("call");
                if(!"active".equals(info.optString("phase"))||!token.equals(info.optString("id"))
                        ||!visible||!owner.route(r.optBoolean("flag")))throw new IllegalStateException();
                info.put("speaker",r.optBoolean("flag"));
                result=new JSONObject().put("call",info).toString();
            }catch(Exception unavailable){result="{\"error\":\"audio\"}";}
            String response=result;
            host.runOnUiThread(()->{
                if(!visible||destroyed||!token.equals(connected)||owner!=Sound.current){error(id);return;}
                reply(id,response);
            });
        });
    }
    private void approveAudio(int id,JSONObject request){
        if(!visible||destroyed||prompting){error(id);return;}
        List<String> permissions=new ArrayList<>();
        if(!granted(Manifest.permission.RECORD_AUDIO))permissions.add(Manifest.permission.RECORD_AUDIO);
        android.content.SharedPreferences prefs=host.getSharedPreferences("chat.voice",0);
        if(Build.VERSION.SDK_INT>=33&&!granted(Manifest.permission.POST_NOTIFICATIONS)&&!prefs.getBoolean("asked",false)){
            permissions.add(Manifest.permission.POST_NOTIFICATIONS);
            prefs.edit().putBoolean("asked",true).apply();
        }
        if(permissions.isEmpty()){run(id,request);return;}
        pending=id;call=request;prompting=true;
        try{host.requestPermissions(permissions.toArray(new String[0]),MIC);}
        catch(RuntimeException denied){prompting=false;call=null;error(id);}
    }
    private void resumeApprovedAudio(){
        resumeCall=false;
        JSONObject r=call;call=null;
        if(r!=null&&visible&&!destroyed&&granted(Manifest.permission.RECORD_AUDIO))run(pending,r);
        else reply(pending,"{\"error\":\"microphone\"}");
    }
    @JavascriptInterface public boolean canUpgradeVideo(){return video.supported();}
    @JavascriptInterface public void videoUpgrade(String id){videoAction(id,false);}
    @JavascriptInterface public void videoAction(String id,boolean incoming){
        host.runOnUiThread(()->{
            if(visible&&!destroyed&&!prompting&&connected.equals(id)&&host.consumeSmsGesture())video.request(id,incoming);
        });
    }
    boolean permission(int code){
        if(video.permission(code))return true;
        if(code==ChatNotifications.PERMISSION){
            prompting=false;
            ChatNotifications.setEnabled(host,ChatNotifications.allowed(host));
            reply(pending,alertsEnabled()?"{}":"{\"error\":\"blocked\"}");
            return true;
        }
        if(code!=NUMBER&&code!=MIC)return false;
        if(code==NUMBER)DebugStory.event(granted(Manifest.permission.READ_PHONE_NUMBERS)?"number_allowed":"number_denied");
        else DebugStory.event(granted(Manifest.permission.RECORD_AUDIO)?"mic_allowed":"mic_denied");
        prompting=false;
        if(code==NUMBER){
            // A permission result may arrive while the activity is paused.
            // Wait for the foreground before the page starts pairing.
            if(visible)number(pending);else resumeNumber=true;
        }
        else if(visible)resumeApprovedAudio();
        else resumeCall=true;
        return true;
    }
    @SuppressWarnings("deprecation")
    private String detectedPhone(){
        String phone="";
        if(granted(Manifest.permission.READ_PHONE_NUMBERS))try{
            TelephonyManager t=host.getSystemService(TelephonyManager.class);
            int sim=SubscriptionManager.getDefaultSmsSubscriptionId();
            if(SubscriptionManager.isValidSubscriptionId(sim))t=t.createForSubscriptionId(sim);
            String n=Build.VERSION.SDK_INT>=33&&SubscriptionManager.isValidSubscriptionId(sim)?
                host.getSystemService(SubscriptionManager.class).getPhoneNumber(sim):t.getLine1Number();
            if(n!=null&&!n.isEmpty()){
                String international=PhoneNumberUtils.formatNumberToE164(n,t.getSimCountryIso().toUpperCase(Locale.ROOT));
                if(international!=null)phone=international;
                else if(n.startsWith("+"))phone=PhoneNumberUtils.normalizeNumber(n);
            }
        }catch(RuntimeException unavailable){}
        return phone;
    }
    private void number(int id){
        reply(id,"{\"phone\":"+JSONObject.quote(detectedPhone())+"}");
    }
    private String invoke(String data){
        try{
            System.loadLibrary("geniewa");
            return new String(exchange(path,0,data.getBytes(StandardCharsets.UTF_8)),StandardCharsets.UTF_8);
        }catch(LinkageError|RuntimeException unavailable){return "{\"error\":\"unavailable\"}";}
    }
    private static boolean blankPoster(android.graphics.Bitmap frame){
        int width=frame.getWidth(),height=frame.getHeight();
        boolean dark=true,light=true;
        for(int y=1;y<16;y+=2)for(int x=1;x<16;x+=2){
            int rgb=frame.getPixel(x*width/16,y*height/16);
            int r=(rgb>>16)&255,g=(rgb>>8)&255,b=rgb&255;
            dark&=r<=16&&g<=16&&b<=16;
            light&=r>=239&&g>=239&&b>=239;
            if(!dark&&!light)return false;
        }
        return true;
    }
    // The closest keyframe is sometimes a white or black opening slate.
    // Try one later frame from the same in-memory clip, keeping the first
    // if the decoder cannot seek precisely or both frames are blank.
    static android.graphics.Bitmap poster(MediaMetadataRetriever reader){
        android.graphics.Bitmap first=reader.getScaledFrameAtTime(200000,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,480,480);
        android.graphics.Bitmap next=null;
        try{
            if(first==null||!blankPoster(first))return first;
            long ms=Long.parseLong(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
            if(ms<=400)return first;
            next=reader.getScaledFrameAtTime(Math.min(1000,ms/2)*1000,MediaMetadataRetriever.OPTION_CLOSEST,480,480);
            if(next!=null&&next!=first&&!blankPoster(next)){
                first.recycle();
                return next;
            }
        }catch(RuntimeException ignored){}
        if(next!=null&&next!=first)next.recycle();
        return first;
    }
    // Only eligible ordinary clips without a WhatsApp thumbnail reach here.
    // Decode on a worker without writing private bytes to disk.
    private String preview(JSONObject req){
        String raw=invoke(req.toString());
        if(Build.VERSION.SDK_INT<27||raw.indexOf("\"canFrame\":true")<0)return raw;
        // New clients first ask for just the thumbnail. Give the viewport
        // a chance to drop this item before downloading the entire video.
        // Old clients omit the flag and still get the original behavior.
        if(req.optBoolean("flag"))return "{\"canFrame\":true,\"deferredFrame\":true}";
        synchronized(thumbnails){
            if(destroyed||!visible)return raw;
            MediaMetadataRetriever reader=new MediaMetadataRetriever();
            android.graphics.Bitmap bitmap=null;
            try{
                JSONObject source=new JSONObject(invoke(new JSONObject().put("op","media")
                    .put("jid",req.getString("jid")).put("id",req.getString("id")).toString()));
                if(destroyed||!visible||!"video/mp4".equals(source.optString("mime")))return raw;
                byte[] movie=android.util.Base64.decode(source.getString("bytes"),android.util.Base64.DEFAULT);
                if(movie.length==0||movie.length>8*1024*1024)return raw;
                reader.setDataSource(new MediaDataSource(){
                    @Override public int readAt(long pos,byte[] buf,int offset,int size){
                        if(pos<0||pos>=movie.length)return -1;
                        int count=Math.min(size,movie.length-(int)pos);
                        System.arraycopy(movie,(int)pos,buf,offset,count);return count;
                    }
                    @Override public long getSize(){return movie.length;}
                    @Override public void close(){Arrays.fill(movie,(byte)0);}
                });
                bitmap=poster(reader);
                java.io.ByteArrayOutputStream buffer=new java.io.ByteArrayOutputStream();
                if(bitmap==null||!bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,81,buffer)||buffer.size()>262144)return raw;
                return new JSONObject().put("bytes",android.util.Base64.encodeToString(buffer.toByteArray(),android.util.Base64.NO_WRAP))
                    .put("mime","image/jpeg").put("source","frame").toString();
            }catch(Exception unavailable){return raw;}
            finally{
                if(bitmap!=null)bitmap.recycle();
                try{reader.release();}catch(Exception ignored){}
            }
        }
    }
    // Resolve the exact sealed review off the UI thread. Large groups use
    // a scrollable list with recycled rows, never an abbreviated message.
    private void confirmGroup(int id,String ticket){
        if(prompting||ticket.isEmpty()){error(id);return;}
        prompting=true;
        tasks.execute(()->{
            try{
                String query=new JSONObject().put("op","describeGroup").put("id",ticket).toString();
                JSONObject snapshot=new JSONObject(invoke(query));
                if(!ticket.equals(snapshot.optString("id")))throw new IllegalStateException();
                String title=snapshot.getString("text");
                org.json.JSONArray members=snapshot.getJSONArray("members");
                if(members.length()==0)throw new IllegalStateException();
                java.util.ArrayList<String> labels=new java.util.ArrayList<>();
                labels.add(title+"\n\nAdd "+members.length()+" people? They may see each other’s details.");
                for(int i=0;i<members.length();i++){
                    JSONObject person=members.getJSONObject(i);
                    String jid=person.getString("jid");
                    String identity=jid.endsWith("@lid")?"WhatsApp ID · ":"+";
                    labels.add(person.getString("name")+"\n"+identity+jid.split("@")[0]);
                }
                host.runOnUiThread(()->{
                    if(!visible||destroyed){prompting=false;error(id);return;}
                    android.widget.ListView list=new android.widget.ListView(host);
                    list.setAdapter(new android.widget.ArrayAdapter<String>(host,android.R.layout.simple_list_item_1,labels){
                        @Override public android.view.View getView(int position,android.view.View view,android.view.ViewGroup parent){
                            android.widget.TextView row=(android.widget.TextView)super.getView(position,view,parent);
                            row.setSingleLine(false);row.setEllipsize(null);row.setHorizontallyScrolling(false);
                            row.setTextIsSelectable(false);row.setText(labels.get(position));
                            int pad=(int)(12*host.getResources().getDisplayMetrics().density);
                            row.setPadding(pad*2,pad,pad*2,pad);
                            return row;
                        }
                        @Override public boolean isEnabled(int i){return false;}
                        @Override public boolean areAllItemsEnabled(){return false;}
                    });
                    GenieDialogs.builder(host).setTitle("Create WhatsApp group?").setView(list)
                        .setNegativeButton(android.R.string.cancel,(d,w)->{prompting=false;error(id);})
                        .setOnCancelListener(d->{prompting=false;error(id);})
                        .setPositiveButton("Create",(d,w)->{
                            prompting=false;
                            if(!visible||destroyed){error(id);return;}
                            try{
                                JSONObject confirmed=new JSONObject().put("op","createGroup").put("id",ticket).put("phase","confirmed");
                                run(id,confirmed);
                            }
                            catch(Exception invalid){error(id);}
                        }).show();
                });
            }catch(Exception stale){
                host.runOnUiThread(()->{prompting=false;reply(id,"{\"error\":\"changed\"}");});
            }
        });
    }
    // Build the whole approval from the engine's fresh group/quote snapshot.
    // Only a private, one-use ticket crosses the final send boundary.
    private void confirmMentions(int id,JSONObject r){
        long epoch=actionEpoch;
        if(prompting||!visible||destroyed){error(id);return;}
        prompting=true;
        tasks.execute(()->{
            try{
                JSONObject query=new JSONObject().put("op","reviewMention").put("jid",r.getString("jid"))
                    .put("text",r.getString("text")).put("tags",r.getJSONArray("tags")).put("id",r.optString("id"));
                JSONObject review=new JSONObject(invoke(query.toString()));
                String ticket=review.getString("id");
                JSONArray people=review.getJSONArray("members");
                if(ticket.isEmpty()||people.length()==0)throw new IllegalStateException();
                String discard=new JSONObject().put("op","cancelMention").put("id",ticket).toString();
                Runnable cancel=()->{
                    prompting=false;
                    tasks.execute(()->invoke(discard));
                    error(id);
                };
                host.runOnUiThread(()->{
                    if(!visible||destroyed||epoch!=actionEpoch){cancel.run();return;}
                    prompting=false;
                    try{run(id,new JSONObject().put("op","sendMention").put("phase","confirmed").put("id",ticket));}
                    catch(Exception invalid){cancel.run();}
                });
            }catch(Exception stale){
                host.runOnUiThread(()->{prompting=false;reply(id,"{\"error\":\"changed\"}");});
            }
        });
    }
    private void confirmShare(int id,JSONObject r,boolean place){
        long epoch=actionEpoch;
        if(prompting){error(id);return;}
        prompting=true;
        tasks.execute(()->{
            try{
                JSONObject query=new JSONObject().put("op",place?"reviewPlace":"reviewContact").put("jid",r.getString("jid"));
                if(place)query.put("place",r.getJSONObject("place"));
                else query.put("id",r.getString("id")).put("text",r.getString("text"));
                JSONObject review=new JSONObject(invoke(query.toString()));
                String ticket=review.getString("id");
                if(ticket.isEmpty()||!r.getString("jid").equals(review.getString("jid")))throw new IllegalStateException();
                String discard=new JSONObject().put("op","cancelPlace").put("id",ticket).toString();
                Runnable cancel=()->{
                    prompting=false;
                    if(place)tasks.execute(()->invoke(discard));
                    error(id);
                };
                host.runOnUiThread(()->{
                    if(!visible||destroyed||epoch!=actionEpoch){cancel.run();return;}
                    prompting=false;
                    try{run(id,new JSONObject().put("op",place?"sendPlace":"sendContact").put("phase","confirmed").put("id",ticket));}
                    catch(Exception invalid){cancel.run();}
                });
            }catch(Exception stale){
                host.runOnUiThread(()->{prompting=false;reply(id,"{\"error\":\"changed\"}");});
            }
        });
    }
    private void confirmForward(int id,JSONObject r){
        long epoch=actionEpoch;
        if(prompting){error(id);return;}
        prompting=true;
        tasks.execute(()->{
            try{
                JSONObject query=new JSONObject().put("op","reviewForward");
                for(String field:new String[]{"jid","before"})query.put(field,r.getString(field));
                if(r.has("forwardItems"))query.put("forwardItems",r.getJSONArray("forwardItems"));
                else query.put("id",r.getString("id")).put("revision",r.getString("revision"));
                JSONObject review=new JSONObject(invoke(query.toString()));
                if(review.has("error")){
                    host.runOnUiThread(()->{prompting=false;reply(id,review.toString());});
                    return;
                }
                String ticket=review.getString("id");
                if(ticket.isEmpty()||!r.getString("jid").equals(review.getString("jid")))throw new IllegalStateException();
                org.json.JSONArray items=review.optJSONArray("items");
                if(r.has("forwardItems")&&(items==null||items.length()!=r.getJSONArray("forwardItems").length()))throw new IllegalStateException();
                host.runOnUiThread(()->{
                    prompting=false;
                    if(!visible||destroyed||epoch!=actionEpoch){error(id);return;}
                    try{run(id,new JSONObject().put("op","forwardMedia").put("phase","confirmed").put("id",ticket));}
                    catch(Exception invalid){error(id);}
                });
            }catch(Exception stale){
                host.runOnUiThread(()->{prompting=false;reply(id,"{\"error\":\"changed\"}");});
            }
        });
    }
    private void run(int id,JSONObject r){
        long epoch=actionEpoch;
        String op=r.optString("op");
        boolean starting="dial".equals(op)||"dialGroup".equals(op)||"answer".equals(op);
        if(starting)dialing=true;
        if(starting||"hangup".equals(op)||"reject".equals(op)||"logout".equals(op))callEpoch++;
        long callRequest=callEpoch;
        String watchedClip=clipOwner;
        // Cache-only reads never fetch, even if all three download workers
        // are occupied. The renderer submits at most one such read at once.
        boolean fetchPortrait="avatar".equals(op)&&!"cached".equals(r.optString("phase"));
        ExecutorService executor=fetchPortrait?portraits:"preview".equals(op)?thumbnails:
            "list".equals(op)?inboxReads:"thread".equals(op)||"state".equals(op)?roomReads:tasks;
        executor.execute(()->{
            String rawResult="preview".equals(op)?preview(r):invoke(r.toString());
            if("send".equals(op))MacInbox.changed(-1);
            if("state".equals(op)||"logout".equals(op)){
                try{
                    JSONObject state=new JSONObject(rawResult);
                    if(!state.has("error")&&(state.has("linked")||"logout".equals(op))){
                        FriendLink.accountChanged(state.optString("account",""));
                        MacInbox.accountChanged(host.getApplicationContext(),state.optString("account",""));
                        if(state.has("rev"))MacInbox.changed(state.optLong("rev"));
                    }
                }catch(org.json.JSONException ignored){}
            }
            String result="state".equals(op)?ChatNotifications.decorate(host,rawResult):rawResult;
            // State still follows the normal call/consent checks on the UI thread.
            if("preview".equals(op)||"thread".equals(op)||"media".equals(op)||"list".equals(op)||"avatar".equals(op)){
                String callback="window.waReply?.("+id+","+JSONObject.quote(result)+")";
                host.runOnUiThread(()->{if(!destroyed)web.evaluateJavascript(callback,null);});
                return;
            }
            host.runOnUiThread(()->{
                if(destroyed){
                    // A dial can complete after the Activity has gone away.
                    // A stale result may only end its own newly started call.
                    if(starting)try{
                        JSONObject response=new JSONObject(result),info=response.optJSONObject("call");
                        if(!response.has("error")&&info!=null)endSession(info.optString("id"));
                    }catch(org.json.JSONException ignored){}
                    return;
                }
                if(callRequest!=callEpoch&&("state".equals(op)||starting||"hangup".equals(op)||"reject".equals(op))){
                    reply(id,"{\"error\":\"changed\"}");return;
                }
                if(op.equals("reviewConference")){
                    if(!visible||epoch!=actionEpoch){error(id);return;}
                    try{conferenceTicket=new JSONObject(result).optString("id");}
                    catch(org.json.JSONException invalid){error(id);return;}
                }
                if(op.equals("groupInvite")&&!visible){error(id);return;}
                if(op.equals("state")||op.equals("logout")){
                    try{
                        JSONObject state=new JSONObject(result);
                        if(epoch==actionEpoch&&"state".equals(op)&&"chat".equals(r.optString("phase"))){
                            JSONArray rows=r.optJSONArray("activityJids");
                            watchTyping(visible&&state.optBoolean("linked")&&"online".equals(state.optString("phase"))
                                &&(!r.optString("jid").isEmpty()||rows!=null&&rows.length()>0));
                        }
                        if(op.equals("logout")&&!state.has("error"))ChatNotifications.disable(host);
                        else{
                            ChatNotifications.state(host,state,visible);
                            if(visible&&!prompting&&!resumeCall){
                                JSONObject prompt=ChatNotifications.incomingPrompt(host,state);
                                // A single-use unlocked notification tap was bound to this offer.
                                if(prompt!=null)actOnOffer(0,prompt);
                            }
                        }
                    }catch(Exception ignored){}
                }
                if(watchedClip!=null&&watchedClip.equals(clipOwner)&&(op.equals("watchPair")||op.equals("state"))){
                    try{
                        JSONObject state=new JSONObject(result);
                        String phase=state.optString("phase");
                        if(!phase.isEmpty()&&!"code".equals(phase)&&!"qr".equals(phase))clearLinkClip();
                    }catch(Exception ignored){}
                }
                if(!visible&&op.equals("watchPair")){
                    // Do not let the success animation finish underneath WhatsApp.
                    try{if(new JSONObject(result).optBoolean("linked")){
                        heldId=id;heldApproval=result;return;
                    }}catch(Exception ignored){}
                }
                if(op.equals("state")||op.equals("dial")||op.equals("dialGroup")||op.equals("answer")||op.equals("reject")||op.equals("hangup")||op.equals("logout")){
                    try{
                        JSONObject response=new JSONObject(result);
                        JSONObject info=response.optJSONObject("call");
                        if(info!=null&&"incoming".equals(info.optString("phase"))||info==null&&!response.has("error")){
                            dialing=false;connected="";stopSound();
                        }else if(info!=null&&"active".equals(info.optString("phase"))){
                            connected=info.optString("id");
                            if(sound!=null&&!connected.equals(sound.token))stopSound();
                            if(ChatCallService.owns(connected))stopSound();
                            else if(!visible&&connected.equals(permissionHold))stopSound();
                            else if(!visible||connected.isEmpty())hangup();
                            else if(sound==null&&!ChatCallService.acquire(host,info)){
                                String idToken=connected;
                                long generation=++soundGeneration;
                                sound=new Sound(host.getApplicationContext(),idToken,info.optString("recordingKey"),info.optString("name"),()->{
                                    if(soundGeneration==generation&&sound!=null&&idToken.equals(sound.token))hangup();
                                });
                                sound.start();
                            }
                        }else if(info!=null){
                            connected=info.optString("id");
                            if(!visible)hangup();
                        }
                    }catch(Exception ignored){}
                }
                Sound owner=Sound.current;
                if(owner!=null&&(op.equals("state")||op.equals("answer")||op.equals("dial")||op.equals("dialGroup")||op.equals("mute"))){
                    try{
                        JSONObject response=new JSONObject(result),info=response.optJSONObject("call");
                        if(info!=null&&"active".equals(info.optString("phase"))&&owner.token.equals(info.optString("id"))){
                            info.put("speaker",owner.isSpeaker()).put("recording",CallRecCapture.recording(owner));
                            reply(id,response.toString());return;
                        }
                    }catch(RuntimeException|org.json.JSONException unavailable){}
                }
                reply(id,result);
            });
        });
    }
    private void stopSound(){if(sound!=null){sound.running=false;sound=null;}}
    private void endSession(String token){
        if(token.isEmpty()||ChatCallService.owns(token))return;
        tasks.execute(()->invoke("{\"op\":\"hangup\",\"id\":"+JSONObject.quote(token)+"}"));
    }
    private void hangup(){
        dialing=false;
        String token=sound==null?connected:sound.token;
        stopSound();endSession(token);
    }
    void resume(){
        PairingService.resumed(host);
        permissionHold=null;visible=true;video.resume();ChatNotifications.visible(host,true);
        // Open the existing private store concurrently with the bundled page.
        // The page still reads current account state and owns all UI decisions.
        if(!started){
            started=true;
            tasks.execute(()->{
                if(new File(path,"chat.db").isFile()&&!destroyed)invoke("{\"op\":\"state\"}");
            });
        }
        if(clipOwner!=null&&SystemClock.elapsedRealtime()>=clipUntil)web.postDelayed(this::clearExpiredClip,250);
        if(heldApproval!=null){reply(heldId,heldApproval);heldApproval=null;}
        if(resumeNumber){resumeNumber=false;number(pending);}
        if(resumeCall)resumeApprovedAudio();
    }
    private void clearExpiredClip(){
        if(!destroyed&&clipOwner!=null&&SystemClock.elapsedRealtime()>=clipUntil)clearLinkClip();
    }
    // The OS camera sheet pauses the Activity. Without a notification
    // service stop capture immediately, but keep the audio session available
    // briefly for the foreground state poll. Never leave a background mic.
    private void endPermissionHold(){
        String token=permissionHold;
        permissionHold=null;
        if(token==null||ChatCallService.owns(token))return;
        dialing=false;
        tasks.execute(()->{
            try{
                byte[] packet=new JSONObject().put("op","hangup").put("id",token).toString().getBytes(StandardCharsets.UTF_8);
                callControl(host,packet);
            }catch(Exception|LinkageError ignored){}
        });
    }
    void pause(){
        clearActions();visible=false;video.pause();ChatNotifications.visible(host,false);
        if(!destroyed)web.evaluateJavascript("window.dispatchEvent(new Event('waHideInvitation'))",null);
        if(sound!=null&&video.awaitingPermission(connected)){
            String token=permissionHold=connected;
            stopSound();
            web.postDelayed(()->{if(!visible&&permissionHold==token)endPermissionHold();},30000);
        }else if(dialing||sound!=null)hangup();
    }
    void destroy(){clearActions();endPermissionHold();video.pause();files.discard();destroyed=true;ChatNotifications.visit(receiptOwner,false);handoff++;heldApproval=null;call=null;if(dialing||sound!=null)hangup();web.removeJavascriptInterface("GenieWhatsApp");}

    static byte[] callControl(android.content.Context c,byte[] packet){
        String path=new File(c.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
        return exchange(path,9,packet);
    }
    static final class Sound extends Thread {
        final String token,recordingKey,displayName;
        private final String path;
        private final android.content.Context host;
        private final Runnable stopped;
        Sound(android.content.Context context,String id,String recordingKey,String name,Runnable stopped){
            super("Genie Chat voice");
            this.host=context.getApplicationContext();
            this.path=new File(host.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
            this.token=id;this.stopped=stopped;this.displayName=name;
            this.recordingKey=recordingKey!=null&&recordingKey.matches("[0-9a-f]{64}")?recordingKey:"";
        }
        private static volatile Sound current;
        static boolean talking(){return current!=null;}
        static Sound connected(){Sound s=current;return s!=null&&s.running?s:null;}
        // A permission prompt may replace the audio worker during the same
        // call. Keep an explicit stop across workers, in memory only.
        private static volatile String recordingStoppedFor;
        static Sound matching(String id){
            Sound s=connected();
            return s!=null&&s.token.equals(id)?s:null;
        }
        static Sound recordable(String id){
            Sound s=matching(id);
            return s!=null&&!s.paused()?s:null;
        }
        void excludeRecording(){recordingStoppedFor=token;}
        boolean allowsAutoRecording(){return !token.equals(recordingStoppedFor);}
        void resumeRecording(){if(!allowsAutoRecording())recordingStoppedFor=null;}
        private AudioManager routes;
        private boolean changedRoute,initialSpeaker;
        @SuppressWarnings("deprecation")
        boolean isSpeaker(){
            if(Build.VERSION.SDK_INT<31)return routes.isSpeakerphoneOn();
            AudioDeviceInfo device=routes.getCommunicationDevice();
            return device!=null&&device.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
        }
        @SuppressWarnings("deprecation")
        synchronized boolean route(boolean enabled){
            if(!running||current!=this)return false;
            if(isSpeaker()==enabled)return true;
            if(Build.VERSION.SDK_INT>=31){
                if(!enabled&&changedRoute){
                    routes.clearCommunicationDevice();
                    changedRoute=false;
                    // Android can apply this asynchronously. Allow its default
                    // (including any connected headset) to take effect.
                    return true;
                }
                int type=enabled?AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                for(AudioDeviceInfo device:routes.getAvailableCommunicationDevices()){
                    if(device.getType()==type&&routes.setCommunicationDevice(device)){changedRoute=true;return true;}
                }
                return false;
            }
            if(!changedRoute)initialSpeaker=routes.isSpeakerphoneOn();
            routes.setSpeakerphoneOn(enabled);changedRoute=true;
            return isSpeaker()==enabled;
        }
        @SuppressWarnings("deprecation")
        private synchronized void releaseRoute(){
            if(current!=this)return;
            current=null;
            if(!changedRoute)return;
            try{
                if(Build.VERSION.SDK_INT>=31)routes.clearCommunicationDevice();
                else routes.setSpeakerphoneOn(initialSpeaker);
            }catch(RuntimeException unavailable){}
        }
        volatile boolean running=true;
        private volatile boolean interruptedAudio;
        private boolean paused(){return interruptedAudio||GeniePhone.controlsAudio();}
        private boolean active(){
            try{
                byte[] state=new JSONObject().put("op","state").put("id",token).toString().getBytes(StandardCharsets.UTF_8);
                return new JSONObject(new String(callControl(host,state),StandardCharsets.UTF_8)).optBoolean("active");
            }catch(Exception|LinkageError unavailable){return false;}
        }
        public void run(){
            // Android mode belongs to the process. A successor must not capture
            // its predecessor's temporary mode or race its final route release.
            // Only these audio workers wait here, never the UI/service thread.
            try{
                synchronized(Sound.class){if(running&&active())pump();}
            }catch(RuntimeException|LinkageError failure){}
            finally{
                running=false;
                new android.os.Handler(android.os.Looper.getMainLooper()).post(stopped);
            }
        }
        private void pump(){
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
            AudioManager manager=host.getSystemService(AudioManager.class);
            boolean focused=false,claimed=false;
            AudioRecord mic=null;AudioTrack speaker=null;AcousticEchoCanceler aec=null;
            AudioAttributes attrs=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
            AudioFocusRequest focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attrs).setOnAudioFocusChangeListener(change->{
                    if(change==AudioManager.AUDIOFOCUS_LOSS)running=false;
                    interruptedAudio=change<0;
                }).build();
            try{
                focused=manager.requestAudioFocus(focus)==AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
                if(!focused||!running)return;
                if(manager.getMode()==AudioManager.MODE_NORMAL&&!GeniePhone.controlsAudio()){
                    manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    claimed=true;
                }
                routes=manager;current=this;
                CallRecCapture.phoneAudioClaimed(this);
                int input=AudioFormat.CHANNEL_IN_MONO,output=AudioFormat.CHANNEL_OUT_MONO,pcm=AudioFormat.ENCODING_PCM_16BIT;
                mic=new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,16000,input,pcm,
                    Math.max(7680,AudioRecord.getMinBufferSize(16000,input,pcm)));
                if(AcousticEchoCanceler.isAvailable()){
                    aec=AcousticEchoCanceler.create(mic.getAudioSessionId());if(aec!=null)aec.setEnabled(true);
                }
                speaker=new AudioTrack.Builder().setAudioAttributes(attrs)
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(16000).setChannelMask(output).setEncoding(pcm).build())
                    .setBufferSizeInBytes(Math.max(7680,AudioTrack.getMinBufferSize(16000,output,pcm))).build();
                byte[] key=token.getBytes(StandardCharsets.UTF_8);
                byte[] frame=Arrays.copyOf(key,key.length+1+1920);
                boolean streaming=false;
                long nextCheck=0;
                while(running){
                    // Transient focus loss (including a waiting phone call) is
                    // not a hangup. Release capture and discard queued audio.
                    if(paused()){
                        if(streaming){mic.stop();speaker.pause();speaker.flush();streaming=false;}
                        if(SystemClock.elapsedRealtime()>=nextCheck){
                            if(!active())break;
                            nextCheck=SystemClock.elapsedRealtime()+450;
                        }
                        SystemClock.sleep(90);continue;
                    }
                    if(!streaming){mic.startRecording();speaker.play();streaming=true;}
                    boolean record=CallRecCapture.recording(this);
                    int n=key.length+1;
                    while(n<frame.length&&running&&!paused()){
                        int count=mic.read(frame,n,frame.length-n,AudioRecord.READ_NON_BLOCKING);
                        if(count<0)throw new IllegalStateException();
                        if(count>0)n+=count;
                        else{
                            if(SystemClock.elapsedRealtime()>=nextCheck){
                                if(!active())return;
                                nextCheck=SystemClock.elapsedRealtime()+450;
                            }
                            SystemClock.sleep(Math.min(20,Math.max(1,(frame.length-n)/32)));
                        }
                    }
                    if(!running)break;
                    if(paused())continue;
                    // The tagged PCM bridge returns one status byte even on
                    // silence. Empty means this exact call no longer owns audio.
                    byte[] out=exchange(path,14,frame);
                    if(out.length==0)break;
                    nextCheck=SystemClock.elapsedRealtime()+450;
                    int length=out.length-1;
                    if(record&&!paused()&&running)CallRecCapture.frame(this,frame,key.length+1,out,out[length]!=2);
                    int sent=0;
                    long deadline=SystemClock.elapsedRealtime()+60;
                    while(sent<length&&running&&!paused()){
                        int wrote=speaker.write(out,sent,length-sent,AudioTrack.WRITE_NON_BLOCKING);
                        if(wrote<0)throw new IllegalStateException();
                        sent+=wrote;
                        if(sent==length||SystemClock.elapsedRealtime()>=deadline)break;
                        if(wrote==0)SystemClock.sleep(5);
                    }
                }
            }
            finally{
                running=false;
                try{CallRecCapture.stopWhatsApp(this);}catch(RuntimeException ignored){}
                if(aec!=null)try{aec.release();}catch(RuntimeException ignored){}
                if(mic!=null)try{mic.release();}catch(RuntimeException ignored){}
                if(speaker!=null)try{speaker.release();}catch(RuntimeException ignored){}
                releaseRoute();
                if(claimed)try{manager.setMode(AudioManager.MODE_NORMAL);}catch(RuntimeException ignored){}
                if(focused)try{manager.abandonAudioFocusRequest(focus);}catch(RuntimeException ignored){}
            }
        }
    }
}
