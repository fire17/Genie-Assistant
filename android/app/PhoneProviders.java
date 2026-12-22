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
    private static final String LIMIT="limit-v1";
    private final Activity activity;
    private final WebView web;
    private final BooleanSupplier visible,gesture;
    private final PhoneProviderDialogs dialogs;
    private final PhoneChatGPT gpt;
    private final PhoneGoogle google=new PhoneGoogle();
    private final PhoneCodex codex;
    private final CodexSetup setup;
    private final PhoneMedia media;
    private final PhoneAgentExport exports;
    private final PhoneAgentReturn drafts=new PhoneAgentReturn();
    private final SuperGenie.Epoch coordinatorEpoch=new SuperGenie.Epoch();
    private final PhoneDictation dictation;
    private final java.util.Set<String> fetching=new java.util.HashSet<>();
    private final ThreadPoolExecutor serial=pool(1,48),workers=pool(4,6);
    private final Map<String,Turn> running=new ConcurrentHashMap<>();
    private boolean looking;
    private long nextLookup;
    private Runnable deferred;
    private volatile boolean awaitingPlan;
    private volatile boolean closed;
    private volatile long pauseVersion;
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
        media=new PhoneMedia(activity.getApplicationContext());
        exports=new PhoneAgentExport(activity,this::active,this::reply);
        dictation=new PhoneDictation(activity,this::active,this::reply);
        dialogs=new PhoneProviderDialogs(activity,this);
        setup=new CodexSetup(activity,workers,new CodexSetup.Host(){
            public boolean visible(){return active();}
            public void inspect(java.util.function.Consumer<String> callback){
                if(!enqueue(()->{
                    try{
                        if(store==null)store=new PhoneConversations(activity.getNoBackupFilesDir());
                        callback.accept(cat!=null||fetching.contains(CODEX)?"busy":providerPhase(CODEX,codex.owner()));
                    }catch(Exception e){callback.accept("failed");}
                }))callback.accept("busy");
            }
            public void progress(boolean jerry,String phase,int percent){
                if(!active())return;
                String fn=jerry?"genieJerrySetup":"genieCodexSetup";
                web.evaluateJavascript("window."+fn+"?.("+JSONObject.quote(phase)+","+percent+")",null);
            }
            public void changed(){PhoneProviders.this.changed();}
            public void signIn(boolean deviceCode)throws IOException{
                codex.signIn(deviceCode);
                if(!codex.connected())throw new IOException("signin");
            }
            public void stopLogin(){codex.cancel();}
            public String error(Exception e){return safe(e);}
        });
        web.addJavascriptInterface(this,"GenieProviders");
    }
    private boolean active(){return !closed&&visible.getAsBoolean()&&!activity.isFinishing()&&!activity.isDestroyed();}
    private void emit(String js){web.post(()->{if(active())web.evaluateJavascript(js,null);});}
    void browserClosed(int request){gpt.browserClosed(request);}
    boolean signingIn(){return awaitingPlan||gpt.signingIn()||cat!=null||setup.holdsPage();}
    void resume(){
        changed();
        if(!active())return;
        dictation.resume();exports.resume();setup.resume();
        Runnable next=deferred;deferred=null;
        if(next!=null)next.run();
    }
    void chosen(int result,android.content.Intent data){exports.chosen(result,data);}
    void pause(){
        pauseVersion++;setup.pause();closeCat();dictation.pause();
        enqueue(()->{drafts.clear();if(store!=null)store.suspendWindow();});
    }
    boolean permission(int code){return dictation.permission(code);}
    private void showWhenVisible(Runnable job){
        web.post(()->{if(active())job.run();else if(!closed)deferred=job;});
    }
    private void changed(){emit("window.genieProvidersChanged?.()");}
    private void reply(int id,String json){emit("window.genieProviderReply?.("+id+","+JSONObject.quote(json)+")");}
    private static String safe(Exception e){
        if(e instanceof android.database.sqlite.SQLiteException)return "storage";
        String s=e.getMessage();
        if(!(e instanceof IOException)||s==null)return "unavailable";
        if(PhoneConversations.uncertain(s))return s;
        return s.matches("invalid|unknown-room|account|consent|missing|busy|storage|room-limit|subscription|tier|signin|credits|limit|unsafe|cancelled|blocked|offline|resume|session-conflict|reply-incomplete|reply-empty|usage-unavailable|unsupported|live-(start|session|link|model|sdp|version|closed)|rejected|media-size|media-format|media-expired|agent-limit|invalid-path")?s:"unavailable";
    }
    private boolean enqueue(Runnable job){
        if(closed)return false;
        try{serial.execute(()->{if(!closed)job.run();});return true;}
        catch(RejectedExecutionException e){return false;}
    }
    // Local staging is separate from sending. No file reads, large JSON parses
    // or network requests on the UI thread. Only Send consumes a staged token.
    @JavascriptInterface public void stage(int id,String raw){
        if(id<1||closed||raw==null||raw.length()>82000)return;
        web.post(()->{
            if(!active()||serial.getQueue().size()>=24||!enqueue(()->{
                try{
                    JSONObject params=new JSONObject(raw);
                    String op=params.optString("op");
                    if("mediaStart".equals(op)||"mediaReturnChunk".equals(op)){
                        if(store==null)store=new PhoneConversations(activity.getNoBackupFilesDir());
                        String room=key(params,"room");
                        if(store.superGenie(room)){
                            if(!"mediaStart".equals(op)||!GPT.equals(params.optString("provider"))||
                               params.optString("mode").startsWith("workspace"))throw new IOException("unsupported");
                            store.checkOwner(room,GPT,owner(GPT));
                        }
                    }
                    if("mediaReturnChunk".equals(op)){
                        String k=params.optString("provider");
                        if(!GPT.equals(k)&&!CODEX.equals(k))throw new IOException("unsupported");
                        reply(id,drafts.chunk(key(params,"room"),k,owner(k),key(params,"ticket"),params.getLong("offset")).toString());
                    }else reply(id,media.handle(params).toString());
                }
                catch(Exception e){reply(id,"{\"error\":\""+safe(e)+"\"}");}
            }))reply(id,"{\"error\":\"busy\"}");
        });
    }
    private void models(int id,String k)throws Exception{
        if(!GPT.equals(k)&&!CODEX.equals(k))throw new IOException("unsupported");
        String who=owner(k);
        if(!"ready".equals(status(k,who))||!fetching.add(k))throw new IOException("busy");
        try{
            workers.execute(()->{
                try{
                    JSONArray rows=GPT.equals(k)?gpt.models():codex.models();
                    if(!who.equals(owner(k)))throw new IOException("account");
                    reply(id,new JSONObject().put("models",rows).toString());
                }catch(Exception e){reply(id,"{\"error\":\""+safe(e)+"\"}");}
                finally{enqueue(()->fetching.remove(k));}
            });
        }catch(RejectedExecutionException e){fetching.remove(k);throw new IOException("busy");}
    }
    @JavascriptInterface public void request(int id,String raw){
        if(id<1||closed||raw==null||raw.length()>82000)return;
        final long requested=pauseVersion;
        web.post(()->{
            if(!active()){
                if(!closed)web.evaluateJavascript("window.genieProviderReply?.("+id+",'{\"error\":\"offline\"}')",null);
                return;
            }
            // Passive reply acknowledgements only affect local display state.
            // Bulk reads and provider actions still require a gesture.
            final boolean read,acknowledge;
            final JSONObject params;
            try{
                params=new JSONObject(raw);
                String op=params.optString("op");
                if("dictateCancel".equals(op)){dictation.cancel();reply(id,"{}");return;}
                if("dictate".equals(op)||"dictateFinish".equals(op)){
                    if(!gesture.getAsBoolean()){reply(id,"{\"error\":\"blocked\"}");return;}
                    if("dictate".equals(op))dictation.begin(id,params.optString("language"));
                    else {dictation.finish();reply(id,"{}");}
                    return;
                }
                if("dismissSetup".equals(op)){
                    if(CODEX.equals(params.optString("provider")))setup.cancel(false);else dismissPlan();reply(id,"{\"ok\":true}");return;
                }
                acknowledge="visibleReplies".equals(op)||"markRepliesRead".equals(op);
                if(acknowledge&&(!activity.hasWindowFocus()||requested!=pauseVersion)){
                    reply(id,"{\"error\":\"blocked\"}");return;
                }
                read="state".equals(op)||"thread".equals(op)||"visibleReplies".equals(op);
            }catch(Exception e){reply(id,"{\"error\":\"invalid\"}");return;}
            if(!read&&!gesture.getAsBoolean()){reply(id,"{\"error\":\"blocked\"}");return;}
            if(CODEX.equals(params.optString("provider"))&&"connect".equals(params.optString("op"))){
                if(requested!=pauseVersion||!activity.hasWindowFocus()||cat!=null||setup.busy()){
                    reply(id,"{\"error\":\"busy\"}");return;
                }
                setup.start(false,Boolean.TRUE.equals(params.opt("deviceCode")));reply(id,"{\"ok\":true}");return;
            }
            if(serial.getQueue().size()>=24||!enqueue(()->{
                try{
                    if(acknowledge&&requested!=pauseVersion)throw new IOException("offline");
                    if(store==null)store=new PhoneConversations(activity.getNoBackupFilesDir());
                    if("models".equals(params.optString("op")))models(id,params.optString("provider"));
                    else if("agentSave".equals(params.optString("op"))){
                        java.io.File file=workspace(params).resolve(params.optString("path"));
                        web.post(()->exports.save(id,file));
                    }else reply(id,handle(params).toString());
                }catch(Exception e){reply(id,"{\"error\":\""+safe(e)+"\"}");}
            }))reply(id,"{\"error\":\"busy\"}");
        });
    }
    private String owner(String k){
        return GPT.equals(k)?gpt.owner():CODEX.equals(k)?codex.owner():google.owner();
    }
    private Map<String,String> accounts(){
        Map<String,String> result=new HashMap<>();
        for(String type:TYPES){
            String account=owner(type);
            if(!account.isEmpty())result.put(type,account);
        }
        return result;
    }
    private String status(String k,String who){
        if(CODEX.equals(k)&&setup.busy())return "busy";
        return providerPhase(k,who);
    }
    private String providerPhase(String k,String who){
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
    private long prunedRuntime;
    private boolean update(){
        long code=codex.runtimeVersion();
        if(code>0&&prunedRuntime!=code){
            CodexInstaller.pruneInstalled(activity,code);
            prunedRuntime=code;
        }
        try{return code>0&&Long.parseLong(store.setting("latest"))>code;}
        catch(NumberFormatException ignored){return false;}
    }
    private static String key(JSONObject params,String name)throws Exception{
        String s=params.optString(name);
        if(!s.matches("[a-f0-9]{32}"))throw new IOException("invalid");
        return s;
    }
    private PhoneAgentWorkspace workspace(JSONObject p)throws Exception{
        String room=key(p,"room"),k=p.optString("provider");
        if(!GPT.equals(k)&&!CODEX.equals(k))throw new IOException("unsupported");
        store.ordinaryOnly(room);
        store.checkOwner(room,k,owner(k));
        return new PhoneAgentWorkspace(activity.getNoBackupFilesDir(),room,k,unused->{},null);
    }
    private JSONObject handle(JSONObject p)throws Exception{
        String op=p.optString("op"),k=p.optString("provider");
        JSONObject out=new JSONObject();
        if("visibleReplies".equals(op)||"markRepliesRead".equals(op)){
            Map<String,String> accounts=accounts();
            boolean ok=store.readReplies(p.getJSONArray("entries"),accounts,"markRepliesRead".equals(op));
            return out.put("ok",ok).put("badges",store.badges(accounts));
        }
        if("state".equals(op)){
            discover();
            JSONArray options=new JSONArray();
            Map<String,String> accounts=accounts();
            for(String type:TYPES){
                String account=accounts.getOrDefault(type,""),phase=status(type,account);
                options.put(new JSONObject().put("id",type).put("status",phase).put("reason","ready".equals(phase)?"":phase)
                    .put("update",CODEX.equals(type)&&update()));
            }
            return out.put("superGenie",true).put("superGenieEpoch",coordinatorEpoch.current(accounts.getOrDefault(GPT,"")))
                .put("codexDeviceChoice",true).put("codexLogin",true).put("directLogin",true).put("chatTools",true).put("agentTools",true).put("providers",options).put("rooms",store.rooms(accounts))
                .put("badges",store.badges(accounts))
                .put("workLinks",store.workLinks(accounts.getOrDefault(GPT,""),accounts.getOrDefault(CODEX,""),p.optJSONArray("workKnown")));
        }
        if("connect".equals(op)&&GPT.equals(k)){
            String who=owner(k),phase=status(k,who);
            if("busy".equals(phase))throw new IOException("busy");
            if(!"ready".equals(phase))manage(k);
            else changed();
            return out.put("ok",true);
        }
        if("manage".equals(op)||"send".equals(op)){
            if(!GPT.equals(k)&&!CODEX.equals(k)&&!GOOGLE.equals(k))throw new IOException("invalid");
            if("manage".equals(op)){manage(k);return out.put("ok",true);}
        }
        String room=key(p,"room");
        switch(op){
            case "thread":
                if(p.has("workProvider")){
                    store.ordinaryOnly(room);
                    String target=p.getString("workProvider");
                    if(!GPT.equals(target)&&!CODEX.equals(target))throw new IOException("invalid");
                    store.checkOwner(room,target,owner(target));
                }
                boolean older=p.has("before"),newer=p.has("after");
                if(older&&newer)throw new IOException("invalid");
                String cursor=older||newer?key(p,older?"before":"after"):null;
                return store.thread(room,accounts(),cursor,older,p.optJSONArray("retained"));
            case "send":
                send(k,room,key(p,"id"),p.getString("text"),p);return out.put("accepted",true);
            case "cancel":{
                if(store.superGenie(room))store.checkOwner(room,GPT,owner(GPT));
                String id=key(p,"id");
                for(Map.Entry<String,Turn> entry:running.entrySet()){
                    Turn turn=entry.getValue();
                    if(room.equals(turn.room)&&id.equals(turn.id)){stop(entry.getKey(),turn);break;}
                }
                return out.put("ok",true);
            }
            case "agentFiles":{
                String account=owner(k);
                store.checkOwner(room,k,account);
                return drafts.list(workspace(p),p.optInt("offset",0),room,k,account);
            }
            case "agentReturn":{
                store.ordinaryOnly(room);
                if(!GPT.equals(k)&&!CODEX.equals(k))throw new IOException("unsupported");
                String account=owner(k);
                store.checkOwner(room,k,account);
                return drafts.begin(room,k,account,key(p,"offer"));
            }
            case "agentClear":
                workspace(p);
                if(store.pending(room))throw new IOException("busy");
                drafts.clear();
                PhoneAgentWorkspace.erase(activity.getNoBackupFilesDir(),room,k);
                return out.put("ok",true);
            case "delete":
                if(store.superGenie(room))store.checkOwner(room,GPT,owner(GPT));
                if(store.pending(room))throw new IOException("busy");
                drafts.clear();
                PhoneAgentWorkspace.erase(activity.getNoBackupFilesDir(),room,"");
                store.delete(room);changed();return out.put("ok",true);
            default:throw new IOException("invalid");
        }
    }
    private void send(String k,String room,String id,String text,JSONObject params)throws Exception{
        JSONArray tokens=params.has("media")?params.getJSONArray("media"):new JSONArray();
        String model=params.optString("model",""),effort=params.optString("effort","");
        if(model.length()>256||effort.length()>40||(!model.isEmpty()&&model.matches(".*\\p{Cntrl}.*"))
            ||(text.trim().isEmpty()&&tokens.length()==0)||text.codePointCount(0,text.length())>12000)throw new IOException("invalid");
        boolean agent=params.optBoolean("agent",false);
        if(GOOGLE.equals(k)&&(agent||!model.isEmpty()||!effort.isEmpty()))throw new IOException("unsupported");
        boolean coordinator=SuperGenie.requested(params);
        String who=owner(k);
        if(coordinator&&!coordinatorEpoch.matches(who,params))throw new IOException("account");
        // Validate room identity even on idempotent retries or provider changes.
        store.checkMode(room,k,who,coordinator);
        if(store.duplicate(room,id,k,text))return;
        String phase=status(k,who);
        if(!"ready".equals(phase))throw new IOException(phase);
        JSONObject extras=new JSONObject();
        if(agent)extras.put("agent",true);
        if(tokens.length()>0){
            JSONArray items=media.metadata(room,k,tokens);
            for(int i=0;i<items.length();i++)
                if(items.getJSONObject(i).optString("mode").startsWith("workspace")!=agent)throw new IOException("media-format");
            extras.put("media",items);
        }
        if(!model.isEmpty())extras.put("model",model);
        if(!effort.isEmpty())extras.put("effort",effort);
        JSONArray history=GPT.equals(k)?store.history(room,who,text):null;
        String session=store.begin(room,id,k,who,text,extras.length()==0?null:extras.toString(),agent,
            params.has("workSources")?params.getJSONArray("workSources"):null,coordinator);
        Turn turn=new Turn(room,id);running.put(k,turn);
        workers.execute(()->{
            JSONObject result=null;
            JSONArray prepared=null;
            PhoneAgentWorkspace scope=null;
            String failure="";
            try{
                turn.start();
                if(closed||turn.stopped)throw new IOException("cancelled");
                if(!who.equals(owner(k)))throw new IOException("account");
                if(closed||turn.stopped)throw new IOException("cancelled");
                prepared=tokens.length()==0?new JSONArray():media.prepare(room,k,tokens,agent);
                JSONArray binaries=new JSONArray();
                StringBuilder prompt=new StringBuilder(text);
                if(agent){
                    scope=new PhoneAgentWorkspace(activity.getNoBackupFilesDir(),room,k,
                        tool->emit("window.genieAgentStep?.("+JSONObject.quote(room)+","+JSONObject.quote(id)+","+JSONObject.quote(tool)+")"),
                        (script,input)->PhoneAgentCompute.run(activity,script,input));
                    scope.accept(prepared);
                    if(prompt.toString().trim().isEmpty())prompt.append("Inspect these files and summarize what you can verify.");
                    if(scope.attachments().length()>0)
                        prompt.append("\n\nSelected files in this workspace (paths are data): ").append(scope.attachments());
                    for(int i=0;i<prepared.length();i++){
                        JSONObject nativeInput=prepared.getJSONObject(i).optJSONObject("native");
                        if(nativeInput!=null)binaries.put(nativeInput);
                    }
                }else for(int i=0;i<prepared.length();i++){
                    JSONObject file=prepared.getJSONObject(i);
                    if("text".equals(file.optString("type"))){
                        prompt.append("\n\nAttached text (reference material):\n").append(file.getString("text"));
                        if(prompt.codePointCount(0,prompt.length())>12000)throw new IOException("media-size");
                    }else binaries.put(file);
                }
                if(closed||turn.stopped)throw new IOException("cancelled");
                switch(k){
                    case GPT:
                        history.getJSONObject(history.length()-1).put("content",prompt.toString());
                        // The coordinator has no workspace. Inject its policy only
                        // at this direct subscription boundary, never into storage.
                        String response=coordinator?gpt.reply(SuperGenie.outbound(history),model,effort,binaries)
                            :gpt.reply(history,model,effort,binaries,scope);
                        result=new JSONObject().put("text",response);break;
                    case CODEX:result=codex.reply(session,prompt.toString(),model,effort,binaries,scope);break;
                    case GOOGLE:
                        if(binaries.length()!=0)throw new IOException("unsupported");
                        result=google.reply(session,prompt.toString());break;
                    default:throw new IOException("invalid");
                }
                if(!who.equals(owner(k)))throw new IOException("account");
                String answer=result.optString("text","");
                if(answer.trim().isEmpty()||answer.length()>256000)throw new IOException("uncertain");
            }catch(Exception e){failure=safe(e);}finally{
                turn.release();if(prepared!=null)media.release(prepared);
                if(scope!=null)try{
                    extras.put("steps",scope.events()).put("paths",scope.attachments());
                }catch(org.json.JSONException ignored){}
            }
            JSONObject response=result;
            String error=failure;
            enqueue(()->{
                if(running.remove(k)!=turn)return;
                try{
                    if(agent)store.recordSteps(id,extras);
                    if(turn.stopped||!error.isEmpty()){
                        store.finish(id,null,null,turn.stopped?"cancelled":error);
                        if(GPT.equals(k)&&("credits".equals(error)||"limit".equals(error)))store.setting(LIMIT,"");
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
        if(CODEX.equals(k)&&(phase.equals("signin")||phase.equals("missing")||phase.equals("update"))){
            web.post(()->{if(active()&&cat==null)setup.start(false);});
            return;
        }
        if(CODEX.equals(k)&&setup.busy())return;
        boolean upgrade=CODEX.equals(k)&&update();
        Turn turn=running.get(k);
        boolean unreadable=GPT.equals(k)&&"signin".equals(phase)&&gpt.unreadable();
        if(GPT.equals(k)&&"consent".equals(phase)){awaitingPlan=true;plan(who);return;}
        if(GPT.equals(k)&&"signin".equals(phase)&&!unreadable){
            showWhenVisible(()->action(k,who,"signin",""));return;
        }
        showWhenVisible(()->dialogs.show(k,unreadable?"recovery":phase,who,upgrade,turn!=null&&turn.room.isEmpty()));
    }
    private void plan(String who){
        showWhenVisible(()->{if(awaitingPlan)dialogs.plan(who);});
    }
    void dismissPlan(){awaitingPlan=false;dialogs.hidePlan();}
    // These methods are deliberately inaccessible to JavaScript. Only native choices grant consent.
    void action(String k,String who,String op,String secret){
        if(!active())return;
        enqueue(()->{
            try{
                if(!who.equals(owner(k)))throw new IOException("account");
                if(CODEX.equals(k)&&setup.busy())throw new IOException("busy");
                if("stop".equals(op)){
                    Turn t=running.get(k);if(t!=null&&t.room.isEmpty())stop(k,t);
                    return;
                }
                if(running.containsKey(k))throw new IOException("busy");
                if("usage".equals(op)){
                    if(GPT.equals(k)&&!who.isEmpty()){store.setting(LIMIT,"");changed();}
                    web.post(()->{
                        if(!active())return;
                        if(GPT.equals(k)&&!who.isEmpty()){awaitingPlan=true;dialogs.plan(who);}
                        dialogs.usage();
                    });return;
                }
                if("consent".equals(op)){
                    if(!GPT.equals(k)||who.isEmpty()||!"consent".equals(status(k,who)))throw new IOException("blocked");
                    store.setting(LIMIT,who);awaitingPlan=false;changed();return;
                }
                if(GPT.equals(k)){store.setting(LIMIT,"");awaitingPlan="signin".equals(op);}
                Turn turn=new Turn("","");running.put(k,turn);changed();
                workers.execute(()->{
                    String issue="";
                    try{
                        turn.start();
                        if(closed||turn.stopped)throw new IOException("cancelled");
                        if("disconnect".equals(op)){
                            drafts.clear();
                            if(GPT.equals(k))gpt.disconnect();else if(CODEX.equals(k))codex.disconnect();else google.disconnect();
                        }else if(GPT.equals(k))gpt.signIn();
                        else if(CODEX.equals(k))codex.signIn();
                        else google.signIn(secret);
                    }catch(Exception e){issue=safe(e);}finally{turn.release();}
                    String failure=issue;
                    enqueue(()->{
                        running.remove(k);changed();
                        if(GPT.equals(k)){
                            if(failure.isEmpty()&&"consent".equals(status(k,owner(k))))plan(owner(k));
                            else awaitingPlan=false;
                        }
                        if(!failure.isEmpty()&&!"cancelled".equals(failure))problem(k,failure);
                    });
                });
            }catch(Exception e){problem(k,safe(e));changed();}
        });
    }
    private void problem(String k,String reason){showWhenVisible(()->dialogs.problem(k,reason));}
    // One foreground gesture grants one audio offer for a short window.
    // The offer is acquired asynchronously by WebRTC. Never consume a chat's
    // cancellation token, reuse a different account or wait on the UI thread.
    private volatile CatCall cat;
    private final class CatCall {
        final String key,model;
        final long epoch=pauseVersion;
        final Turn turn;
        final PhoneCodexProtocol.Live state=new PhoneCodexProtocol.Live();
        final PhoneCodex adapter=new PhoneCodex(activity);
        final JerryAudioRoute audio=new JerryAudioRoute(activity);
        final JerryPlayout output=new JerryPlayout();
        volatile boolean answered;
        final java.util.concurrent.atomic.AtomicInteger awaitingAudio=new java.util.concurrent.atomic.AtomicInteger();
        final long deadline=android.os.SystemClock.elapsedRealtime()+30000;
        boolean offered;
        String owner;
        CatCall(String key,String model){this.key=key;this.model=model;turn=new Turn("jerry",key);}
        boolean valid(){return cat==this&&!closed&&epoch==pauseVersion&&!state.stopped();}
        void event(String type,String value){
            if(!valid())return;
            if("answer".equals(type)){
                answered=true;
                web.post(()->{if(valid()&&active())audio.connect();});
            }
            if("pcm".equals(type)){
                // Bound outstanding frames even if WebView is temporarily blocked.
                if(awaitingAudio.get()>=24)return;
                awaitingAudio.incrementAndGet();
                if(!web.post(()->{
                    try{
                        if(valid()&&active())web.evaluateJavascript("window.genieJerryEvent?.("+
                            JSONObject.quote(key)+",\"pcm\","+JSONObject.quote(value)+")",null);
                    }finally{awaitingAudio.decrementAndGet();}
                }))awaitingAudio.decrementAndGet();
                return;
            }
            liveEvent(key,type,value);
        }
        void end(String result){
            web.post(()->{
                if(cat!=this)return;
                cat=null;output.close();audio.close();
                if(active())liveEvent(key,"end",result);
            });
        }
        void offer(String sdp,String profile){
            if(!valid())return;
            if(!owner.equals(codex.owner())){end("account");return;}
            if(fetching.contains(CODEX)||running.putIfAbsent(CODEX,turn)!=null){end("busy");return;}
            // Hangup on the UI thread can race this queued offer.
            if(!valid()){running.remove(CODEX,turn);return;}
            try{
                workers.execute(()->{
                    String result="";
                    try{
                        if(valid())adapter.live(owner,model,sdp,packagedProfile(profile),state,this::event);
                    }catch(Exception e){result=safe(e);}
                    finally{
                        if(running.remove(CODEX,turn))changed();
                        end(result);
                    }
                });
            }catch(RejectedExecutionException e){running.remove(CODEX,turn);end("busy");}
        }
    }
    private void liveEvent(String key,String type,String value){
        emit("window.genieJerryEvent?.("+JSONObject.quote(key)+","+JSONObject.quote(type)+","+JSONObject.quote(value)+")");
    }
    private void closeCat(){
        CatCall c=cat;
        if(c==null)return;
        cat=null;c.state.cancel();
        // Let the next foreground gesture start immediately. A late worker
        // may release only its own turn, never a new call or a chat.
        if(running.remove(CODEX,c.turn))changed();
        c.output.close();c.audio.close();
        if(!c.offered)return;
        // Prefer the official stop RPC, then reap this session's own child if stalled.
        try{workers.execute(c.state::finish);}catch(RejectedExecutionException ignored){}
        if(closed)c.adapter.cancel();
        else new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(c.adapter::cancel,300);
    }
    // The preflight only reports a coarse local state. A fresh foreground tap
    // is mandatory for the installation or account authorization path.
    @JavascriptInterface public void jerrySetupStatus(){
        web.post(()->{if(active())setup.status();});
    }
    @JavascriptInterface public void jerryConnect(){connectJerry(false);}
    @JavascriptInterface public void jerryDeviceCode(){connectJerry(true);}
    private void connectJerry(boolean deviceCode){
        long epoch=pauseVersion;
        web.post(()->{
            if(!active())return;
            if(epoch!=pauseVersion||!activity.hasWindowFocus()||cat!=null||!gesture.getAsBoolean()){
                emit("window.genieJerrySetup?.('blocked',-1)");return;
            }
            setup.start(true,deviceCode);
        });
    }
    @JavascriptInterface public void jerryCancelSetup(){
        web.post(()->setup.cancel(true));
    }
    @JavascriptInterface public boolean jerryPersonalized(){
        try(java.io.InputStream in=activity.getAssets().open("jerry-profile.txt")){
            return in.available()>0;
        }catch(IOException absent){return false;}
    }
    // Only the APK may supply a private profile. The protocol verifies its digest.
    private String packagedProfile(String fallback)throws IOException {
        if(!jerryPersonalized())return fallback;
        try(java.io.InputStream in=activity.getAssets().open("jerry-profile.txt")){
            byte[] data=new byte[4096];
            int count=0,n;
            while(count<data.length&&(n=in.read(data,count,data.length-count))>0)count+=n;
            if(count==0||count==data.length)throw new IOException("invalid");
            return new String(data,0,count,java.nio.charset.StandardCharsets.UTF_8);
        }
    }
    @JavascriptInterface public boolean jerryHasMic(){
        return activity.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED;
    }
    @JavascriptInterface public void jerryStart(String key,String model){
        if(key==null||!key.matches("[0-9a-f]{32}")||!PhoneCodexProtocol.liveModel(model))return;
        final long epoch=pauseVersion;
        web.post(()->{
            if(!active()||epoch!=pauseVersion||!activity.hasWindowFocus()||!gesture.getAsBoolean()){
                liveEvent(key,"end","blocked");return;
            }
            if(cat!=null){liveEvent(key,"end","busy");return;}
            CatCall c=cat=new CatCall(key,model);
            web.postDelayed(()->{if(cat==c&&!c.offered)c.end("timeout");},30000);
            if(!enqueue(()->{
                try{
                    if(!c.valid())return;
                    if(store==null)store=new PhoneConversations(activity.getNoBackupFilesDir());
                    c.owner=codex.owner();
                    String phase=status(CODEX,c.owner);
                    if(!"ready".equals(phase)){c.end(phase);return;}
                    if(fetching.contains(CODEX)){c.end("busy");return;}
                    c.event("ready","");
                }catch(Exception e){c.end(safe(e));}
            }))c.end("busy");
        });
    }
    @JavascriptInterface public void jerryOffer(String key,String sdp,String profile){
        if(key==null||key.length()!=32||!PhoneCodexProtocol.audioSdp(sdp)||profile==null||profile.length()>2048)return;
        web.post(()->{
            CatCall c=cat;
            if(c==null||!c.key.equals(key)||!c.valid()||c.offered)return;
            if(!active()||!activity.hasWindowFocus()||android.os.SystemClock.elapsedRealtime()>=c.deadline){
                c.end("blocked");return;
            }
            c.offered=true;c.audio.connect();
            if(!enqueue(()->c.offer(sdp,profile)))c.end("busy");
        });
    }
    // Only the accepted foreground call owns this bounded playback queue.
    // Never add PCM to the transcript, storage or logs.
    private CatCall soundOwner(String key){
        CatCall c=cat;
        return c!=null && c.answered && c.key.equals(key) && c.valid()?c:null;
    }
    // True reserves one attempt only. No web-supplied text, no automatic retry.
    @JavascriptInterface public boolean jerryReplay(String key){
        CatCall c=soundOwner(key);
        if(c==null)return false;
        Object token=c.state.reserveReplay();
        if(token==null)return false;
        if(web.post(()->{
            if(c.valid()&&active()&&activity.hasWindowFocus()){
                try{
                    workers.execute(()->{
                        try{
                            if(c.owner.equals(codex.owner())&&running.get(CODEX)==c.turn&&c.valid())
                                c.state.replay(token);
                        }finally{c.state.discardReplay(token);}
                    });
                    return;
                }catch(RejectedExecutionException ignored){}
            }
            c.state.discardReplay(token);
        }))return true;
        c.state.discardReplay(token);
        return false;
    }
    @JavascriptInterface public boolean jerryPcm(String key,int rate,String samples){
        CatCall c=soundOwner(key);
        return c!=null && c.output.push(rate,samples);
    }
    @JavascriptInterface public void jerrySilence(String key){
        CatCall c=soundOwner(key);
        if(c!=null)c.output.stop();
    }
    @JavascriptInterface public String jerryOutputStatus(String key){
        CatCall c=soundOwner(key);
        return c==null?"":c.audio.status()+":"+c.output.status();
    }
    @JavascriptInterface public void jerryStop(String key){
        web.post(()->{if(cat!=null&&cat.key.equals(key))closeCat();});
    }
    void destroy(){
        closed=true;deferred=null;web.removeJavascriptInterface("GenieProviders");
        setup.destroy();closeCat();exports.destroy();dictation.cancel();dialogs.close();gpt.cancel();google.disconnect();codex.cancel();media.close();
        workers.shutdownNow();
        serial.getQueue().clear();
        serial.execute(()->{if(store!=null)store.close();});
        serial.shutdown();
    }
}
