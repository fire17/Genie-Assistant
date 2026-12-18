package io.akeyo.genie.qa;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.CertificateFactory;
import java.util.Arrays;

public class UiBundleTest {
    interface Check{void run()throws Exception;}
    static void reject(Check task)throws Exception{
        try{task.run();throw new AssertionError("Incorrectly trusted a UI update");}
        catch(IOException|SignatureException expected){}
    }
    public static void main(String[] args)throws Exception{
        File wire=new File("Genie.ui"),page=new File("chat.part");
        String host=new String(Files.readAllBytes(Paths.get("ui-host.txt")),"US-ASCII");
        PublicKey key;
        try(InputStream in=new FileInputStream("qa.der")){
            key=CertificateFactory.getInstance("X.509").generateCertificate(in).getPublicKey();
        }
        Check unpack=()->UiBundle.unpack(wire,page,key,host,218,()->true);
        Check cold=()->{
            try(FileInputStream in=new FileInputStream(page)){
                UiBundle info=UiBundle.verifyStored(in,key,host,218);
                byte[] bytes=Files.readAllBytes(page.toPath());
                if(!Arrays.equals(Arrays.copyOfRange(bytes,info.offset,bytes.length),Files.readAllBytes(Paths.get("index.html"))))
                    throw new AssertionError();
            }
        };
        unpack.run();cold.run();
        try(RandomAccessFile db=new RandomAccessFile(page,"rw")){
            db.seek(db.length()-1);
            db.write(0);
        }
        reject(cold);
        reject(()->UiBundle.unpack(wire,page,key,"incompatible",218,()->true));
        reject(()->UiBundle.unpack(wire,page,key,host,219,()->true));
        reject(()->UiBundle.unpack(wire,page,key,host,218,()->false));
        reject(()->UiBundle.unpack(wire,page,KeyPairGenerator.getInstance("RSA").generateKeyPair().getPublic(),host,218,()->true));
        byte[] bytes=Files.readAllBytes(wire.toPath());
        for(int index:new int[]{0,11,43,75,76,80,bytes.length-9}){
            byte[] altered=bytes.clone();
            altered[index]^=1;
            Files.write(wire.toPath(),altered);
            reject(unpack);
        }
        Files.write(wire.toPath(),Arrays.copyOf(bytes,bytes.length-3));
        reject(unpack);
        System.out.println("Signed UI roundtrip, cold verification, tampering, wrong key, host, revision and cancellation passed");
    }
}
