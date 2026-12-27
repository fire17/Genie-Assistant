package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import static io.akeyo.genie.qa.MacInboxConsent.Access.*;
import static io.akeyo.genie.qa.MacPhotoQuery.Status.*;

final class MacPortraitTest implements MacWire.Channel {
    final String owner=MacWire.newKey(),grant=MacWire.newKey().substring(0,32),id=MacWire.newKey().substring(0,32);
    final MacWire wire;
    final MacInboxConsent media=new MacInboxConsent(MacInboxConsent.Mode.FULL,owner).with(MEDIA,grant);
    boolean active=true,disable,legacy;
    int reads,writes;
    byte[] sent,query,answer;
    String lease;
    MacPortraitTest()throws Exception{
        wire=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        wire.use(this);
    }
    static byte[] ascii(String text){return text.getBytes(StandardCharsets.US_ASCII);}
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public void stop(){}
    public byte[] exchange(String path,byte[] data,BooleanSupplier allowed)throws IOException{
        if(path.equals("media-result")){
            check(allowed!=null&&allowed.getAsBoolean());
            writes++;
            sent=data;
            check(Arrays.equals(data,ascii(lease+"\n"+id+"\nportraits\n[]")));
            return ascii("204\n");
        }
        return exchange(path,data);
    }
    public byte[] exchange(String path,byte[] data){
        String raw=new String(data,StandardCharsets.US_ASCII);
        if(path.equals("archive"))return ascii(raw.contains("portraits")&&legacy?"400\n":"200\n"+grant);
        check(path.equals("media-pull")&&raw.matches(grant+"\n[a-f0-9]{64}\n"+(legacy?"2":"3")));
        lease=raw.substring(0,97);
        return ascii("200\n{\"id\":\""+id+"\",\"rooms\":[\""+owner+"\"],\"ttlMs\":15000,\"v\":3}\n");
    }
    MacPhotoQuery.Status run()throws Exception{
        return new MacPhotoQuery.Preview().poll(wire,media,()->active,()->100L,unused->{throw new AssertionError();},input->{
            if(input.length==0)return ascii(owner);
            query=input;reads++;
            if(disable)active=false;
            return answer=ascii(id+"\nportraits\n[]");
        });
    }
    public static void main(String[] args)throws Exception{
        MacPortraitTest t=new MacPortraitTest();
        check(t.run()==SENT&&t.writes==1&&t.reads==1);
        for(byte[] packet:new byte[][]{t.query,t.answer,t.sent})for(byte b:packet)check(b==0);
        t.legacy=true;
        check(t.run()==FAILED&&t.writes==1&&t.reads==1);
        t.legacy=false;t.disable=true;
        check(t.run()==PAUSED&&t.writes==1&&t.reads==2);
        System.out.println("Portrait negotiation, legacy refusal, lock and cleanup passed");
    }
}
