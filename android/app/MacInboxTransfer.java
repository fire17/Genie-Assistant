package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.BooleanSupplier;

/** Sender for an active foreground transfer or its time-limited continuation. Keep only revision stamps and the last acknowledgement.
 * No snapshot data is retained, logged, or passed to the page. */
final class MacInboxTransfer {
    enum Status {WAITING, VERIFY, READY, IDLE, CHANGED, CANCELLED, RETRY, PROGRESS, RECENT_ONLY}
    enum Stage {ACCOUNT, GRANT, POSITION, PREPARE, SEND}
    // Process-local diagnostics only. Never expose a cursor, identity or
    // exception text. The page count belongs to the current revision.
    Stage stage=Stage.ACCOUNT;
    int reply;
    long confirmed;
    private void begin(Stage next){stage=next;reply=0;}
    private void position(String cursor){
        progress=cursor;
        try{confirmed=Long.parseLong(cursor.split(" ")[1]);}
        catch(NumberFormatException invalid){confirmed=0;}
    }
    private final boolean archive;
    MacInboxTransfer(){this(false);}
    private final String photoGrant;
    // The preview worker can revoke its lease during a cursor probe. Only a
    // newer foreground check of the same receiver grant can resume it.
    private volatile long denied,checked;
    private volatile boolean previewBase;
    boolean previewsReady(){return previewBase&&checked==denied;}
    void suspendPreviews(){denied++;previewBase=false;} // serial preview worker only
    MacInboxTransfer(boolean archive){this(archive,"");}
    MacInboxTransfer(boolean archive,String photoGrant){this.archive=archive;this.photoGrant=photoGrant;}
    interface Source {byte[] read(byte[] input);}
    private static final byte[] EMPTY=new byte[0];
    private static final byte[] TOTALS="{\"v\":1,\"feature\":\"total\"}".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] SELF="{\"v\":1,\"feature\":\"self\"}".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] TAIL="{\"v\":1,\"feature\":\"tail\"}".getBytes(StandardCharsets.US_ASCII);
    private boolean totals,tail,self;
    private long legacyUntil,totalsOnlyUntil,tailOnlyUntil;
    private String acknowledged="",lastGrant="";
    private long recheck,archiveCheck,scanAt;
    private String settled="";
    // Worker only. A foreground transition or restored network needs a fresh cursor.
    void reconnect(){archiveCheck=0;recheck=0;settled="";}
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
        begin(Stage.ACCOUNT);
        String revision=stamp(source);
        if(revision.isEmpty())return Status.RETRY;
        if(!revision.startsWith(owner+":")){previewBase=false;return Status.CHANGED;}
        // A full receiver reads the paged archive exclusively. Sending a
        // separate recent snapshot first delays the first visible messages.
        if(archive){
            // Cheap native revision check while idle. Keep the periodic database
            // and receiver reconciliation for missed events and app restarts.
            if(revision.equals(settled)&&now<scanAt&&now<archiveCheck&&checked==denied
                &&target.snapshotScope.equals(archiveScope)&&owner.equals(archiveOwner))return Status.READY;
            settled="";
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
            int status=target.send("snapshot",body,null,()->active.getAsBoolean()&&revision.equals(stamp(source))).status;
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
        if(!choice.background)return Status.CANCELLED;
        return follow(target,choice,source,active,now);
    }

    // An event from the running service can append after completed history.
    // No initial archive, cursor repair, approval, or media from this path.
    Status wifiUpdate(MacWire target,MacInboxConsent choice,Source source,BooleanSupplier active,long now,boolean first)throws IOException{
        if(choice.wifiGrant.isEmpty()||!choice.wifiGrant.equals(archiveGrant)
            ||first&&(progress==null||!progress.endsWith(" 1")))return Status.CANCELLED;
        return follow(target,choice,source,active,now);
    }
    private Status follow(MacWire target,MacInboxConsent choice,Source source,BooleanSupplier active,long now)throws IOException{
        if(!archive||archiveGrant==null||progress==null
            ||!target.snapshotScope.equals(archiveScope)||!choice.owner.equals(archiveOwner)
            ||progress.equals(FIRST)||!active.getAsBoolean())return Status.CANCELLED;
        if(progress.endsWith(" 1")){
            String revision=stamp(source);
            if(revision.isEmpty()||!revision.startsWith(choice.owner+":"))return Status.CANCELLED;
            if(revision.equals(settled))return Status.IDLE;
        }
        // The Mac validates the existing grant on every page. A missing
        // cursor or changed grant needs a fresh foreground probe.
        return advance(target,choice.owner,source,active,now,true);
    }

    // Only an explicit history consent reaches here. A read-only probe
    // never enables sharing. Resume from the receiver after lost acks,
    // while keeping previous senders and Macs on their recent-only path.
    private Status advance(MacWire target,String owner,Source source,BooleanSupplier active,long now,boolean continuation)throws IOException{
        if(!active.getAsBoolean())return Status.CANCELLED;
        long ticket=denied;
        if(!continuation&&(progress==null||now>=archiveCheck||checked!=ticket)){
            begin(Stage.GRANT);
            MacWire.Reply probe;
            boolean legacy=now<legacyUntil;
            boolean latest=!legacy&&now>=totalsOnlyUntil;
            boolean own=latest&&now>=tailOnlyUntil;
            try{
                // New Macs answer with the existing grant. Older versions
                // reject this probe and must receive the original payload.
                probe=target.send("archive",own?SELF:latest?TAIL:legacy?EMPTY:TOTALS,null);
                if(own&&probe.status==400){
                    if(!active.getAsBoolean())return Status.CANCELLED;
                    own=false;
                    tailOnlyUntil=now+60000;
                    probe=target.send("archive",TAIL,null);
                }
                if(latest&&probe.status==400){
                    if(!active.getAsBoolean())return Status.CANCELLED;
                    latest=false;
                    totalsOnlyUntil=now+60000;
                    probe=target.send("archive",TOTALS,null);
                }
                if(!legacy&&probe.status==400){
                    if(!active.getAsBoolean())return Status.CANCELLED;
                    legacy=true;
                    legacyUntil=now+60000; // discover a Mac update without re-pairing
                    probe=target.send("archive",EMPTY,null);
                }
            }
            catch(IOException unavailable){
                // Never start a second transfer on a transient failure of
                // an already negotiated archive (including its timed check).
                if(archiveGrant!=null)throw unavailable;
                return Status.RECENT_ONLY;
            }
            if(!active.getAsBoolean())return Status.CANCELLED;
            if(probe.status!=200){
                reply=probe.status;
                if(reply==403||reply==412)previewBase=false;
                if(archiveGrant==null&&reply<500)return Status.RECENT_ONLY;
                return reply==412?Status.WAITING:Status.RETRY;
            }
            String grant=probe.text();
            if(ticket!=checked||!grant.equals(photoGrant)||!target.snapshotScope.equals(archiveScope)||!owner.equals(archiveOwner))
                previewBase=false;
            if(!grant.matches("[0-9a-f]{32}"))return Status.RETRY;
            if(!active.getAsBoolean())return Status.CANCELLED;
            begin(Stage.POSITION);
            MacWire.Reply saved=target.send("archive-progress",EMPTY,null);
            reply=saved.status;
            if(!active.getAsBoolean())return Status.CANCELLED;
            if(reply==403||reply==412||reply==204)previewBase=false;
            if(saved.status==412)return Status.WAITING;
            if(saved.status==204)position(FIRST);
            else if(saved.status==200&&saved.text().matches(CURSOR))position(saved.text());
            else return Status.RETRY;
            totals=!legacy;tail=latest;self=own;
            archiveGrant=grant;
            archiveScope=target.snapshotScope;
            archiveOwner=owner;
            archiveCheck=now+20000;
            checked=ticket;
        }
        begin(Stage.PREPARE);
        String before=stamp(source);
        if(before.isEmpty())return Status.RETRY;
        if(!before.startsWith(owner+":")){previewBase=false;return Status.CHANGED;}
        // Authorize photo labels only under the exact grant the owner chose.
        String opts=tail?"/total/tail"+(archiveGrant.equals(photoGrant)?"/photos":"")+(self?"/self":""):totals?"/total":"";
        String request="archive/"+owner+"/"+target.snapshotScope+"/"+archiveGrant+"/"+progress+opts;
        byte[] packet=source.read(request.getBytes(StandardCharsets.US_ASCII));
        if(!active.getAsBoolean()||!before.equals(stamp(source)))return Status.CANCELLED;
        if(packet==null||packet.length==0)return Status.RETRY;
        if(packet.length==7&&new String(packet,StandardCharsets.US_ASCII).equals("current")){
            previewBase=progress.endsWith(" 1")&&photoGrant.equals(archiveGrant);
            settled=before;scanAt=now+4000;
            return continuation?Status.IDLE:Status.READY;
        }
        int n=0;
        while(n<packet.length&&n<64&&packet[n]!=10)n++;
        if(n>=64||n+1>=packet.length||packet.length-n-1>524288)return Status.RETRY;
        String cursor=new String(packet,0,n,StandardCharsets.US_ASCII);
        if(!cursor.matches(CURSOR)||!active.getAsBoolean())return Status.CANCELLED;
        // Only a same-grant append can use the last completed history as a
        // base. The native exporter also validates the exact cursor binding
        // and privacy flags before releasing each item.
        boolean append=packet.length-n-1>=15&&new String(packet,n+1,15,StandardCharsets.US_ASCII)
            .equals("{\"append\":true,");
        if(progress.endsWith(" 1"))previewBase=append&&photoGrant.equals(archiveGrant);
        else if(!cursor.regionMatches(0,progress,0,32))previewBase=false;
        // A completed grant can append new texts while opted in. Only the
        // foreground may initiate a replacement following a privacy reset.
        if(continuation){
            if(progress.endsWith(" 1")){
                // The native encoder puts "append" first in a new delta.
                if(!append)return Status.CANCELLED;
            }else if(!cursor.regionMatches(0,progress,0,32))return Status.CANCELLED;
        }
        // If the write failed after arrival the receiver cursor is authoritative.
        begin(Stage.SEND);
        progress=null;
        settled="";
        byte[] payload=Arrays.copyOfRange(packet,n+1,packet.length);
        try{
            reply=target.send("archive",payload,null,()->active.getAsBoolean()&&before.equals(stamp(source))).status;
        }finally{Arrays.fill(payload,(byte)0);}
        if(!active.getAsBoolean()&&reply!=204)return Status.CANCELLED;
        if(reply==403||reply==412)previewBase=false;
        if(reply==412)return Status.WAITING;
        // A 409 may be an in-flight write, not a missing copy. A fresh
        // probe decides the resume position, even if the old ACK was lost.
        if(reply!=204)return Status.RETRY;
        position(cursor);
        if(cursor.endsWith(" 1"))previewBase=photoGrant.equals(archiveGrant);
        // The Mac acknowledged this page, not the current phone revision.
        // A replayed final page may predate even the stamp we read above.
        // Re-enter once from the acknowledged cursor, under the same limits.
        // Only a stable native "current" response may settle this revision.
        return cursor.endsWith(" 1")?Status.VERIFY:Status.PROGRESS;
    }
}
