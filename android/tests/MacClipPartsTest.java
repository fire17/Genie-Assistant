package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import static io.akeyo.genie.qa.MacPhotoQuery.Status.*;
import static io.akeyo.genie.qa.MacMediaPreviewTest.*;

/** Bounded JNI and native wire fixtures. Never read a real message. */
final class MacClipPartsTest implements MacWire.Channel {
    static final int PART=1<<20;
    final String owner=MacWire.newKey(),grant=owner.substring(0,32),id=owner.substring(32);
    final MacWire wire;
    final MacPhotoQuery.Preview preview=new MacPhotoQuery.Preview();
    final MacInboxConsent media=new MacInboxConsent(MacInboxConsent.Mode.FULL,owner).with(MacInboxConsent.Access.MEDIA,grant);
    String mode,lease,query;
    boolean awake=true,ended;
    int reads,writes;
    long clock;
    byte[] last,packet;
    MacClipPartsTest(String mode)throws Exception{
        this.mode=mode;
        wire=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        wire.use(this);
    }
    public void stop(){}
    public byte[] exchange(String path,byte[] data,BooleanSupplier active)throws IOException{
        if(path.endsWith("-result")){
            if(writes==1&&mode.equals("lock"))awake=false;
            if(!active.getAsBoolean())return ascii("412\n");
        }
        return exchange(path,data);
    }
    public byte[] exchange(String path,byte[] data){
        if(path.equals("archive")){
            if(new String(data,StandardCharsets.US_ASCII).contains("portraits"))return ascii("400\n");
            if(new String(data,StandardCharsets.US_ASCII).contains("clip16"))check(!mode.equals("v7"));
            return ascii("200\n"+grant);
        }
        if(path.equals("media-pull")){
            lease=new String(data,StandardCharsets.US_ASCII);
            check(lease.matches(grant+"\n[0-9a-f]{64}"+(mode.equals("v7")?"":"\n2")));
            lease=lease.substring(0,97);
            query="{\"chat\":\""+owner+"\",\"id\":\""+id+"\",\"photo\":\""+owner+"\",\"ttlMs\":90000,\"v\":2}\n";
            return ascii("200\n"+query);
        }
        check(path.equals("media-result")&&data.length<2*PART&&data.length>=138);
        packet=data;
        byte[] hdr=ascii(lease+"\n"+id+"\n");
        check(Arrays.equals(hdr,Arrays.copyOf(data,hdr.length)));
        if(mode.equals("malformed")&&writes==1)check(data.length==138);
        else check(ByteBuffer.wrap(data).getInt(hdr.length+5)==writes*PART);
        writes++;
        clock=mode.equals("timeout")?90000:1500L*writes;
        return ascii(mode.equals("cancel")&&writes==2?"412\n":"204\n");
    }
    byte[] produce(byte[] input){
        if(input.length==0)return ascii(mode.equals("owner")&&reads>1?MacWire.newKey():owner);
        String prefix=owner+"/"+lease.substring(33)+"/";
        String key=new String(input,StandardCharsets.US_ASCII);
        if(key.equals(prefix+"0/end\n"+query)){ended=true;return null;}
        check(key.equals(prefix+clock+"/"+(reads*PART)+"\n"+query));
        erased(last);erased(packet);
        boolean terminal=reads==15;
        byte[] header=ascii(id+(terminal?"\nlast\n":"\npart\n"));
        int offset=(mode.equals("malformed")&&reads==1)?0:reads*PART;
        last=ByteBuffer.allocate(42+PART+(terminal?32:0)).put(header).putInt(offset).array();
        reads++;
        return last;
    }
    void test()throws Exception{
        MacInboxConsent v7=MacInboxConsent.restore(wire.snapshotScope,"snapshot/7/"+wire.snapshotScope+"/0/"+owner+"//"+grant+"/");
        check(v7.media&&!v7.largeMedia&&media.largeMedia);
        MacPhotoQuery.Status outcome=preview.poll(wire,mode.equals("v7")?v7:media,()->awake,()->clock,
            x->{throw new AssertionError();},this::produce);
        erased(last);erased(packet);
        switch(mode){
            case "ok":check(outcome==SENT&&writes==16&&reads==16&&ended);break;
            case "v7":check(outcome==FAILED&&reads==0&&writes==0);break;
            case "timeout":case "owner":check(outcome==PAUSED&&writes==1&&ended);break;
            case "lock":check(outcome==FAILED&&writes==1&&ended);break;
            default:check(outcome==FAILED&&reads==2&&writes==2&&ended);
        }
    }
    public static void main(String[] args)throws Exception{
        for(String mode:new String[]{"ok","v7","timeout","owner","lock","cancel","malformed"})new MacClipPartsTest(mode).test();
        System.out.println("16 MiB in 16 packets, legacy grants, owner, lock, expiry, cancellation and order checks passed");
    }
}
