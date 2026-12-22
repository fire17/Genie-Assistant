package io.akeyo.genie.qa;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.security.cert.CertificateFactory;
import java.util.function.BooleanSupplier;

/** Signed, host-compatible pages activate at a new surface boundary, never inside a draft. */
final class UiUpdates {
    private static int verified,offset,trial;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("qa-ui",Context.MODE_PRIVATE);}
    private static File page(Context c){return new File(c.getNoBackupFilesDir(),"chat.ui");}
    static String host(Context c)throws IOException{
        byte[] bytes=new byte[64];
        try(DataInputStream in=new DataInputStream(c.getAssets().open("ui-host.txt"))){
            in.readFully(bytes);
            if(in.read()!=-1)throw new IOException();
        }
        return new String(bytes,StandardCharsets.US_ASCII);
    }
    static PublicKey key(Context c)throws Exception{
        if(!UpdateFeed.PACKAGE.equals(c.getPackageName()))throw new IOException();
        PackageInfo pkg=c.getPackageManager().getPackageInfo(c.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
        Signature[] keys=pkg.signingInfo.getApkContentsSigners();
        if(keys.length!=1)throw new IOException();
        byte[] cert=keys[0].toByteArray();
        if(!UpdateFeed.SIGNER.equals(UpdateFeed.hex(UpdateFeed.digest().digest(cert))))throw new IOException();
        return CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(cert)).getPublicKey();
    }
    static int installed(Context c){
        try{return (int)c.getPackageManager().getPackageInfo(c.getPackageName(),0).getLongVersionCode();}
        catch(PackageManager.NameNotFoundException e){return Integer.MAX_VALUE;}
    }
    static synchronized int version(Context c){
        SharedPreferences state=prefs(c);
        int v=state.getInt("version",0);
        if(v==0)return 0;
        int base=installed(c);
        if(v<=base||state.getInt("base",0)!=base||!page(c).isFile()){
            discard(c,0);
            return 0;
        }
        // A previous process died during the first launch without reaching the ready callback.
        if(state.getInt("trial",0)==v&&trial!=v){
            discard(c,v);
            return 0;
        }
        return v;
    }
    static synchronized boolean restoreBundled(Context c,int flagged){
        if(flagged<=0||version(c)!=flagged)return false;
        discard(c,flagged);
        return true;
    }
    private static void discard(Context c,int failed){
        verified=trial=offset=0;
        page(c).delete();
        prefs(c).edit().remove("version").remove("trial").putInt("failed",failed).apply();
    }
    // Keep the previous healthy page active until the foreground controller
    // confirms that the automatic transfer still has permission to activate.
    static final class Pending implements AutoCloseable {
        private File file;
        private File cache;
        void cache(File target){cache=target;}
        boolean park(){
            if(cache==null||file==null||!file.renameTo(cache))return false;
            file=null;
            return true;
        }
        private int base,version,body;
        boolean activate(Context c,int requested){
            synchronized(UiUpdates.class){
                if(file==null)return version(c)==requested;
                if(version!=requested||installed(c)!=base||!file.renameTo(page(c)))return false;
                file=null;
                trial=0;verified=version;offset=body;
                prefs(c).edit().putInt("base",base).putInt("version",verified).remove("trial").apply();
                return true;
            }
        }
        @Override public void close(){if(file!=null){file.delete();file=null;}}
    }

    // False means a signed native change or a known failed UI. Transport and
    // verification failures defer the check and never start the APK path.
    static boolean stage(Context c,UpdateFeed feed,long installed,BooleanSupplier active)throws IOException{
        return stage(c,feed,installed,active,null);
    }
    static boolean stage(Context c,UpdateFeed feed,long installed,BooleanSupplier active,Pending pending)throws IOException{
        if(!active.getAsBoolean()||feed.version<=installed||prefs(c).getInt("failed",0)==feed.version)return false;
        File dir=c.getNoBackupFilesDir(),tmp=new File(dir,"chat.part");
        try{
            new File(dir,"ui.gz.part").delete(); // Left by an interrupted older updater.
            PublicKey key=key(c);
            String host=host(c);
            if(pending!=null&&pending.cache!=null&&pending.cache.isFile()){
                // A hidden file is inert. Recheck its signature, host, version and entire body before use.
                try(FileInputStream in=new FileInputStream(pending.cache)){
                    UiBundle held=UiBundle.verifyStored(in,key,host,feed.version);
                    pending.base=(int)installed;pending.version=feed.version;
                    pending.body=held.offset;pending.file=pending.cache;
                    return true;
                }catch(Exception invalid){pending.cache.delete();}
            }
            UiBundle bundle=UpdateFeed.fetch("Genie-"+feed.version+".ui",UiBundle.MAX_WIRE,active,
                wire->UiBundle.unpack(wire,tmp,key,host,feed.version,active));
            synchronized(UiUpdates.class){
                if(!active.getAsBoolean()||!AppUpdates.enabled(c)||installed!=installed(c))return false;
                if(version(c)>=feed.version)return true;
                if(pending!=null){
                    pending.base=(int)installed;pending.version=feed.version;
                    pending.body=bundle.offset;pending.file=tmp;
                    return true;
                }
                if(!tmp.renameTo(page(c)))throw new IOException();
                trial=0;
                verified=feed.version;
                offset=bundle.offset;
                if(!prefs(c).edit().putInt("base",(int)installed).putInt("version",verified).remove("trial").commit()){
                    discard(c,0);
                    throw new IOException();
                }
                return true;
            }
        }catch(UiBundle.NativeChange changed){return false;}
        catch(Exception failed){throw new IOException("UI update deferred",failed);}
        finally{if(pending==null||pending.file==null)tmp.delete();}
    }

    // Invoked on WebView's request thread. A single open descriptor survives an atomic replacement.
    static final class Page {
        final int version;
        final InputStream body;
        Page(int version,InputStream body){this.version=version;this.body=body;}
    }
    static synchronized Page open(Context c)throws IOException{
        int v=version(c);
        if(v!=0){
            FileInputStream in=null;
            try{
                in=new FileInputStream(page(c));
                if(verified!=v){
                    offset=UiBundle.verifyStored(in,key(c),host(c),v).offset;
                    verified=v;
                }
                in.getChannel().position(offset);
                if(prefs(c).getInt("healthy",0)!=v&&trial!=v){
                    if(!prefs(c).edit().putInt("trial",v).commit())throw new IOException();
                    trial=v;
                }
                return new Page(v,in);
            }catch(Exception failed){
                if(in!=null)try{in.close();}catch(IOException ignored){}
                discard(c,v);
            }
        }
        return new Page(0,c.getAssets().open("index.html"));
    }
    static synchronized void finished(Context c,int v,boolean healthy){
        if(v==0||prefs(c).getInt("version",0)!=v)return;
        if(!healthy){discard(c,v);return;}
        if(trial==v){
            prefs(c).edit().putInt("healthy",v).remove("trial").apply();
            trial=0;
        }
    }
}
