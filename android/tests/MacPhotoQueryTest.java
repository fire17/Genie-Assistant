package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import static io.akeyo.genie.qa.MacInboxConsent.Mode.*;
import static io.akeyo.genie.qa.MacPhotoQuery.Status.*;

final class MacPhotoQueryTest implements MacWire.Channel,MacPhotoQuery.Native {
    final String owner=MacWire.newKey(),grant=owner.substring(0,32),id=MacWire.newKey().substring(0,32);
    final MacInboxConsent full=new MacInboxConsent(FULL,owner), opt=full.withPhotos(grant);
    final MacWire wire;
    String phase,lease,json;
    int pulls,calls,writes;
    long clock;
    boolean active,signedIn;
    byte[] nativeRequest,nativeReply,wireResult;

    MacPhotoQueryTest()throws Exception{
        wire=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        wire.use(this);
    }
    static byte[] bytes(String value){return value.getBytes(StandardCharsets.US_ASCII);}
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static void erased(byte[] data){if(data!=null)for(byte b:data)check(b==0);}
    public void stop(){}
    public byte[] exchange(String path,byte[] data,BooleanSupplier allowed)throws IOException{
        if(path.equals("photo-result")){
            check(allowed!=null);
            if(phase.equals("waiting"))active=false;
            if(phase.equals("timeout"))clock=300;
            if(phase.equals("disconnect"))signedIn=false;
            if(!allowed.getAsBoolean())return bytes("412\n");
        }
        return exchange(path,data);
    }
    public byte[] exchange(String path,byte[] data)throws IOException{
        if(path.equals("photo-pull")){
            pulls++;
            lease=new String(data,StandardCharsets.US_ASCII);
            check(lease.matches(grant+"\n[a-f0-9]{64}")&&!lease.contains(owner));
            if(phase.equals("denied"))return bytes("412\n");
            if(phase.equals("idle"))return bytes("204\n");
            if(phase.equals("late"))clock=300;
            if(phase.equals("pause"))active=false;
            if(phase.equals("invalid"))return bytes("200\n{}");
            String photo=phase.equals("list")?"":MacWire.newKey();
            json="{\"chat\":\""+MacWire.newKey()+"\",\"id\":\""+id+"\",\"photo\":\""+photo+"\",\"ttlMs\":300,\"v\":1}\n";
            return bytes("200\n"+json);
        }
        check(path.equals("photo-result"));
        wireResult=data;writes++;
        String prefix=lease+"\n"+id+"\n";
        check(new String(data,0,prefix.length(),StandardCharsets.US_ASCII).equals(prefix));
        if(phase.equals("list"))check(Arrays.equals(bytes(prefix+"index\n[]"),data));
        else if(phase.equals("image")||phase.equals("lost")){
            check(new String(data,0,137,StandardCharsets.US_ASCII).equals(prefix+"image\n"));
            check(data.length==141&&data[137]==(byte)255&&data[140]==(byte)217);
        }else check(Arrays.equals(bytes(prefix+"failed\n"),data));
        if(phase.equals("lost"))throw new IOException();
        return bytes("204\n");
    }
    public byte[] call(byte[] input){
        if(input.length==0)return signedIn?bytes(owner):null;
        calls++;
        nativeRequest=input;
        check(Arrays.equals(input,bytes(owner+"/"+lease.substring(33)+"/0\n"+json)));
        if(phase.equals("lock"))active=false;
        if(phase.equals("expire"))clock=300;
        if(phase.equals("switch"))signedIn=false;
        if(phase.equals("list")||phase.equals("wrongType"))return nativeReply=bytes(id+"\nindex\n[]");
        if(phase.equals("hidden"))return nativeReply=bytes(id+"\nfailed\n");
        String response=phase.equals("wrongId")?grant:id;
        byte[] result=Arrays.copyOf(bytes(response+"\nimage\n"),phase.equals("huge")?2*1024*1024+40:43);
        result[39]=(byte)255;result[40]=(byte)216;
        result[result.length-2]=(byte)255;result[result.length-1]=(byte)(phase.equals("bad")?0:217);
        return nativeReply=result;
    }
    MacPhotoQuery.Status poll(String test,MacInboxConsent choice)throws Exception{
        phase=test;clock=0;active=!phase.equals("inactive");signedIn=!phase.equals("owner");
        try{return MacPhotoQuery.poll(wire,choice,()->active,()->clock,this);}
        finally{erased(nativeRequest);erased(nativeReply);erased(wireResult);}
    }
    void run()throws Exception{
        String scope=wire.snapshotScope;
        for(MacInboxConsent c:Arrays.asList(full,full.withBackground(true),full.withReplies(grant),new MacInboxConsent(RECENT,owner)))
            check(poll("idle",MacInboxConsent.restore(scope,c.encode(scope)))==PAUSED);
        check(poll("owner",opt)==PAUSED&&poll("inactive",opt)==PAUSED&&pulls==0);
        String encoded=opt.withBackground(true).withReplies(grant).encode(scope);
        MacInboxConsent both=MacInboxConsent.restore(scope,encoded);
        check(both.background&&both.photoGrant.equals(grant)&&both.replyGrant.equals(grant));
        check(MacInboxConsent.restore(scope,both.withReplies("").encode(scope)).photoGrant.equals(grant));
        check(MacInboxConsent.restore(scope,both.withPhotos("").encode(scope)).replyGrant.equals(grant));
        check(MacInboxConsent.restore(scope,both.withPhotos("").encode(scope)).photoGrant.isEmpty());
        check(MacInboxConsent.restore(MacWire.newKey(),encoded).mode==OFF);
        check(MacInboxConsent.restore(scope,encoded+"/").mode==OFF);
        check(MacInboxConsent.restore(scope,encoded.substring(0,encoded.length()-32)+id).mode==OFF);
        try{new MacInboxConsent(RECENT,owner).withPhotos(grant);throw new AssertionError();}catch(IllegalArgumentException ok){}
        check(poll("idle",opt)==IDLE&&poll("denied",opt)==STOPPED);
        check(poll("invalid",opt)==FAILED&&poll("late",opt)==PAUSED&&poll("pause",opt)==PAUSED&&calls==0);
        check(poll("lock",opt)==PAUSED&&poll("expire",opt)==PAUSED&&poll("switch",opt)==PAUSED);
        for(String phase:new String[]{"waiting","timeout","disconnect"})check(poll(phase,opt)==FAILED&&writes==0);
        check(poll("list",both)==SENT&&poll("image",opt)==SENT&&writes==2);
        for(String test:new String[]{"wrongType","wrongId","bad","hidden","huge"})check(poll(test,opt)==FAILED);
        check(writes==7);
        try{poll("lost",opt);throw new AssertionError();}catch(IOException expected){}
        check(poll("idle",opt)==IDLE&&writes==8);
        for(String path:new String[]{"photo-pull","photo-result","photo-stop"}){
            try{wire.send(path,bytes("bad"),null);throw new AssertionError();}catch(IOException expected){}
        }
    }
    public static void main(String[] args)throws Exception{
        new MacPhotoQueryTest().run();
        System.out.println("Separate photo approval, listing, single preview, lock during connect, TTL and disposal passed");
    }
}
