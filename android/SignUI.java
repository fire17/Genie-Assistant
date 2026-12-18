import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.zip.GZIPOutputStream;

/** JDK 17 build step. Sign only the exact page that was packaged into both APKs. */
class SignUI {
    public static void main(String[] args) throws Exception {
        char[] password = System.getenv("GENIE_QA_PASS").toCharArray();
        KeyStore store = KeyStore.getInstance(new File(args[0]), password);
        String alias = Collections.list(store.aliases()).stream().filter(a -> {
            try { return store.isKeyEntry(a); } catch (KeyStoreException e) { throw new IllegalStateException(e); }
        }).findFirst().orElseThrow();
        PrivateKey key = (PrivateKey)store.getKey(alias, password);
        Arrays.fill(password, '\0');
        Path assets = Path.of(args[1]);
        int version = Integer.parseInt(args[2]);
        byte[] host = HexFormat.of().parseHex(Files.readString(assets.resolve("ui-host.txt")));
        byte[] page = Files.readAllBytes(assets.resolve("index.html"));
        if (host.length != 32 || version < 1 || page.length == 0 || page.length > 32 * 1024 * 1024)
            throw new IOException("Invalid UI input");
        byte[] header = java.nio.ByteBuffer.allocate(76).put("GENIEUI1".getBytes(java.nio.charset.StandardCharsets.US_ASCII))
            .putInt(version).put(host).put(MessageDigest.getInstance("SHA-256").digest(page)).array();
        Signature rsa = Signature.getInstance("SHA256withRSA");
        rsa.initSign(key);
        rsa.update(header);
        byte[] sig = rsa.sign();
        try (DataOutputStream out = new DataOutputStream(new FileOutputStream(args[3]))) {
            out.write(header);
            out.writeInt(sig.length);
            out.write(sig);
            try (GZIPOutputStream gzip = new GZIPOutputStream(out)) { gzip.write(page); }
        }
        if (Files.size(Path.of(args[3])) > 16 * 1024 * 1024) throw new IOException("UI too large");
    }
}
