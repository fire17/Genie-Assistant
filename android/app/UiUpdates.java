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
    private static String host(Context c)throws IOException{
        byte[] bytes=new byte[64];
        try(DataInputStream in=new DataInputStream(c.getAssets().open("ui-host.txt"))){
            in.readFully(bytes);
            if(in.read()!=-1)throw new IOException();
        }
        return new String(bytes,StandardCharsets.US_ASCII);
    }
    private static PublicKey key(Context c)throws Exception{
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
    private static void discard(Context c,int failed){
        verified=trial=offset=0;
        page(c).delete();
        prefs(c).edit().remove("version").remove("trial").putInt("failed",failed).apply();
    }
    // False means a signed native change or a known failed UI. Transport and
    // verification failures defer the check and never start the APK path.
    static boolean stage(Context c,UpdateFeed feed,long installed,BooleanSupplier active)throws IOException{
        if(!active.getAsBoolean()||feed.version<=installed||prefs(c).getInt("failed",0)==feed.version)return false;
        File dir=c.getNoBackupFilesDir(),wire=new File(dir,"ui.gz.part"),tmp=new File(dir,"chat.part");
        try{
            PublicKey key=key(c);
            String host=host(c);
            try(OutputStream out=new FileOutputStream(wire)){
                UpdateFeed.fetch("Genie-"+feed.version+".ui",out,UiBundle.MAX_WIRE,null,active);
            }
            UiBundle bundle=UiBundle.unpack(wire,tmp,key,host,feed.version,active);
            synchronized(UiUpdates.class){
                if(!active.getAsBoolean()||!AppUpdates.enabled(c)||installed!=installed(c))return false;
                if(version(c)>=feed.version)return true;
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
        finally{wire.delete();tmp.delete();}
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
