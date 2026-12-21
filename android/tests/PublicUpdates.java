package io.akeyo.genie.qa;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

/** A fresh JVM with the actual Android transport and no link, account or GitHub client. */
public final class PublicUpdates {
    private interface Check<T> { T run() throws IOException; }

    // A CDN edge may still have the previous manifest after the upload.
    private static <T> T retry(String label, Check<T> check, int... delays) throws IOException {
        for(int i=0;;i++){
            try{return check.run();}
            catch(IOException failure){
                // Redirects may include temporary asset credentials. Keep URLs out of logs.
                if(i==delays.length)throw new IOException("Public check failed for "+label);
                try{Thread.sleep(delays[i]*1000L);}
                catch(InterruptedException stopped){throw new InterruptedIOException();}
            }
        }
    }

    private static UpdateFeed discover(boolean arm64, UpdateFeed expected) throws IOException {
        return retry("update.txt",()->{
            UpdateFeed actual=UpdateFeed.latest(arm64,()->true);
            if(expected!=null&&!expected.sameApk(actual))throw new IOException();
            return actual;
        },2,5,12,20,30);
    }

    private static void download(UpdateFeed feed, File dir) throws IOException {
        retry(feed.name,()->{
            if(dir==null)UpdateFeed.fetch(feed.name,null,feed.bytes,feed.sha,()->true);
            else feed.download(new File(dir,feed.name),()->true);
            return null;
        },2,6);
    }

    public static void main(String[] args) throws IOException {
        boolean live=args[0].equals("live");
        File dir=live?new File(args[1]):null;
        String manifest=live?null:new String(Files.readAllBytes(Paths.get(args[1])),StandardCharsets.US_ASCII);
        UpdateFeed arm=live?null:UpdateFeed.parse(manifest,true);
        UpdateFeed all=live?null:UpdateFeed.parse(manifest,false);
        if(live||args[0].equals("feed")){
            arm=discover(true,arm);
            all=discover(false,all);
            if(arm.version!=all.version)throw new IOException("Channel changed during check. Retry.");
        }
        if(live||args[0].equals("assets")){
            download(arm,dir);
            download(all,dir);
            String name="Genie-"+arm.version+".ui";
            retry(name,()->{
                if(live){
                    try(OutputStream out=new FileOutputStream(new File(dir,name))){
                        UpdateFeed.fetch(name,out,UiBundle.MAX_WIRE,null,()->true);
                    }
                }else{
                    int size=Integer.parseInt(args[2]);
                    if(size<=0||size>UiBundle.MAX_WIRE)throw new IOException();
                    UpdateFeed.fetch(name,null,size,args[3],()->true);
                }
                return null;
            },2,6);
        }else if(!args[0].equals("feed"))throw new IOException("Invalid check");
        System.out.println(arm.version);
    }
}
