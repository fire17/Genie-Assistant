package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.WebView;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** Export a local edit or Telegram attachment to one document chosen with the system Save As picker.
 * No upload, source URI from script, storage grant or intermediate file. */
final class ChatSaveCopy {
    static final int REQUEST=639;
    private static final int BLOCK=128*1024;
    private final GenieChat host;
    private final WebView web;
    private final BooleanSupplier thread;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=new ThreadPoolExecutor(0,1,10,TimeUnit.SECONDS,new LinkedBlockingQueue<>());
    private Job job;
    private boolean destroyed;
    private enum Stage { PREPARED, PICKING, CHOSEN, READY, WRITING }
    private static final class Job {
        final int ticket;
        Stage stage=Stage.PREPARED;
        Uri destination;
        OutputStream stream; // worker only
        volatile boolean cancelled;
        Job(int ticket){this.ticket=ticket;}
        void close()throws IOException{
            OutputStream out=stream;stream=null;
            if(out!=null)out.close();
        }
    }
    ChatSaveCopy(GenieChat host,WebView web,BooleanSupplier thread){
        this.host=host;this.web=web;this.thread=thread;
    }
    private void notify(int ticket,String body){
        if(!destroyed&&thread.getAsBoolean())
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('genieSaveCopy',{detail:{ticket:"+ticket+","+body+"}}))",null);
    }
    // Bind the gesture before rendering. Rendering a video may outlast the tap.
    void prepare(int ticket){
        if(destroyed||!thread.getAsBoolean())return;
        if(job!=null){notify(ticket,"error:'busy'");return;}
        if(!host.consumeSmsGesture()){notify(ticket,"error:'cancelled'");return;}
        job=new Job(ticket);
    }
    static String extension(String mime){
        if("image/jpeg".equals(mime))return ".jpg";
        if("image/png".equals(mime))return ".png";
        if("image/webp".equals(mime))return ".webp";
        if("image/gif".equals(mime))return ".gif";
        if("video/mp4".equals(mime))return ".mp4";
        if("video/webm".equals(mime))return ".webm";
        return null;
    }
    void choose(int ticket,String mime){
        String ext=extension(mime);
        choose(ticket,mime,ext==null?null:"Genie-"+System.currentTimeMillis()+ext);
    }
    static String telegramName(String name){
        if(name==null||name.isEmpty()||name.length()>180||name.startsWith(".")||!name.equals(name.trim()))return "Telegram.bin";
        for(int i=0;i<name.length();i++){
            char c=name.charAt(i);
            if(c=='/'||c=='\\'||c==':'||Character.isISOControl(c)||Character.getType(c)==Character.FORMAT||
                    c==0x2028||c==0x2029)return "Telegram.bin";
        }
        return name;
    }
    void chooseTelegram(int ticket,String name){
        choose(ticket,"application/octet-stream",ticket<0?telegramName(name):null);
    }
    private void choose(int ticket,String mime,String name){
        Job j=job;
        if(j==null||j.ticket!=ticket){notify(ticket,"error:'cancelled'");return;}
        if(j.stage!=Stage.PREPARED||!thread.getAsBoolean()||name==null){abort();return;}
        try{
            j.stage=Stage.PICKING;
            host.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType(mime)
                    .putExtra(Intent.EXTRA_TITLE,name),REQUEST);
        }catch(RuntimeException unavailable){abort();}
    }
    void chosen(int result,Intent data){
        Job j=job;
        if(j==null||j.stage!=Stage.PICKING)return;
        j.stage=Stage.CHOSEN;
        Uri uri=result==Activity.RESULT_OK&&data!=null?data.getData():null;
        if(uri!=null&&ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())){
            String authority=uri.getAuthority();
            if(authority!=null&&!authority.isEmpty()&&!authority.contains("@")&&
                    !authority.equals(ChatCapture.AUTH)&&!authority.equals(ChatDocument.AUTH))j.destination=uri;
        }
        resume();
    }
    void resume(){
        if(job!=null&&job.stage==Stage.CHOSEN&&thread.getAsBoolean()){
            if(job.destination==null)abort();
            else{job.stage=Stage.READY;notify(job.ticket,"ready:true");}
        }
    }
    void chunk(int ticket,String data,boolean last){
        Job j=job;
        if(j==null||j.ticket!=ticket)return;
        if(j.stage!=Stage.READY||!thread.getAsBoolean()||data==null||data.isEmpty()||data.length()>4*((BLOCK+2)/3)){
            abort();return;
        }
        j.stage=Stage.WRITING;
        worker.execute(()->{
            try{
                byte[] bytes=Base64.decode(data,Base64.NO_WRAP);
                if(bytes.length==0||bytes.length>BLOCK)throw new IOException();
                if(j.cancelled)return;
                if(j.stream==null)j.stream=host.getContentResolver().openOutputStream(j.destination,"wt");
                if(j.stream==null)throw new IOException();
                if(j.cancelled)return;
                j.stream.write(bytes);
                if(last)j.close();
                main.post(()->{
                    if(job!=j)return;
                    if(last){job=null;notify(ticket,"saved:true");}
                    else{j.stage=Stage.READY;notify(ticket,"ready:true");}
                });
            }catch(IOException|RuntimeException failed){
                main.post(()->{if(job==j){cancel(ticket);notify(ticket,"error:'write'");}});
            }
        });
    }
    void cancel(int ticket){
        Job j=job;
        if(j==null||j.ticket!=ticket)return;
        j.cancelled=true;job=null;
        worker.execute(()->{try{j.close();}catch(IOException|RuntimeException ignored){}});
    }
    void abort(){
        if(job==null)return;
        int ticket=job.ticket;
        cancel(ticket);notify(ticket,"error:'cancelled'");
    }
    void pause(){if(job!=null&&job.stage!=Stage.PICKING)abort();}
    void destroy(){destroyed=true;abort();worker.shutdown();}
}
