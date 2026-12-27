package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.BooleanSupplier;

/** Sender for an active foreground transfer or its time-limited continuation. Keep only revision stamps and the last acknowledgement.
 * No snapshot data is retained, logged, or passed to the page. */
final class MacInboxTransfer {
    enum Status {WAITING, READY, CHANGED, CANCELLED, RETRY, PROGRESS, RECENT_ONLY}
    private final boolean archive;
    MacInboxTransfer(){this(false);}
    MacInboxTransfer(boolean archive){this.archive=archive;}
    interface Source {byte[] read(byte[] input);}
    private static final byte[] EMPTY=new byte[0];
    private String acknowledged="",lastGrant="";
    private long recheck,archiveCheck;
    private String progress,archiveGrant,archiveScope,archiveOwner;
    private static final String FIRST="- 0 0", CURSOR="[a-f0-9]{32} [0-9]{1,19} [01]";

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
        // A full receiver reads the paged archive exclusively. Sending a
        // separate recent snapshot first delays the first visible messages.
        if(archive){
            Status result=advance(target,owner,source,active,now,false);
            if(result!=Status.RECENT_ONLY)return result;
        }
        Status fallback=archive?Status.RECENT_ONLY:Status.READY;
        boolean fresh=revision.equals(acknowledged);
        if(fresh&&now<recheck)return fallback;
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
            if(!grant.equals(lastGrant))progress=null;
            acknowledged=revision;
            lastGrant=grant;
        }
        recheck=now+20000;
        return fallback;
    }

    // A continuation can resume only the current archive. Never request
    // an enable, downgrade to a snapshot, or initiate new sync in background.
    Status continueHistory(MacWire target,MacInboxConsent choice,Source source,BooleanSupplier active,long now)throws IOException{
        if(!archive||!choice.background||archiveGrant==null||progress==null
            ||!target.snapshotScope.equals(archiveScope)||!choice.owner.equals(archiveOwner)
            ||progress.equals(FIRST)||!progress.endsWith(" 0"))return Status.CANCELLED;
        // The Mac validates the existing grant on every page. A missing
        // cursor or changed grant needs a fresh foreground probe.
        return advance(target,choice.owner,source,active,now,true);
    }

    // Only an explicit history consent reaches here. A read-only probe
    // never enables sharing. Resume from the receiver after lost acks,
    // while keeping previous senders and Macs on their recent-only path.
    private Status advance(MacWire target,String owner,Source source,BooleanSupplier active,long now,boolean continuation)throws IOException{
        if(!active.getAsBoolean())return Status.CANCELLED;
        if(!continuation&&(progress==null||now>=archiveCheck)){
            MacWire.Reply probe;
            try{probe=target.send("archive",EMPTY,null);}
            catch(IOException unsupported){return Status.RECENT_ONLY;}
            if(!active.getAsBoolean())return Status.CANCELLED;
            if(probe.status!=200)return Status.RECENT_ONLY;
            String grant=probe.text();
            if(!grant.matches("[0-9a-f]{32}"))return Status.RETRY;
            if(!active.getAsBoolean())return Status.CANCELLED;
            MacWire.Reply saved=target.send("archive-progress",EMPTY,null);
            if(!active.getAsBoolean())return Status.CANCELLED;
            if(saved.status==412)return Status.WAITING;
            if(saved.status==204)progress=FIRST;
            else if(saved.status==200&&saved.text().matches(CURSOR))progress=saved.text();
            else return Status.RETRY;
            archiveGrant=grant;
            archiveScope=target.snapshotScope;
            archiveOwner=owner;
            archiveCheck=now+20000;
        }
        String before=stamp(source);
        if(before.isEmpty())return Status.RETRY;
        if(!before.startsWith(owner+":"))return Status.CHANGED;
        String request="archive/"+owner+"/"+target.snapshotScope+"/"+archiveGrant+"/"+progress;
        byte[] packet=source.read(request.getBytes(StandardCharsets.US_ASCII));
        if(!active.getAsBoolean()||!before.equals(stamp(source)))return Status.CANCELLED;
        if(packet==null||packet.length==0)return Status.RETRY;
        if(packet.length==7&&new String(packet,StandardCharsets.US_ASCII).equals("current"))return Status.READY;
        int n=0;
        while(n<packet.length&&n<64&&packet[n]!=10)n++;
        if(n>=64||n+1>=packet.length||packet.length-n-1>524288)return Status.RETRY;
        String cursor=new String(packet,0,n,StandardCharsets.US_ASCII);
        if(!cursor.matches(CURSOR)||!active.getAsBoolean())return Status.CANCELLED;
        // If the write failed after arrival the receiver cursor is authoritative.
        progress=null;
        int status=target.send("archive",Arrays.copyOfRange(packet,n+1,packet.length),null).status;
        if(status==412)return Status.WAITING;
        if(status==409){progress=FIRST;return Status.PROGRESS;}
        if(status!=204)return Status.RETRY;
        progress=cursor;
        return cursor.endsWith(" 1")?Status.READY:Status.PROGRESS;
    }
}
