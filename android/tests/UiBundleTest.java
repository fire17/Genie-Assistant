package io.akeyo.genie.qa;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.CertificateFactory;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import java.util.zip.GZIPOutputStream;
import javax.net.ssl.HttpsURLConnection;

public class UiBundleTest {
    // Only the HTTPS transport is fake. A missing Content-Length exercises
    // the wire bound independently of the HTTP response header.
    static final File wire=new File("Genie.ui"),page=new File("chat.part");
    static long declared=-1,read,failAt=Long.MAX_VALUE;
    static int requests,disconnects,streams,closed;
    static class Response extends HttpsURLConnection {
        Response(URL url){super(url);requests++;}
        public void connect(){}
        public void disconnect(){disconnects++;}
        public boolean usingProxy(){return false;}
        public String getCipherSuite(){throw new AssertionError();}
        public java.security.cert.Certificate[] getLocalCertificates(){throw new AssertionError();}
        public java.security.cert.Certificate[] getServerCertificates(){throw new AssertionError();}
        public int getResponseCode(){return 200;}
        public long getContentLengthLong(){return declared;}
        public InputStream getInputStream()throws IOException{
            streams++;
            read=0;
            return new FilterInputStream(new FileInputStream(wire)){
                @Override public int read(byte[] data,int off,int len)throws IOException{
                    if(read>=failAt)throw new IOException("Interrupted transfer");
                    int n=in.read(data,off,len);
                    if(n>0)read+=n;
                    return n;
                }
                @Override public void close()throws IOException{
                    super.close();
                    closed++;
                }
            };
        }
    }
    static void load(PublicKey key,String host,int version,BooleanSupplier active)throws Exception{
        int before=requests;
        try{
            UpdateFeed.fetch("Genie-"+version+".ui",UiBundle.MAX_WIRE,active,
                in->UiBundle.unpack(in,page,key,host,version,active));
        }finally{
            if(requests>before+1||requests!=disconnects||streams!=closed)throw new AssertionError("Request lifecycle");
        }
    }
    interface Check{void run()throws Exception;}
    static void reject(Check task)throws Exception{
        try{task.run();throw new AssertionError("Incorrectly trusted a UI update");}
        catch(UiBundle.NativeChange bad){throw new AssertionError("Failure triggered an APK",bad);}
        catch(IOException|SignatureException expected){}
    }
    public static void main(String[] args)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->new URLStreamHandler(){
            protected URLConnection openConnection(URL url){
                if(!UpdateFeed.trusted(url))throw new AssertionError("Unexpected request");
                return new Response(url);
            }
        });
        String host=new String(Files.readAllBytes(Paths.get("ui-host.txt")),"US-ASCII");
        PublicKey key;
        try(InputStream in=new FileInputStream("qa.der")){
            key=CertificateFactory.getInstance("X.509").generateCertificate(in).getPublicKey();
        }
        Check unpack=()->load(key,host,218,()->true);
        Check cold=()->{
            try(FileInputStream in=new FileInputStream(page)){
                UiBundle info=UiBundle.verifyStored(in,key,host,218);
                byte[] bytes=Files.readAllBytes(page.toPath());
                if(!Arrays.equals(Arrays.copyOfRange(bytes,info.offset,bytes.length),Files.readAllBytes(Paths.get("index.html"))))
                    throw new AssertionError();
            }
        };
        unpack.run();cold.run();
        if(requests!=1||read!=wire.length())throw new AssertionError();
        try(RandomAccessFile db=new RandomAccessFile(page,"rw")){
            db.seek(db.length()-1);
            db.write(0);
        }
        reject(cold);
        try{load(key,"incompatible",218,()->true);throw new AssertionError();}
        catch(UiBundle.NativeChange expected){if(read!=336)throw new AssertionError();}
        reject(()->load(key,host,219,()->true));
        reject(()->load(key,host,218,()->false));
        read=0;
        reject(()->load(key,"incompatible",218,()->read==0));
        if(read<=0||read>=336)throw new AssertionError("Cancellation did not stop the header");
        reject(()->load(key,host,218,()->read<=336));
        if(read<=336||read>=wire.length())throw new AssertionError("Cancellation did not stop the payload");
        failAt=337;
        reject(unpack);
        failAt=Long.MAX_VALUE;
        unpack.run();cold.run();
        reject(()->load(KeyPairGenerator.getInstance("RSA").generateKeyPair().getPublic(),host,218,()->true));
        declared=UiBundle.MAX_WIRE+1;
        int opened=streams;
        reject(unpack);
        if(opened!=streams)throw new AssertionError();
        declared=-1;
        byte[] bytes=Files.readAllBytes(wire.toPath());
        for(int index:new int[]{0,11,43,75,76,80,bytes.length-9}){
            byte[] altered=bytes.clone();
            altered[index]^=1;
            Files.write(wire.toPath(),altered);
            reject(unpack);
        }
        Files.write(wire.toPath(),Arrays.copyOf(bytes,bytes.length-3));
        reject(unpack);
        Files.write(wire.toPath(),Arrays.copyOf(bytes,335));
        reject(()->load(key,"incompatible",218,()->true));
        // A valid signed header followed by oversized compressed data.
        try(OutputStream out=new FileOutputStream(wire)){
            out.write(bytes,0,336);
            try(GZIPOutputStream gzip=new GZIPOutputStream(out){{def.setLevel(0);}}){
                byte[] block=new byte[32768];
                for(int n=0;n<UiBundle.MAX_WIRE;n+=block.length)gzip.write(block);
            }
        }
        reject(unpack);
        if(read!=UiBundle.MAX_WIRE+1)throw new AssertionError("Wire limit missed");
        System.out.println("Signed UI streaming, cold verification, tampering, cancellation, limits and response cleanup passed");
    }
}
