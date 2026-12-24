package io.akeyo.genie.qa;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import org.json.JSONObject;

/** The decoder is a versioned, verified zipapp. URLs and CLI flags are never supplied by callers. */
final class VideoEngine {
    private static final String UPSTREAM="https://github.com/yt-dlp/yt-dlp/releases/download/";
    private static final String INDEX="https://github.com/fire17/Genie-Assistant/releases/download/genie-video/";
    static final String BOOT="2026.12.12 1797121004 3080686 64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf";
    private static final Object INSTALL=new Object();
    private static final AtomicBoolean CHECKING=new AtomicBoolean();
    static final class Release {
        final String version,sha,row;
        final long published;
        final int size;
        Release(String line)throws IOException{
            if(!line.matches("20[0-9]{2}\\.[01][0-9]\\.[0-3][0-9](?:\\.[0-9]{1,4})? [12][0-9]{9} [1-9][0-9]{6,7} [a-f0-9]{64}"))throw new IOException();
            String[] parts=line.split(" ");
            row=line;version=parts[0];published=Long.parseLong(parts[1]);size=Integer.parseInt(parts[2]);sha=parts[3];
            if(size>12582912)throw new IOException();
        }
        File path(File dir){return new File(dir,sha+".pyz");}
        boolean valid(File dir){
            File f=path(dir);
            if(f.length()!=size)return false;
            try(InputStream in=new FileInputStream(f)){
                UpdateFeed.copy(in,null,size,sha);
                return true;
            }catch(IOException bad){return false;}
        }
    }

    static Release select(String list,Release current,long now,int days)throws IOException{
        if(days<0||days>90||list.length()>2048||!list.endsWith("\n"))throw new IOException();
        Release best=current;
        for(String line:list.trim().split("\n")){
            Release next=new Release(line);
            if(next.published>best.published && next.published<=now-days*86400L)best=next;
        }
        return best;
    }

    private final Context context;
    private final SharedPreferences prefs;
    private final File dir;
    VideoEngine(Context c){
        context=c.getApplicationContext();
        prefs=context.getSharedPreferences("video-engine",Context.MODE_PRIVATE);
        dir=new File(context.getNoBackupFilesDir(),"video-engine");
    }
    private Release installed()throws IOException{
        return new Release(prefs.getString("release",BOOT));
    }
    private static String read(String base,String name,int limit,BooleanSupplier active)throws IOException{
        return UpdateFeed.fetchAt(base,name,limit,active,in->{
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            UpdateFeed.copy(in,out,limit,null,active);
            return new String(out.toByteArray(),StandardCharsets.US_ASCII);
        });
    }
    private void install(Release release,BooleanSupplier active)throws Exception{
        if(!active.getAsBoolean()||(!dir.isDirectory()&&!dir.mkdirs()))throw new IOException();
        File target=release.path(dir);
        if(!release.valid(dir)){
            String base=UPSTREAM+release.version+"/";
            // Independently require the publisher's own checksums even if the catalogue is compromised.
            if(!release.row.equals(BOOT)&&!("\n"+read(base,"SHA2-256SUMS",131072,active)).contains("\n"+release.sha+"  yt-dlp\n"))
                throw new IOException();
            File stage=new File(dir,"incoming.pyz");
            try{
                try(FileOutputStream out=new FileOutputStream(stage)){
                    UpdateFeed.fetchAt(base,"yt-dlp",release.size,active,in->{
                        UpdateFeed.copy(in,out,release.size,release.sha,active);return null;
                    });
                    out.getFD().sync();
                }
                if(!active.getAsBoolean())throw new InterruptedIOException();
                VideoRuntime.validate(context,stage,release.version);
                if(!active.getAsBoolean())throw new InterruptedIOException();
                Files.move(stage.toPath(),target.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            }finally{stage.delete();}
        }
        if(!active.getAsBoolean())throw new InterruptedIOException();
        String previous=prefs.getString("release",BOOT);
        if(!prefs.edit().putString("release",release.row).commit())throw new IOException();
        // Keep the last working engine for in-flight readers. Never store an extracted video URL.
        File[] files=dir.listFiles();
        if(files!=null)for(File file:files)
            if(file.getName().matches("[0-9a-f]{64}\\.pyz")&&!target.equals(file)&&!new Release(previous).path(dir).equals(file))
                file.delete();
    }
    private int delay(){return prefs.getInt("delay",2);}
    private boolean auto(){return prefs.getBoolean("auto",true);}
    private static long now(){return System.currentTimeMillis()/1000L;}
    void configure(boolean enabled,int days)throws IOException{
        if(days<0||days>90)throw new IOException();
        prefs.edit().putBoolean("auto",enabled).putInt("delay",days).remove("attempt").apply();
        schedule();
    }
    JSONObject info()throws Exception{
        Release current=installed();
        return new JSONObject().put("auto",auto()).put("delay",delay()).put("checked",prefs.getLong("checked",0))
            .put("version",current.valid(dir)?current.version:"").put("state","settings");
    }
    void schedule(){
        if(!auto()||!prefs.contains("release"))return;
        long age=now()-prefs.getLong("attempt",0);
        if((age>=0&&age<6*3600)||!CHECKING.compareAndSet(false,true))return;
        int days=delay();
        new Thread(()->{
            try{check(days,()->auto()&&days==delay());}
            catch(Exception ignored){/* Retry on a future foreground. Playback keeps the verified engine. */}
            finally{CHECKING.set(false);}
        },"video-updates").start();
    }
    void check(int days,BooleanSupplier active)throws Exception{
        long time=now();
        prefs.edit().putLong("attempt",time).apply();
        String list=read(INDEX,"video-v1.txt?t="+time/60,2048,active);
        synchronized(INSTALL){
            Release current=installed(),best=select(list,current,time,days);
            if(!active.getAsBoolean())throw new InterruptedIOException();
            if(best!=current||!current.valid(dir)||!prefs.contains("release"))install(best,active);
            prefs.edit().putLong("checked",time).apply();
        }
    }
    File ready(BooleanSupplier active)throws Exception{
        Release current=installed();
        if(!current.valid(dir)||!prefs.contains("release")){
            synchronized(INSTALL){
                current=installed();
                install(current,active);
            }
        }
        schedule();
        return current.path(dir);
    }
}
