package io.akeyo.genie.qa;

import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.MGF1ParameterSpec;
import javax.crypto.Cipher;
import javax.crypto.spec.*;
import org.json.JSONObject;

/** The WebView only transports a sealed envelope. The Android key never leaves Keystore. */
final class PhoneLink {
    private final SharedPreferences store;
    private static final String ACTIVE="genie.api.active.", PENDING="genie.api.pending";
    private String pending;
    private final SecureRandom random=new SecureRandom();
    PhoneLink(Context c){store=c.getSharedPreferences("phone.link",Context.MODE_PRIVATE);}
    private KeyStore keys() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);return ks;
    }
    private static byte[] bytes(String b){return Base64.decode(b,Base64.NO_WRAP);}
    synchronized boolean paired(){return store.contains("box");}
    synchronized String request(){
        try{
            cancel();
            remove(store.getString(PENDING,null));
            pending=ACTIVE+Long.toHexString(random.nextLong());
            store.edit().putString(PENDING,pending).commit();
            KeyPairGenerator rsa=KeyPairGenerator.getInstance("RSA","AndroidKeyStore");
            rsa.initialize(new KeyGenParameterSpec.Builder(pending,KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(2048).setDigests(KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA1)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP).build());
            return Base64.encodeToString(rsa.generateKeyPair().getPublic().getEncoded(),Base64.NO_WRAP);
        }catch(Exception e){cancel();return "";}
    }
    private void remove(String name){
        try{if(name!=null&&name.startsWith(ACTIVE))keys().deleteEntry(name);}catch(Exception ignored){}
    }
    synchronized void cancel(){
        if(pending==null||!pending.equals(store.getString(PENDING,null)))return;
        remove(pending);
        store.edit().remove(PENDING).commit();pending=null;
    }
    synchronized void forget(){
        cancel();remove(store.getString("alias",null));store.edit().clear().commit();
    }
    synchronized boolean install(String box){
        if(pending==null||!pending.equals(store.getString(PENDING,null))||box.length()>65536)return false;
        try{
            JSONObject link=open(pending,box).getJSONObject("link");
            if(!link.getString("secret").matches("[a-f0-9]{64}")||
               !link.getString("owner").matches("[a-f0-9]{64}"))return false;
            String old=store.getString("alias",null);
            if(!store.edit().remove("paused").putString("alias",pending).putString("box",box).remove(PENDING).commit())return false;
            pending=null;remove(old);return true;
        }catch(Exception e){return false;}
    }
    synchronized JSONObject credentials() throws Exception {
        return open(store.getString("alias",""),store.getString("box",""));
    }
    synchronized String challenge(String box){
        if(pending==null||!pending.equals(store.getString(PENDING,null))||box.length()>4096)return "";
        try{
            String value=decrypt(pending,box).getString("challenge");
            return value.matches("[a-f0-9]{64}")?value:"";
        }catch(Exception e){return "";}
    }
    private JSONObject decrypt(String alias,String box)throws Exception {
        JSONObject wrap=new JSONObject(box);
        Cipher rsa=Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");
        rsa.init(Cipher.DECRYPT_MODE,keys().getKey(alias,null),
            new OAEPParameterSpec("SHA-256","MGF1",MGF1ParameterSpec.SHA1,PSource.PSpecified.DEFAULT));
        Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE,new SecretKeySpec(rsa.doFinal(bytes(wrap.getString("key"))),"AES"),
                 new GCMParameterSpec(128,bytes(wrap.getString("iv"))));
        aes.updateAAD("genie/phone/1".getBytes(StandardCharsets.UTF_8));
        return new JSONObject(new String(aes.doFinal(bytes(wrap.getString("body"))),StandardCharsets.UTF_8));
    }
    private JSONObject open(String alias,String box)throws Exception {
        JSONObject fields=decrypt(alias,box);
        // Pin the approved APIPlan WSS endpoint and model without publishing the private configuration.
        byte[] digest=MessageDigest.getInstance("SHA-256").digest(fields.getString("url").getBytes(StandardCharsets.UTF_8));
        StringBuilder hex=new StringBuilder();
        for(byte b:digest)hex.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
        if(!hex.toString().equals("a515d7666d7e476522ae998b0893fc68869ba394bae3c52228ca5be8a7b2f43f")
            ||!fields.getString("token").matches("[!-~]{20,256}")||!fields.has("session"))throw new SecurityException();
        return fields;
    }
}
