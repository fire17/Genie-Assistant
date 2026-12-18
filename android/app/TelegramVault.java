package io.akeyo.genie.qa;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Installed only in the bundled chat WebView. Telegram never gets an
 * interface to Genie Link, and the session never goes into browser storage. */
final class TelegramVault {
    private static final String ALIAS="genie.telegram.v1", RECORD="session";
    private final GenieChat host;
    private final WebView web;
    private final SharedPreferences prefs;
    private boolean secured;

    TelegramVault(GenieChat host, WebView web) {
        this.host=host;
        this.web=web;
        prefs=host.getSharedPreferences(ALIAS,Context.MODE_PRIVATE);
        web.addJavascriptInterface(this,"GenieTelegram");
    }

    private boolean local() {
        return !host.isFinishing()&&!host.isDestroyed()&&
            "https://appassets.androidplatform.net/index.html".equals(web.getUrl());
    }

    // JavascriptInterface runs on the bridge thread. Check the actual page
    // and, for a send, consume exactly one recent unobscured user gesture.
    private boolean allowed(boolean gesture) {
        FutureTask<Boolean> check=new FutureTask<>(()->local()&&(!gesture||host.consumeSmsGesture()));
        web.post(check);
        try {return check.get(1,TimeUnit.SECONDS);}
        catch(Exception ignored){check.cancel(false);return false;}
    }

    @JavascriptInterface public boolean approveSend(){return allowed(true);}
    @JavascriptInterface public boolean paired(){return prefs.contains(RECORD);}
    @JavascriptInterface public void registration(){
        web.post(()->{
            if(!local()||!host.consumeSmsGesture())return;
            try {host.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://my.telegram.org/apps")));}
            catch(RuntimeException ignored){}
        });
    }
    @JavascriptInterface public void protect(boolean on){
        web.post(()->{
            int flag=WindowManager.LayoutParams.FLAG_SECURE;
            if(on&&local()&&(host.getWindow().getAttributes().flags&flag)==0){
                host.getWindow().addFlags(flag);
                secured=true;
            }else if(!on&&secured){
                host.getWindow().clearFlags(flag);
                secured=false;
            }
        });
    }

    private static SecretKey key(boolean create)throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
        if(!create)throw new IllegalStateException();
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }
    @JavascriptInterface public synchronized String load(){
        if(!allowed(false))return "";
        try{
            String[] parts=prefs.getString(RECORD,"").split("\\.");
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
        }catch(Exception ignored){return "";}
    }
    @JavascriptInterface public synchronized boolean save(String value){
        if(value==null||value.length()>8192||!allowed(false))return false;
        try{
            JSONObject record=new JSONObject(value);
            if(record.length()!=4||record.getInt("apiId")<=0||!record.getString("apiHash").matches("[a-f0-9]{32}")||
                record.getLong("account")<=0||record.getString("session").isEmpty())return false;
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key(true));
            byte[] bytes=cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String box=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(bytes,Base64.NO_WRAP);
            return prefs.edit().putString(RECORD,box).commit();
        }catch(Exception ignored){return false;}
    }
    @JavascriptInterface public synchronized boolean clear(){
        if(!allowed(false))return false;
        boolean removed=prefs.edit().remove(RECORD).commit();
        try{
            KeyStore store=KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            store.deleteEntry(ALIAS);
        }catch(Exception ignored){}
        return removed;
    }
}
