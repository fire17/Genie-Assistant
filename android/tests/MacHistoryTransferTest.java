package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import static io.akeyo.genie.qa.MacInboxTransfer.Status.*;

/** Synthetic bridge for archive negotiation, interruption, and recovery. */
final class MacHistoryTransferTest implements MacWire.Channel, MacInboxTransfer.Source {
    private final String owner="a".repeat(64), grant="b".repeat(32), generation="d".repeat(32);
    private final MacWire wire;
    private MacInboxTransfer sender=new MacInboxTransfer(true);
    private String cursor="- 0 0";
    private boolean recentOnly,missed,active=true,denyDuringProbe;
    private int pages,probes,snapshots,reads,revision=1;
    private boolean changeDuringRead,stopDuringRead,revoked,conflict;
    private long now=1000;
    private int probeFailure,featureProbes,plainProbes,closed;
    private boolean oldMac,cancelNegotiation,delta,reset;
    private int archiveReads,tailProbes;
    private boolean self,tail,photos,lockedDuringConnect,arriveDuringAck,late;
    private final String latest="c".repeat(32),afterReplay="e".repeat(32);

    private MacHistoryTransferTest()throws Exception{
        wire=new MacWire("genie-mac://connect/v2/"+"1".repeat(64),MacWire.newKey());
        wire.use(this);
    }
    private static void check(boolean value){if(!value)throw new AssertionError();}
    private static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
    public byte[] read(byte[] request){
        String op=new String(request,StandardCharsets.UTF_8);
        if(op.isEmpty())return bytes(owner+":"+revision+":0:0");
        if(!op.startsWith("archive/")){reads++;return bytes("{}");}
        if(changeDuringRead)revision++;
        if(stopDuringRead)active=false;
        check(!recentOnly&&op.equals("archive/"+owner+"/"+wire.snapshotScope+"/"+grant+"/"+cursor+(oldMac?"":tail?"/total/tail"+(photos?"/photos":"")+(self?"/self":""):"/total")));
        archiveReads++;
        if(pages==3&&delta)return bytes(latest+" 1 1\n"+(reset?"{\"reset\":true,\"page\":0}":"{\"append\":true,\"page\":0}"));
        if(pages==4&&late)return bytes(afterReplay+" 1 1\n{\"append\":true,\"page\":0}");
        if(pages>=3)return bytes("current");
        return bytes(generation+" "+(pages+1)+(pages==2?" 1":" 0")+"\n{}");
    }
    public void stop(){check(probeFailure==403);closed++;}
    public byte[] exchange(String path,byte[] body,java.util.function.BooleanSupplier allowed)throws IOException{
        if(lockedDuringConnect){
            check(allowed!=null);
            active=false;
            check(!allowed.getAsBoolean());
            return bytes("412\n");
        }
        return MacWire.Channel.super.exchange(path,body,allowed);
    }
    public byte[] exchange(String path,byte[] body)throws IOException{
        check(active);
        if(path.equals("snapshot")){snapshots++;return bytes(body.length==0?"200\n"+grant:"204\n");}
        if(path.equals("archive-progress")){
            probes++;
            if(denyDuringProbe)sender.suspendPreviews();
            return bytes(pages==0?"204\n":"200\n"+cursor);
        }
        check(path.equals("archive"));
        if(new String(body,StandardCharsets.UTF_8).equals("{\"v\":1,\"feature\":\"self\"}")){
            return bytes(self?"200\n"+grant:"400\n");
        }
        if(new String(body,StandardCharsets.UTF_8).equals("{\"v\":1,\"feature\":\"tail\"}")){
            tailProbes++;
            return bytes(tail?"200\n"+grant:"400\n");
        }
        boolean feature=new String(body,StandardCharsets.UTF_8).equals("{\"v\":1,\"feature\":\"total\"}");
        if(feature||body.length==0){
            if(feature){
                featureProbes++;
                if(cancelNegotiation)active=false;
                if(oldMac)return bytes("400\n");
            }else plainProbes++;
            if(probeFailure<0)throw new IOException();
            if(probeFailure>0)return bytes(probeFailure+"\n");
            return bytes(recentOnly?"412\n":"200\n"+grant);
        }
        if(conflict)return bytes("409\n");
        if(delta&&pages==3||late&&pages==4){
            check(new String(body,StandardCharsets.UTF_8).equals("{\"append\":true,\"page\":0}"));
            pages++;
            cursor=(pages==4?latest:afterReplay)+" 1 1";
            if(arriveDuringAck){late=true;revision++;}
            return bytes("204\n");
        }
        check(new String(body,StandardCharsets.UTF_8).equals("{}"));
        if(revoked)return bytes("412\n");
        pages++;
        cursor=generation+" "+pages+(pages==3?" 1":" 0");
        if(missed)throw new IOException();
        return bytes("204\n");
    }
    private MacInboxTransfer.Status advance()throws IOException{
        return sender.sync(wire,owner,this,()->active,now);
    }
    private MacInboxTransfer.Status background(MacInboxConsent consent)throws IOException{
        return sender.continueHistory(wire,consent,this,()->active,60000);
    }
    private MacInboxTransfer.Status wifi(MacInboxConsent consent)throws IOException{
        return sender.wifiUpdate(wire,consent,this,()->active,900000,true);
    }
    private static void previews()throws Exception{
        MacHistoryTransferTest f=new MacHistoryTransferTest();
        f.sender=new MacInboxTransfer(true,f.grant);
        check(!f.sender.previewsReady());
        check(f.advance()==PROGRESS&&f.advance()==PROGRESS&&!f.sender.previewsReady());
        check(f.advance()==VERIFY&&f.sender.previewsReady()&&f.advance()==READY);
        // A rejected pull cannot reuse an old cursor, nor can a probe
        // already in flight restore the lease after a denial.
        f.sender.suspendPreviews();
        check(!f.sender.previewsReady());
        f.probeFailure=412;
        check(f.advance()==WAITING&&!f.sender.previewsReady());
        f.probeFailure=0;f.denyDuringProbe=true;
        check(f.advance()==READY&&!f.sender.previewsReady());
        f.denyDuringProbe=false;
        check(f.advance()==READY&&f.sender.previewsReady()&&f.probes==3);
        f.revision++;f.delta=true;f.changeDuringRead=true;
        check(f.advance()==CANCELLED&&f.sender.previewsReady());
        f.changeDuringRead=false;f.conflict=true;
        check(f.advance()==RETRY&&f.sender.previewsReady());
        f.reset=true;
        check(f.advance()==RETRY&&!f.sender.previewsReady());
        // Restart with a completed cursor. A validated append can proceed
        // independently, even if the next text page needs another try.
        f.reset=false;f.sender=new MacInboxTransfer(true,f.grant);
        check(f.advance()==RETRY&&f.sender.previewsReady());
        f.probeFailure=403;
        check(f.advance()==RETRY&&!f.sender.previewsReady()&&f.closed==1);
        f=new MacHistoryTransferTest();
        f.sender=new MacInboxTransfer(true,"e".repeat(32));
        check(f.advance()==PROGRESS&&f.advance()==PROGRESS&&f.advance()==VERIFY&&f.advance()==READY);
        check(!f.sender.previewsReady());
        f.sender=new MacInboxTransfer(true);
        check(f.advance()==READY&&!f.sender.previewsReady());
    }
    public static void main(String[] args)throws Exception{
        previews();
        MacHistoryTransferTest f=new MacHistoryTransferTest();
        f.self=true;f.tail=true;f.photos=true;f.sender=new MacInboxTransfer(true,f.grant);
        check(f.advance()==PROGRESS&&f.tailProbes==0&&f.featureProbes==0&&f.plainProbes==0);
        f=new MacHistoryTransferTest();
        f.tail=true;
        check(f.advance()==PROGRESS&&f.tailProbes==1&&f.featureProbes==0&&f.plainProbes==0);
        f=new MacHistoryTransferTest();
        f.tail=true;f.photos=true;f.sender=new MacInboxTransfer(true,f.grant);
        check(f.advance()==PROGRESS);
        f=new MacHistoryTransferTest();
        f.tail=true;f.sender=new MacInboxTransfer(true,"9".repeat(32));
        check(f.advance()==PROGRESS&&!f.photos);
        f=new MacHistoryTransferTest();
        f.oldMac=true;
        check(f.advance()==PROGRESS&&f.featureProbes==1&&f.plainProbes==1&&f.tailProbes==1);
        f.now=30000;
        check(f.advance()==PROGRESS&&f.featureProbes==1&&f.plainProbes==2&&f.tailProbes==1);
        f.now=90000;
        f.oldMac=false;
        check(f.advance()==VERIFY&&f.advance()==READY&&f.featureProbes==2&&f.plainProbes==2);
        f=new MacHistoryTransferTest();
        f.oldMac=f.cancelNegotiation=true;
        check(f.advance()==CANCELLED&&f.plainProbes==0&&f.pages==0);
        f=new MacHistoryTransferTest();
        check(f.advance()==PROGRESS&&f.sender.confirmed==1&&f.featureProbes==1&&f.plainProbes==0);
        f.conflict=true;
        check(f.advance()==RETRY&&f.sender.stage==MacInboxTransfer.Stage.SEND&&f.sender.reply==409&&f.sender.confirmed==1);
        f.conflict=false;
        check(f.advance()==PROGRESS&&f.pages==2&&f.probes==2&&f.sender.confirmed==2);
        f.now=30000;
        f.probeFailure=503;
        check(f.advance()==RETRY&&f.sender.stage==MacInboxTransfer.Stage.GRANT&&f.sender.reply==503);
        f.probeFailure=-1;
        try{f.advance();throw new AssertionError();}catch(IOException expected){}
        f.probeFailure=412;
        check(f.advance()==WAITING&&f.snapshots==0&&f.sender.confirmed==2);
        f.probeFailure=0;
        check(f.advance()==VERIFY&&f.advance()==READY&&f.pages==3&&f.sender.confirmed==3&&f.probes==3&&f.snapshots==0);
        f=new MacHistoryTransferTest();
        MacInboxConsent foreground=new MacInboxConsent(MacInboxConsent.Mode.FULL,f.owner);
        MacInboxConsent approved=foreground.withBackground(true);
        check(f.background(approved)==CANCELLED&&f.probes==0);
        check(f.advance()==PROGRESS&&f.pages==1);
        check(f.background(foreground)==CANCELLED);
        check(f.background(new MacInboxConsent(MacInboxConsent.Mode.FULL,"d".repeat(64)).withBackground(true))==CANCELLED);
        check(f.sender.continueHistory(new MacHistoryTransferTest().wire,approved,f,()->true,9000)==CANCELLED);
        check(f.pages==1&&f.snapshots==0);
        f.stopDuringRead=true;
        check(f.background(approved)==CANCELLED&&f.pages==1);
        f.stopDuringRead=false;f.active=true;
        check(f.background(approved)==PROGRESS&&f.pages==2);
        check(f.background(approved)==VERIFY&&f.pages==3);
        check(f.background(approved)==IDLE&&f.probes==1&&f.snapshots==0);
        int reads=f.archiveReads;
        for(int i=0;i<12;i++)check(f.background(approved)==IDLE);
        check(f.archiveReads==reads&&f.pages==3&&f.probes==1);
        f.delta=true;f.revision++;
        check(f.background(foreground)==CANCELLED&&f.pages==3);
        f.active=false;
        check(f.background(approved)==CANCELLED&&f.pages==3);
        f.active=true;f.reset=true;
        check(f.background(approved)==CANCELLED&&f.pages==3);
        f.reset=false;
        check(f.background(approved)==VERIFY&&f.pages==4&&f.probes==1&&f.snapshots==0);
        check(f.background(approved)==IDLE&&f.pages==4);
        f.sender.reconnect();
        check(f.advance()==READY&&f.pages==4&&f.probes==2);
        f=new MacHistoryTransferTest();
        check(f.advance()==PROGRESS&&f.advance()==PROGRESS&&f.advance()==VERIFY&&f.advance()==READY);
        reads=f.archiveReads;
        check(f.advance()==READY&&f.archiveReads==reads);
        f.delta=true;f.revision++;
        check(f.advance()==VERIFY&&f.advance()==READY&&f.pages==4&&f.probes==1);
        f.sender.reconnect();
        check(f.advance()==READY&&f.pages==4&&f.probes==2);
        f=new MacHistoryTransferTest();
        check(f.advance()==PROGRESS);
        f.revoked=true;
        check(f.background(approved)==WAITING&&f.pages==1);
        check(f.background(approved)==CANCELLED&&f.probes==1&&f.snapshots==0);
        f=new MacHistoryTransferTest();
        MacInboxConsent wifi=foreground.with(MacInboxConsent.Access.WIFI,f.grant);
        check(f.wifi(wifi)==CANCELLED&&f.probes==0);
        check(f.advance()==PROGRESS&&f.wifi(wifi)==CANCELLED&&f.pages==1);
        check(f.advance()==PROGRESS&&f.advance()==VERIFY&&f.advance()==READY);
        check(f.wifi(wifi)==IDLE&&f.wifi(approved)==CANCELLED);
        f.delta=true;f.revision++;
        check(f.wifi(foreground.with(MacInboxConsent.Access.WIFI,"9".repeat(32)))==CANCELLED&&f.pages==3);
        f.active=false;
        check(f.wifi(wifi)==CANCELLED&&f.pages==3);
        f.active=true;
        check(f.wifi(wifi)==VERIFY&&f.pages==4&&f.probes==1&&f.snapshots==0);
        check(f.wifi(wifi)==IDLE&&f.pages==4);
        f=new MacHistoryTransferTest();
        check(f.advance()==PROGRESS&&f.advance()==PROGRESS&&f.advance()==VERIFY&&f.advance()==READY);
        f.revision++;f.delta=true;f.lockedDuringConnect=true;
        check(f.wifi(wifi)==CANCELLED&&f.pages==3);
        f.lockedDuringConnect=false;f.active=true;
        check(f.wifi(wifi)==CANCELLED&&f.pages==3&&f.probes==1);
        f.sender.reconnect();
        check(f.advance()==VERIFY&&f.advance()==READY&&f.pages==4&&f.probes==2);
        f=new MacHistoryTransferTest();
        f.changeDuringRead=true;
        check(f.advance()==CANCELLED&&f.pages==0);
        f.changeDuringRead=false;
        check(f.advance()==PROGRESS&&f.pages==1);
        f.revision++;
        check(f.advance()==PROGRESS&&f.pages==2);
        check(f.snapshots==0&&f.reads==0&&f.probes==1);
        f=new MacHistoryTransferTest();
        f.recentOnly=true;
        check(f.advance()==RECENT_ONLY&&f.pages==0&&f.probes==0&&f.snapshots==2&&f.reads==1);
        f.recentOnly=false;
        check(f.advance()==PROGRESS&&f.pages==1&&f.probes==1);
        f.active=false;
        check(f.advance()==CANCELLED&&f.pages==1);
        f.active=true;
        f.missed=true;
        try{f.advance();throw new AssertionError();}catch(IOException expected){}
        f.missed=false;
        check(f.advance()==VERIFY&&f.advance()==READY&&f.pages==3&&f.probes==2);
        f.sender=new MacInboxTransfer(true);
        check(f.advance()==READY&&f.pages==3&&f.probes==3);
        f.sender=new MacInboxTransfer();
        check(f.advance()==READY&&f.pages==3&&f.probes==3);
        // A prepared append can be abandoned before delivery. The retry
        // replays that append under a stamp already reflecting a later text.
        // Time stands still and there is no further wake or new revision.
        f=new MacHistoryTransferTest();
        check(f.advance()==PROGRESS&&f.advance()==PROGRESS&&f.advance()==VERIFY&&f.advance()==READY);
        f.delta=true;f.revision++;f.changeDuringRead=true;
        check(f.advance()==CANCELLED&&f.pages==3);
        f.changeDuringRead=false;f.late=true;
        int replayRevision=f.revision;
        check(f.advance()==VERIFY&&f.pages==4);
        check(f.advance()==VERIFY&&f.pages==5&&f.revision==replayRevision);
        check(f.advance()==READY&&f.probes==1);
        reads=f.archiveReads;
        for(int i=0;i<12;i++)check(f.advance()==READY);
        check(f.pages==5&&f.archiveReads==reads&&f.probes==1);
        f.now+=4000;
        check(f.advance()==READY&&f.archiveReads==reads+1);
        // The same race during the ACK in a bounded background transfer.
        // A lock before the check blocks it, and no idle heartbeat is needed.
        f=new MacHistoryTransferTest();
        check(f.advance()==PROGRESS&&f.advance()==PROGRESS&&f.advance()==VERIFY&&f.advance()==READY);
        f.revision++;f.delta=true;f.arriveDuringAck=true;
        check(f.background(approved)==VERIFY&&f.pages==4);
        f.active=false;reads=f.archiveReads;
        check(f.background(approved)==CANCELLED&&f.archiveReads==reads&&f.pages==4);
        f.active=true;f.arriveDuringAck=false;
        check(f.background(approved)==VERIFY&&f.pages==5);
        check(f.background(approved)==IDLE&&f.probes==1);
        for(String path:new String[]{"snapshot-enable","archive-progress"}){
            try{f.wire.send(path,new byte[]{1},null);throw new AssertionError();}
            catch(IOException expected){}
        }
    }
}
