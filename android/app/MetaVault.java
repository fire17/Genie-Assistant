package io.akeyo.genie.qa;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** The only handoff from the login process is a sealed file for this attempt.
 * Nothing from the provider is put in an Intent, a URL or the chat WebView. */
final class MetaVault {
    private static String alias(String provider,String id){
        if(!MetaPolicy.known(provider)||!MetaPolicy.scope(id))throw new IllegalArgumentException();
        return "genie-meta-"+provider+"-"+id;
    }
    static File directory(Context app,String provider,String id){
        return new File(app.getNoBackupFilesDir(),alias(provider,id));
    }
    private static KeyStore keys() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }
    static void save(Context app,String provider,String id,Map<String,String> session)throws Exception{
        File root=directory(app,provider,id);
        if(!root.mkdir())throw new IOException();
        String tag=alias(provider,id);
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(tag,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setKeySize(256)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,gen.generateKey());
        cipher.updateAAD(tag.getBytes(StandardCharsets.UTF_8));
        byte[] cache=new byte[32];new SecureRandom().nextBytes(cache);
        JSONObject payload=new JSONObject().put("provider",provider).put("cookies",new JSONObject(session))
            .put("cacheKey",Base64.encodeToString(cache,Base64.NO_WRAP));
        byte[] body=cipher.doFinal(payload.toString().getBytes(StandardCharsets.UTF_8));
        AtomicFile file=new AtomicFile(new File(root,"session"));
        FileOutputStream stream=file.startWrite();
        try{
            if(cipher.getIV().length!=12)throw new IOException();
            stream.write(cipher.getIV());stream.write(body);file.finishWrite(stream);
        }catch(Exception e){file.failWrite(stream);throw e;}
    }
    static byte[] unlock(Context app,String provider,String id)throws Exception{
        String tag=alias(provider,id);
        AtomicFile file=new AtomicFile(new File(directory(app,provider,id),"session"));
        if(file.getBaseFile().length()>65536)throw new IOException();
        byte[] data=file.readFully();
        if(data.length<=28)throw new IOException();
        SecretKey key=(SecretKey)keys().getKey(tag,null);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,data,0,12));
        cipher.updateAAD(tag.getBytes(StandardCharsets.UTF_8));
        return cipher.doFinal(data,12,data.length-12);
    }
    static void remove(Context app,String provider,String id){
        if(!MetaPolicy.scope(id))return;
        try{keys().deleteEntry(alias(provider,id));}catch(Exception ignored){}
        erase(directory(app,provider,id));
    }
    private static void erase(File f){
        if(f.isDirectory()&&!java.nio.file.Files.isSymbolicLink(f.toPath())){
            File[] files=f.listFiles();if(files!=null)for(File child:files)erase(child);
        }
        f.delete();
    }
}
