package io.akeyo.genie.qa;

import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.util.Arrays;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Foreground-only, local-gesture lease. Never store media, renderer text or arbitrary commands. */
final class DeviceDev {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final String[] SOURCES={"voice","mic","media"};
    private static final String[] ACTIONS={"jerry.open","jerry.close","releases.open","releases.close",
        "menu.open","menu.close","list.up","list.down","list.top","list.bottom","filter.all","filter.unread","filter.favorites","filter.groups"};
    private static final String[] ROLES={"button","header","list","input","bubble","media","panel","row","status"};
    private static final String CLOSED="{\"error\":\"inactive\"}", BUSY="{\"error\":\"busy\"}";
    private static volatile DeviceDev current;
    private static long serial;
    private static Runnable retry;
    private static GenieSurface retryOwner;
    private static int failures;
    private final long id=++serial, start=now(),until;
    private final String pair;
    private final GenieSurface owner;
    private final GenieChat host;
    private final boolean preview;
    private final boolean persistent;
    private final DeviceDevFrames frames;
    private final DeviceAudio sound;
    private final DevLabTalk talk;
    private final DevObservation observations=new DevObservation();
    private String talkState="idle";
    private DeviceDevLive quietLive;
    private final int build;
    private volatile boolean linked;
    private volatile int audioEpoch;
    private int playback,replies,level;
    private long lastSound;
    private int errors,errorLine;
    private String fault="none";
    private static long now(){return SystemClock.elapsedRealtime();}

