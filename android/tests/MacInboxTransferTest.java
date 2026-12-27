package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import static io.akeyo.genie.qa.MacInboxTransfer.Status.*;

/** Synthetic source and in-memory Iroh framing. No account, phone, or network. */
public final class MacInboxTransferTest implements MacWire.Channel, MacInboxTransfer.Source {
    final MacWire wire;
    final MacInboxTransfer sender=new MacInboxTransfer();
    final String owner="a".repeat(64);
    String grant="b".repeat(32),stamp=owner+":1:0:0";
    int probes,reads,uploads,closed,accept=204;
    boolean active=true,pauseAfterProbe,pauseAfterRead,changed;
    MacInboxTransferTest()throws Exception{
        String address="genie-mac://connect/v2/"+"1".repeat(64);
        wire=new MacWire(address,MacWire.newKey());
        wire.use(this);
        check(!wire.snapshotScope.equals(new MacWire(address,MacWire.newKey()).snapshotScope));
    }
    static void check(boolean value){if(!value)throw new AssertionError();}
    static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
    public byte[] read(byte[] input){
        if(input.length==0)return bytes(stamp);
        reads++;
        check(new String(input,StandardCharsets.UTF_8).equals(stamp+"/"+grant));
        if(pauseAfterRead)active=false;
        if(changed)stamp=owner+":3:0:0";
        return bytes("{}");
    }
    public void stop(){closed++;}
    public byte[] exchange(String header,byte[] body){
        if(header.equals("snapshot-stop")){check(body.length==0);return bytes("204\n");}
        check(header.equals("snapshot")&&active);
        if(body.length==0){
            probes++;
            if(pauseAfterProbe)active=false;
            return bytes(grant==null?"412\n":"200\n"+grant);
        }
        uploads++;
        return bytes(accept+"\n");
    }
    void attempt(long now,MacInboxTransfer.Status expected)throws IOException{
        check(sender.sync(wire,owner,this,()->active,now)==expected);
    }
    public static void main(String[] args)throws Exception{
        MacInboxTransferTest f=new MacInboxTransferTest();
        f.active=false;
        f.attempt(0,CANCELLED);
        f.active=true;
        f.stamp="e".repeat(64)+":1:0:0";
        f.attempt(1,CHANGED);
        check(f.probes==0&&f.reads==0);
        f.stamp=f.owner+":1:0:0";
        f.grant=null;
        f.attempt(2,WAITING);
        f.grant="invalid";
        f.attempt(3,RETRY);
        check(f.closed==0&&f.reads==0);
        f.grant="b".repeat(32);
        f.pauseAfterProbe=true;
        f.attempt(4,CANCELLED);
        check(f.reads==0);
        f.active=true;f.pauseAfterProbe=false;f.pauseAfterRead=true;
        f.attempt(5,CANCELLED);
        check(f.uploads==0);
        f.active=true;f.pauseAfterRead=false;f.changed=true;
        f.attempt(6,CANCELLED);
        check(f.uploads==0);
        f.changed=false;f.accept=412;
        f.attempt(7,WAITING);
        check(f.closed==0&&f.uploads==1);
        f.accept=204;
        f.attempt(8,READY);
        int probes=f.probes;
        f.attempt(9,READY);
        check(f.probes==probes&&f.uploads==2);
        f.grant="c".repeat(32);
        f.attempt(90000,READY);
        check(f.uploads==3);
        f.stamp=f.owner+":4:0:0";
        f.attempt(90001,READY);
        check(f.uploads==4);
        check(f.wire.send("snapshot-stop",bytes(""),null).status==204);
        for(String path:new String[]{"snapshot","snapshot-stop"}){
            try{f.wire.send(path,new byte[path.equals("snapshot")?524289:1],null);throw new AssertionError();}
            catch(IOException expected){}
        }
    }
}
