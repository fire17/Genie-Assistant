package io.akeyo.genie.qa;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

/** Linux musl lacks Android's resolver. Provide only DNS and byte forwarding for
 * Codex origins. Only a live call can use its additional sideband host. TLS and all authentication stay in the official server. */
final class PhoneCodexTunnel implements Closeable {
    private final ServerSocket listener;
    private final String secret;
    private final Set<Socket> sockets=Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final ExecutorService pool=Executors.newCachedThreadPool();
    private final Semaphore slots=new Semaphore(12);

    static boolean hasResolver() {
        // On systems that supply Linux resolver settings prefer the runtime's own DNS.
        try (BufferedReader file=new BufferedReader(new FileReader("/etc/resolv.conf"))) {
            for (String line; (line=file.readLine())!=null;)
                if (line.trim().matches("nameserver\\s+[^#\\s]+.*")) return true;
        } catch (IOException ignored) {}
        return false;
    }

    static void exportSystemRoots(File file) throws Exception {
        TrustManagerFactory trust=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trust.init((KeyStore)null);
        Base64.Encoder pem=Base64.getMimeEncoder(64,new byte[]{'\n'});
        try (OutputStream out=new BufferedOutputStream(new FileOutputStream(file))) {
            int count=0;
            for (TrustManager manager : trust.getTrustManagers()) {
                if (!(manager instanceof X509TrustManager)) continue;
                for (X509Certificate cert : ((X509TrustManager)manager).getAcceptedIssuers()) {
                    out.write("-----BEGIN CERTIFICATE-----\n".getBytes(StandardCharsets.US_ASCII));
                    out.write(pem.encode(cert.getEncoded()));
                    out.write("\n-----END CERTIFICATE-----\n".getBytes(StandardCharsets.US_ASCII));
                    count++;
                }
            }
            if (count==0) throw new IOException("unavailable");
        }
    }
    private final boolean live;
    PhoneCodexTunnel(boolean live) throws IOException {
        this.live=live;
        byte[] random=new byte[24];
        new SecureRandom().nextBytes(random);
        secret="genie:"+Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        listener=new ServerSocket(0,8,InetAddress.getByName("127.0.0.1"));
        pool.execute(this::listen);
    }
    String address() { return "http://"+secret+"@127.0.0.1:"+listener.getLocalPort(); }
    private void listen() {
        while (!listener.isClosed()) {
            try {
                Socket local=listener.accept();
                if (!slots.tryAcquire()) { local.close(); continue; }
                sockets.add(local);
                try { pool.execute(()->forward(local)); }
                catch (RejectedExecutionException stopped) { local.close(); return; }
            } catch (IOException stopped) { return; }
        }
    }
    // Read exactly the CONNECT headers so no TLS bytes are consumed or decoded.
    static String destination(InputStream input, String secret) throws IOException {
        return destination(input,secret,false);
    }
    static String destination(InputStream input, String secret, boolean live) throws IOException {
        StringBuilder line=new StringBuilder();
        String host=null;
        boolean authenticated=false;
        String expected="Basic "+Base64.getEncoder().encodeToString(secret.getBytes(StandardCharsets.US_ASCII));
        for (int i=0;i<8192;i++) {
            int b=input.read();
            if (b<0 || b>126) break;
            if (b!='\n') { line.append((char)b); continue; }
            if (line.length()==0 || line.charAt(line.length()-1)!='\r') break;
            String value=line.substring(0,line.length()-1);
            line.setLength(0);
            if (host==null) {
                // The official ChatGPT WebRTC client opens a TLS sideband.
                // Only the live process gets this route and still needs its per-process secret.
                if (!value.matches("CONNECT (chatgpt\\.com|auth\\.openai\\.com):443 HTTP/1\\.[01]")
                    && !(live && value.matches("CONNECT api\\.openai\\.com:443 HTTP/1\\.[01]"))) break;
                host=value.substring(8,value.indexOf(':'));
            } else if (value.isEmpty()) {
                if (authenticated) return host;
                break;
            } else {
                int colon=value.indexOf(':');
                if (colon<=0) break;
                if ("Proxy-Authorization".equalsIgnoreCase(value.substring(0,colon))) {
                    if (authenticated || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII),
                            value.substring(colon+1).trim().getBytes(StandardCharsets.US_ASCII))) break;
                    authenticated=true;
                }
            }
        }
        throw new IOException("unsafe");
    }
    private void forward(Socket local) {
        Socket remote=new Socket();
        sockets.add(remote);
        try (Socket client=local; Socket origin=remote) {
            if (listener.isClosed()) return;
            client.setSoTimeout(5000);
            String host=destination(client.getInputStream(),secret,live);
            origin.connect(new InetSocketAddress(host,443),15000);
            // The live control stream can be idle in either direction while
            // media is active. Its owner closes every socket on stop or pause.
            boolean control=live&&!"auth.openai.com".equals(host);
            origin.setSoTimeout(control?0:180000);
            client.setSoTimeout(control?0:180000);
            if(control)origin.setKeepAlive(true);
            client.getOutputStream().write("HTTP/1.1 200 Connection Established\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            pool.execute(()->pipe(client,origin));
            pipe(origin,client);
        } catch (IOException | RejectedExecutionException ignored) {
            // Never surface private network details to logs or JS.
        } finally {
            sockets.remove(local);
            sockets.remove(remote);
            slots.release();
        }
    }
    private static void pipe(Socket from, Socket to) {
        try {
            byte[] buffer=new byte[16384];
            InputStream input=from.getInputStream();
            OutputStream output=to.getOutputStream();
            for (int n;(n=input.read(buffer))!=-1;) output.write(buffer,0,n);
            to.shutdownOutput();
        } catch (IOException broken) {
            try { to.close(); } catch (IOException ignored) {}
        }
    }
    @Override public void close() {
        try { listener.close(); } catch (IOException ignored) {}
        pool.shutdownNow();
        for (Socket socket : sockets) try { socket.close(); } catch (IOException ignored) {}
    }
}