    private DeviceDev(GenieSurface owner,boolean preview,boolean voice,boolean mic,boolean media,long until,String pair){
        this.until=until;this.pair=pair;this.persistent=until==Long.MAX_VALUE;
        this.owner=owner;this.host=(GenieChat)owner.getBaseContext();this.preview=preview;
        int selected=DeviceDevChoice.selected(owner);
        frames=persistent&&selected>=0&&(selected&DeviceDevChoice.APP)!=0?new DeviceDevFrames():null;
        build=UiUpdates.installed(owner);
        sound=new DeviceAudio(voice,mic,media);
        talk=new DevLabTalk(host,this::mayTalk,()->owner.devLive!=null,this::talkChanged);
    }
    static DevLabTalk talkFor(long lease){
        DeviceDev d=live(lease);
        return d==null?null:d.talk;
    }
    static boolean talkEnabled(GenieSurface owner){
        return owner.getSharedPreferences("phone.link",Context.MODE_PRIVATE).getBoolean("labVoiceNotes",true);
    }
    private boolean mayTalk(){
        if(!safe()||!talkEnabled(owner)||!DeviceDevChoice.unlocked(owner)||!owner.devPage.base()||
                !owner.reviewSafe()||!AppUpdates.audioIdle(host))return false;
        DeviceDevLive call=owner.devLive;
        return call==null||(call.labAudioAvailable()&&(lastSound==0||now()-lastSound>650));
    }
    private void talkChanged(String status){
        talkState=status;
        if("playing".equals(status)){
            quietLive=owner.devLive;
            if(quietLive!=null)quietLive.labPlayback(true);
        }else if(quietLive!=null){
            quietLive.labPlayback(false);quietLive=null;
        }
        if(current==this&&owner.releaseReady())
            owner.web.evaluateJavascript("window.genieDevTalk?.("+JSONObject.quote(status)+")",null);
    }
    static void setTalk(GenieSurface owner,boolean enabled){
        DeviceDev d=live(lease());
        if(d==null||d.owner!=owner||!d.safe()||!owner.devPage.base()||!d.host.consumeSmsGesture())return;
        owner.getSharedPreferences("phone.link",Context.MODE_PRIVATE).edit().putBoolean("labVoiceNotes",enabled).apply();
        if(!enabled){d.observations.reset();d.talk.stop();}
        owner.web.evaluateJavascript("window.genieDevTalk?.('settings')",null);
    }
    static void stopTalk(GenieSurface owner){
        DeviceDev d=current;
        if(d!=null&&d.owner==owner)d.talk.stop();
    }
    static boolean ready(GenieSurface s){
        SharedPreferences prefs=s.getSharedPreferences("phone.link",Context.MODE_PRIVATE);
        return s.getBaseContext() instanceof GenieChat&&!GenieSurface.synthetic()&&
            DebugStory.enabled()&&AppUpdates.development(s)&&prefs.contains("box")&&!prefs.getBoolean("paused",false);
    }
    static boolean linked(GenieSurface s){DeviceDev d=live(lease());return d!=null&&d.owner==s;}
    static boolean active(GenieSurface s){DeviceDev d=current;return d!=null&&d.owner==s;}
    static long lease(){
        DeviceDev d=current;
        return d==null||now()>=d.until?0L:d.id;
    }
    private static DeviceDev live(long id){
        DeviceDev d=current;
        return d!=null&&d.id==id&&d.linked&&lease()==id?d:null;
    }
    static GenieSurface surface(long id){
        DeviceDev d=live(id);
        return d!=null&&d.host.hasWindowFocus()&&ready(d.owner)?d.owner:null;
    }
    static boolean previews(long id){DeviceDev d=live(id);return d!=null&&d.preview;}
    private static void state(GenieSurface s,String name){
        s.web.evaluateJavascript("window.genieDeviceDevState?.('"+name+"')",null);
    }
    private void show(){
        if(current!=this||!owner.releaseReady())return;
        state(owner,linked?"active":"waiting");
        owner.web.evaluateJavascript("window.genieDeviceDevAudio?.("+sound.enabled(0)+","+sound.enabled(1)+","+sound.enabled(2)+")",null);
    }
    static void refresh(GenieSurface s){DeviceDev d=current;if(d!=null&&d.owner==s)d.show();}
    // Legacy pages retain their one-shot, 15-minute contract. A remembered
    // preview checkbox or an upgrade alone never grants ongoing sharing.
    static void start(GenieSurface s,boolean preview,boolean voice,boolean mic,boolean media){
        start(s,preview,voice,mic,media,false,false);
    }
    static void begin(GenieSurface s,boolean preview,int mask){
        boolean app=(mask&DeviceDevChoice.APP)!=0;
        if((mask&~30)!=0||app&&(mask&DeviceDevChoice.MEDIA)!=0){state(s,"blocked");return;}
        start(s,preview,(mask&2)!=0,(mask&4)!=0,(mask&8)!=0,true,app);
    }
    private static void start(GenieSurface s,boolean preview,boolean voice,boolean mic,boolean media,boolean persistent,boolean app){
        if(current!=null){refresh(s);return;}
        if(!ready(s)||!s.releaseReady()||!s.web.hasWindowFocus()||!DeviceDevChoice.unlocked(s)||DeviceDevCapture.pending((GenieChat)s.getBaseContext())||!((GenieChat)s.getBaseContext()).consumeSmsGesture()){
            state(s,"blocked");return;
        }
        DeviceDevReturn.cancel(s);
        DeviceDevReturn.remember(s,preview);
        clearRetry();failures=0;
        if(persistent)DeviceDevChoice.begin(s,(voice?2:0)|(mic?4:0)|(media?8:0)|(app?DeviceDevChoice.APP:0));
        else DeviceDevChoice.stop(s);
        continueSharing(s,preview,voice,mic,media,persistent?Long.MAX_VALUE:0,DeviceDevReturn.pair(s));
    }
    static void resume(GenieSurface s){
        if(!ready(s)||current!=null||DeviceDevCapture.pending((GenieChat)s.getBaseContext()))return;
        if(DeviceDevChoice.selected(s)>=0)DeviceDevChoice.resume(s);
        else DeviceDevReturn.resume(s);
    }
    static void restore(GenieSurface s,int mask,String pair){
        if(current!=null||DeviceDevCapture.pending((GenieChat)s.getBaseContext()))return;
        boolean record=s.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED&&
            (Build.VERSION.SDK_INT<33||s.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED)&&
            ChatNotifications.allowed(s);
        // Never replay a projection token or solicit system consent on every focus change.
        continueSharing(s,DeviceDevReturn.previews(s),(mask&2)!=0,record&&(mask&4)!=0,false,Long.MAX_VALUE,pair);
    }
    static void restoreMedia(GenieSurface s){
        DeviceDev d=current;
        if(d==null||d.owner!=s||!d.persistent||!d.linked||d.sound.enabled(2)||
           !d.safe()||!s.devPage.base()||!d.host.consumeSmsGesture())return;
        int mask=DeviceDevChoice.selected(s);
        if(mask<0||(mask&8)==0)return;
        d.finish(false);
        continueSharing(s,d.preview,(mask&2)!=0,(mask&4)!=0,true,Long.MAX_VALUE,d.pair);
    }
    static void projectionEnded(long id){
        DeviceDev d=live(id);
        if(d!=null&&d.persistent)DeviceDevChoice.disable(d.owner,DeviceDevChoice.MEDIA);
    }
    private static void clearRetry(){
        if(retry!=null)main.removeCallbacks(retry);
        retry=null;retryOwner=null;
    }
    private static void retry(GenieSurface s){
        if(!ready(s)||!s.releaseReady()||!s.web.hasWindowFocus()||DeviceDevChoice.selected(s)<0)return;
        clearRetry();
        state(s,"reconnecting");
        retryOwner=s;
        retry=()->{if(retryOwner==s){clearRetry();DeviceDevChoice.resume(s);}};
        main.postDelayed(retry,Math.min(10000,500L<<Math.min(5,failures++)));
    }
    static void interrupted(GenieChat host){
        if(host.surface==null)return;
        DeviceDev d=current;
        if(d!=null&&d.host==host)d.finish(true);
        else{state(host.surface,"blocked");retry(host.surface);}
    }
    static void suspend(GenieSurface s){
        DevLiveReturn.cancel(s,null);
        if(retryOwner==s)clearRetry();
        DeviceDev d=current;
        if(d!=null&&d.owner==s)d.finish(false);
    }
    static void continueSharing(GenieSurface s,boolean preview,boolean voice,boolean mic,boolean media,long until,String pair){
        GenieChat host=(GenieChat)s.getBaseContext();
        clearRetry();state(s,"authorizing");
        DeviceDevCapture.request(host,mic,media,()->{
            if(current!=null||!ready(s)||!s.releaseReady()||!host.hasWindowFocus()||
                    !DeviceDevChoice.unlocked(s)||pair.isEmpty()||!pair.equals(DeviceDevReturn.pair(s))||
                    (until==Long.MAX_VALUE?DeviceDevChoice.selected(s)<0:until>0&&(now()>=until||!AppUpdates.enabled(s)))){
                DeviceDevCapture.stop(host);state(s,"blocked");return;
            }
            DeviceDev d=new DeviceDev(s,preview,voice,mic,media,until>0?until:now()+900000,pair);
            current=d;d.show();DeviceDevStream.changed();main.postDelayed(d.check,500);
        });
    }
    private final Runnable check=new Runnable(){
        @Override public void run(){
            if(current!=DeviceDev.this)return;
            if(lease()!=id||!host.hasWindowFocus()||!DeviceDevChoice.unlocked(owner)||!ready(owner)||!pair.equals(DeviceDevReturn.pair(owner))||(!linked&&now()-start>12000)){
                finish(!linked);return;
            }
            sound.expire();main.postDelayed(this,500);
        }
    };
    static void connected(long id,boolean online){
        main.post(()->{
            DeviceDev d=current;if(d==null||d.id!=id)return;
            if(!online||lease()!=id||!d.host.hasWindowFocus()||!DeviceDevChoice.unlocked(d.owner)||!ready(d.owner)||!d.pair.equals(DeviceDevReturn.pair(d.owner))){d.finish(true);return;}
            failures=0;d.linked=true;DeviceDevCapture.start(d.host,id);d.show();
            DevLiveReturn.connected(d.owner,id);
        });
    }
    static boolean canUpdate(GenieSurface s){
        DeviceDev d=current;
        return d==null||d.owner==s&&(d.linked||d.persistent)&&s.devPage.base();
    }
    static void handoff(GenieSurface s,int target,boolean page){
        DeviceDev d=current;
        if(d==null||d.owner!=s||(!d.linked&&!d.persistent)||lease()!=d.id||!d.pair.equals(DeviceDevReturn.pair(s)))return;
        int mask=(d.preview?1:0)|(d.sound.enabled(0)?2:0)|(d.sound.enabled(1)?4:0)|(d.sound.enabled(2)?8:0);
        if(!d.persistent)DeviceDevReturn.arm(s,target,page,d.until,mask);
        else d.host.outgoingLive=DevLiveReturn.capture(s,target,page);
        d.finish(false);
    }
    static void stop(GenieChat host){
        if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->stop(host));return;}
        clearRetry();DeviceDevChoice.stop(host);DeviceDevReturn.cancel(host);
        host.outgoingLive=null;
        if(host.surface!=null)DevLiveReturn.cancel(host.surface,null);
        DeviceDev d=current;
        if(d!=null&&d.host==host)d.finish(false);
        else{DeviceDevCapture.stop(host);if(host.surface!=null)state(host.surface,"off");}
    }
    static void stop(GenieSurface s){
        if(s.getBaseContext() instanceof GenieChat&&((GenieChat)s.getBaseContext()).surface==s)
            stop((GenieChat)s.getBaseContext());
    }
    private void finish(boolean failed){
        if(current!=this)return;
        // A fresh install may need several attempts to reconnect initially.
        // Once linked, even a brief interruption revokes the pending countdown.
        if(linked||!failed)DevLiveReturn.cancel(owner,null);
        current=null;linked=false;main.removeCallbacks(check);talk.stop();sound.close();
        owner.magicDetached(id);
        DeviceDevLive.end(owner,null);
        DeviceDevCapture.stop(host);DeviceDevStream.changed();
        state(owner,failed?"blocked":"off");DeviceDevPage.stop(id,owner);
        if(failed&&persistent)retry(owner);
    }
    static void disable(GenieSurface s,String source){
        DeviceDev d=current;if(d==null||d.owner!=s)return;
        int i=index(SOURCES,source);if(i<0)return;
        if(d.persistent)DeviceDevChoice.disable(s,2<<i);
        d.sound.disable(i);d.audioEpoch++;DeviceDevCapture.disable(source);d.show();
    }
    static boolean allow(long id,String source){
        DeviceDev d=live(id);int i=index(SOURCES,source);
        return d!=null&&i>=0&&d.sound.enabled(i);
    }
    static void unavailable(long id,String source){
        DeviceDev d=live(id);int i=index(SOURCES,source);
        if(d==null||i<0)return;
        d.sound.disable(i);d.audioEpoch++;main.post(d::show);
    }
    static void samples(long id,String source,byte[] bytes,int length,int rate,int channels){
        DeviceDev d=live(id);if(d==null)return;
        int i=index(SOURCES,source);if(i>=0)d.sound.append(i,bytes,length,rate,channels);
    }
    // Do not forward console text, URLs, user values or stack traces.
    static void scriptError(GenieSurface s,int line,String message){
        DeviceDev d=current;
        if(d==null||!d.linked||d.owner!=s)return;
        d.errors++;
        d.errorLine=line>0&&line<500000?line:0;
        String label="console";
        if(message!=null){
            if(message.startsWith("Uncaught TypeError"))label="type";
            else if(message.startsWith("Uncaught ReferenceError"))label="reference";
            else if(message.startsWith("Uncaught SyntaxError"))label="syntax";
            else if(message.startsWith("Uncaught (in promise)"))label="promise";
            else if(message.startsWith("Failed to load resource"))label="resource";
            else if(message.startsWith("Refused to "))label="policy";
        }
        d.fault=(DeviceDevPage.loading(s)?"reload-":"page-")+label;
    }
    private String devLive="idle",devFault="none";
    private int devAttempt,devStep;
    private long lastBulletin;
    static void observe(GenieSurface owner,long id,String kind,String target){
        DeviceDev d=live(id);
        if(d==null||d.owner!=owner||!d.safe()||!owner.devPage.base()||
           !DeviceDevChoice.unlocked(owner)||!owner.reviewSafe())return;
        DevObservation.Fact fact=d.observations.record(kind,target,now());
        DeviceDevLive call=owner.devLive;
        if(fact!=null&&call!=null&&!"playing".equals(d.talkState))
            call.observation(d.observations,fact);
    }
    static void clearObservations(GenieSurface owner){
        DeviceDev d=current;
        if(d!=null&&d.owner==owner)d.observations.reset();
    }
    static void liveTap(GenieSurface owner,String label){
        DeviceDev d=current;
        if(d==null||d.owner!=owner||!d.linked||!owner.releaseReady()||!owner.devPage.base())return;
        if("attempt".equals(label)){
            d.devAttempt++;
            reportLive(d.id,"attempt","none");
        }else if("blocked".equals(label))reportLive(d.id,"blocked","blocked");
        else if("timeout".equals(label))reportLive(d.id,"failed","timeout");
    }
    static void reportLive(long lease,String phase,String fault){
        DeviceDev d=live(lease);
        if(d==null)return;
        if("ended".equals(phase)&&"failed".equals(d.devLive))return;
        d.devStep++;d.devLive=phase;
        d.devFault=fault;
    }
    static void signal(String type,String value){
        DeviceDev d=current;if(d==null||!d.linked)return;
        if("assistantDone".equals(type))d.replies++;
        if("level".equals(type)){
            try{d.level=Math.max(0,Math.min(100,Integer.parseInt(value)));}catch(NumberFormatException ignored){return;}
            if(d.level>0){d.lastSound=now();d.playback++;}
        }
    }
    private static int index(String[] list,String value){
        for(int i=0;i<list.length;i++)if(list[i].equals(value))return i;
        return -1;
    }
    private static final class View {
        final JSONObject data;
        final Bitmap art;
        View(JSONObject data,Bitmap art){this.data=data;this.art=art;}
    }
    // Dispatch only named, reversible navigation. No touch injection, scripts, clipboard or text input.
    static String handle(long id,String op){
        DeviceDev d=live(id);if(d==null)return CLOSED;
        try{
            if(op.equals("audio")||op.startsWith("audio.")){
                int source=op.equals("audio")?-1:index(SOURCES,op.substring(6));
                if(source<0&&!op.equals("audio"))return CLOSED;
                int epoch=d.audioEpoch;
                if(source>=0&&!d.sound.enabled(source))return CLOSED;
                String json=d.sound.take(source).toString();
                return live(id)==d&&epoch==d.audioEpoch?json:CLOSED;
            }
            CompletableFuture<View> reply=new CompletableFuture<>();
            long deadline=now()+1300;
            main.post(()->{
                if(reply.isDone()||now()>deadline||surface(id)!=d.owner){reply.complete(null);return;}
                if("stop".equals(op)){stop(d.host);reply.complete(null);return;}
                if(!d.owner.releaseReady()||DeviceDevPage.loading(d.owner)){reply.complete(null);return;}
                if(op.startsWith("magic.")){
                    try{
                        JSONObject result=d.owner.magicCommand(id,op);
                        reply.complete(result==null?null:new View(result,null));
                    }catch(Exception invalid){reply.complete(null);}
                }else if(op.startsWith("talk.play.")||op.equals("talk.stop")){
                    try{
                        boolean ok;
                        if(op.equals("talk.stop")){d.talk.stop();ok=true;}
                        else ok=d.talk.play(op.substring("talk.play.".length()));
                        reply.complete(new View(new JSONObject().put("ok",ok),null));
                    }catch(Exception e){d.talk.stop();reply.complete(null);}
                }else if(op.startsWith("bulletin.")){
                    String line=DevBulletin.decode(op);
                    // Reserved delivery status on the existing authenticated notice channel.
                    // Never display the request id or turn a notice into a reply.
                    final String delivered="Lab received #";
                    if(line.startsWith(delivered)){
                        try{
                            DeviceDevLive call=d.owner.devLive;
                            boolean ok=call!=null&&call.received(id,line.substring(delivered.length()));
                            reply.complete(new View(new JSONObject().put("ok",ok),null));
                        }catch(Exception e){reply.complete(null);}
                        return;
                    }
                    if(line.isEmpty()||!d.owner.devPage.base()||d.lastBulletin>0&&now()-d.lastBulletin<800){
                        reply.complete(null);return;
                    }
                    d.lastBulletin=now();
                    d.owner.web.evaluateJavascript("window.genieDevBulletin?.("+JSONObject.quote(line)+")",v->{
                        try{
                            boolean ok=live(id)==d&&"true".equals(v);
                            reply.complete(new View(new JSONObject().put("ok",ok),null));
                        }catch(Exception e){reply.complete(null);}
                    });
                }else if("lab.poll".equals(op)||op.startsWith("emoji.")||"handoff.poll".equals(op)||"handoff.extended".equals(op)||op.startsWith("respond.")||op.startsWith("readout.")||"caption.poll".equals(op)||"caption.live".equals(op)||op.startsWith("caption.ack.")||op.startsWith("caption.live.ack.")){
                    try{
                        DeviceDevLive call=d.owner.devLive;
                        JSONObject data=call!=null?call.command(id,op):(("lab.poll".equals(op)||"handoff.poll".equals(op)||"handoff.extended".equals(op)||"caption.poll".equals(op)||"caption.live".equals(op))?
                            new JSONObject().put("ok",true):new JSONObject().put("error","stale"));
                        reply.complete(new View(data,null));
                    }catch(Exception failure){reply.complete(null);}
                }else if(index(ACTIONS,op)>=0){
                    d.owner.web.evaluateJavascript("window.genieDeviceDevAct?.('"+op+"')",v->{
                        try{reply.complete(new View(new JSONObject().put("ok","true".equals(v)),null));}
                        catch(Exception e){reply.complete(null);}
                    });
                }else if("inspect".equals(op)||"frame".equals(op))d.inspect(reply,"frame".equals(op),null);
                else reply.complete(null);
            });
            View view;
            try{view=reply.get(1400,TimeUnit.MILLISECONDS);}
            catch(Exception e){reply.cancel(false);return "{\"error\":\"timeout\"}";}
            if(view==null)return live(id)==d?BUSY:CLOSED;
            if(view.art!=null){
                try{
                    if(live(id)!=d)return CLOSED;
                    ByteArrayOutputStream out=new ByteArrayOutputStream();
                    // Compression stays off the UI thread. Never exceed the wire budget.
                    for(int quality=78;quality>=42;quality-=18){
                        out.reset();
                        if(live(id)!=d||!view.art.compress(Bitmap.CompressFormat.JPEG,quality,out))break;
                        if(out.size()<128000){
                            view.data.put("format","jpeg").put("image",Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP));
                            break;
                        }
                    }
                }finally{view.art.recycle();}
            }
            return live(id)==d?view.data.toString():CLOSED;
        }catch(Exception ignored){return "{\"error\":\"failed\"}";}
    }
    private boolean safe(){return surface(id)==owner&&owner.releaseReady()&&!DeviceDevPage.loading(owner);}
    private void inspect(CompletableFuture<View> reply,boolean frame,String expected){
        if(reply.isDone()||!safe()){reply.complete(null);return;}
        WebView web=owner.web;
        web.evaluateJavascript("window.genieDeviceDevInspect?.()",raw->{
            try{
                if(reply.isDone()||!safe()||raw==null||raw.length()>8192){reply.complete(null);return;}
                JSONObject data=project(new JSONObject((String)new JSONTokener(raw).nextValue()));
                if(frame&&data.optJSONArray("rect")!=null){
                    if(frames!=null){
                        frames.request(host,web,()->!reply.isDone()&&safe(),art->{
                            if(!reply.complete(new View(data,art))&&art!=null)art.recycle();
                        });
                        return;
                    }
                    if(expected==null){
                        web.postVisualStateCallback(id,new WebView.VisualStateCallback(){
                            public void onComplete(long ignored){inspect(reply,true,raw);}
                        });
                        return;
                    }
                    if(raw.equals(expected)){
                        Bitmap art=crop(web,data);
                        if(!reply.complete(new View(data,art))&&art!=null)art.recycle();
                        return;
                    }
                }
                reply.complete(new View(data,null));
            }catch(Exception ignored){reply.complete(null);}
        });
    }
    private static JSONArray box(JSONArray in,int offset)throws Exception{
        JSONArray out=new JSONArray();
        for(int i=0;i<4;i++){
            int v=in.getInt(i+offset);
            if(v<0||v>65535)throw new IllegalArgumentException();
            out.put(v);
        }
        return out;
    }
    private JSONObject project(JSONObject raw)throws Exception{
        JSONObject out=new JSONObject();
        String screen=raw.getString("screen"),phase=raw.getString("phase");
        if(!Arrays.asList("inbox","releases","jerry","other","menu").contains(screen)||
           !Arrays.asList("idle","preview","setup","waiting","active").contains(phase))throw new IllegalArgumentException();
        out.put("screen",screen).put("phase",phase).put("width",raw.getInt("width")).put("height",raw.getInt("height"));
        if("inbox".equals(screen)){
            String filter=raw.optString("filter");
            if(Arrays.asList("all","unread","groups","favorites","other").contains(filter))
                out.put("filter",filter);
            out.put("scrollMax",Math.max(0,raw.optInt("scrollMax"))).put("scrollY",Math.max(0,raw.optInt("scrollY")));
        }
        out.put("rect",JSONObject.NULL);
        if(frames!=null){
            int w=out.getInt("width"),h=out.getInt("height");
            if(Boolean.TRUE.equals(raw.opt("appFrame"))&&w>0&&h>0&&w<=16384&&h<=16384)
                out.put("rect",new JSONArray().put(0).put(0).put(w).put(h));
        }else if(screen.equals("jerry")&&!phase.equals("setup")&&!phase.equals("idle")&&raw.optJSONArray("rect")!=null)
            out.put("rect",box(raw.getJSONArray("rect"),0));
        JSONArray nodes=new JSONArray(),actions=new JSONArray();
        JSONArray list=raw.getJSONArray("nodes");
        for(int i=0;i<Math.min(40,list.length());i++){
            JSONArray row=list.getJSONArray(i);
            String role=row.getString(0);
            if(index(ROLES,role)<0)continue;
            JSONArray coords=box(row,1),node=new JSONArray().put(role);
            for(int j=0;j<4;j++)node.put(coords.getInt(j));
            nodes.put(node);
        }
        list=raw.getJSONArray("actions");
        for(int i=0;i<list.length()&&i<ACTIONS.length;i++)if(index(ACTIONS,list.getString(i))>=0)actions.put(list.getString(i));
        out.put("nodes",nodes).put("actions",actions).put("build",build).put("ui",Math.max(build,owner.currentPage()));
        DeviceDevLive voice=owner.devLive;
        out.put("magicRelay",true);
        out.put("labTalk",talkEnabled(owner)).put("devTalk",talkEnabled(owner)?talkState:"disabled");
        out.put("readout",voice!=null&&voice.canReadout()).put("captions",true).put("liveCaptions",true).put("handoff",true).put("longHandoff",true).put("devRoute",voice==null?"unknown":voice.route)
            .put("devLabSource",voice==null?"none":voice.labSource)
            .put("devLabSpeech",voice==null?"idle":voice.labSpeech)
            .put("devTool",voice==null?"idle":voice.toolPhase)
            .put("devHandoff",voice==null?"idle":voice.handoffPhase);
        out.put("lab",true).put("devLive",devLive).put("devFault",devFault)
           .put("bulletin",true).put("devAttempt",devAttempt).put("devStep",devStep);
        out.put("playback",playback).put("rx",replies).put("level",level).put("seconds",(now()-start)/1000)
            .put("age",lastSound==0?-1:now()-lastSound);
        DevObservation.Fact fact=observations.current(now());
        if(fact!=null&&Boolean.TRUE.equals(raw.opt("observationSafe"))&&owner.devPage.base()&&owner.reviewSafe()&&DeviceDevChoice.unlocked(owner))
            out.put("observation",new JSONObject().put("seq",fact.seq).put("kind",fact.kind).put("target",fact.target));
        out.put("errors",errors).put("errorLine",errorLine).put("fault",fault);
        for(int i=0;i<SOURCES.length;i++)out.put(SOURCES[i],sound.enabled(i));
        return out;
    }
    private static Bitmap crop(WebView web,JSONObject data)throws Exception{
        JSONArray r=data.getJSONArray("rect");
        int w=data.getInt("width"),h=data.getInt("height"),x=r.getInt(0),y=r.getInt(1),rw=r.getInt(2),rh=r.getInt(3);
        if(w<1||h<1||rw<1||rh<1||x+rw>w||y+rh>h||web.getScrollY()!=0||web.getScrollX()!=0)return null;
        float scale=(float)web.getWidth()/w;
        if(scale<=0||Math.abs(scale*h-web.getHeight())>3)return null;
        float factor=Math.min(scale,640f/Math.max(rw,rh));
        int bw=(int)(factor*rw),bh=(int)(factor*rh);
        if(bw<1||bh<1)return null;
        Bitmap result=Bitmap.createBitmap(bw,bh,Bitmap.Config.RGB_565);
        Canvas c=new Canvas(result);
        c.scale(factor/scale,factor/scale);c.translate(-x*scale,-y*scale);web.draw(c);
        return result;
    }
}
