package io.akeyo.genie.qa;

import android.os.Handler;
import android.os.Looper;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.*;

/** A preview uses the APK signer but a distinct, one-time target. No production OTA is staged. */
final class DeviceDevPage {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final String DENIED="{\"error\":\"denied\"}",BUSY="{\"error\":\"busy\"}";
    private static final SecureRandom random=new SecureRandom();
    private final GenieSurface owner;
    private long generation,lease;
    private int revision;
    private String host,challenge,digest;
    private boolean loading,restoring;
    private UiUpdates.Page next,original;
    private final Runnable timeout=()->{if(loading&&!restoring)restore();};

    DeviceDevPage(GenieSurface owner){this.owner=owner;}
    static boolean loading(GenieSurface owner){return owner.devPage.loading;}
    static void stop(long lease,GenieSurface owner){
        if(owner!=null&&owner.devPage.lease==lease)owner.devPage.restore();
    }

    // Transport calls run on IO. Never leave a timed-out command in the main queue.
    private static <T> T foreground(Callable<T> action,T fallback){
        FutureTask<T> task=new FutureTask<>(action);
        if(!main.post(task))return fallback;
        try{return task.get(1500,TimeUnit.MILLISECONDS);}
        catch(Exception failed){
            task.cancel(false);main.removeCallbacks(task);
            if(failed instanceof InterruptedException)Thread.currentThread().interrupt();
            return fallback;
        }
    }
    private static DeviceDevPage get(long token){
        if(token==0||!DeviceDev.previews(token))return null;
        GenieSurface owner=DeviceDev.surface(token);
        if(owner==null||!AppUpdates.development(owner))return null;
        DeviceDevPage p=owner.devPage;
        if(p.lease!=token){
            if(p.digest!=null||p.loading)return null;
            p.lease=token;
            p.challenge=null;
            p.revision=Math.max(owner.currentPage(),UiUpdates.installed(owner));
        }
        return p;
    }
    boolean base(){return !loading&&!restoring&&digest==null;}
    private boolean idle(){
        return !loading&&owner.idleInbox()&&owner.releaseReady()&&owner.updateSafe()
            &&owner.web.hasWindowFocus()&&AppUpdates.keyboardClosed((GenieChat)owner.getBaseContext())
            &&owner.currentPage()==UiUpdates.version(owner);
    }
    private String status()throws IOException{
        if(host==null)host=UiUpdates.host(owner);
        if(challenge==null){
            byte[] bytes=new byte[16];random.nextBytes(bytes);
            challenge=UpdateFeed.hex(bytes);
        }
        String status=restoring?"restoring":loading?"loading":digest==null?"base":"preview";
        return "{\"ok\":true,\"status\":\""+status+"\",\"revision\":"+revision+
            ",\"host\":\""+host+"\",\"challenge\":\""+challenge+"\""+
            (digest==null?"":",\"digest\":\""+digest+"\"")+"}";
    }
    static String command(long lease,String op){
        return foreground(()->{
            DeviceDevPage p=get(lease);
            if(p==null)return DENIED;
            if("page.restore".equals(op)){
                if(p.digest!=null&&!p.loading&&!p.idle())return BUSY;
                p.restore();
            }else if(!"page.status".equals(op))return DENIED;
            return p.status();
        },DENIED);
    }

    static Transfer begin(long lease,int revision,int size,String hash){
        if(revision<=0||size<=0||size>UiBundle.MAX_WIRE||hash==null||!hash.matches("[0-9a-f]{64}"))return null;
        Transfer item=foreground(()->{
            DeviceDevPage p=get(lease);
            if(p==null||!p.idle()||p.challenge==null||revision!=p.revision)return null;
            String binding="genie-device-preview-v1"+p.host+p.challenge;
            p.challenge=null;
            return new Transfer(p,++p.generation,lease,revision,size,hash,binding);
        },null);
        if(item==null)return null;
        try{item.start();return item;}
        catch(IOException unavailable){item.close();return null;}
    }

    static final class Transfer implements Closeable {
        private final DeviceDevPage page;
        private final long generation,lease;
        private final int revision;
        private int remaining;
        private final String digest,binding;
        private final MessageDigest sha=UpdateFeed.digest();
        private FileOutputStream output;
        private FileInputStream input;

