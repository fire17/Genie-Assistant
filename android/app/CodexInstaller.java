package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.provider.Settings;
import java.io.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.Enumeration;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import javax.net.ssl.HttpsURLConnection;

/** One user-initiated install. Only a fully verified APK gets a one-use URI.
 * Android owns the install prompt and the executable location. */
final class CodexInstaller {
    private static final int MAX=160*1024*1024;
    private static final String SERVER="lib/arm64-v8a/libcodex_app_server.so";
    private final Activity activity;
    private volatile int generation;
    private boolean destroyed;
    private File ready;
    // Android forbids file hard links for ordinary apps. Grant only a random
    // read-only URI for the currently verified file, never a file-system name.
    private static final class Grant {
        final String name="Codex-"+UUID.randomUUID().toString().replace("-","")+".apk";
        final File file;
        final long started=System.nanoTime();
        Grant(File file){this.file=file;}
    }
    private static final AtomicReference<Grant> current=new AtomicReference<>();
    private Grant grant;
    static File resolve(String name){
        Grant g=current.get();
        if(g==null||!g.name.equals(name)||System.nanoTime()-g.started>1200000000000L||!g.file.isFile())
            throw new IllegalArgumentException("expired");
        return g.file;
    }
    private void revoke(){
        if(grant!=null)current.compareAndSet(grant,null);
        grant=null;
    }
    private long version;
    CodexInstaller(Activity activity){this.activity=activity;}

