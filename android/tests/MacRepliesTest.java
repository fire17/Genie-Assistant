package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import static io.akeyo.genie.qa.MacInboxConsent.Mode.*;
import static io.akeyo.genie.qa.MacReplies.Status.*;

public class MacRepliesTest implements MacWire.Channel,MacReplies.Native {
    private final String owner=MacWire.newKey(),grant=owner.substring(0,32),id=MacWire.newKey().substring(0,32);
    private final MacWire wire;
    private final MacInboxConsent full=new MacInboxConsent(FULL,owner),allowed=full.withReplies(grant);
    private String phase="",lease="",result="";
    private final MacReplies relay=new MacReplies();
    private int pulls,commits,probes;
    private boolean active=true;
    private long clock;
    MacRepliesTest()throws Exception{
        wire=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        wire.use(this);
    }
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
    public void stop(){}
    public byte[] exchange(String path,byte[] data)throws IOException{
        String raw=new String(data,StandardCharsets.US_ASCII);
        if(path.equals("archive")){
            probes++;
            check(data.length==0);
            if(phase.equals("newGrant"))return bytes("200\n"+MacWire.newKey().substring(0,32));
            if(phase.equals("grantError"))throw new IOException();
            if(phase.equals("grantPause"))active=false;
            if(phase.equals("grantOwner"))phase="owner";
            return bytes("200\n"+grant);
        }
        if(path.equals("relay-pull")){
            pulls++;
            check(raw.matches(grant+"\n[0-9a-f]{64}")&&!raw.contains(owner));
            lease=raw;
            if(phase.equals("idle"))return bytes("204\n");
            if(phase.equals("denied"))return bytes("412\n");
            if(phase.equals("forbidden"))return bytes("403\n");
            if(phase.equals("late"))clock+=10000;
            if(phase.equals("pause"))active=false;
            return bytes("200\n"+new String(new char[6000]).replace('\0','x'));
        }
        check(path.equals("relay-result"));
        check(raw.startsWith(lease+"\n"+id+"\n"));
        result=raw.substring(raw.lastIndexOf('\n')+1);
        if(phase.equals("lost"))throw new IOException();
        return bytes("204\n");
    }
    public byte[] call(byte[] input){
        if(input.length==0)return bytes(phase.equals("owner")?MacWire.newKey():owner);
        String raw=new String(input,StandardCharsets.UTF_8);
        check(raw.endsWith("/"+owner+"/"+lease.substring(33)+"/0\n"+new String(new char[6000]).replace('\0','x')));
        if(raw.startsWith("prepare/")){
            if(phase.equals("lock"))active=false;
            if(phase.equals("expire"))clock+=10000;
            return bytes(id+"\nready");
        }
        check(raw.startsWith("commit/")&&active);
        commits++;
        return bytes(id+"\n"+(phase.equals("ambiguous")?"unknown":"sent"));
    }
    MacReplies.Status poll(String test,MacInboxConsent c)throws Exception{
        phase=test;active=true;result="";
        return relay.poll(wire,c,()->active,()->clock,this);
    }
    void run()throws Exception{
        String scoped=allowed.withBackground(true).encode(wire.snapshotScope);
        MacInboxConsent reopened=MacInboxConsent.restore(wire.snapshotScope,scoped);
        check(reopened.replyGrant.equals(grant)&&reopened.background);
        check(MacInboxConsent.restore(MacWire.newKey(),scoped).mode==OFF);
        check(MacInboxConsent.restore(wire.snapshotScope,scoped+"/").mode==OFF);
        check(MacInboxConsent.restore(wire.snapshotScope,allowed.withReplies("").encode(wire.snapshotScope)).replyGrant.isEmpty());
        for(MacInboxConsent saved:Arrays.asList(full,full.withBackground(true),new MacInboxConsent(RECENT,owner)))
            check(poll("",MacInboxConsent.restore(wire.snapshotScope,saved.encode(wire.snapshotScope)))==PAUSED);
        check(poll("owner",allowed)==PAUSED&&pulls==0);
        check(poll("idle",allowed)==IDLE&&poll("denied",allowed)==STOPPED);
        check(relay.suspended()&&probes==0&&pulls==2&&commits==0);
        check(poll("idle",full)==PAUSED&&poll("owner",allowed)==PAUSED&&probes==0);
        check(poll("newGrant",allowed)==STOPPED&&relay.suspended()&&probes==1);
        check(poll("idle",allowed)==STOPPED&&probes==1);
        clock+=15000;
        check(poll("grantPause",allowed)==PAUSED&&relay.suspended());
        clock+=15000;
        check(poll("grantOwner",allowed)==PAUSED&&relay.suspended());
        clock+=15000;
        try{poll("grantError",allowed);throw new AssertionError();}catch(IOException expected){}
        check(relay.suspended()&&pulls==2&&commits==0);
        clock+=15000;
        check(poll("idle",allowed)==IDLE&&!relay.suspended()&&probes==5&&pulls==3);
        check(poll("forbidden",allowed)==STOPPED&&relay.suspended());
        check(poll("idle",allowed)==IDLE&&!relay.suspended()&&probes==6&&commits==0);
        check(poll("pause",allowed)==PAUSED&&poll("late",allowed)==PAUSED);
        check(poll("lock",allowed)==FAILED&&result.equals("failed"));
        check(poll("expire",allowed)==FAILED&&commits==0);
        check(poll("ok",allowed)==SENT&&result.equals("sent")&&commits==1);
        check(poll("ambiguous",allowed)==UNKNOWN&&result.equals("unknown")&&commits==2);
        try{poll("lost",allowed);throw new AssertionError();}catch(IOException expected){}
        check(commits==3);
        check(poll("idle",allowed)==IDLE&&commits==3);
        for(String path:new String[]{"relay-pull","relay-result","relay-stop"}){
            try{wire.send(path,bytes("bad"),null);throw new AssertionError();}catch(IOException expected){}
        }
    }
    public static void main(String[] args)throws Exception{
        new MacRepliesTest().run();
        System.out.println("Reply scope migration, pause, lock, TTL, stale permission and lost acknowledgement passed");
    }
}
