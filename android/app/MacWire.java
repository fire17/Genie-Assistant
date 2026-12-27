package io.akeyo.genie.qa;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.regex.*;
import java.util.function.BooleanSupplier;
import javax.net.ssl.*;

/** No dependency on Android, to exercise the actual phone protocol in the local TLS test. */
final class MacWire {
    private static final Pattern QR=Pattern.compile("genie-mac://connect/v1/([0-9.]{7,15})/([1-9][0-9]{3,4})/([0-9a-f]{64})");
    static final int MAX=4*1024*1024;
    interface Channel {
        byte[] exchange(String header,byte[] data)throws IOException;
        default byte[] exchange(String header,byte[] data,BooleanSupplier allowed)throws IOException{
            if(allowed!=null&&!allowed.getAsBoolean())throw new IOException();
            return exchange(header,data);
        }
        void stop();
    }
    private Channel transport;
    private volatile boolean retired;
    void retire(){retired=true;}
    boolean remote(){return host.isEmpty();}
    String endpoint(){return "genie-mac://connect/"+(remote()?"v2/":"v1/"+host+"/"+port+"/")+pin;}
    void use(Channel channel){if(!remote()||transport!=null)throw new IllegalStateException();transport=channel;}
    void close(){if(transport!=null)transport.stop();}
    final String host,pin;
    final int port;
    private final String key;
    // Local grant binding changes on re-pairing, even with the same Mac.
    final String snapshotScope;
    private final SSLSocketFactory factory;
    static String hex(byte[] bytes){
        StringBuilder out=new StringBuilder();
        for(byte b:bytes)out.append("0123456789abcdef".charAt((b>>4)&15)).append("0123456789abcdef".charAt(b&15));
        return out.toString();
    }
    static String newKey(){
        byte[] b=new byte[32];
        new SecureRandom().nextBytes(b);
        return hex(b);
    }
    MacWire(String address,String secret) throws Exception {
        snapshotScope=hex(MessageDigest.getInstance("SHA-256").digest(
            ("genie.snapshot.1:"+address+":"+secret).getBytes(StandardCharsets.UTF_8)));
        if(address.matches("genie-mac://connect/v2/[0-9a-f]{64}")&&secret.matches("[0-9a-f]{64}")){
            host="";port=0;pin=address.substring(address.lastIndexOf('/')+1);factory=null;key=null;return;
        }
        Matcher m=QR.matcher(address);
        if(!m.matches()||!secret.matches("[0-9a-f]{64}"))throw new IOException();
        host=m.group(1);port=Integer.parseInt(m.group(2));pin=m.group(3);
        String[] ip=host.split("[.]",-1);
        if(ip.length!=4||port>65535||port<1024)throw new IOException();
        byte[] raw=new byte[4];
        for(int i=0;i<ip.length;i++){
            int n=Integer.parseInt(ip[i]);
            if(n>255||!Integer.toString(n).equals(ip[i]))throw new IOException();
            raw[i]=(byte)n;
        }
        if(!InetAddress.getByAddress(raw).isSiteLocalAddress())throw new IOException();
        key=secret;
        SSLContext ctx=SSLContext.getInstance("TLSv1.3");
        ctx.init(null,new TrustManager[]{new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] c,String a)throws CertificateException{throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] c,String a)throws CertificateException{
                if(c==null||c.length!=1)throw new CertificateException();
                c[0].checkValidity();
                try{
                    if(!hex(MessageDigest.getInstance("SHA-256").digest(c[0].getEncoded())).equals(pin))throw new CertificateException();
                }catch(GeneralSecurityException e){throw new CertificateException(e);}
            }
        }},null);
        factory=ctx.getSocketFactory();
    }
    static final class Reply {
        final int status;
        final byte[] bytes;
        final String id;
        Reply(int s,byte[] b,String i){status=s;bytes=b;id=i;}
        String text(){return new String(bytes,StandardCharsets.UTF_8);}
    }
    Reply send(String path,byte[] data,String id)throws IOException {
        return send(path,data,id,null);
    }
    Reply send(String path,byte[] data,String id,BooleanSupplier allowed)throws IOException {
        if(!path.matches("request|confirm|confirm-v3|pull|ack|push|unlink|reset-ack|sync|options|inbox|offer|personal|directory|snapshot|snapshot-stop|snapshot-enable|archive|archive-progress|reply-setup|relay-pull|relay-result|relay-stop|photo-pull|photo-result|photo-stop|media-pull|media-result|media-stop")||data.length>MAX||id!=null&&!id.matches("[0-9a-f]{32}"))throw new IOException();
        if(path.equals("confirm-v3")&&(id!=null||data.length<75||data.length>240))throw new IOException();
        boolean reset=path.equals("reset-ack");
        if(reset!=retired||reset&&(id!=null||data.length!=32||!new String(data,StandardCharsets.US_ASCII).matches("[0-9a-f]{32}")))throw new IOException();
        boolean personal=path.equals("personal");
        if(personal&&(id!=null||data.length>256||data.length!=0&&data.length<34))throw new IOException();
        if(path.equals("reply-setup")&&(data.length!=0||id!=null))throw new IOException();
        boolean relay=path.startsWith("relay-");
        if(relay){
            if(id!=null||data.length>140)throw new IOException();
            String body=new String(data,StandardCharsets.US_ASCII);
            String scope="[0-9a-f]{32}\n[0-9a-f]{64}";
            if(path.equals("relay-stop")?data.length!=0:
                !body.matches(scope+(path.equals("relay-pull")?"":"\n[0-9a-f]{32}\n(sent|failed|unknown)")))throw new IOException();
        }
        boolean photo=path.startsWith("photo-")||path.startsWith("media-");
        if(photo){
            if(id!=null||data.length>2*1024*1024+137||path.endsWith("-result")&&allowed==null)throw new IOException();
            // Inspect the fixed ASCII proof only. Never turn media bytes into a String.
            int prefix=Math.min(131,data.length);
            String proof=new String(data,0,prefix,StandardCharsets.US_ASCII);
            String scope="[0-9a-f]{32}\n[0-9a-f]{64}";
            if(path.endsWith("-stop")?data.length!=0:
                path.endsWith("-pull")?!proof.matches(path.equals("media-pull")?scope+"(\\n[123])?":scope):
                !proof.matches(scope+"\n[0-9a-f]{32}\n")||data.length<138)throw new IOException();
        }
        boolean snapshot=path.startsWith("snapshot")||path.startsWith("archive");
        if(snapshot&&(id!=null||data.length>524288||(!path.equals("snapshot")&&!path.equals("archive")&&data.length!=0)))throw new IOException();
        if(remote()){
            if(transport==null)throw new IOException();
            byte[] packet=transport.exchange(path+(id==null?"":" "+id),data,allowed);
            int n=0;
            while(n<packet.length && n<37 && packet[n]!=10)n++;
            if(n==packet.length || packet[n]!=10)throw new IOException();
            String header=new String(packet,0,n,StandardCharsets.US_ASCII);
            boolean picture=path.equals("pull")&&header.startsWith("200");
            if(!header.matches(picture?"200 [0-9a-f]{32}":"200|204|400|403|409|412|503"))throw new IOException();
            int status=Integer.parseInt(header.substring(0,3));
            int limit=picture?MAX:(path.equals("sync")||path.equals("inbox")||path.equals("directory"))?524288:path.equals("relay-pull")?32768:photo&&path.endsWith("-pull")?1024:160;
            if(packet.length-n-1>limit || status!=200&&packet.length!=n+1)throw new IOException();
            if(status==403)close();
            if(status==412&&path.equals("confirm"))throw new IOException();
            return new Reply(status==412&&!path.equals("directory")&&!snapshot&&!personal&&!reset&&!relay&&!photo?403:status,java.util.Arrays.copyOfRange(packet,n+1,packet.length),picture?header.substring(4):null);
        }
        HttpsURLConnection c=(HttpsURLConnection)new URL("https",host,port,"/"+path).openConnection(Proxy.NO_PROXY);
        c.setSSLSocketFactory(factory);
        c.setInstanceFollowRedirects(false);
        c.setRequestMethod("POST");
        c.setUseCaches(false);
        c.setConnectTimeout(4000);
        c.setReadTimeout(12000);
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(data.length);
        c.setRequestProperty("Authorization","Bearer "+key);
        c.setRequestProperty("Content-Type","application/octet-stream");
        if(id!=null)c.setRequestProperty("X-Genie-Photo",id);
        try {
            try(OutputStream out=c.getOutputStream()){
                if(allowed!=null&&!allowed.getAsBoolean())throw new IOException();
                out.write(data);
            }
            int status=c.getResponseCode();
            if(status!=200)return new Reply(status,new byte[0],null);
            String receipt=c.getHeaderField("X-Genie-Photo");
            if(path.equals("pull")&&(receipt==null||!receipt.matches("[0-9a-f]{32}")))throw new IOException();
            int limit=path.equals("pull")?MAX:(path.equals("sync")||path.equals("inbox")||path.equals("directory"))?524288:path.equals("relay-pull")?32768:photo&&path.endsWith("-pull")?1024:160;
            try(InputStream in=c.getInputStream()){
                ByteArrayOutputStream output=new ByteArrayOutputStream();
                byte[] b=new byte[16384];int n;
                while((n=in.read(b))!=-1){
                    if(output.size()+n>limit)throw new IOException();
                    output.write(b,0,n);
                }
                return new Reply(status,output.toByteArray(),receipt);
            }
        } finally {c.disconnect();}
    }
}
