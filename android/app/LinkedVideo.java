package io.akeyo.genie.qa;

import android.content.Context;
import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import org.json.JSONObject;

/** One app-local operation per request. The player sees only revocable, same-origin handles. */
final class LinkedVideo {
    private final Context context;
    final VideoStream streams;
    private final VideoEngine engine;
    private final Map<String,Job> active=new ConcurrentHashMap<>();
    private final ThreadPoolExecutor workers=pool(2,8),disk=pool(1,192);
    private static ThreadPoolExecutor pool(int count,int capacity){
        ThreadPoolExecutor pool=new ThreadPoolExecutor(count,count,30,TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(capacity),r->new Thread(r,"linked-video"));
        pool.allowCoreThreadTimeOut(true);return pool;
    }
    LinkedVideo(Context c){
        context=c.getApplicationContext();
        streams=new VideoStream(context);
        engine=new VideoEngine(context);
    }
    void foreground(){engine.schedule();}
    void reset(){for(Job j:active.values())j.cancel();}
    void close(){reset();workers.shutdownNow();disk.shutdownNow();streams.close();}
    static String canonical(String input){
        if(input==null||input.length()>2048)return null;
        try{
            URI uri=new URI(input);
            String host=uri.getHost(),path=uri.getRawPath();
            if(!"https".equals(uri.getScheme())||host==null||!host.equals(uri.getRawAuthority())||path==null)return null;
            if(host.matches("(?:www\\.|m\\.)?instagram\\.com")&&path.matches("/reels?/[A-Za-z0-9_-]{5,64}/?"))
                return "https://www.instagram.com"+path.replaceFirst("^/reels/","/reel/").replaceFirst("/?$","/");
            if(host.matches("(?:www\\.|m\\.)?tiktok\\.com")&&path.matches("/@[A-Za-z0-9_.]{1,32}/video/[0-9]{8,24}/?"))
                return "https://www.tiktok.com"+path.replaceFirst("/$","");
            String id=null;
            if("youtu.be".equals(host)&&path.matches("/[a-zA-Z0-9_-]{11}/?"))id=path.substring(1,12);
            if(host.matches("(?:www\\.|m\\.)?youtube\\.com")){
                if(path.matches("/shorts/[a-zA-Z0-9_-]{11}/?"))id=path.substring(8,19);
                if(path.equals("/watch")&&uri.getRawQuery()!=null)
                    for(String p:uri.getRawQuery().split("&"))if(p.startsWith("v=")){
                        if(id!=null||!p.matches("v=[a-zA-Z0-9_-]{11}"))return null;
                        id=p.substring(2);
                    }
            }
            return id==null?null:"https://www.youtube.com/watch?v="+id;
        }catch(Exception invalid){return null;}
    }

    void request(String id,String action,String value,Consumer<String> sink){
        if("cancel".equals(action)){
            Job job=active.get(id);
            if(job!=null)job.cancel();
            return;
        }
        if(!action.matches("play|save|status|remove|repair|settings|configure|update"))return;
        Job job=new Job(id,action,value,sink);
        if(active.putIfAbsent(id,job)!=null)return;
        try{
            if(active.size()>224)throw new RejectedExecutionException();
            job.task=(action.matches("status|remove|settings|configure")?disk:workers).submit(job);
        }catch(RejectedExecutionException busy){job.fail("busy");}
    }
    private final class Job implements Runnable{
        final String id,action,input;
        final Consumer<String> sink;
        volatile Future<?> task;
        private String lease;
        Job(String id,String action,String input,Consumer<String> sink){
            this.id=id;this.action=action;this.input=input;this.sink=sink;
        }
        boolean running(){return active.get(id)==this;}
        synchronized void cancel(){
            active.remove(id,this);
            if(lease!=null){streams.release(lease);lease=null;}
            if(task!=null&&!task.isDone())task.cancel(true);
        }
        synchronized void finish(String result,String src){
            if(!running()){if(src!=null)streams.release(src);return;}
            if(src==null)active.remove(id,this);
            else lease=src;
            sink.accept(result);
        }
        void fail(String code){finish("{\"state\":\"error\",\"error\":\""+code+"\"}",null);}
        void status(boolean saved){finish(saved?"{\"state\":\"saved\"}":"{\"state\":\"idle\"}",null);}
        void play(String src,boolean local)throws Exception{
            if(src==null){fail("unavailable");return;}
            finish(new JSONObject().put("state",local?"saved":"playing").put("src",src).toString(),src);
        }
        @Override public void run(){
            String error="update";
            try{
                if(!running())return;
                if(action.matches("settings|configure|update")){
                    if("configure".equals(action)){
                        JSONObject p=new JSONObject(input);
                        engine.configure(p.getBoolean("auto"),p.getInt("delay"));
                    }
                    if("update".equals(action))engine.check(0,this::running);
                    finish(engine.info().toString(),null);return;
                }
                String url=canonical(input);
                if(url==null){fail("unsupported");return;}
                String key=UpdateFeed.hex(UpdateFeed.digest().digest(url.getBytes(StandardCharsets.UTF_8)));
                if("status".equals(action)){status(streams.hasSaved(key));return;}
                if("remove".equals(action)){streams.remove(key);status(streams.hasSaved(key));return;}
                boolean save="save".equals(action);
                if(save&&streams.hasSaved(key)){status(true);return;}
                if("play".equals(action)){
                    String local=streams.saved(key);
                    if(local!=null){play(local,true);return;}
                }
                if("repair".equals(action))engine.check(0,this::running);
                File cli=engine.ready(this::running);
                if(!running())return;
                error="unavailable";
                JSONObject result=VideoRuntime.resolve(context,cli,url);
                if(!running())return;
                if(save){
                    error="download";
                    String local=streams.save(key,result,percent->{
                        if(running())sink.accept("{\"state\":\"downloading\",\"percent\":"+percent+"}");
                    },()->!running());
                    if(local!=null)streams.release(local);
                    status(streams.hasSaved(key));
                }else play(streams.open(key,result),false);
            }catch(java.net.UnknownHostException offline){fail("offline");}
            catch(Exception unavailable){fail(error);}
        }
    }
}
