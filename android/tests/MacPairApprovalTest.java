package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import static io.akeyo.genie.qa.MacPairApproval.Result.*;

/** Exercises the actual packet codec and confirmation state, without a real invitation. */
public final class MacPairApprovalTest implements MacWire.Channel {
    private final MacWire wire;
    private String code="001235",reply="403\n",label;
    private int requests,confirms,stops;
    private long now;
    private Runnable duringRead=()->{};

    private MacPairApprovalTest() throws Exception{
        wire=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        wire.use(this);
        check(requests==0&&confirms==0);
    }
    public byte[] exchange(String header,byte[] data)throws IOException{
        if(header.equals("request")){
            check(data.length==0);
            requests++;
            duringRead.run();
            return (code==null?"403\n":"200\n"+code).getBytes(StandardCharsets.US_ASCII);
        }
        check(header.equals("confirm"));
        confirms++;
        label=new String(data,StandardCharsets.UTF_8);
        if(reply==null)throw new IOException();
        return reply.getBytes(StandardCharsets.US_ASCII);
    }
    public void stop(){stops++;}
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private MacPairApproval accept(String name)throws IOException{
        String shown=MacPairApproval.request(wire);
        check(shown.equals(code)&&confirms==0);
        return new MacPairApproval(wire,shown,name,()->now);
    }

    public static void main(String[] args)throws Exception{
        MacPairApprovalTest macFirst=new MacPairApprovalTest();
        macFirst.reply="200\nlinked";
        MacPairApproval tap=macFirst.accept("  טלפון  ");
        check(tap.attempt()==LINKED&&tap.attempt()==STOPPED);
        check(macFirst.label.equals("טלפון")&&macFirst.confirms==1&&macFirst.requests==1);

        MacPairApprovalTest phoneFirst=new MacPairApprovalTest();
        tap=phoneFirst.accept(" ");
        check(tap.attempt()==WAIT&&tap.attempt()==WAIT&&phoneFirst.stops==2);
        phoneFirst.reply="200\nlinked";
        check(tap.attempt()==LINKED&&phoneFirst.confirms==3&&phoneFirst.requests==3);
        check(phoneFirst.label.equals("Android"));

        for(String changed:new String[]{"654321",null,"1234"}){
            MacPairApprovalTest stale=new MacPairApprovalTest();
            tap=stale.accept("Android");
            check(tap.attempt()==WAIT);
            stale.code=changed;
            stale.reply="200\nlinked";
            try{check(tap.attempt()==STOPPED&&"654321".equals(changed));}
            catch(IOException e){check(!"654321".equals(changed));}
            check(tap.attempt()==STOPPED&&stale.confirms==1);
        }
        for(String failure:new String[]{null,"412\n","400\n","200\nwrong","503\n"}){
            MacPairApprovalTest failed=new MacPairApprovalTest();
            tap=failed.accept("");
            failed.reply=failure;
            try{tap.attempt();throw new AssertionError();}catch(IOException expected){}
            check(tap.attempt()==STOPPED&&failed.confirms==1);
        }
        MacPairApprovalTest paused=new MacPairApprovalTest();
        tap=paused.accept("");
        check(tap.attempt()==WAIT);
        paused.duringRead=tap::stop;
        check(tap.attempt()==STOPPED&&paused.confirms==1);
        MacPairApprovalTest timeout=new MacPairApprovalTest();
        tap=timeout.accept("");
        check(tap.attempt()==WAIT);
        timeout.now=MacPairApproval.WAIT_MS;
        check(tap.attempt()==STOPPED&&timeout.requests==1&&timeout.confirms==1);
        MacPairApprovalTest invalid=new MacPairApprovalTest();
        try{invalid.accept("invalid@label");throw new AssertionError();}catch(IllegalArgumentException expected){}
        check(invalid.confirms==0);
    }
}
