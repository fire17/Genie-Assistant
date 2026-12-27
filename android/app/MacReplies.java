package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;

/** One foreground lease. A reply is pulled once, and never saved for later dispatch. */
final class MacReplies {
    interface Native {byte[] call(byte[] input);}
    enum Status {PAUSED, IDLE, STOPPED, SENT, FAILED, UNKNOWN}
    private static final byte[] EMPTY=new byte[0];
    private static byte[] ascii(String value){return value.getBytes(StandardCharsets.US_ASCII);}
    private static String safe(byte[] packet){
        return packet!=null&&packet.length<=70?new String(packet,StandardCharsets.US_ASCII):"";
    }
    private static byte[] request(String phase,String binding,long elapsed,byte[] body){
        byte[] header=ascii(phase+"/"+binding+"/"+elapsed+"\n");
        byte[] packet=Arrays.copyOf(header,header.length+body.length);
        System.arraycopy(body,0,packet,header.length,body.length);
        return packet;
    }

    // One instance on the serial reply worker per immutable Android grant.
    // A rejected pull blocks delivery. Only the same receiver grant and live
    // account can retry it, without changing the saved switch or queuing text.
    private volatile boolean suspended;
    private long probeAfter;
    boolean suspended(){return suspended;}
    Status poll(MacWire wire,MacInboxConsent choice,BooleanSupplier active,LongSupplier clock,Native engine)throws Exception{
        if(choice.replyGrant.isEmpty()||!active.getAsBoolean()||!choice.owner.equals(safe(engine.call(EMPTY))))return Status.PAUSED;
        if(suspended){
            long now=clock.getAsLong();
            if(now<probeAfter)return Status.STOPPED;
            probeAfter=now+15000;
            MacWire.Reply probe=wire.send("archive",EMPTY,null,active);
            if(!active.getAsBoolean()||!choice.owner.equals(safe(engine.call(EMPTY))))return Status.PAUSED;
            if(probe.status!=200||!choice.replyGrant.equals(probe.text()))return Status.STOPPED;
        }
        String bound=MacWire.hex(MessageDigest.getInstance("SHA-256").digest(ascii(choice.owner+":"+wire.snapshotScope+":"+choice.replyGrant)));
        String lease=choice.replyGrant+"\n"+bound;
        long start=clock.getAsLong();
        if(!active.getAsBoolean())return Status.PAUSED;
        MacWire.Reply pull=wire.send("relay-pull",ascii(lease),null);
        if(pull.status==412||pull.status==403){
            suspended=true;
            return Status.STOPPED;
        }
        if(pull.status!=204&&(pull.status!=200||pull.bytes.length==0))throw new IOException();
        suspended=false;
        probeAfter=0;
        if(pull.status==204)return Status.IDLE;
        String binding=choice.owner+"/"+bound;
        String id="",status="failed";
        try{
            for(String phase:new String[]{"prepare","commit"}){
                long age=clock.getAsLong()-start;
                if(age<0||age>=10000||!active.getAsBoolean())break;
                byte[] packet=request(phase,binding,age,pull.bytes);
                String result;
                try{result=safe(engine.call(packet));}
                finally{Arrays.fill(packet,(byte)0);}
                if(!result.matches("[a-f0-9]{32}\n(ready|sent|unknown|failed)"))return Status.UNKNOWN;
                if(!id.isEmpty()&&!id.equals(result.substring(0,32)))return Status.UNKNOWN;
                id=result.substring(0,32);
                String value=result.substring(33);
                if(phase.equals("prepare")&&value.equals("ready"))continue;
                if(phase.equals("commit")&&value.equals("ready")||phase.equals("prepare")&&value.equals("sent"))
                    return Status.UNKNOWN;
                status=value;
                break;
            }
        }finally{Arrays.fill(pull.bytes,(byte)0);}
        if(id.isEmpty())return Status.PAUSED;
        // No retry on a lost acknowledgement. The Mac displays an uncertain result.
        wire.send("relay-result",ascii(lease+"\n"+id+"\n"+status),null);
        return status.equals("sent")?Status.SENT:status.equals("failed")?Status.FAILED:Status.UNKNOWN;
    }
}
