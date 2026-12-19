package io.akeyo.genie.qa;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** One sealed SharedPreferences record, including the rotating refresh credential.
 * App backup is disabled. Only the installation's random host identifier is outside the box. */
final class PhoneOpenAIVault {
    private static final String ALIAS = "genie.chatgpt.v1";
    private final SharedPreferences prefs;

    PhoneOpenAIVault(Context app) {
        prefs = app.getSharedPreferences(ALIAS, Context.MODE_PRIVATE);
    }
    String host() throws Exception {
        String value = prefs.getString("host", "");
        if (!value.isEmpty()) return value;
        value = "urn:uuid:" + UUID.randomUUID();
        PhoneOpenAIProtocol.require(prefs.edit().putString("host", value).commit());
        return value;
    }
    private static SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        PhoneOpenAIProtocol.require(create);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return generator.generateKey();
    }
    JSONObject read() throws Exception {
        String record = prefs.getString("box", "");
        if (record.isEmpty()) return new JSONObject();
        String[] values = record.split("\\.", -1);
        PhoneOpenAIProtocol.require(values.length == 2);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Base64.getUrlDecoder().decode(values[0])));
        cipher.updateAAD(ALIAS.getBytes(StandardCharsets.UTF_8));
        return new JSONObject(new String(cipher.doFinal(Base64.getUrlDecoder().decode(values[1])), StandardCharsets.UTF_8));
    }
    void save(JSONObject profile) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        cipher.updateAAD(ALIAS.getBytes(StandardCharsets.UTF_8));
        byte[] bytes = cipher.doFinal(profile.toString().getBytes(StandardCharsets.UTF_8));
        String box = PhoneOpenAIProtocol.encode(cipher.getIV()) + "." + PhoneOpenAIProtocol.encode(bytes);
        PhoneOpenAIProtocol.require(prefs.edit().putString("box", box).commit());
    }
    void erase() throws Exception {
        boolean removed = prefs.edit().remove("box").commit();
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        store.deleteEntry(ALIAS);
        PhoneOpenAIProtocol.require(removed);
    }
}