        private Transfer(DeviceDevPage page,long generation,long lease,int revision,int size,String digest,String binding){
            this.page=page;this.generation=generation;this.lease=lease;this.revision=revision;
            remaining=size;this.digest=digest;this.binding=binding;
        }
        private boolean active(){return DeviceDev.previews(lease)&&!Thread.currentThread().isInterrupted();}
        private void start()throws IOException{
            File wire=File.createTempFile("dev-wire-",".part",page.owner.getCacheDir());
            try{
                output=new FileOutputStream(wire);
                input=new FileInputStream(wire);
            }finally{if(!wire.delete())throw new IOException();}
        }
        public void write(byte[] block)throws IOException{
            if(!active()||output==null||block.length<1||block.length>131072||block.length>remaining)throw new IOException();
            output.write(block);sha.update(block);remaining-=block.length;
        }
        private UiUpdates.Page candidate,base;
        public String finish(){
            if(!active())return DENIED;
            File tmp=null;
            try{
                output.close();output=null;
                if(remaining!=0||!digest.equals(UpdateFeed.hex(sha.digest())))throw new IOException();
                String target=UpdateFeed.hex(UpdateFeed.digest().digest(binding.getBytes(StandardCharsets.US_ASCII)));
                tmp=File.createTempFile("dev-ui-",".part",page.owner.getCacheDir());
                UiBundle ui=UiBundle.unpack(input,tmp,UiUpdates.key(page.owner),target,revision,this::active);
                base=UiUpdates.open(page.owner);
                FileInputStream body=new FileInputStream(tmp);
                candidate=new UiUpdates.Page(base.version,body);
                body.getChannel().position(ui.offset);
                if(!tmp.delete())throw new IOException();
                tmp=null;
                if(!active())return DENIED;
                return foreground(()->{
                    if(get(lease)!=page||generation!=page.generation)return DENIED;
                    if(!page.idle())return BUSY;
                    synchronized(this){
                        if(candidate==null||base.version!=page.owner.currentPage())return BUSY;
                        if(page.original==null){page.original=base;base=null;}
                        page.enqueue(candidate);candidate=null;
                    }
                    page.digest=digest;
                    page.loading=true;
                    main.postDelayed(page.timeout,10000);
                    page.owner.reloadDevPage();
                    return page.status();
                },DENIED);
            }catch(Exception failed){return "{\"error\":\"invalid\"}";}
            finally{if(tmp!=null)tmp.delete();close();}
        }
        @Override public synchronized void close(){
            quiet(output);quiet(input);
            if(candidate!=null)quiet(candidate.body);
            if(base!=null)quiet(base.body);
            candidate=base=null;output=null;input=null;
        }
    }

    private static void quiet(Closeable file){
        if(file!=null)try{file.close();}catch(IOException ignored){}
    }
    synchronized boolean pending(){return next!=null;}
    void destroy(){
        main.removeCallbacks(timeout);
        enqueue(null);
        if(original!=null)quiet(original.body);
        original=null;
    }
    private synchronized void enqueue(UiUpdates.Page page){
        if(next!=null)quiet(next.body);
        next=page;
    }
    // WebView owns the response stream once intercepted. A late request after
    // revocation must never receive a pending preview.
    UiUpdates.Page open()throws IOException{
        synchronized(this){
            UiUpdates.Page item=next;
            next=null;
            if(item!=null){
                if(restoring||DeviceDev.previews(lease))return item;
                quiet(item.body);
            }
        }
        return UiUpdates.open(owner);
    }
    private void restore(){
        generation++;
        challenge=null;
        main.removeCallbacks(timeout);
        if(digest==null)return;
        digest=null;
        restoring=loading=true;
        enqueue(original);original=null;
        owner.reloadDevPage();
    }
    // Return true only for a preview, never dispatch it into OTA trial accounting.
    boolean finished(boolean healthy){
        main.removeCallbacks(timeout);
        loading=restoring=false;
        if(digest==null)return false;
        if(!healthy||!DeviceDev.previews(lease))restore();
        return true;
    }
}
