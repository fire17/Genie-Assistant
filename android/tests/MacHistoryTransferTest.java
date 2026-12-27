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
    private boolean recentOnly,missed,active=true;
    private int pages,probes,snapshots,reads,revision=1;
    private boolean changeDuringRead;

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
        check(!recentOnly&&op.equals("archive/"+owner+"/"+wire.snapshotScope+"/"+grant+"/"+cursor));
        if(pages==3)return bytes("current");
        return bytes(generation+" "+(pages+1)+(pages==2?" 1":" 0")+"\n{}");
    }
    public void stop(){throw new AssertionError();}
    public byte[] exchange(String path,byte[] body)throws IOException{
        check(active);
        if(path.equals("snapshot")){snapshots++;return bytes(body.length==0?"200\n"+grant:"204\n");}
        if(path.equals("archive-progress")){
            probes++;
            return bytes(pages==0?"204\n":"200\n"+cursor);
        }
        check(path.equals("archive"));
        if(body.length==0)return bytes(recentOnly?"412\n":"200\n"+grant);
        check(new String(body,StandardCharsets.UTF_8).equals("{}"));
        pages++;
        cursor=generation+" "+pages+(pages==3?" 1":" 0");
        if(missed)throw new IOException();
        return bytes("204\n");
    }
    private MacInboxTransfer.Status advance()throws IOException{
        return sender.sync(wire,owner,this,()->active,1000);
    }
    public static void main(String[] args)throws Exception{
        MacHistoryTransferTest f=new MacHistoryTransferTest();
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
        check(f.advance()==READY&&f.pages==3&&f.probes==2);
        f.sender=new MacInboxTransfer(true);
        check(f.advance()==READY&&f.pages==3&&f.probes==3);
        f.sender=new MacInboxTransfer();
        check(f.advance()==READY&&f.pages==3&&f.probes==3);
        for(String path:new String[]{"snapshot-enable","archive-progress"}){
            try{f.wire.send(path,new byte[]{1},null);throw new AssertionError();}
            catch(IOException expected){}
        }
    }
}
