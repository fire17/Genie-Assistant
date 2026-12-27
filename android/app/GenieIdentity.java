package io.akeyo.genie.qa;

import android.content.Context;
import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;

/** Local identity independent of a link. No device grants or provider sessions.
 * Only callable from the native account UI and the consented sync worker. */
final class GenieIdentity {
    final String id,name;
    private static final byte[] DOMAIN="genie.identity.android.v1".getBytes(StandardCharsets.UTF_8);
    private GenieIdentity(String id,String name)throws IOException {
        if(!id.matches("[a-f0-9]{32}")||name.isEmpty()||!name.equals(name.trim())||
            name.codePointCount(0,name.length())>40||name.matches("(?s).*[\\p{Cc}\\p{Cf}].*"))throw new IOException();
        this.id=id;this.name=name;
    }
    byte[] data(){return (id+"\n"+name).getBytes(StandardCharsets.UTF_8);}
    private static AtomicFile file(Context c){
        return new AtomicFile(new File(c.getNoBackupFilesDir(),"genie-identity-v1"));
    }
    static synchronized GenieIdentity read(Context c)throws Exception {
        AtomicFile store=file(c);
        if(!store.getBaseFile().exists())return null;
        byte[] data=store.readFully();
        if(data.length>512||data.length<28)throw new IOException();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,MacPhotos.secret(false),new GCMParameterSpec(128,data,0,12));
        cipher.updateAAD(DOMAIN);
        String text=new String(cipher.doFinal(data,12,data.length-12),StandardCharsets.UTF_8);
        if(text.indexOf('\n')!=32)throw new IOException();
        return new GenieIdentity(text.substring(0,32),text.substring(33));
    }
    static GenieIdentity propose(String name)throws IOException{
        byte[] id=new byte[16];
        new SecureRandom().nextBytes(id);
        return new GenieIdentity(MacWire.hex(id),name);
    }
    static synchronized void create(Context c,String name)throws Exception{
        if(read(c)!=null||MacAccount.enabled())throw new IOException();
        GenieIdentity next=propose(name);
        keep(c,next.id,next.name);
    }
    static synchronized void keep(Context c,String id,String name)throws Exception{
        GenieIdentity previous=read(c);
        if(previous!=null&&!previous.id.equals(id))throw new IOException();
        GenieIdentity next=new GenieIdentity(id,name);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,MacPhotos.secret(true));
        cipher.updateAAD(DOMAIN);
        byte[] sealed=cipher.doFinal(next.data());
        AtomicFile store=file(c);
        FileOutputStream out=store.startWrite();
        try{
            out.write(cipher.getIV());out.write(sealed);store.finishWrite(out);
        }catch(Exception e){store.failWrite(out);throw e;}
    }
    static synchronized void forget(Context c,String id)throws Exception{
        GenieIdentity old=read(c);
        if(MacAccount.enabled()||old==null||!old.id.equals(id))throw new IOException();
        file(c).delete();
        if(file(c).getBaseFile().exists())throw new IOException();
    }
}
