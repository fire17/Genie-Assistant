package io.akeyo.genie.qa;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.app.PendingIntent;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.ContactsContract;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.ContactsContract.PhoneLookup;
import android.provider.Telephony.Sms;
import android.provider.Telephony.MmsSms;
import android.telephony.*;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;
import org.json.*;

/** Device-only SMS. Bound exclusively to the bundled Genie Chat page.
 * No SMS data in preferences, intents, notifications, logs or linked services. */
final class ChatSms {
    private static final int READ=161, SEND=163;
    static final int PICK_PHONE=589;
    private int picking;
    private Runnable picked;
    private SmsRules.Destination selected;
    private final Activity host;
    private final WebView web;
    private final BooleanSupplier active,gesture;
    private final SharedPreferences prefs;
    private final ContentResolver resolver;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private boolean visible,closed,observing,checkingRecipient;
    private int generation;
    private CancellationSignal cancel=new CancellationSignal();
    private int permission;
    private Runnable granted;
    private Outgoing outgoing;

    ChatSms(Activity host,WebView web,BooleanSupplier active,BooleanSupplier gesture){
        this.host=host;this.web=web;this.active=active;this.gesture=gesture;
        prefs=host.getSharedPreferences("chat.sms",Context.MODE_PRIVATE);
        resolver=host.getContentResolver();
        web.addJavascriptInterface(this,"GenieSms");
    }
    private boolean has(String permission){return host.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}
    private boolean enabled(){return has(Manifest.permission.READ_SMS);}
    private boolean contacts(){return enabled()&&has(Manifest.permission.READ_CONTACTS);}
    private boolean prepareRequested;
    private final Runnable prepare=this::prepareReadAccess;
    // The linked inbox may be ready before the Activity has regained focus.
    // Prompt once for missing OS grants. Revocation stays in Android settings.
    private void prepareReadAccess(){
        if(!prepareRequested||!ready()||permission!=0||granted!=null||prefs.getBoolean("requested",false))return;
        if(!host.hasWindowFocus())return;
        prepareRequested=false;
        ArrayList<String> missing=new ArrayList<>();
        if(!has(Manifest.permission.READ_SMS))missing.add(Manifest.permission.READ_SMS);
        if(!has(Manifest.permission.READ_CONTACTS))missing.add(Manifest.permission.READ_CONTACTS);
        prefs.edit().putBoolean("requested",true).apply();
        if(missing.isEmpty())return;
        permission=READ;
        try{host.requestPermissions(missing.toArray(new String[0]),READ);}
        catch(RuntimeException blocked){permission=0;notifyChange();}
    }
    void focused(){
        if(prepareRequested)main.post(prepare);
        // Resume may run behind the keyguard. Focus is a second opportunity
        // to catch up after unlock or a trip to the permission settings.
        if(visible&&!closed)refresh();
    }
    private boolean ready(){
        if(!visible||closed||!active.getAsBoolean()||host.isFinishing()||host.isDestroyed())return false;
        KeyguardManager lock=host.getSystemService(KeyguardManager.class);
        PowerManager screen=host.getSystemService(PowerManager.class);
        return lock!=null&&!lock.isDeviceLocked()&&!lock.isKeyguardLocked()&&screen!=null&&screen.isInteractive();
    }
    private void reply(int id,String result){
        if(!closed)web.evaluateJavascript("window.smsReply?.("+id+","+JSONObject.quote(result)+")",null);
    }
    private void error(int id,String code){reply(id,"{\"error\":"+JSONObject.quote(code)+"}");}
    private void state(int id){
        reply(id,"{\"enabled\":"+enabled()+",\"contacts\":"+contacts()+
            ",\"canSend\":"+(enabled()&&has(Manifest.permission.SEND_SMS))+",\"compose\":true}");
    }
    private final Runnable changed=this::notifyChange;
    void refresh(){
        main.removeCallbacks(changed);
        main.post(changed);
    }
    private void notifyChange(){
        if(!visible||closed)return;
        if(!ready()){main.postDelayed(changed,2000);return;}
        if(enabled())observe();
        else{
            selected=null;
            if(observing||main.hasCallbacks(probe))invalidate();
        }
        web.evaluateJavascript("window.smsChanged?.("+enabled()+","+contacts()+")",null);
    }
    private final ContentObserver observer=new ContentObserver(main){
        @Override public void onChange(boolean self){
            if(observing&&!main.hasCallbacks(changed))main.postDelayed(changed,160);
        }
    };
    // Some devices notify only the combined provider, or notify before
    // the SMS transaction is visible. Check one numeric inbox ID while
    // unlocked, without reading message bodies, contacts or MMS content.
    private final SmsRules.InboxHead head=new SmsRules.InboxHead();
    private final Runnable probe=this::probeInbox;
    private boolean probing;
    private void scheduleProbe(){
        if(visible&&!closed&&!probing&&!main.hasCallbacks(probe))main.postDelayed(probe,10000);
    }
    private long newestMessage(CancellationSignal signal){
        try(Cursor c=query(Sms.CONTENT_URI,new String[]{Sms._ID},HISTORY,null,"_id DESC",1,signal)){
            return c.moveToFirst()?c.getLong(0):0;
        }
    }
    private void probeInbox(){
        if(!visible||closed)return;
        if(!ready()){scheduleProbe();return;}
        if(!enabled()){invalidate();refresh();return;}
        CancellationSignal signal=cancel;
        probing=true;
        worker.execute(()->{
            long id=-1;
            try{id=newestMessage(signal);}catch(RuntimeException unavailable){/* Retry on the next tick. */}
            long latest=id;
            main.post(()->{
                if(signal!=cancel)return;
                probing=false;
                if(ready()&&head.stale(latest))refresh();
                scheduleProbe();
            });
        });
    }
    private void invalidate(){
        generation++;
        cancel.cancel();cancel=new CancellationSignal();
        main.removeCallbacks(changed);
        main.removeCallbacks(probe);
        probing=false;head.reset();
        if(observing){resolver.unregisterContentObserver(observer);observing=false;}
    }
    private void observe(){
        if(visible&&!observing&&enabled()){
            try{
                resolver.registerContentObserver(Sms.CONTENT_URI,true,observer);
                observing=true;
            }catch(RuntimeException unavailable){/* The inbox probe remains available. */}
            try{
                resolver.registerContentObserver(MmsSms.CONTENT_URI,true,observer);
                observing=true;
            }catch(RuntimeException unavailable){/* Optional combined change feed. */}
        }
        if(visible&&enabled())scheduleProbe();
    }
    void resume(){
        visible=true;
        focused();
        finishPermission();
        observe();
        if(picked!=null){Runnable task=picked;picked=null;task.run();}
    }
    void pause(){
        visible=false;
        main.removeCallbacks(prepare);
        invalidate();
    }
    void destroy(){
        closed=true;pause();granted=null;picking=0;picked=null;selected=null;
        if(outgoing!=null)outgoing.finish("unknown");
        worker.shutdownNow();
    }
    @JavascriptInterface public void request(int id,String data){
        if(id<=0)return;
        host.runOnUiThread(()->{
            if(closed)return;
            if(data==null||data.length()>16384){error(id,"invalid");return;}
            try{
                JSONObject r=new JSONObject(data);
                String op=r.getString("op");
                if("prepare".equals(op)){
                    prepareRequested=!prefs.getBoolean("requested",false);
                    if(prepareRequested)main.post(prepare);
                    state(id);return;
                }
                if(!ready()){error(id,"cancelled");return;}
                switch(op){
                    case "state": observe();state(id);return;
                    case "list": case "thread": read(id,op,r);return;
                    case "settings":
                        if(!gesture.getAsBoolean()){error(id,"cancelled");return;}
                        host.startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.fromParts("package",host.getPackageName(),null)));
                        state(id);return;
                    case "pickContact": case "selectNumber":
                        if(!gesture.getAsBoolean()){error(id,"cancelled");return;}
                        if(!enabled()){error(id,"permission");return;}
                        if(pickingContact()||permission!=0||granted!=null){error(id,"busy");return;}
                        selected=null;
                        if("selectNumber".equals(op)){selectNumber(id,r.optString("phone"),"");return;}
                        Intent picker=new Intent(Intent.ACTION_PICK).setType(Phone.CONTENT_TYPE);
                        picking=id;
                        try{host.startActivityForResult(picker,PICK_PHONE);}
                        catch(RuntimeException missing){picking=0;error(id,"unavailable");}
                        return;
                    case "sendNumber": case "send":
                        if(!gesture.getAsBoolean()){error(id,"cancelled");return;}
                        if(pickingContact()||granted!=null||permission!=0){error(id,"busy");return;}
                        break;
                    default: error(id,"invalid");return;
                }
                if(!enabled()){error(id,"permission");return;}
                if(!(r.opt("phone") instanceof String)||!(r.opt("text") instanceof String)){error(id,"invalid");return;}
                String jid=r.optString("jid"),phone=r.getString("phone"),text=r.getString("text");
                if(!SmsRules.valid(phone,text)){error(id,"invalid");return;}
                boolean first="sendNumber".equals(op);
                SmsRules.Destination target=first?selected:null;
                if(first?(target==null||!target.matches(phone,r.optString("ticket"))):!SmsRules.jid(jid)){
                    error(id,"invalid");return;
                }
                if(outgoing!=null||checkingRecipient){error(id,"busy");return;}
                // Bind the carrier to this tap, including a first-time
                // permission dialog that may return on a different default SIM.
                int sub=defaultSubscription();
                if(!SmsRules.knownSim(sub)){error(id,"sim");return;}
                ask(id,SEND,Manifest.permission.SEND_SMS,()->review(id,jid,phone,text,target,sub));
            }catch(JSONException|RuntimeException malformed){error(id,"invalid");}
        });
    }
    // Selecting a number cannot send. The subsequent Send needs a separate
    // trusted gesture, the same exact international address and an in-memory
    // ticket. Never infer a phone number from a display name or group ID.
    private void selectNumber(int id,String number,String name)throws JSONException{
        if(!SmsRules.international(number)){error(id,"invalid");return;}
        selected=new SmsRules.Destination(number);
        reply(id,new JSONObject().put("phone",number).put("name",name).put("ticket",selected.ticket).toString());
    }
    // Keep the originating page until the picker and its lookup finish,
    // including the interval between onActivityResult and onResume.
    boolean pickingContact(){return picking!=0;}
    void contactResult(int result,Intent data){
        int id=picking;
        if(id==0||closed)return;
        Uri uri=result==Activity.RESULT_OK&&data!=null?data.getData():null;
        if(uri==null){picking=0;error(id,"cancelled");return;}
        if(!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())||
                !ContactsContract.AUTHORITY.equals(uri.getAuthority())||uri.getPath()==null||
                !uri.getPath().matches("/data/(?:phones/)?[0-9]+")){
            picking=0;error(id,"invalid");return;
        }
        Runnable task=()->readContact(id,uri);
        if(visible)task.run();else picked=task;
    }
    private void readContact(int id,Uri uri){
        if(!ready()||!enabled()){picking=0;error(id,"cancelled");return;}
        CancellationSignal signal=cancel;
        worker.execute(()->{
            String phone="",name="";
            try(Cursor c=query(uri,new String[]{Phone.DISPLAY_NAME,Phone.NORMALIZED_NUMBER,Phone.NUMBER,Phone.MIMETYPE},
                    null,null,null,1,signal)){
                if(c.moveToFirst()&&Phone.CONTENT_ITEM_TYPE.equals(c.getString(3))){
                    name=c.isNull(0)?"":c.getString(0);
                    phone=c.getString(1);
                    if(!SmsRules.international(phone)&&!c.isNull(2))
                        phone=address(c.getString(2),defaultSubscription(),new HashMap<>());
                }
            }catch(RuntimeException failure){phone="";}
            String number=phone,label=name;
            main.post(()->{
                if(id!=picking)return;
                picking=0;
                if(signal.isCanceled()||!ready()||!enabled()){error(id,"cancelled");return;}
                try{selectNumber(id,number,label);}catch(JSONException failure){error(id,"invalid");}
            });
        });
    }
    private void ask(int id,int code,String name,Runnable action){
        if(has(name)){action.run();return;}
        permission=code;
        granted=()->{
            if(!ready())error(id,"cancelled");
            else if(!has(name))error(id,"permission");
            else action.run();
        };
        try{host.requestPermissions(new String[]{name},code);}
        catch(RuntimeException blocked){permission=0;granted=null;error(id,"permission");}
    }
    boolean permissions(int code){
        if(code!=permission||code==0)return false;
        permission=0;
        if(code==READ){invalidate();observe();main.post(changed);}
        finishPermission();return true;
    }
    private void finishPermission(){
        if(granted==null||permission!=0||!visible)return;
        Runnable action=granted;granted=null;action.run();
    }
    // Page by date and a unique tie breaker. Keep both iteration and the WebView
    // response bounded even on providers that ignore QUERY_ARG_LIMIT.
    private static final int PEOPLE=40,MESSAGES=80;
    private static final String HISTORY="type IN (1,2)";
    private static final String[] ROW={Sms._ID,Sms.DATE,Sms.TYPE,Sms.BODY,Sms.ADDRESS,Sms.READ,Sms.SUBSCRIPTION_ID};
    private void read(int id,String op,JSONObject r){
        if(!enabled()){error(id,"permission");return;}
        String jid=r.optString("jid"),before=r.optString("before");
        boolean list="list".equals(op),names=contacts();
        if(!SmsRules.cursor(before)||(!list&&!SmsRules.jid(jid))){error(id,"invalid");return;}
        int token=generation;
        CancellationSignal signal=cancel;
        worker.execute(()->{
            try{
                signal.throwIfCanceled();
                // Take the checkpoint before the list so concurrent arrivals
                // cannot be acknowledged by a snapshot that omitted them.
                long marker=-1;
                if(list&&before.isEmpty())try{marker=newestMessage(signal);}catch(RuntimeException ignored){signal.throwIfCanceled();}
                long latest=marker;
                String data=(list?list(before,names,signal):thread(jid,before,signal)).toString();
                main.post(()->{
                    String blocked=SmsRules.readError(token,generation,ready(),enabled(),names,contacts());
                    if(blocked!=null){error(id,blocked);return;}
                    if(list&&before.isEmpty())head.loaded(latest);
                    reply(id,data);
                });
            }catch(Exception failure){
                main.post(()->error(id,signal.isCanceled()?"cancelled":failure instanceof SecurityException?"permission":"unavailable"));
            }
        });
    }
    private Cursor query(Uri uri,String[] columns,String filter,String[] args,String order,int limit,CancellationSignal signal){
        signal.throwIfCanceled();
        Bundle options=new Bundle();
        if(filter!=null){
            options.putString(ContentResolver.QUERY_ARG_SQL_SELECTION,filter);
            options.putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS,args);
        }
        if(order!=null)options.putString(ContentResolver.QUERY_ARG_SQL_SORT_ORDER,order);
        options.putInt(ContentResolver.QUERY_ARG_LIMIT,limit);
        Cursor result=resolver.query(uri,columns,options,signal);
        if(result==null)throw new IllegalStateException();
        return result;
    }
    private JSONObject list(String before,boolean names,CancellationSignal signal)throws JSONException{
        Set<String> latest=new LinkedHashSet<>();
        boolean more=false;
        // Some providers join a summary table where "date" is ambiguous
        // or ignore the requested projection. Walk only the message index,
        // newest first. The cursor is always (date, _id), including ties.
        String boundary="";
        String where=HISTORY+(before.isEmpty()?"":" AND (date < ? OR (date = ? AND _id < ?))");
        try(Cursor rows=query(Sms.CONTENT_URI,new String[]{Sms.THREAD_ID,Sms.DATE,Sms._ID},
                where,SmsRules.args(before),"date DESC, _id DESC",513,signal)){
            int scanned=0;
            while(rows.moveToNext()){
                if(++scanned>512||latest.size()==PEOPLE){more=true;break;}
                boundary=rows.getString(1)+":"+rows.getString(2);
                String thread=rows.getString(0);
                if(thread!=null&&SmsRules.jid(thread+"@sms"))latest.add(thread);
            }
        }
        JSONArray chats=new JSONArray();
        Map<Integer,String> regions=new HashMap<>();
        int defaultSim=defaultSubscription();
        for(String thread:latest){
            // Resolve the newest actual message even if a draft or failed
            // outgoing text heads the provider's conversation summary.
            try(Cursor row=query(Sms.CONTENT_URI,ROW,"thread_id = ? AND "+HISTORY,new String[]{thread},
                    "date DESC, _id DESC",1,signal)){
                if(!row.moveToFirst()||row.isNull(4))continue;
                boolean mine=row.getInt(2)==Sms.MESSAGE_TYPE_SENT;
                int source=row.isNull(6)?-1:row.getInt(6);
                String phone=address(row.getString(4),source,regions);
                long incoming=row.getLong(1);
                int unread=row.getInt(5)==0?1:0;
                if(mine){
                    try(Cursor last=query(Sms.CONTENT_URI,new String[]{Sms.DATE,Sms.READ},"thread_id = ? AND type = 1",
                            new String[]{thread},"date DESC, _id DESC",1,signal)){
                        if(last.moveToFirst()){incoming=last.getLong(0);unread=last.getInt(1)==0?1:0;}
                        else{incoming=0;unread=0;}
                    }
                }
                boolean sendable=SmsRules.canReply(phone,source,defaultSim);
                String name=names&&SmsRules.phone(phone)&&phone.startsWith("+")?contact(phone,signal):"";
                String preview=row.isNull(3)?"":row.getString(3);
                if(preview.length()>280)preview=preview.substring(0,280)+"…";
                chats.put(new JSONObject().put("jid",thread+"@sms").put("phone",phone).put("name",name)
                    .put("text",preview).put("at",row.getLong(1)).put("mine",mine).put("lastInbound",incoming)
                    .put("unread",unread).put("canSend",sendable));
            }
        }
        return new JSONObject().put("chats",chats).put("before",more?boundary:"");
    }
    private JSONObject thread(String jid,String before,CancellationSignal signal)throws JSONException{
        String key=jid.substring(0,jid.indexOf('@'));
        String where="thread_id = ? AND "+HISTORY;
        String[] args=SmsRules.args(before,key);
        if(!before.isEmpty())where+=" AND (date < ? OR (date = ? AND _id < ?))";
        List<JSONObject> messages=new ArrayList<>();
        String next="";
        int length=0;
        boolean more=false;
        try(Cursor row=query(Sms.CONTENT_URI,ROW,where,args,"date DESC, _id DESC",MESSAGES+1,signal)){
            while(row.moveToNext()){
                if(messages.size()==MESSAGES||length>=128000){more=true;break;}
                String text=row.isNull(3)?"":row.getString(3);
                length+=text.length();
                next=row.getString(1)+":"+row.getString(0);
                messages.add(new JSONObject().put("id","sms:"+row.getString(0)).put("jid",jid)
                    .put("at",row.getLong(1)).put("mine",row.getInt(2)==Sms.MESSAGE_TYPE_SENT).put("text",text));
            }
        }
        Collections.reverse(messages);
        return new JSONObject().put("messages",new JSONArray(messages)).put("before",more?next:"");
    }
    private static int defaultSubscription(){
        try{return SubscriptionManager.getDefaultSmsSubscriptionId();}
        catch(RuntimeException unavailable){return -1;}
    }
    private String address(String raw,int sub,Map<Integer,String> regions){
        String number=SmsRules.numeric(raw);
        if(!SmsRules.phone(number)||number.startsWith("+")||!SmsRules.knownSim(sub))return number;
        // Never guess a country from the UI locale or the last digits alone.
        if(!regions.containsKey(sub)){
            String region="";
            try{
                if(SubscriptionManager.getSlotIndex(sub)>=0){
                    TelephonyManager manager=host.getSystemService(TelephonyManager.class);
                    String iso=manager.createForSubscriptionId(sub).getSimCountryIso();
                    if(iso!=null)region=iso.toUpperCase(Locale.ROOT);
                }
            }catch(RuntimeException unavailable){}
            regions.put(sub,region);
        }
        String region=regions.get(sub);
        String international=region.isEmpty()?null:PhoneNumberUtils.formatNumberToE164(number,region);
        return international==null?number:international;
    }
    private String contact(String phone,CancellationSignal signal){
        Uri uri=Uri.withAppendedPath(PhoneLookup.CONTENT_FILTER_URI,Uri.encode(phone));
        try(Cursor c=query(uri,new String[]{PhoneLookup.DISPLAY_NAME,PhoneLookup.NORMALIZED_NUMBER,PhoneLookup.NUMBER},
                null,null,null,5,signal)){
            for(int i=0;i<5&&c.moveToNext();i++){
                if(!c.isNull(0)&&(phone.equals(c.getString(1))||(!c.isNull(2)&&phone.equals(SmsRules.numeric(c.getString(2))))))
                    return c.getString(0);
            }
        }catch(RuntimeException unavailable){signal.throwIfCanceled();}
        return "";
    }

    private void review(int id,String jid,String phone,String text,SmsRules.Destination target,int sub){
        if(!enabled()||!has(Manifest.permission.SEND_SMS)){error(id,"permission");return;}
        try{
            if(!SmsRules.sameSim(sub,defaultSubscription())){error(id,"sim");return;}
            SmsManager manager=Build.VERSION.SDK_INT>=31?
                host.getSystemService(SmsManager.class).createForSubscriptionId(sub):
                SmsManager.getSmsManagerForSubscriptionId(sub);
            ArrayList<String> parts=manager.divideMessage(text);
            if(parts.isEmpty()){error(id,"invalid");return;}
            if(target!=null){
                if(target!=selected||!target.phone.equals(phone)||!ready()){error(id,"cancelled");return;}
                if(outgoing!=null||checkingRecipient){error(id,"busy");return;}
                if(!SmsRules.sameSim(sub,defaultSubscription())){error(id,"sim");return;}
                outgoing=new Outgoing(id,parts.size());
                outgoing.start(manager,phone,parts);
            }else verifyRecipient(id,jid,phone,sub,manager,parts);
        }catch(RuntimeException unavailable){error(id,"sim");}
    }

    // Re-read the thread after approval. Never trust the WebView's cached
    // destination, or let a SIM change redirect a local-number reply.
    private void verifyRecipient(int id,String jid,String phone,int sub,SmsManager manager,ArrayList<String> parts){
        if(!enabled()||!has(Manifest.permission.SEND_SMS)){error(id,"permission");return;}
        if(outgoing!=null||checkingRecipient){error(id,"busy");return;}
        checkingRecipient=true;
        CancellationSignal signal=cancel;
        String thread=jid.substring(0,jid.indexOf('@'));
        worker.execute(()->{
            boolean matched=false;
            try(Cursor row=query(Sms.CONTENT_URI,new String[]{Sms.ADDRESS,Sms.SUBSCRIPTION_ID},
                    "thread_id = ? AND "+HISTORY,new String[]{thread},"date DESC, _id DESC",1,signal)){
                if(row.moveToFirst()&&!row.isNull(0)){
                    int source=row.isNull(1)?-1:row.getInt(1);
                    String current=address(row.getString(0),source,new HashMap<>());
                    matched=SmsRules.matchesRecipient(phone,current,source,sub);
                }
            }catch(RuntimeException unavailable){matched=false;}
            boolean confirmed=matched;
            main.post(()->{
                checkingRecipient=false;
                if(signal.isCanceled()||!ready()){error(id,"cancelled");return;}
                if(!enabled()||!has(Manifest.permission.SEND_SMS)){error(id,"permission");return;}
                if(!confirmed||!SmsRules.sameSim(sub,defaultSubscription())){error(id,"sim");changed.run();return;}
                if(outgoing!=null){error(id,"busy");return;}
                outgoing=new Outgoing(id,parts.size());
                outgoing.start(manager,phone,parts);
            });
        });
    }

    /** A one-shot sent callback for every part. Never infer handset delivery
     * from a successful submission or retry when the carrier outcome is unknown. */
    private final class Outgoing extends BroadcastReceiver {
        final int id;
        final String action=host.getPackageName()+".SMS."+UUID.randomUUID();
        final SmsRules.Parts result;
        final ArrayList<PendingIntent> callbacks=new ArrayList<>();
        final Runnable timeout=()->finish("unknown");
        boolean registered;
        Outgoing(int id,int count){this.id=id;result=new SmsRules.Parts(count);}
        void start(SmsManager manager,String phone,ArrayList<String> parts){
            boolean attempted=false;
            try{
                IntentFilter filter=new IntentFilter(action);
                if(Build.VERSION.SDK_INT>=33)host.registerReceiver(this,filter,Context.RECEIVER_NOT_EXPORTED);
                else host.registerReceiver(this,filter);
                registered=true;
                for(int i=0;i<parts.size();i++){
                    Intent callback=new Intent(action).setPackage(host.getPackageName()).putExtra("part",i);
                    callbacks.add(PendingIntent.getBroadcast(host,i,callback,
                        PendingIntent.FLAG_ONE_SHOT|PendingIntent.FLAG_IMMUTABLE));
                }
                main.postDelayed(timeout,90000);
                if(!ready()){finish("cancelled");return;}
                attempted=true;
                if(parts.size()==1)manager.sendTextMessage(phone,null,parts.get(0),callbacks.get(0),null);
                else manager.sendMultipartTextMessage(phone,null,parts,callbacks,null);
            }catch(SecurityException blocked){finish("permission");}
            catch(RuntimeException unavailable){finish(attempted?"unknown":"failed");}
        }
        @Override public void onReceive(Context context,Intent event){
            if(outgoing!=this||!action.equals(event.getAction()))return;
            String outcome=result.record(event.getIntExtra("part",-1),getResultCode()==Activity.RESULT_OK);
            if(outcome!=null)finish(outcome);
        }
        void finish(String code){
            if(outgoing!=this)return;
            outgoing=null;
            main.removeCallbacks(timeout);
            if(registered)host.unregisterReceiver(this);
            for(PendingIntent callback:callbacks)callback.cancel();
            if("sent".equals(code))reply(id,"{\"sent\":true}");
            else error(id,code);
        }
    }
}

