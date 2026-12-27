package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import static io.akeyo.genie.qa.MacInboxConsent.Access.*;
import static io.akeyo.genie.qa.MacInboxConsent.Mode.*;
import static io.akeyo.genie.qa.MacPhotoQuery.Status.*;

/** In-memory packet checks. No media files, provider account or network. */
final class MacMediaPreviewTest implements MacWire.Channel {
    final String owner=MacWire.newKey(), grant=MacWire.newKey().substring(0,32), id=MacWire.newKey().substring(0,32);
    final MacWire wire;
    final MacInboxConsent full=new MacInboxConsent(FULL,owner), photos=full.withPhotos(grant), media=full.with(MEDIA,grant);
    final MacPhotoQuery.Preview preview=new MacPhotoQuery.Preview();
    String lease, format="index", requested, expected, route, probe="400\n";
    boolean active=true, lock, changed, oversized;
    int probes, pulls, stops, writes;
    byte[] answer, payload;
    long now;

    MacMediaPreviewTest()throws Exception{
        wire=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        wire.use(this);
    }
    static byte[] ascii(String s){return s.getBytes(StandardCharsets.US_ASCII);}
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static void erased(byte[] data){if(data!=null)for(byte b:data)check(b==0);}
    public void stop(){}
    public byte[] exchange(String path,byte[] bytes,BooleanSupplier allowed)throws IOException{
        if(path.endsWith("-result")){
            check(allowed!=null);
            if(lock)active=false;
            if(!allowed.getAsBoolean())return ascii("412\n");
        }
        return exchange(path,bytes);
    }
    public byte[] exchange(String path,byte[] bytes){
        if(path.equals("archive")){
            if(new String(bytes,StandardCharsets.US_ASCII).contains("portraits"))return ascii("400\n");
            if(Arrays.equals(bytes,ascii("{\"v\":1,\"feature\":\"clip16\"}")))return ascii("400\n");
            check(Arrays.equals(bytes,ascii("{\"v\":1,\"feature\":\"media\"}")));
            probes++;
            return ascii(probe);
        }
        if(path.endsWith("-stop")){
            check(bytes.length==0&&path.equals(route+"-stop"));stops++;
            return ascii("204\n");
        }
        if(path.endsWith("-pull")){
            check(path.equals(expected+"-pull"));route=expected;pulls++;
            lease=new String(bytes,StandardCharsets.US_ASCII);
            check(lease.matches(grant+"\n[a-f0-9]{64}"));
            requested="{\"chat\":\""+owner+"\",\"id\":\""+id+"\",\"photo\":\""+
                (format.equals("index")?"":owner)+"\",\"ttlMs\":30000,\"v\":1}\n";
            return ascii("200\n"+requested);
        }
        check(path.equals(expected+"-result"));
        String tag=oversized||expected.equals("photo")&&!format.equals("index")?"failed":format;
        byte[] prefix=ascii(lease+"\n"+id+"\n"+tag+"\n");
        check(Arrays.equals(prefix,Arrays.copyOf(bytes,prefix.length)));
        check(bytes.length==prefix.length+(tag.equals("failed")?0:answer.length-39));
        payload=bytes;writes++;
        return ascii("204\n");
    }
    byte[] produce(byte[] input,String lane){
        if(input.length==0)return ascii(changed?MacWire.newKey():owner);
        check(expected.equals(lane));
        check(Arrays.equals(input,ascii(owner+"/"+lease.substring(33)+"/0\n"+requested)));
        answer=ascii(id+"\n"+format+"\n"+(format.equals("index")?"[]":"clip"));
        if(oversized)answer=Arrays.copyOf(answer,39+2*1024*1024+1);
        return answer;
    }
    MacPhotoQuery.Status run(MacInboxConsent choice,String lane)throws Exception{
        expected=lane;
        try{return preview.poll(wire,choice,()->active,()->now,
            input->produce(input,"photo"),input->produce(input,"media"));}
        finally{erased(answer);erased(payload);}
    }
    void test()throws Exception{
        MacInboxConsent.PairChoice option=new MacInboxConsent.PairChoice();
        check(!option.offer(false,owner)&&!option.offer(true,"")&&option.offer(true,owner));
        check(option.confirmed(true,true,true,owner)&&!option.confirmed(true,false,true,owner));
        option.choose(owner,false);
        check(!option.offer(true,owner)&&!option.confirmed(true,true,true,owner));
        String scope=wire.snapshotScope;
        MacInboxConsent saved=media.withBackground(true).withReplies(grant).with(WIFI,grant);
        String encoded=saved.encode(scope);
        MacInboxConsent restored=MacInboxConsent.restore(scope,encoded);
        check(restored.media&&restored.background&&restored.grant(MEDIA).equals(grant));
        check(restored.grant(PHOTOS).isEmpty()&&restored.grant(WIFI).equals(grant)&&restored.replyGrant.equals(grant));
        check(restored.with(MEDIA,"").photoGrant.isEmpty()&&!restored.with(MEDIA,"").media);
        check(!MacInboxConsent.restore(scope,photos.with(WIFI,grant).encode(scope)).media);
        check(MacInboxConsent.restore(MacWire.newKey(),encoded).mode==OFF);
        check(MacInboxConsent.restore(scope,encoded+"/").mode==OFF);
        try{photos.with(MEDIA,id);throw new AssertionError();}catch(IllegalArgumentException expected){}
        check(run(full,"")==PAUSED&&probes==0&&pulls==0);
        check(run(photos,"photo")==SENT&&probes==0);
        preview.stop(wire);
        check(run(media,"photo")==SENT&&probes==1&&stops==1);
        format="voice";
        check(run(media,"photo")==FAILED&&probes==1);
        now=60000;probe="200\n"+grant;
        check(run(media,"media")==SENT&&probes==2&&stops==2);
        for(String tag:new String[]{"audio","video","index"}){
            format=tag;
            check(run(media,"media")==SENT&&probes==2);
        }
        format="video";oversized=true;
        check(run(media,"media")==FAILED);
        oversized=false;lock=true;int prior=writes;
        check(run(media,"media")==FAILED&&writes==prior);
        lock=false;active=true;changed=true;
        check(run(media,"media")==PAUSED&&writes==prior);
        changed=false;now+=60000;probe="200\n"+id;
        check(run(media,"")==STOPPED&&writes==prior);
        preview.stop(wire);check(stops==3);
        for(String path:new String[]{"media-pull","media-result","media-stop"}){
            try{wire.send(path,ascii("bad"),null);throw new AssertionError();}catch(IOException expected){}
        }
    }
    public static void main(String[] args)throws Exception{
        new MacMediaPreviewTest().test();
        System.out.println("Media previews, legacy photo-only grants, upgrade, bounded clips, lock and stale permission checks passed");
    }
}
