package io.akeyo.genie.qa;

import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;

/** Explicit per-install opt-in, independent of pairing, device IDs and account data.
 * The bridge handles trusted gestures. Neither it nor preferences receive the code. */
final class DirectUpdates {
    private static final String ALIAS="genie.direct.v1", SALT="directSalt", CLIP="genie.direct.clip";
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static String owned;

    static boolean enabled(Context app){return AppUpdates.prefs(app).contains(SALT);}
    static synchronized String key(Context app){
        String salt=AppUpdates.prefs(app).getString(SALT,null);
        if(salt==null||!salt.matches("[a-f0-9]{32}"))return null;
        try{return derive(salt,false);}catch(Exception unavailable){return null;}
    }
    private static String random(){
        byte[] bytes=new byte[16];
        new SecureRandom().nextBytes(bytes);
        return UpdateFeed.hex(bytes);
    }
    private static String derive(String salt,boolean create)throws Exception{
        KeyStore keys=KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        SecretKey key=(SecretKey)keys.getKey(ALIAS,null);
        if(key==null){
            if(!create)return null;
            KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256,"AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN)
                    .setDigests(KeyProperties.DIGEST_SHA256).setKeySize(256).build());
            key=generator.generateKey();
        }
        Mac mac=Mac.getInstance("HmacSHA256");
        mac.init(key);
        return "GDU1-"+UpdateFeed.hex(mac.doFinal(("genie-direct-v1:"+salt).getBytes(StandardCharsets.US_ASCII)));
    }
    private static void changed(Context app){
        if(Looper.myLooper()==Looper.getMainLooper())AppUpdates.directChanged(app);
        else main.post(()->AppUpdates.directChanged(app));
    }
    static synchronized boolean copy(GenieChat chat){
        Context app=chat.getApplicationContext();
        try{
            String salt=AppUpdates.prefs(app).getString(SALT,null);
            boolean first=salt==null;
            if(first)salt=random();
            ClipData data=ClipData.newPlainText("Genie",derive(salt,true));
            String id=random();
            PersistableBundle flags=new PersistableBundle();
            flags.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE,true);
            flags.putString(CLIP,id);
            data.getDescription().setExtras(flags);
            if(!chat.hasWindowFocus()||!chat.surface.releaseReady())return false;
            chat.getSystemService(ClipboardManager.class).setPrimaryClip(data);
            owned=id;
            main.postDelayed(()->clear(app,id),60000L);
            if(first){
                AppUpdates.prefs(app).edit().putString(SALT,salt).apply();
                changed(app);
            }
            return true;
        }catch(Exception unavailable){return false;}
    }
    private static synchronized void clear(Context app,String id){
        if(id==null||!id.equals(owned))return;
        try{
            ClipboardManager manager=app.getSystemService(ClipboardManager.class);
            ClipDescription desc=manager.getPrimaryClipDescription();
            if(desc!=null&&desc.getExtras()!=null&&id.equals(desc.getExtras().getString(CLIP)))
                manager.clearPrimaryClip();
        }catch(RuntimeException unavailable){/* Clipboard access requires focus. */}
    }
    static synchronized boolean disable(GenieChat chat){
        Context app=chat.getApplicationContext();
        if(!chat.hasWindowFocus()||!chat.surface.releaseReady())return false;
        AppUpdates.prefs(app).edit().remove(SALT).apply();
        clear(app,owned);
        owned=null;
        changed(app);
        return true;
    }
}
