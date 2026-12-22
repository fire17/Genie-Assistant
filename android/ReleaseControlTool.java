package io.akeyo.genie.qa;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.time.Instant;
import java.util.*;

/** CI only. No general signing operation; the only input is a constrained policy mutation. */
final class ReleaseControlTool {
    static ReleaseControl edit(ReleaseControl previous,String command,long now)throws IOException{
        if(command==null||!command.matches("[a-z]{3,7}( [0-9]{1,10}){0,6}"))
            throw new IOException("Invalid control syntax");
        String[] args=command.split(" ");
        if(previous==null){
            if(!command.equals("init"))throw new IOException("Missing initial policy");
            return new ReleaseControl(now,Collections.emptyMap());
        }
        if(previous.issued>=now)throw new IOException("Policy clock must advance");
        TreeMap<Integer,ReleaseControl.Rule> rules=previous.snapshot();
        if(!command.equals("refresh")){
            int version=args.length>1?Integer.parseInt(args[1]):0;
            if(version<=0)throw new IOException("Missing release version");
            if(args.length==2&&args[0].equals("freeze"))
                rules.put(version,new ReleaseControl.Rule(ReleaseControl.FREEZE,0));
            else if(args.length==2&&args[0].equals("cancel"))
                rules.put(version,new ReleaseControl.Rule(ReleaseControl.CANCEL,0));
            else if(args.length==2&&args[0].equals("open")&&rules.containsKey(version))
                rules.remove(version);
            else if(args.length==3&&args[0].equals("recover"))
                rules.put(version,new ReleaseControl.Rule(ReleaseControl.RECOVER,Integer.parseInt(args[2])));
            else if(args.length==7&&args[0].equals("roll")&&args[6].matches("[01]"))
                rules.put(version,new ReleaseControl.Rule(ReleaseControl.ROLL,0,Integer.parseInt(args[2]),
                        Integer.parseInt(args[3]),Integer.parseInt(args[4]),Long.parseLong(args[5]),args[6].equals("1")));
            else throw new IOException("Unsupported command");
        }
        ReleaseControl next=new ReleaseControl(now,rules);
        next.follows(previous);
        return next;
    }
    static byte[] sign(ReleaseControl policy,PrivateKey key)throws Exception{
        byte[] body=policy.body();
        Signature signer=Signature.getInstance("SHA256withRSA");
        signer.initSign(key);
        signer.update(body);
        byte[] sig=signer.sign();
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        DataOutputStream data=new DataOutputStream(out);
        data.writeShort(sig.length);data.write(sig);data.write(body);
        return out.toByteArray();
    }
    public static void main(String[] args)throws Exception{
        char[] password=System.getenv("GENIE_QA_PASS").toCharArray();
        KeyStore store=KeyStore.getInstance(new File(args[0]),password);
        String alias=Collections.list(store.aliases()).stream().filter(a->{
            try{return store.isKeyEntry(a);}catch(KeyStoreException e){throw new IllegalStateException(e);}
        }).findFirst().orElseThrow();
        PrivateKey key=(PrivateKey)store.getKey(alias,password);
        Arrays.fill(password,'\0');
        java.security.cert.Certificate cert=store.getCertificate(alias);
        if(!UpdateFeed.hex(UpdateFeed.digest().digest(cert.getEncoded())).equals(UpdateFeed.SIGNER))
            throw new IOException("Unexpected signing identity");
        PublicKey pub=cert.getPublicKey();
        Path old=Path.of("previous.bin");
        ReleaseControl previous=Files.exists(old)?ReleaseControl.verify(Files.readAllBytes(old),pub):null;
        ReleaseControl next=edit(previous,System.getenv("CONTROL_ACTION"),Instant.now().getEpochSecond());
        byte[] wire=sign(next,key);
        ReleaseControl.verify(wire,pub).follows(previous);
        Files.write(Path.of("control-v1.bin"),wire,StandardOpenOption.CREATE_NEW);
        System.out.printf("Verified policy %d with %d restrictions.%n",next.issued,next.snapshot().size());
    }
}
