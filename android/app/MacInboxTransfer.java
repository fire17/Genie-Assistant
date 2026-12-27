package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.function.BooleanSupplier;

/** Foreground sender. Keep only revision stamps and the last acknowledgement.
 * No snapshot data is retained, logged, or passed to the page. */
final class MacInboxTransfer {
    enum Status {WAITING, READY, CHANGED, CANCELLED, RETRY}
    interface Source {byte[] read(byte[] input);}
    private static final byte[] EMPTY=new byte[0];
    private String acknowledged="",lastGrant="";
    private long recheck;

    static String stamp(Source source){
        byte[] result=source.read(EMPTY);
        if(result==null||result.length>128)return "";
        String value=new String(result,StandardCharsets.US_ASCII);
        return value.matches("[a-f0-9]{64}:[0-9]+:[0-9]+:[0-9]+")?value:"";
    }

    Status sync(MacWire target,String owner,Source source,BooleanSupplier active,long now)throws IOException{
        if(!active.getAsBoolean())return Status.CANCELLED;
        String revision=stamp(source);
        if(revision.isEmpty())return Status.RETRY;
        if(!revision.startsWith(owner+":"))return Status.CHANGED;
        boolean fresh=revision.equals(acknowledged);
        if(fresh&&now<recheck)return Status.READY;
        if(!active.getAsBoolean())return Status.CANCELLED;
        MacWire.Reply probe=target.send("snapshot",EMPTY,null);
        if(!active.getAsBoolean())return Status.CANCELLED;
        if(probe.status==412)return Status.WAITING;
        String grant=probe.text();
        if(probe.status!=200||!grant.matches("[0-9a-f]{32}"))return Status.RETRY;
        if(!fresh||!grant.equals(lastGrant)){
            byte[] body=source.read((revision+"/"+grant).getBytes(StandardCharsets.US_ASCII));
            if(body==null||body.length==0||body.length>524288)return Status.RETRY;
            if(!active.getAsBoolean()||!revision.equals(stamp(source))||!active.getAsBoolean())return Status.CANCELLED;
            int status=target.send("snapshot",body,null).status;
            if(status==412)return Status.WAITING;
            if(status!=204)return Status.RETRY;
            acknowledged=revision;
            lastGrant=grant;
        }
        recheck=now+20000;
        return Status.READY;
    }
}
