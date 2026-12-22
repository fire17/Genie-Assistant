package io.akeyo.genie.qa;

import android.content.Context;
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
    private final long id=++serial, start=now(),until;
    private final String pair;
    private final GenieSurface owner;
    private final GenieChat host;
    private final boolean preview;
    private final DeviceAudio sound;
    private final int build;
    private volatile boolean linked;
    private volatile int audioEpoch;
    private int playback,replies,level;
    private long lastSound;
    private int errors,errorLine;
    private String fault="none";
    private static long now(){return SystemClock.elapsedRealtime();}

    private DeviceDev(GenieSurface owner,boolean preview,boolean voice,boolean mic,boolean media,long until,String pair){
        this.until=until;this.pair=pair;
        this.owner=owner;this.host=(GenieChat)owner.getBaseContext();this.preview=preview;
        build=UiUpdates.installed(owner);
        sound=new DeviceAudio(voice,mic,media);
    }
    static boolean ready(GenieSurface s){
        SharedPreferences prefs=s.getSharedPreferences("phone.link",Context.MODE_PRIVATE);
        return s.getBaseContext() instanceof GenieChat&&!GenieSurface.synthetic()&&
            DebugStory.enabled()&&AppUpdates.development(s)&&prefs.contains("box")&&!prefs.getBoolean("paused",false);
    }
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
    static void start(GenieSurface s,boolean preview,boolean voice,boolean mic,boolean media){
        if(current!=null){refresh(s);return;}
        if(!ready(s)||!s.releaseReady()||!s.web.hasWindowFocus()||!((GenieChat)s.getBaseContext()).consumeSmsGesture()){
            state(s,"blocked");return;
        }
        DeviceDevReturn.cancel(s);
        DeviceDevReturn.remember(s,preview);
        continueSharing(s,preview,voice,mic,media,0,DeviceDevReturn.pair(s));
    }
    static void continueSharing(GenieSurface s,boolean preview,boolean voice,boolean mic,boolean media,long until,String pair){
        GenieChat host=(GenieChat)s.getBaseContext();
        state(s,"authorizing");
        DeviceDevCapture.request(host,mic,media,()->{
            if(current!=null||!ready(s)||!s.releaseReady()||!host.hasWindowFocus()||
                    pair.isEmpty()||!pair.equals(DeviceDevReturn.pair(s))||until>0&&(now()>=until||!AppUpdates.enabled(s))){
                DeviceDevCapture.stop(host);state(s,"blocked");return;
            }
            DeviceDev d=new DeviceDev(s,preview,voice,mic,media,until>0?until:now()+900000,pair);
            current=d;d.show();DeviceDevStream.changed();main.postDelayed(d.check,500);
        });
    }
    private final Runnable check=new Runnable(){
        @Override public void run(){
            if(current!=DeviceDev.this)return;
            if(lease()!=id||!host.hasWindowFocus()||!ready(owner)||!pair.equals(DeviceDevReturn.pair(owner))||(!linked&&now()-start>12000)){
                finish(!linked);return;
            }
            sound.expire();main.postDelayed(this,500);
        }
    };
    static void connected(long id,boolean online){
        main.post(()->{
            DeviceDev d=current;if(d==null||d.id!=id)return;
            if(!online||lease()!=id||!d.host.hasWindowFocus()||!ready(d.owner)){d.finish(true);return;}
            d.linked=true;DeviceDevCapture.start(d.host,id);d.show();
        });
    }
    static boolean canUpdate(GenieSurface s){
        DeviceDev d=current;
        return d==null||d.owner==s&&d.linked&&s.devPage.base();
    }
    static void handoff(GenieSurface s,int target,boolean page){
        DeviceDev d=current;
        if(d==null||d.owner!=s||!d.linked||lease()!=d.id||!d.pair.equals(DeviceDevReturn.pair(s)))return;
        int mask=(d.preview?1:0)|(d.sound.enabled(0)?2:0)|(d.sound.enabled(1)?4:0)|(d.sound.enabled(2)?8:0);
        DeviceDevReturn.arm(s,target,page,d.until,mask);
        d.finish(false);
    }
    static void stop(GenieChat host){
        if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->stop(host));return;}
        DeviceDevReturn.cancel(host);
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
        current=null;linked=false;main.removeCallbacks(check);sound.close();
        DeviceDevCapture.stop(host);DeviceDevStream.changed();
        state(owner,failed?"blocked":"off");DeviceDevPage.stop(id,owner);
    }
    static void disable(GenieSurface s,String source){
        DeviceDev d=current;if(d==null||d.owner!=s)return;
        int i=index(SOURCES,source);if(i<0)return;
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
                if("stop".equals(op)){d.finish(false);reply.complete(null);return;}
                if(!d.owner.releaseReady()||DeviceDevPage.loading(d.owner)){reply.complete(null);return;}
                if(index(ACTIONS,op)>=0){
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
                    if(view.art.compress(Bitmap.CompressFormat.JPEG,78,out)&&out.size()<128000)
                        view.data.put("format","jpeg").put("image",Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP));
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
        if(screen.equals("jerry")&&!phase.equals("setup")&&!phase.equals("idle")&&raw.optJSONArray("rect")!=null)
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
        out.put("playback",playback).put("rx",replies).put("level",level).put("seconds",(now()-start)/1000)
            .put("age",lastSound==0?-1:now()-lastSound);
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
