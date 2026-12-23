package io.akeyo.genie.qa;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.webkit.WebView;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** The only recorder entry point for the bundled Android Calls view. */
final class CallRec {
    static final int PERMISSION=512,PICK=513;
    private final GenieChat host;
    private final WebView web;
    private final BooleanSupplier visible;
    private final CallRecLibrary library;
    final CallRecMedia media=new CallRecMedia();
    private final ThreadPoolExecutor io=new ThreadPoolExecutor(0,1,12,TimeUnit.SECONDS,new ArrayBlockingQueue<>(8));
    private final Handler main=new Handler(Looper.getMainLooper());
    private volatile boolean destroyed;
    private JSONObject picker,waiting;
    private long requestedAt;
    private boolean permissionResult;
    private WhatsApp.Sound expected;
    CallRec(GenieChat host,WebView web,BooleanSupplier visible){
        this.host=host;this.web=web;this.visible=visible;
        library=new CallRecLibrary(host.getNoBackupFilesDir());
    }
    private boolean active(){
        return !destroyed&&visible.getAsBoolean()&&!host.isFinishing()&&!host.isDestroyed()&&
            !host.getSystemService(KeyguardManager.class).isDeviceLocked();
    }
    private static JSONObject success()throws JSONException{return new JSONObject().put("ok",true);}
    private JSONObject status()throws JSONException{return success().put("capture",CallRecCapture.status(host));}
    private void send(int key,JSONObject data){
        if(destroyed)return;
        // Encode as JSON, never interpolate a user title or note as script.
        String text=JSONObject.quote(data.toString()).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
        main.post(()->{
            if(!destroyed&&"https://appassets.androidplatform.net/index.html".equals(web.getUrl()))
                web.evaluateJavascript("window.genieCallRec?.("+key+",JSON.parse("+text+"))",null);
        });
    }
    private void problem(int key,String error){
        try{send(key,new JSONObject().put("ok",false).put("error",error));}catch(JSONException ignored){}
    }
    private String code(Exception failure){
        if(failure instanceof IOException&&Arrays.asList("invalid","storage","large","missing").contains(failure.getMessage()))
            return failure.getMessage();
        return "invalid";
    }
    private void submit(int key,Runnable task){
        try{io.execute(task);}catch(RejectedExecutionException busy){problem(key,"busy");}
    }
    void request(String raw){
        JSONObject q;
        try{q=new JSONObject(raw);}catch(JSONException invalid){return;}
        int key=q.optInt("request");
        if(key<1||destroyed)return;
        String op=q.optString("op");
        if(!active()){problem(key,"unavailable");return;}
        try{
            if("status".equals(op)){send(key,status());return;}
            if("list".equals(op)){
                web.evaluateJavascript("window.genieRecVisible?.()===true",ok->{
                    if("true".equals(ok)&&active())submit(key,()->read(q,key));
                    else problem(key,"cancelled");
                });
                return;
            }
            if(!host.consumeSmsGesture()){problem(key,"permission");return;}
            switch(op){
                case "start":case "waStart":
                    if(waiting!=null||picker!=null){problem(key,"busy");return;}
                    begin(q);return;
                case "stop":
                    if(q.has("callId")){
                        WhatsApp.Sound owner=WhatsApp.Sound.matching(q.optString("callId"));
                        if(owner==null){problem(key,"cancelled");return;}
                        owner.excludeRecording();
                        CallRecCapture.stopWhatsApp(owner);
                    }else CallRecCapture.stop(host);
                    send(key,status());return;
                case "settings":
                    host.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package",host.getPackageName(),null)));
                    send(key,success());return;
                case "import":
                    if(picker!=null||waiting!=null){problem(key,"busy");return;}
                    picker=q;
                    host.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
                        .putExtra(Intent.EXTRA_LOCAL_ONLY,true).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true),PICK);
                    return;
                case "share":case "play":case "edit":case "delete":
                    submit(key,()->read(q,key));return;
                default:problem(key,"invalid");
            }
        }catch(Exception unavailable){
            if(picker==q)picker=null;
            if(waiting==q){waiting=null;expected=null;}
            problem(key,"unavailable");
        }
    }
    private void begin(JSONObject q){
        boolean wa="waStart".equals(q.optString("op"));
        if(q.has("persistent")&&(!Boolean.TRUE.equals(q.opt("persistent"))||!Boolean.TRUE.equals(q.opt("repeat")))||
           q.has("repeat")&&(!(q.opt("repeat") instanceof Boolean)||
           q.optBoolean("repeat")&&(wa||!Boolean.TRUE.equals(q.opt("nextCall"))))){
            problem(q.optInt("request"),"invalid");return;
        }
        WhatsApp.Sound sound=wa?WhatsApp.Sound.recordable(q.optString("callId","")):null;
        if(wa&&sound==null){problem(q.optInt("request"),"unavailable");return;}
        if(!wa&&WhatsApp.Sound.talking()){problem(q.optInt("request"),"busy");return;}
        ArrayList<String> need=new ArrayList<>();
        need.add(Manifest.permission.RECORD_AUDIO);
        if(!wa&&q.optBoolean("nextCall")&&(!q.optBoolean("persistent")||CallRecCapture.hasPhone(host)))need.add(Manifest.permission.READ_PHONE_STATE);
        if(Build.VERSION.SDK_INT>=33)need.add(Manifest.permission.POST_NOTIFICATIONS);
        need.removeIf(p->host.checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED);
        requestedAt=SystemClock.elapsedRealtime();
        if(need.isEmpty()){start(q,sound);return;}
        expected=sound;waiting=q;permissionResult=false;
        host.requestPermissions(need.toArray(new String[0]),PERMISSION);
    }
    void permissions(){permissionResult=true;focused();}
    void focused(){
        if(waiting==null||!permissionResult||destroyed||!host.hasWindowFocus()||!visible.getAsBoolean())return;
        JSONObject q=waiting;WhatsApp.Sound sound=expected;
        waiting=null;expected=null;permissionResult=false;
        start(q,sound);
    }
    private void start(JSONObject q,WhatsApp.Sound sound){
        int key=q.optInt("request");
        boolean repeat=Boolean.TRUE.equals(q.opt("repeat"));
        boolean persistent=Boolean.TRUE.equals(q.opt("persistent"));
        String check=sound==null?"window.genieRecVisible?.()===true":"document.querySelector('.waCallScreen .waRec')!=null";
        // Permission sheets can outlive the original prompt. The repeated mode
        // must still be selected in the visible Calls screen at handoff.
        if(persistent)check+="&&!!document.querySelector('.crConsent[data-repeat=true][data-persistent=true]')?.getClientRects().length";
        else if(repeat)check+="&&!!document.querySelector('.crPrompt[data-repeat=true]')?.getClientRects().length";
        long at=requestedAt;
        web.evaluateJavascript(check,ok->{
            if(!"true".equals(ok)||!active()||!host.hasWindowFocus()||SystemClock.elapsedRealtime()-at>60000||
               (sound==null?WhatsApp.Sound.talking():sound!=WhatsApp.Sound.recordable(q.optString("callId")))){
                problem(key,"cancelled");return;
            }
            String error=persistent?CallRecCapture.enable(host):sound==null?CallRecCapture.start(host,q.optBoolean("nextCall"),repeat):
                CallRecCapture.startWhatsApp(host,sound,q.optString("title",""));
            if(!error.isEmpty()){problem(key,error);return;}
            if(sound!=null&&sound!=WhatsApp.Sound.recordable(q.optString("callId"))){
                CallRecCapture.stopWhatsApp(sound);problem(key,"cancelled");return;
            }
            if(sound!=null)sound.resumeRecording();
            try{send(key,status());}catch(JSONException bad){problem(key,"unavailable");}
        });
    }
    void chosen(int result,Intent data){
        JSONObject q=picker;picker=null;
        if(q==null||destroyed)return;
        int key=q.optInt("request");
        if(result!=Activity.RESULT_OK||data==null){problem(key,"cancelled");return;}
        Set<Uri> files=new LinkedHashSet<>();
        ClipData clip=data.getClipData();
        if(clip!=null){
            if(clip.getItemCount()>CallRecLibrary.MAX_IMPORT){problem(key,"large");return;}
            for(int i=0;i<clip.getItemCount();i++)files.add(clip.getItemAt(i).getUri());
        }else if(data.getData()!=null)files.add(data.getData());
        if(files.isEmpty()){problem(key,"invalid");return;}
        String title=q.optString("title","").trim();
        submit(key,()->{
            int count=0;String last="invalid";
            for(Uri uri:files){
                if(destroyed)return;
                try{CallRecMedia.importOne(host,library,uri,title);count++;}
                catch(Exception e){last=code(e);}
            }
            if(count==0){problem(key,last);return;}
            try{send(key,success().put("count",count).put("skipped",files.size()-count));}
            catch(JSONException invalid){problem(key,"invalid");}
        });
    }
    private static JSONObject item(CallRecLibrary.Item e)throws JSONException{
        return new JSONObject().put("id",e.id).put("at",e.at).put("duration",e.ms/1000d).put("bytes",e.file.length())
            .put("starred",e.starred).put("source",e.source).put("title",e.title).put("note",e.note)
            .put("silent",e.silent).put("imported",e.imported)
            .put("recordingKey","whatsapp".equals(e.source)?e.recordingKey:"");
    }
    private void read(JSONObject q,int key){
        if(destroyed)return;
        try{
            String op=q.getString("op");
            if("list".equals(op)){
                CallRecCapture.recover(host);
                List<CallRecLibrary.Item> list=library.search(q.optString("query",""),q.optBoolean("starred"),q.optString("sort"));
                int from=Math.min(list.size(),Math.max(0,q.optInt("offset")));
                JSONArray page=new JSONArray();
                for(int i=from;i<Math.min(from+CallRecLibrary.PAGE,list.size());i++)page.put(item(list.get(i)));
                JSONObject response=status().put("items",page).put("total",list.size());
                // Match the visible calls even if their clips are outside the first
                // library page. Keep the bridge reply bounded and omit private notes.
                JSONArray links=q.optJSONArray("links");
                if(links!=null&&from==0){
                    Set<String> wanted=new HashSet<>();
                    for(int i=0;i<Math.min(150,links.length());i++){
                        String k=links.optString(i);
                        if(k.matches("[0-9a-f]{64}"))wanted.add(k);
                    }
                    JSONArray linked=new JSONArray();
                    for(CallRecLibrary.Item e:list){
                        if(wanted.isEmpty())break;
                        if("whatsapp".equals(e.source)&&wanted.remove(e.recordingKey)){
                            JSONObject match=item(e);match.remove("note");linked.put(match);
                        }
                    }
                    response.put("linked",linked);
                }
                send(key,response);return;
            }
            CallRecLibrary.Item e=library.get(q.getString("id"));
            switch(op){
                case "edit":
                    e.edit(q.optString("title",e.title),q.optString("note",e.note),q.optBoolean("starred",e.starred));
                    library.save(e);send(key,success().put("item",item(e)));break;
                case "delete":
                    media.clear(e.id);library.remove(e);send(key,success());break;
                case "play":
                    if(!CallRecCapture.playbackAllowed()){problem(key,"busy");return;}
                    send(key,success().put("url",media.select(e)));break;
                case "share":
                    main.post(()->{
                        if(!active()){problem(key,"cancelled");return;}
                        try{CallRecShare.offer(host,e);send(key,success());}
                        catch(Exception unavailable){problem(key,"unavailable");}
                    });break;
                default:problem(key,"invalid");
            }
        }catch(Exception bad){problem(key,code(bad));}
    }
    void destroy(){
        destroyed=true;waiting=picker=null;expected=null;io.shutdownNow();media.clear(null);
    }
}
