package io.akeyo.genie.qa;

import android.app.Activity;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;

/** Phone-only routing. No computer pairing, generic URLs or command permissions. */
final class PhoneProviders {
    static final String GPT="chatgpt",CODEX="codex",GOOGLE="antigravity";
    private static final String[] TYPES={GPT,CODEX,GOOGLE};
    private static final String LIMIT="limit-v1",VISITED="usage-v1";
    private final Activity activity;
    private final WebView web;
    private final BooleanSupplier visible,gesture;
    private final PhoneProviderDialogs dialogs;
    private final PhoneChatGPT gpt;
    private final PhoneGoogle google=new PhoneGoogle();
    private final PhoneCodex codex;
    private final ThreadPoolExecutor serial=pool(1,48),workers=pool(4,6);
    private final Map<String,Turn> running=new HashMap<>();
    private boolean looking;
    private long nextLookup;
    private Runnable deferred;
    private boolean needsConsent;
    private volatile boolean closed;
    private PhoneConversations store;
    private static ThreadPoolExecutor pool(int n,int backlog){
        ThreadPoolExecutor p=new ThreadPoolExecutor(n,n,20,TimeUnit.SECONDS,new ArrayBlockingQueue<>(backlog));
        p.allowCoreThreadTimeOut(true);
        return p;
    }
    private static final class Turn {
        final String room,id;
        volatile boolean stopped;
        private Thread worker;
        synchronized void start() throws IOException {
            if(stopped)throw new IOException("cancelled");
            worker=Thread.currentThread();
        }
        synchronized void release(){worker=null;}
        synchronized void interrupt(){stopped=true;if(worker!=null)worker.interrupt();}
        Turn(String room,String id){this.room=room;this.id=id;}
    }
    PhoneProviders(Activity activity,WebView web,BooleanSupplier visible,BooleanSupplier gesture){
        this.activity=activity;this.web=web;this.visible=visible;this.gesture=gesture;
        gpt=new PhoneChatGPT(activity);codex=new PhoneCodex(activity);
        dialogs=new PhoneProviderDialogs(activity,this);
        web.addJavascriptInterface(this,"GenieProviders");
    }
    private boolean active(){return !closed&&visible.getAsBoolean()&&!activity.isFinishing()&&!activity.isDestroyed();}
    private void emit(String js){web.post(()->{if(active())web.evaluateJavascript(js,null);});}
    void resume(){
        changed();
        if(!active())return;
        Runnable next=deferred;deferred=null;
        if(next!=null)next.run();
        else if(needsConsent){
            needsConsent=false;
            enqueue(()->{if(store!=null&&"consent".equals(status(GPT,owner(GPT))))manage(GPT);});
        }
    }
    private void showWhenVisible(Runnable job){
        web.post(()->{if(active())job.run();else if(!closed)deferred=job;});
    }
    private void changed(){emit("window.genieProvidersChanged?.()");}
    private void reply(int id,String json){emit("window.genieProviderReply?.("+id+","+JSONObject.quote(json)+")");}
    private static String safe(Exception e){
        if(e instanceof android.database.sqlite.SQLiteException)return "storage";
        String s=e.getMessage();
        return e instanceof IOException&&s!=null&&s.matches("invalid|unknown-room|account|consent|missing|busy|storage|room-limit|subscription|tier|signin|credits|limit|unsafe|cancelled|uncertain|blocked|offline|resume|session-conflict")?s:"unavailable";
    }
    private boolean enqueue(Runnable job){
        if(closed)return false;
        try{serial.execute(()->{if(!closed)job.run();});return true;}
        catch(RejectedExecutionException e){return false;}
    }
    @JavascriptInterface public void request(int id,String raw){
        if(id<1||closed||raw==null||raw.length()>82000)return;
        web.post(()->{
            if(!active()){
                if(!closed)web.evaluateJavascript("window.genieProviderReply?.("+id+",'{\"error\":\"offline\"}')",null);
                return;
            }
            // The native gesture is consumed once. Only passive reads may run on refresh.
            final boolean read;
            try{
                String op=new JSONObject(raw).optString("op");
                read="state".equals(op)||"thread".equals(op);
            }catch(Exception e){reply(id,"{\"error\":\"invalid\"}");return;}
            if(!read&&!gesture.getAsBoolean()){reply(id,"{\"error\":\"blocked\"}");return;}
            if(serial.getQueue().size()>=24||!enqueue(()->{
                try{
                    if(store==null)store=new PhoneConversations(activity.getNoBackupFilesDir());
                    reply(id,handle(new JSONObject(raw)).toString());
                }catch(Exception e){reply(id,"{\"error\":\""+safe(e)+"\"}");}
            }))reply(id,"{\"error\":\"busy\"}");
        });
    }
    private String owner(String k){
        return GPT.equals(k)?gpt.owner():CODEX.equals(k)?codex.owner():google.owner();
    }
    private String status(String k,String who){
        if(running.containsKey(k))return "busy";
        if(CODEX.equals(k)){
            if(!codex.installed())return CodexPackage.supported()?"missing":"blocked";
            if(update())return "update";
        }
        if(who.isEmpty())return "signin";
        if(GPT.equals(k)&&!who.equals(store.setting(LIMIT)))return "consent";
        return "ready";
    }
    private void discover(){
        if(looking||android.os.SystemClock.elapsedRealtime()<nextLookup||!codex.installed())return;
        long now=System.currentTimeMillis();
        try{if(Math.abs(now-Long.parseLong(store.setting("checked")))<21600000L)return;}
        catch(NumberFormatException ignored){}
        looking=true;nextLookup=android.os.SystemClock.elapsedRealtime()+900000L;
        workers.execute(()->{
            try{
                long version=CodexPackage.latest();
                if(version>0)enqueue(()->{
                    try{store.setting("latest",String.valueOf(version));store.setting("checked",String.valueOf(now));changed();}
                    catch(RuntimeException ignored){}
                });
            }catch(Exception ignored){}finally{enqueue(()->looking=false);}
        });
    }
    private boolean update(){
        long code=CodexPackage.installed(activity);
        try{return code>0&&Long.parseLong(store.setting("latest"))>code;}
        catch(NumberFormatException ignored){return false;}
    }
    private static String key(JSONObject params,String name)throws Exception{
        String s=params.optString(name);
        if(!s.matches("[a-f0-9]{32}"))throw new IOException("invalid");
        return s;
    }
    private JSONObject handle(JSONObject p)throws Exception{
        String op=p.optString("op"),k=p.optString("provider");
        JSONObject out=new JSONObject();
        if("state".equals(op)){
            discover();
            JSONArray options=new JSONArray();
            for(String type:TYPES){
                String phase=status(type,owner(type));
                options.put(new JSONObject().put("id",type).put("status",phase).put("reason","ready".equals(phase)?"":phase)
                    .put("update",CODEX.equals(type)&&update()));
            }
            return out.put("providers",options).put("rooms",store.rooms());
        }
        if("manage".equals(op)||"send".equals(op)){
            if(!GPT.equals(k)&&!CODEX.equals(k)&&!GOOGLE.equals(k))throw new IOException("invalid");
            if("manage".equals(op)){manage(k);return out.put("ok",true);}
        }
        String room=key(p,"room");
        switch(op){
            case "thread":return store.thread(room);
            case "send":
                send(k,room,key(p,"id"),p.getString("text"));return out.put("accepted",true);
            case "cancel":{
                String id=key(p,"id");
                for(Map.Entry<String,Turn> entry:running.entrySet()){
                    Turn turn=entry.getValue();
                    if(room.equals(turn.room)&&id.equals(turn.id)){stop(entry.getKey(),turn);break;}
                }
                return out.put("ok",true);
            }
            case "delete":store.delete(room);changed();return out.put("ok",true);
            default:throw new IOException("invalid");
        }
    }
    private void send(String k,String room,String id,String text)throws Exception{
        if(text.trim().isEmpty()||text.codePointCount(0,text.length())>12000)throw new IOException("invalid");
        if(store.duplicate(room,id,k,text))return;
        String who=owner(k),phase=status(k,who);
        if(!"ready".equals(phase))throw new IOException(phase);
        JSONArray history=GPT.equals(k)?store.history(room,who,text):null;
        String session=store.begin(room,id,k,who,text);
        Turn turn=new Turn(room,id);running.put(k,turn);
        workers.execute(()->{
            JSONObject result=null;
            String failure="";
            try{
                turn.start();
                if(closed||turn.stopped)throw new IOException("cancelled");
                if(!who.equals(owner(k)))throw new IOException("account");
                if(closed||turn.stopped)throw new IOException("cancelled");
                switch(k){
                    case GPT:result=new JSONObject().put("text",gpt.reply(history));break;
                    case CODEX:result=codex.reply(session,text);break;
                    case GOOGLE:result=google.reply(session,text);break;
                    default:throw new IOException("invalid");
                }
                if(!who.equals(owner(k)))throw new IOException("account");
                String answer=result.optString("text","");
                if(answer.trim().isEmpty()||answer.length()>256000)throw new IOException("uncertain");
            }catch(Exception e){failure=safe(e);}finally{turn.release();}
            JSONObject response=result;
            String error=failure;
            enqueue(()->{
                if(running.remove(k)!=turn)return;
                try{
                    if(turn.stopped||!error.isEmpty()){
                        store.finish(id,null,null,turn.stopped?"cancelled":error);
                        if(GPT.equals(k)&&"credits".equals(error)){store.setting(LIMIT,"");store.setting(VISITED,"");}
                    }else store.finish(id,response.optString("text"),response.optString("session"),"");
                }catch(RuntimeException e){
                    try{store.finish(id,null,null,"uncertain");}catch(RuntimeException ignored){}
                }finally{changed();}
            });
        });
    }
    private void stop(String k,Turn turn){
        turn.interrupt();
        if(GPT.equals(k))gpt.cancel();else if(CODEX.equals(k))codex.cancel();else google.cancel();
    }
    private void manage(String k){
        String who=owner(k),phase=status(k,who);
        boolean visited=!who.isEmpty()&&who.equals(store.setting(VISITED)),upgrade=CODEX.equals(k)&&update();
        Turn turn=running.get(k);
        boolean unreadable=GPT.equals(k)&&"signin".equals(phase)&&gpt.unreadable();
        showWhenVisible(()->dialogs.show(k,unreadable?"recovery":phase,who,visited,upgrade,turn!=null&&turn.room.isEmpty()));
    }
    // These methods are deliberately inaccessible to JavaScript. Only native choices grant consent.
    void action(String k,String who,String op,String secret){
        if(!active())return;
        enqueue(()->{
            try{
                if(!who.equals(owner(k)))throw new IOException("account");
                if("stop".equals(op)){
                    Turn t=running.get(k);if(t!=null&&t.room.isEmpty())stop(k,t);
                    return;
                }
                if(running.containsKey(k))throw new IOException("busy");
                if("usage".equals(op)){
                    if(GPT.equals(k)&&!who.isEmpty()){
                        store.setting(LIMIT,"");store.setting(VISITED,"");changed();
                    }
                    web.post(()->{
                        if(active()&&dialogs.usage()&&GPT.equals(k)&&!who.isEmpty()){
                            needsConsent=true;
                            enqueue(()->{if(who.equals(owner(k)))store.setting(VISITED,who);});
                        }
                    });return;
                }
                if("consent".equals(op)){
                    if(!GPT.equals(k)||who.isEmpty()||!who.equals(store.setting(VISITED)))throw new IOException("blocked");
                    store.setting(LIMIT,who);store.setting(VISITED,"");changed();return;
                }
                if(GPT.equals(k)){store.setting(LIMIT,"");store.setting(VISITED,"");}
                Turn turn=new Turn("","");running.put(k,turn);changed();
                workers.execute(()->{
                    String issue="";
                    try{
                        turn.start();
                        if(closed||turn.stopped)throw new IOException("cancelled");
                        if("disconnect".equals(op)){
                            if(GPT.equals(k))gpt.disconnect();else if(CODEX.equals(k))codex.disconnect();else google.disconnect();
                        }else if(GPT.equals(k))gpt.signIn();
                        else if(CODEX.equals(k))codex.signIn();
                        else google.signIn(secret);
                    }catch(Exception e){issue=safe(e);}finally{turn.release();}
                    String failure=issue;
                    enqueue(()->{
                        running.remove(k);changed();
                        if(!failure.isEmpty()&&!"cancelled".equals(failure))problem(k,failure);
                        else if(GPT.equals(k)&&"consent".equals(status(k,owner(k))))manage(k);
                    });
                });
            }catch(Exception e){problem(k,safe(e));changed();}
        });
    }
    private void problem(String k,String reason){showWhenVisible(()->dialogs.problem(k,reason));}
    void destroy(){
        closed=true;deferred=null;web.removeJavascriptInterface("GenieProviders");
        dialogs.close();gpt.cancel();google.disconnect();codex.cancel();
        workers.shutdownNow();
        serial.getQueue().clear();
        serial.execute(()->{if(store!=null)store.close();});
        serial.shutdown();
    }
}
