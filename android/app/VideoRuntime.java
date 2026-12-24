package io.akeyo.genie.qa;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** Run a manager-verified zipapp on a worker. No URL in arguments, logs or files. */
final class VideoRuntime {
    private static final Pattern PAGE=Pattern.compile("https://www[.](?:instagram[.]com/reel/[A-Za-z0-9_-]{1,64}/"+
        "|youtube[.]com/watch[?]v=[A-Za-z0-9_-]{11}|tiktok[.]com/@[A-Za-z0-9._]{1,64}/video/[0-9]{1,24})");
    private static final int MAX_RESULT=24*1024;
    private static IOException unavailable(){return new IOException("Video unavailable");}

    static void validate(Context c,File cli,String version)throws Exception{
        if(version==null||!version.matches("[0-9]{4}[.][0-9]{2}[.][0-9]{2}(?:[.][0-9]+)?")||
            !version.equals(run(c,cli,"")))throw unavailable();
    }

    static JSONObject resolve(Context c,File cli,String canonicalUrl)throws Exception{
        if(canonicalUrl==null||!PAGE.matcher(canonicalUrl).matches())throw unavailable();
        return playable(run(c,cli,canonicalUrl));
    }

    private static String run(Context c,File cli,String page)throws Exception{
        ApplicationInfo info=c.getApplicationInfo();
        File exe=new File(info.nativeLibraryDir,"libgenievideo.so");
        if(!exe.isFile()||!exe.canExecute()||!cli.isFile())throw unavailable();
        ProcessBuilder builder=new ProcessBuilder(exe.getAbsolutePath(),"-B","-S","-P","-X","utf8","-c",
            "import bootstrap",info.nativeLibraryDir,cli.getAbsolutePath());
        builder.directory(c.getCacheDir()).redirectError(new File("/dev/null"));
        Map<String,String> env=builder.environment();
        env.clear();
        env.put("LD_LIBRARY_PATH",info.nativeLibraryDir);
        env.put("PYTHONHOME",info.nativeLibraryDir);
        env.put("PYTHONPATH",info.sourceDir+"/assets/genie_video");
        File roots=File.createTempFile("video-ca-",".pem",c.getCacheDir());
        try{
            PhoneCodexTunnel.exportSystemRoots(roots);
            env.put("SSL_CERT_FILE",roots.getAbsolutePath());
            return invoke(builder,page,18000);
        }finally{roots.delete();}
    }

    // Drain stdout while the child runs. Do not let a full pipe extend the deadline.
    static String invoke(ProcessBuilder builder,String page,long timeoutMillis)throws Exception{
        Process child=builder.start();
        FutureTask<String> output=new FutureTask<>(()->{
            try(InputStream in=child.getInputStream()){
                ByteArrayOutputStream data=new ByteArrayOutputStream();
                byte[] buf=new byte[4096];
                for(int n;(n=in.read(buf))!=-1;){
                    if(data.size()+n>MAX_RESULT)throw unavailable();
                    data.write(buf,0,n);
                }
                return data.toString("UTF-8").trim();
            }
        });
        try{
            Thread reader=new Thread(output,"Video metadata");
            reader.setDaemon(true);
            reader.start();
            long deadline=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(timeoutMillis);
            try(OutputStream request=child.getOutputStream()){
                request.write((page+"\n").getBytes(StandardCharsets.US_ASCII));
            }
            String value=output.get(timeoutMillis,TimeUnit.MILLISECONDS);
            if(!child.waitFor(Math.max(0,deadline-System.nanoTime()),TimeUnit.NANOSECONDS)||
                    child.exitValue()!=0||value.isEmpty())throw unavailable();
            return value;
        }catch(ExecutionException|TimeoutException e){throw unavailable();}
        finally{
            if(child.isAlive())child.destroyForcibly();
            output.cancel(true);
        }
    }

    static JSONObject playable(String text)throws IOException{
        try{
            JSONObject item=new JSONObject(text);
            String url=item.getString("url");
            Object seconds=item.get("duration");
            if(!(seconds instanceof Number))throw unavailable();
            double duration=((Number)seconds).doubleValue();
            if(!(duration>0&&duration<=1800)||!VideoStream.allowedUrl(url)||
                !"https".equals(item.get("protocol"))||!"mp4".equals(item.get("ext"))||
                !item.isNull("availability")&&!"public".equals(item.get("availability"))||
                !item.isNull("live_status")&&!"not_live".equals(item.get("live_status"))||
                !item.isNull("is_live")&&!Boolean.FALSE.equals(item.get("is_live"))||
                !item.isNull("has_drm")&&!Boolean.FALSE.equals(item.get("has_drm"))||
                !item.isNull("age_limit")&&item.optDouble("age_limit",-1)!=0||
                !item.isNull("artist")||!item.isNull("track")||item.optString("categories").matches("(?is).*music.*")||
                !item.isNull("vcodec")&&!item.getString("vcodec").matches("(?i)(?:h264|avc[13]?)(?:[.][0-9a-f]+)?")||
                !item.isNull("acodec")&&!item.getString("acodec").matches("(?i)(?:aac|mp4a(?:[.][0-9]+)*)"))
                throw unavailable();
            JSONObject headers=new JSONObject(),source=item.optJSONObject("headers");
            String ua=source==null?"":source.optString("User-Agent","");
            if(ua.length()<=512&&ua.matches("Mozilla/5[.]0 [ -~]+"))headers.put("User-Agent",ua);
            return new JSONObject().put("url",url).put("duration",duration).put("mime","video/mp4").put("headers",headers);
        }catch(Exception invalid){throw unavailable();}
    }
}
