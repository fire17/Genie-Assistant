package io.akeyo.genie.qa;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.*;
import org.json.JSONObject;

/** One signed local companion, one account. Owner serializes all state on
 * the UI thread. Slow pipes, key access and process teardown run off it. */
final class MetaProcess {
    interface Receiver {void received(MetaProcess sender,JSONObject packet);}
    private static final Handler main=new Handler(Looper.getMainLooper());
    private final Context app;
    private final String provider,id;
    private final Receiver receiver;
    private final ExecutorService writer=Executors.newSingleThreadExecutor();
    private volatile Process child;
    private volatile boolean closed;
    MetaProcess(Context app,String provider,String id,Receiver receiver){
        this.app=app.getApplicationContext();this.provider=provider;this.id=id;this.receiver=receiver;
    }
    void start(){new Thread(this::run,"MetaInbox").start();}
    private void run(){
        Process p=null;
        try{
            byte[] init=MetaVault.unlock(app,provider,id);
            try{
                if(closed)return;
                ProcessBuilder builder=new ProcessBuilder(new File(app.getApplicationInfo().nativeLibraryDir,"libgeniemeta.so").getAbsolutePath());
                builder.directory(MetaVault.directory(app,provider,id));
                builder.redirectError(new File("/dev/null"));
                builder.environment().put("GOTRACEBACK","none");
                builder.environment().put("GOMAXPROCS","2");
                builder.environment().put("GOMEMLIMIT","80MiB");
                builder.environment().put("TMPDIR",app.getCacheDir().getAbsolutePath());
                child=p=builder.start();
                if(closed)return;
                write(p,init);
            }finally{Arrays.fill(init,(byte)0);}
            try(BufferedReader in=new BufferedReader(new InputStreamReader(p.getInputStream(),StandardCharsets.UTF_8))){
                String line;
                while(!closed&&(line=in.readLine())!=null){
                    if(line.length()>2097152)break;
                    JSONObject packet=new JSONObject(line);
                    main.post(()->{if(!closed)receiver.received(this,packet);});
                }
            }
        }catch(Exception ignored){
            // Do not forward provider text, local file names or transport exceptions.
        }finally{
            if(p!=null)terminate(p);
            main.post(()->{if(!closed)receiver.received(this,null);});
        }
    }
    private static void write(Process p,byte[] bytes)throws IOException{
        OutputStream out=p.getOutputStream();out.write(bytes);out.write(10);out.flush();
    }
    void submit(String line){
        writer.execute(()->{
            if(closed)return;
            try{write(child,line.getBytes(StandardCharsets.UTF_8));}
            catch(Exception ignored){main.post(()->{if(!closed)receiver.received(this,null);});}
        });
    }
    private static void terminate(Process p){
        try{p.getOutputStream().close();}catch(Exception ignored){}
        try{if(!p.waitFor(1200,TimeUnit.MILLISECONDS))p.destroyForcibly();}
        catch(Exception ignored){p.destroy();}
    }
    void close(){
        closed=true;
        writer.shutdownNow();
        Process p=child;
        if(p!=null)new Thread(()->terminate(p),"MetaClose").start();
    }
}