/** Pure checks used before any provider or telephony action. */
final class SmsRules {
    static final class InboxHead {
        private long delivered=-1;
        void reset(){delivered=-1;}
        void loaded(long id){if(id>=0)delivered=id;}
        boolean stale(long id){return id>=0&&id!=delivered;}
    }
    static String readError(int request,int current,boolean unlocked,boolean enabled,boolean withNames,boolean names){
        if(request!=current||!unlocked)return "cancelled";
        if(!enabled||(withNames&&!names))return "permission";
        return null;
    }
    static boolean phone(String number){
        return number!=null&&number.matches("(?:[0-9]{7,15}|\\+[1-9][0-9]{6,14})");
    }
    static boolean international(String number){return phone(number)&&number.startsWith("+");}
    static final class Destination {
        final String phone,ticket=UUID.randomUUID().toString();
        Destination(String phone){this.phone=phone;}
        boolean matches(String number,String token){
            return international(number)&&phone.equals(number)&&ticket.equals(token);
        }
    }
    static boolean valid(String phone,String text){
        return phone(phone)&&text!=null&&!text.trim().isEmpty()&&text.length()<=1600&&text.indexOf(0)<0;
    }
    // Android's DEFAULT_SUBSCRIPTION_ID is a moving alias, never a source identity.
    static boolean knownSim(int sub){return sub>=0&&sub<Integer.MAX_VALUE;}
    static boolean sameSim(int requested,int current){return knownSim(requested)&&requested==current;}
    static boolean canReply(String phone,int source,int outgoing){
        return phone(phone)&&knownSim(outgoing)&&(phone.startsWith("+")||source==outgoing);
    }
    static boolean matchesRecipient(String requested,String current,int source,int outgoing){
        return canReply(current,source,outgoing)&&current.equals(requested);
    }
    static String numeric(String raw){
        return raw.matches("\\+?[0-9() .-]+")?raw.replaceAll("[() .-]",""):raw;
    }
    static boolean jid(String jid){return jid.matches("[1-9][0-9]{0,17}@sms");}
    static boolean cursor(String value){return value.isEmpty()||value.matches("[0-9]{1,18}:[0-9]{1,18}");}
    static String[] args(String before,String... keys){
        if(before.isEmpty())return keys;
        String[] args=Arrays.copyOf(keys,keys.length+3);
        int marker=before.indexOf(':');
        args[keys.length]=args[keys.length+1]=before.substring(0,marker);
        args[keys.length+2]=before.substring(marker+1);
        return args;
    }
    static final class Parts {
        private final boolean[] seen;
        private int completed,sent;
        Parts(int count){seen=new boolean[count];}
        String record(int part,boolean success){
            if(part<0||part>=seen.length||seen[part])return null;
            seen[part]=true;
            if(success)sent++;
            if(++completed<seen.length)return null;
            return sent==completed?"sent":sent==0?"failed":"partial";
        }
    }
}