    private static boolean signed(PackageInfo info){
        if(info==null||info.signingInfo==null)return false;
        Signature[] keys=info.signingInfo.getApkContentsSigners();
        return keys!=null&&keys.length==1&&UpdateFeed.SIGNER.equals(
            UpdateFeed.hex(UpdateFeed.digest().digest(keys[0].toByteArray())));
    }
    private void newer(long target)throws IOException{
        try{
            PackageInfo current=activity.getPackageManager().getPackageInfo(CodexPackage.PKG,PackageManager.GET_SIGNING_CERTIFICATES);
            if(!signed(current)||target<=current.getLongVersionCode())throw new IOException();
        }catch(PackageManager.NameNotFoundException absent){/* First install. */}
    }
    private void verify(File apk,long target)throws IOException{
        PackageManager pm=activity.getPackageManager();
        PackageInfo archive=pm.getPackageArchiveInfo(apk.getPath(),CodexPackage.FLAGS|PackageManager.GET_SIGNING_CERTIFICATES);
        if(!CodexPackage.runtime(archive)||!signed(archive)||archive.getLongVersionCode()!=target)throw new IOException("verification");
        // The signed wrapper is a single ARM64 executable plus documentation.
        try(ZipFile zip=new ZipFile(apk)){
            boolean found=false;
            for(Enumeration<? extends ZipEntry> entries=zip.entries();entries.hasMoreElements();){
                ZipEntry entry=entries.nextElement();
                String name=entry.getName();
                if(SERVER.equals(name)){
                    if(found||entry.getSize()<=0||entry.getSize()>512L*1024*1024)throw new IOException();
                    // The staged file is already on disk. Android still needs
                    // a package copy, the extracted executable and install overhead.
                    if(apk.getParentFile().getUsableSpace()<apk.length()+entry.getSize()+16L*1024*1024)
                        throw new IOException("storage");
                    found=true;
                }else if(name.endsWith(".dex")||name.endsWith(".so"))throw new IOException();
            }
            if(!found)throw new IOException();
        }
    }
    private static void download(File part,BooleanSupplier active,IntConsumer progress)throws IOException{
        HttpsURLConnection c=CodexPackage.open(true,active);
        try{
            long size=c.getContentLengthLong();
            if(size==0||size>MAX)throw new IOException();
            if(part.getParentFile().getUsableSpace()<2L*(size>0?size:MAX))throw new IOException("storage");
            int percent=size<0?-1:0;
            if(!active.getAsBoolean())throw new InterruptedIOException();
            progress.accept(percent);
            try(InputStream in=c.getInputStream();OutputStream out=new FileOutputStream(part)){
                byte[] buffer=new byte[65536];
                long bytes=0,start=System.nanoTime();
                while(true){
                    if(!active.getAsBoolean())throw new InterruptedIOException();
                    int n=in.read(buffer);
                    if(!active.getAsBoolean())throw new InterruptedIOException();
                    if(n<0)break;
                    bytes+=n;
                    if(bytes>MAX||(size>=0&&bytes>size)||System.nanoTime()-start>UpdateFeed.TRANSFER_NANOS)
                        throw new IOException();
                    out.write(buffer,0,n);
                    if(size>0){
                        int next=(int)Math.min(99,bytes*100/size);
                        if(next!=percent)progress.accept(percent=next);
                    }
                }
                if(bytes==0||(size>0&&bytes!=size))throw new IOException();
            }
        }finally{c.disconnect();}
    }
    // Only the verifier writes this private directory. The durable name is
    // never accepted by UpdateProvider. Each launch has a distinct read grant.
    private static final Object WRITER=new Object();
    private static long cachedVersion(File f){
        String name=f.getName();
        if(!name.matches("verified-[1-9][0-9]{0,9}[.]apk"))return 0;
        return Long.parseLong(name.substring(9,name.length()-4));
    }
    static void pruneInstalled(Activity phone,long installed){
        if(installed<=0)return;
        File[] files=UpdateProvider.runtimeDirectory(phone).listFiles();
        if(files!=null)for(File f:files){
            long n=cachedVersion(f);
            if(n>0&&n<=installed)f.delete();
        }
    }
    void prepare(IntConsumer progress)throws IOException{
        synchronized(WRITER){prepareOnce(progress);}
    }
    private void prepareOnce(IntConsumer progress)throws IOException{
        final int token;
        synchronized(this){
            if(destroyed)throw new InterruptedIOException();
            clean();
            token=generation;
        }
        BooleanSupplier active=()->generation==token&&!Thread.currentThread().isInterrupted();
        if(!CodexPackage.supported()||!UpdateFeed.PACKAGE.equals(activity.getPackageName()))throw new IOException();
        try{
            if(!signed(activity.getPackageManager().getPackageInfo(activity.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES)))
                throw new IOException();
        }catch(PackageManager.NameNotFoundException missing){throw new IOException();}
        File dir=UpdateProvider.runtimeDirectory(activity);
        if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException();
        File[] old=dir.listFiles();
        if(old==null)throw new IOException();
        long local=0;
        for(File f:old){
            long n=cachedVersion(f);
            if(n==0){
                // Previous process may have exited during transfer or installation.
                if(f.getName().matches("(staging|Codex)-[0-9a-f]{32}[.]apk"))f.delete();
            }else if(n<=Integer.MAX_VALUE)local=Math.max(local,n);
        }
        File prior=new File(dir,"verified-"+local+".apk");
        long age=System.currentTimeMillis()-prior.lastModified();
        long target=local>0&&age>=0&&age<21600000L?local:CodexPackage.latest(active);
        if(target<=0||target>Integer.MAX_VALUE||target<local)throw new IOException();
        newer(target);
        File cached=new File(dir,"verified-"+target+".apk");
        String id=UUID.randomUUID().toString().replace("-","");
        File part=new File(dir,"staging-"+id+".apk");
        try{
            boolean reuse=false;
            if(cached.isFile()){
                try{verify(cached,target);reuse=true;}
                catch(IOException bad){
                    if("storage".equals(bad.getMessage())||!cached.delete())throw bad;
                }
            }
            if(!active.getAsBoolean())throw new InterruptedIOException();
            if(!reuse){
                try{download(part,active,progress);}
                catch(IOException e){
                    if("storage".equals(e.getMessage()))throw e;
                    throw new IOException("download",e);
                }
                try{verify(part,target);}
                catch(IOException e){
                    if("storage".equals(e.getMessage()))throw e;
                    throw new IOException("verification",e);
                }
                if(!part.renameTo(cached))throw new IOException();
                for(File f:old)if(cachedVersion(f)>0&&!f.equals(cached))f.delete();
            }
            synchronized(this){
                if(!active.getAsBoolean())throw new InterruptedIOException();
                ready=cached;
                version=target;
            }
            if(active.getAsBoolean())progress.accept(100);
        }finally{part.delete();}
    }
    // Call again on the foreground permission return, only for this same request.
    synchronized boolean launch()throws IOException{
        if(destroyed||ready==null||!ready.isFile()||activity.isFinishing()||activity.isDestroyed())throw new IOException();
        try{
            newer(version);
            if(!activity.getPackageManager().canRequestPackageInstalls()){
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+activity.getPackageName())));
                return false;
            }
            revoke();
            grant=new Grant(ready);
            current.set(grant);
            activity.startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE,UpdateProvider.uri(grant.name))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            return true;
        }catch(RuntimeException unavailable){revoke();throw new IOException("unavailable",unavailable);}
    }
    synchronized void clean(){
        generation++;
        revoke();
        ready=null;
    }
    synchronized void cancel(){destroyed=true;clean();}
}
