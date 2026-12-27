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
    static final String LIMIT="limit-v1";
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
    boolean signingIn(){return blocksUpdate(false);}
    boolean blocksUpdate(boolean developmentLive){
        CatCall session=cat;
        return awaitingPlan||gpt.signingIn()||setup.holdsPage()||
            session!=null&&(!developmentLive||!(session instanceof DevCall));
    }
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
    // One trusted tap owns one native session. Only controls, captions and
    // a coarse animation level cross the UI boundary, never SDP or audio.
    private volatile CatCall cat;
    private class CatCall implements NativeVoiceSession.Host {
        final String key,model;
        final long epoch=pauseVersion;
        final Turn turn;
        final PhoneCodexProtocol.Live state=new PhoneCodexProtocol.Live();
        final PhoneCodex adapter=new PhoneCodex(activity);
        final NativeVoiceSession voice;
        final JerryAudioRoute audio;
        final boolean callMode;
        final long monitor;
        final NativeVoiceSession.Continuity continuity;
        public boolean monitorMic(){return DeviceDev.allow(monitor,"mic");}
        public void samples(boolean mic,byte[] pcm,int rate,int channels){
            if(monitor!=0&&cat==this)DeviceDev.samples(monitor,mic?"mic":"voice",pcm,pcm.length,rate,channels);
        }
        boolean offered;
        String owner;
        CatCall(String key,String model,boolean callMode){
            this(key,model,callMode,"jerry");
        }
        CatCall(String key,String model,boolean callMode,String room){
            this.key=key;this.model=model;this.callMode=callMode;turn=new Turn(room,key);
            // Only a transport replacement is constructed while a call exists.
            CatCall previous=cat;
            monitor=previous==null?DeviceDev.lease():previous.monitor;
            continuity=previous==null?new NativeVoiceSession.Continuity():previous.continuity;
            audio=previous==null?new JerryAudioRoute(activity,callMode):previous.audio;
            voice=new NativeVoiceSession(activity,callMode,model,this);
        }
        void start(){
            cat=this;
            web.postDelayed(()->{if(cat==this&&!voice.started())fail("timeout");},40000);
            if(!enqueue(()->{
                try{
                    if(!valid())return;
                    if(store==null)store=new PhoneConversations(activity.getNoBackupFilesDir());
                    if(owner!=null&&!owner.equals(codex.owner())){end("account");return;}
                    owner=codex.owner();
                    String phase=status(CODEX,owner);
                    if(!"ready".equals(phase)){end(phase);return;}
                    if(fetching.contains(CODEX)||running.containsKey(CODEX)){end("busy");return;}
                    web.post(()->{
                        if(!allowed()){fail("blocked");return;}
                        if(!continuity.resuming())DeviceDevCapture.jerry(true);
                        DebugStory.voice(1);audio.connect();voice.start();
                    });
                }catch(Exception e){end(safe(e));}
            }))end("busy");
        }
        boolean jerry(){return true;}
        void notifyUI(String type,String value){liveEvent(key,type,value);}
        boolean valid(){return cat==this&&!closed&&epoch==pauseVersion&&!state.stopped();}
        public boolean allowed(){return valid()&&active()&&activity.hasWindowFocus()&&jerryHasMic();}
        public boolean quiet(){return "muted".equals(audio.status());}
        public void display(String type,String value){
            if(valid()&&active()){
                if(!(this instanceof MagicCall))DeviceDev.signal(type,value);
                if("started".equals(type)){
                    awake(true);
                    continuity.connected(android.os.SystemClock.elapsedRealtime());
                    DebugStory.voice(2);
                    if(continuity.resuming())notifyUI("status","resumed");
                }
                else if("level".equals(type)&&!"0".equals(value))DebugStory.voice(3);
                notifyUI(type,value);
            }
        }
        public void fail(String reason){
            if(cat!=this)return;
            // The stdio reader can already be closed. Check the original
            // foreground grant independently of its transport's stopped flag.
            long delay=continuity.retry(reason,android.os.SystemClock.elapsedRealtime());
            if(delay>=0&&epoch==pauseVersion&&active()&&activity.hasWindowFocus()&&jerryHasMic()
                &&(!(this instanceof DevCall)||((DevCall)this).listener.allowed())){
                CatCall next;
                if(this instanceof MagicCall){
                    MagicCall magic=new MagicCall(key);
                    magic.token=((MagicCall)this).token;
                    next=magic;
                }else if(this instanceof DevCall)next=new DevCall(key,((DevCall)this).listener);
                else next=new CatCall(key,model,callMode);
                next.owner=owner;
                cat=next;
                retire(this);
                next.state.continueFrom(state);
                next.voice.inheritAudio(voice);
                next.notifyUI("status","renewing");
                web.postDelayed(()->{
                    if(cat!=next)return;
                    if(!next.allowed()){next.fail("blocked");return;}
                    next.start();
                },delay);
                return;
            }
            closeCat();
            if(active())notifyUI("end",reason);
        }
        public void interrupt(){state.interruptReplay();}
        public void onset(){if(allowed())state.speechStarted();}
        public boolean replay(){
            if(!allowed())return false;
            Object token=state.reserveReplay();
            if(token==null)return false;
            try{
                workers.execute(()->{
                    try{
                        if(valid()&&running.get(CODEX)==turn&&owner.equals(codex.owner())&&valid()&&!state.replay(token))
                            web.post(()->{if(valid())voice.replayRejected();});
                    }finally{state.discardReplay(token);}
                });
                return true;
            }catch(RejectedExecutionException busy){state.discardReplay(token);return false;}
        }
        public void offer(String sdp){
            if(!allowed()||offered||!PhoneCodexProtocol.audioSdp(sdp)){fail("live-sdp");return;}
            offered=true;
            if(!enqueue(()->connect(sdp)))fail("busy");
        }
        void end(String result){web.post(()->fail(result));}
        void receive(String type,String value){
            if(valid()&&!"pcm".equals(type))web.post(()->{
                if(valid()&&active())voice.fromProvider(type,value);
            });
        }
        void open(String sdp)throws IOException {
            adapter.live(owner,model,sdp,packagedProfile(),state,this::receive);
        }
        void connect(String sdp){
            if(!valid())return;
            if(!owner.equals(codex.owner())){end("account");return;}
            if(fetching.contains(CODEX)||running.putIfAbsent(CODEX,turn)!=null){end("busy");return;}
            if(!valid()){running.remove(CODEX,turn);return;}
            try{
                workers.execute(()->{
                    String result="";
                    try{
                        if(valid())open(sdp);
                    }catch(Exception e){result=safe(e);}
                    finally{
                        if(running.remove(CODEX,turn))changed();
                        end(result);
                    }
                });
            }catch(RejectedExecutionException e){running.remove(CODEX,turn);end("busy");}
        }
    }
    // A Magic Line session owns exactly one foreground display and its
    // ephemeral tool replies. Sharing text requires a separate local tap.
    private final class MagicCall extends CatCall implements PhoneCodexProtocol.Magic {
        // The provider worker snapshots the grant before posting. Only the
        // foreground thread operates the relay or changes the grant.
        volatile MagicRelay feedback;
        boolean canShare(){
            GenieSurface s=DeviceDev.surface(monitor);
            return s!=null&&s.getBaseContext()==activity&&s.releaseReady()&&s.devPage.base()&&
                s.devLive==null&&DeviceDevChoice.unlocked(s)&&allowed()&&voice.started();
        }
        void detach(){
            if(feedback!=null)feedback.close();
            feedback=null;
            if(valid())notifyUI("feedback",canShare()?"available":"off");
        }
        void share(boolean enable){
            if(!enable){detach();return;}
            if(feedback!=null||!gesture.getAsBoolean()||!canShare())return;
            feedback=new MagicRelay();
            notifyUI("feedback","sharing");
        }
        void report(MagicRelay source,String type,String value){
            if(source!=null&&source==feedback&&canShare())source.note(type,value,android.os.SystemClock.elapsedRealtime());
        }
        volatile CompletableFuture<String> pending;
        int token;
        MagicCall(String key){super(key,PhoneCodexProtocol.DEV_MODEL,false,"magic-live");}
        @Override boolean jerry(){return false;}
        @Override public boolean monitorMic(){return false;}
        @Override public void samples(boolean mic,byte[] pcm,int rate,int channels){}
        @Override void open(String sdp)throws IOException {
            adapter.live(owner,model,sdp,null,state,this::receive,this);
        }
        @Override public void onset(){
            super.onset();
            if(allowed())notifyUI("onset","");
        }
        @Override void notifyUI(String type,String value){
            if("end".equals(type)||allowed()){
                magicEvent(key,type,value);
                if("started".equals(type)&&canShare())magicEvent(key,"feedback","available");
            }
        }
        @Override void receive(String type,String value){
            MagicRelay source=feedback;
            if(!valid()||"pcm".equals(type))return;
            web.post(()->{
                if(!valid()||!active())return;
                boolean handoff="handoff".equals(type),status="tool-status".equals(type);
                if(status)notifyUI(type,value);
                else if(!handoff)voice.fromProvider(type,value);
                if(handoff||status||type.endsWith("Done")||type.endsWith("Delta"))report(source,type,value);
            });
        }
        void revoke(){detach();CompletableFuture<String> wait=pending;if(wait!=null)wait.cancel(false);}
        // The tool RPC waits on the Codex worker only. Never block WebRTC,
        // the UI thread or the JavaScript interface while a local view settles.
        public JSONObject exchange(String grant,JSONObject command)throws Exception {
            MagicRelay source=feedback;
            if(!valid()||!owner.equals(codex.owner())||running.get(CODEX)!=turn)return null;
            final int id=++token;
            long until=System.nanoTime()+2_000_000_000L;
            CompletableFuture<String> wait=new CompletableFuture<>();
            pending=wait;
            try{
                String data=new JSONObject().put("id",id).put("grant",grant)
                    .put("command",command==null?JSONObject.NULL:command).toString();
                if(!web.post(()->{
                    if(wait!=pending||!allowed()||!voice.started()||running.get(CODEX)!=turn||System.nanoTime()>=until){
                        wait.cancel(false);return;
                    }
                    web.evaluateJavascript("window.genieMagicLive?.("+JSONObject.quote(key)+",'request',"+JSONObject.quote(data)+")",null);
                }))return null;
                String receipt=wait.get(2,TimeUnit.SECONDS);
                if(valid()&&running.get(CODEX)==turn&&owner.equals(codex.owner())&&System.nanoTime()<until)
                {
                    JSONObject packet=new JSONObject(receipt);
                    if(packet.optBoolean("finished")&&packet.optJSONObject("result")!=null){
                        JSONObject result=packet.getJSONObject("result");
                        String effect=result.optBoolean("executed")?"executed":result.optBoolean("indicated")?"indicated":
                            result.optBoolean("applied")?"applied":"unchanged";
                        web.post(()->{if(valid())report(source,"outcome",effect);});
                    }
                    return packet;
                }
            }catch(TimeoutException|CancellationException aborted){
                web.post(()->{if(allowed())notifyUI("expired",grant);});
            }finally{pending=null;wait.cancel(false);}
            return null;
        }
    }
    private void magicEvent(String key,String type,String value){
        if(active())web.evaluateJavascript("window.genieMagicLive?.("+JSONObject.quote(key)+","+
            JSONObject.quote(type)+","+JSONObject.quote(value)+")",null);
    }
    void magicStart(String key){
        if(cat!=null){magicEvent(key,"end","busy");return;}
        if(!active()||!activity.hasWindowFocus()||!jerryHasMic()){
            magicEvent(key,"end","blocked");return;
        }
        new MagicCall(key).start();
    }
    void magicDetached(long lease){
        CatCall c=cat;
        if(c instanceof MagicCall&&c.monitor==lease)((MagicCall)c).detach();
    }
    JSONObject magicCommand(long lease,String op)throws Exception{
        CatCall c=cat;
        if(!(c instanceof MagicCall)||lease!=c.monitor)return null;
        MagicCall m=(MagicCall)c;
        if(m.feedback==null||!m.canShare())return null;
        JSONObject result=m.feedback.command(op,android.os.SystemClock.elapsedRealtime(),DeviceDev.previews(lease));
        if(result!=null&&op.startsWith("magic.tune."))m.notifyUI("profile",m.feedback.profile().toString());
        return result;
    }
    void magicReply(String key,int token,String value){
        CatCall current=cat;
        if(!(current instanceof MagicCall)||!current.key.equals(key))return;
        MagicCall session=(MagicCall)current;
        if(token==-2||token==-3){session.share(token==-2);return;}
        if(token<0){closeCat();return;}
        CompletableFuture<String> pending=session.pending;
        if(pending!=null&&session.allowed()&&token==session.token&&running.get(CODEX)==session.turn)pending.complete(value);
    }
    // Native-only launch. The Dev controller owns the foreground authorization
    // and revokes it on stop. No arbitrary model, prompt or tool crosses the UI.
    interface DevListener {
        boolean allowed();
        void event(String type,String value);
        boolean emoji(String tool,String emoji);
        boolean pairedReplies();
        boolean longHandoff();
        default boolean autoLab(){return false;}
    }
    private final class DevCall extends CatCall {
        final DevListener listener;
        DevCall(String key,DevListener listener){
            super(key,PhoneCodexProtocol.DEV_MODEL,false,"dev-live");
            this.listener=listener;
        }
        @Override boolean jerry(){return false;}
        @Override public boolean allowed(){return super.allowed()&&listener.allowed();}
        @Override void notifyUI(String type,String value){
            if("end".equals(type)||allowed())listener.event(type,value);
            else fail("blocked");
        }
        @Override void receive(String type,String value){
            if(!"handoff".equals(type)&&!"tool-status".equals(type)&&!"lab-speech".equals(type)&&!"live-request".equals(type)){super.receive(type,value);return;}
            if(valid())web.post(()->{
                if(allowed()&&voice.started()&&running.get(CODEX)==turn)listener.event(type,value);
            });
        }
        @Override void open(String sdp)throws IOException {
            adapter.live(owner,model,sdp,null,state,this::receive,new PhoneCodexProtocol.DevEmoji(){
                public boolean pairedReplies(){return listener.pairedReplies();}
                public boolean longHandoff(){return listener.longHandoff();}
                public boolean autoLab(){return listener.autoLab();}
                public boolean show(String tool,String value)throws Exception{return DevCall.this.emoji(tool,value);}
            });
        }
        // Only the stdio reader waits, with a deadline. A stale queued action
        // cannot cross a hangup, new call, account change or permission loss.
        private boolean emoji(String tool,String value)throws Exception {
            if(!valid()||!owner.equals(codex.owner()))return false;
            long until=System.nanoTime()+1_500_000_000L;
            FutureTask<Boolean> request=new FutureTask<>(()->System.nanoTime()<until&&allowed()
                &&voice.started()&&running.get(CODEX)==turn&&listener.emoji(tool,value));
            if(!web.post(request))return false;
            try{return request.get(1500,TimeUnit.MILLISECONDS);}
            finally{request.cancel(false);}
        }
    }
    // Safe to query from the bridge. Eligibility, install and account checks
    // are asynchronous after the user chooses to start.
    boolean devReady(){
        CatCall current=cat;
        return !closed&&!setup.busy()&&(current==null?!running.containsKey(CODEX):current instanceof DevCall);
    }
    // Codex v3 exposes audio and text only.
    boolean devCanVideo(){return false;}
    void devStart(String key,DevListener listener){
        if(key==null||!key.matches("[0-9a-f]{32}")||!active()||!activity.hasWindowFocus()||!listener.allowed()){
            listener.event("end","blocked");return;
        }
        if(!jerryHasMic()){listener.event("end","mic");return;}
        if(cat!=null){listener.event("end","busy");return;}
        new DevCall(key,listener).start();
    }
    void devStop(String key){
        CatCall c=cat;
        if(c instanceof DevCall&&c.key.equals(key))closeCat();
    }
    void devLabReceipt(String key,boolean hebrew){
        CatCall c=cat;
        if(!(c instanceof DevCall)||!c.key.equals(key)||!c.allowed()||!c.voice.started())return;
        try{
            workers.execute(()->{
                if(c.valid()&&running.get(CODEX)==c.turn&&c.owner.equals(codex.owner())&&c.valid())
                    if(!c.state.announceLab(hebrew))c.receive("lab-speech","rejected");
            });
        }catch(RejectedExecutionException ignored){}
    }
    void devLabAnswer(String key,String text){devResult(key,text,true);}
    void devResult(String key,String text,boolean fromLab){
        CatCall c=cat;
        if(!(c instanceof DevCall)||!c.key.equals(key)||!c.allowed()||!c.voice.started())return;
        try{
            workers.execute(()->{
                if(c.valid()&&running.get(CODEX)==c.turn&&c.owner.equals(codex.owner())&&c.valid())
                    if(!c.state.speakResult(text,fromLab)&&fromLab)c.receive("lab-speech","rejected");
            });
        }catch(RejectedExecutionException ignored){}
    }
    boolean devQuiet(String key){
        CatCall c=cat;
        return c instanceof DevCall&&c.key.equals(key)&&c.valid()&&c.voice.quietForLab();
    }
    boolean devAudio(String key,DevLiveAudio audio){
        CatCall c=cat;
        if(!(c instanceof DevCall)||!c.key.equals(key)||!c.allowed()||!c.voice.started()&&!c.continuity.resuming())return false;
        audio.apply(c.voice);
        return true;
    }
    private void liveEvent(String key,String type,String value){
        emit("window.genieJerryEvent?.("+JSONObject.quote(key)+","+JSONObject.quote(type)+","+JSONObject.quote(value)+")");
    }
    // A separate view owns this request. Never clear another component's
    // screen flag, including development mode or a playing video.
    private android.view.View awakeView;
    private void awake(boolean on){
        if(on&&awakeView==null){
            awakeView=new android.view.View(activity);
            awakeView.setKeepScreenOn(true);
            activity.addContentView(awakeView,new android.view.ViewGroup.LayoutParams(1,1));
        }else if(!on&&awakeView!=null){
            awakeView.setKeepScreenOn(false);
            if(awakeView.getParent() instanceof android.view.ViewGroup)
                ((android.view.ViewGroup)awakeView.getParent()).removeView(awakeView);
            awakeView=null;
        }
    }
    private void closeCat(){
        CatCall c=cat;
        if(c==null)return;
        cat=null;
        retire(c);
        awake(false);c.audio.close();DeviceDevCapture.jerry(false);DebugStory.voice(0);
    }
    private void retire(CatCall c){
        c.state.cancel();
        if(c instanceof MagicCall)((MagicCall)c).revoke();
        // Let the next foreground gesture start immediately. A late worker
        // may release only its own turn, never a new call or a chat.
        if(running.remove(CODEX,c.turn))changed();
        c.voice.close();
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
    private String packagedProfile()throws IOException {
        String profile=jerryPersonalized()?"jerry-profile.txt":"genie-cat.txt";
        try(java.io.InputStream in=activity.getAssets().open(profile)){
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
    @JavascriptInterface public void jerryRequestMic(){
        long epoch=pauseVersion;
        web.post(()->{
            if(active()&&epoch==pauseVersion&&activity.hasWindowFocus()&&cat==null&&!jerryHasMic()&&gesture.getAsBoolean()){
                try{activity.requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},2794);}
                catch(RuntimeException ignored){}
            }
        });
    }
    @JavascriptInterface public void jerryStartMode(String key,String model,boolean callMode){
        if(key==null||!key.matches("[0-9a-f]{32}")||!PhoneCodexProtocol.liveModel(model))return;
        final long epoch=pauseVersion;
        web.post(()->{
            if(!active()||epoch!=pauseVersion||!activity.hasWindowFocus()||!gesture.getAsBoolean()){
                liveEvent(key,"end","blocked");return;
            }
            if(!jerryHasMic()){liveEvent(key,"end","mic");return;}
            if(cat!=null){liveEvent(key,"end","busy");return;}
            new CatCall(key,model,callMode).start();
        });
    }
    @JavascriptInterface public void jerryMute(String key,boolean muted){
        web.post(()->{
            CatCall c=cat;
            if(c!=null&&c.jerry()&&c.key.equals(key)&&c.valid()&&(muted||c.allowed()))c.voice.mute(muted);
        });
    }
    @JavascriptInterface public void jerryHush(String key,boolean muted){
        web.post(()->{
            CatCall c=cat;
            if(c!=null&&c.jerry()&&c.key.equals(key)&&c.valid()&&(muted||c.allowed()))c.voice.hush(muted);
        });
    }
    @JavascriptInterface public void jerryStop(String key){
        web.post(()->{if(cat!=null&&cat.jerry()&&cat.key.equals(key))closeCat();});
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
