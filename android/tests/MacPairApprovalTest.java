package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import static io.akeyo.genie.qa.MacPairApproval.Result.*;

/** Exercises the actual packet codec and confirmation state, without a real invitation. */
public final class MacPairApprovalTest implements MacWire.Channel {
    private final MacWire wire;
    private String code="001235",reply="403\n",label;
    private int direct;
    private String expected;
    private byte[] sent;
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
        if(header.equals("confirm-v3")){
            check(new String(data,StandardCharsets.UTF_8).equals(expected));
            direct++;
            sent=data;
            if(reply==null)throw new IOException();
            return reply.getBytes(StandardCharsets.UTF_8);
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

    private void preview()throws Exception{
        MacWire lan=new MacWire("genie-mac://connect/v1/192.168.1.5/51234/"+MacWire.newKey(),MacWire.newKey());
        check(MacPairApproval.Probe.automatic(wire,false,true,false));
        check(!MacPairApproval.Probe.automatic(lan,false,true,false));
        check(MacPairApproval.Probe.automatic(lan,true,true,false));
        check(!MacPairApproval.Probe.automatic(wire,false,false,false));
        check(!MacPairApproval.Probe.automatic(wire,false,true,true));
        check(!MacPairApproval.Probe.automatic(null,true,true,false));
        MacPairApproval.Probe first=new MacPairApproval.Probe(wire,()->now);
        check(code.equals(first.read())&&first.read()==null&&requests==1&&confirms==0);
        MacPairApproval.Probe cancelled=new MacPairApproval.Probe(wire,()->now);
        cancelled.stop();
        check(cancelled.read()==null&&requests==1);
        MacPairApproval.Probe paused=new MacPairApproval.Probe(wire,()->now);
        duringRead=paused::stop;
        check(paused.read()==null&&requests==2);
        MacPairApproval.Probe timeout=new MacPairApproval.Probe(wire,()->now);
        duringRead=()->now+=MacPairApproval.Probe.LIMIT_MS;
        check(timeout.read()==null&&requests==3);
        duringRead=()->{};
        for(String bad:new String[]{"12345","0123456","123456\n","abcdef",null}){
            code=bad;
            try{new MacPairApproval.Probe(wire,()->now).read();throw new AssertionError();}
            catch(IOException expected){}
        }
        check(confirms==0&&label==null);
    }

    private void singleApproval()throws Exception{
        String prefix="genie-mac://connect/",secret=MacWire.newKey();
        String route=prefix+"v3/"+wire.pin+"/"+secret;
        check(route.length()<=160&&MacPairApproval.Invitation.parse(prefix+"v2/"+wire.pin)==null);
        for(String bad:new String[]{route+"/",route+"#x",route+"?x",route+"\n",route.substring(0,route.length()-1),
                route.replace(secret,"X"+secret.substring(1)),prefix+"v3/192.168.1.2/"+secret}){
            try{MacPairApproval.Invitation.parse(bad);throw new AssertionError();}catch(IOException ignored){}
        }
        MacPairApproval.Invitation expired=MacPairApproval.Invitation.parse(route);
        check(expired.address.equals(prefix+"v2/"+wire.pin)&&!expired.address.contains(secret));
        MacPairApproval tap=new MacPairApproval(wire,code,"",()->now,expired,true);
        tap.stop();
        check(tap.attempt()==STOPPED);
        MacWire other=new MacWire(prefix+"v2/"+MacWire.newKey(),MacWire.newKey());
        try{new MacPairApproval(other,code,"",()->now,MacPairApproval.Invitation.parse(route),true).attempt();throw new AssertionError();}
        catch(IOException expectedError){}
        check(direct==0&&confirms==0);
        for(boolean profile:new boolean[]{false,true}){
            for(String status:new String[]{"200\nlinked","403\n","412\n","503\n","200\nwrong",null}){
                MacPairApproval.Invitation invite=MacPairApproval.Invitation.parse(route);
                check(code.equals(new MacPairApproval.Probe(wire,()->now).read()));
                check(requests==direct+1);
                String name=profile?"טלפון":"Android";
                expected=secret+"\n"+code+"\n"+(profile?"1":"0")+"\n"+name;
                tap=new MacPairApproval(wire,code,name,()->now,invite,profile);
                reply=status;
                try{
                    MacPairApproval.Result result=tap.attempt();
                    check(result==("200\nlinked".equals(status)?LINKED:STOPPED));
                }catch(IOException lost){
                    check(status==null||"503\n".equals(status)||"200\nwrong".equals(status));
                }
                check(tap.attempt()==STOPPED&&confirms==0&&requests==direct);
                for(byte b:sent)check(b==0);
                try{new MacPairApproval(wire,code,name,()->now,invite,profile).attempt();throw new AssertionError();}
                catch(IOException expectedError){}
                check(requests==direct);
            }
        }
    }
    private void additionalLinks()throws Exception{
        String secret=MacWire.newKey(),prefix="genie-mac://connect/v3/";
        String base=prefix+wire.pin+"/"+secret;
        for(String suffix:new String[]{"","/extra"}){
            MacPairApproval.Invitation invite=MacPairApproval.Invitation.parse(base+suffix);
            check(invite.extra==!suffix.isEmpty()&&invite.address.equals(wire.endpoint()));
            MacPairApproval tap=new MacPairApproval(wire,code,"",()->now,invite,false,true);
            expected=secret+"\n"+code+"\n"+(invite.extra?"0":"2")+"\nAndroid";
            reply="200\nlinked";
            check(tap.attempt()==LINKED&&tap.attempt()==STOPPED);
            MacPairApproval.Invitation lan=MacPairApproval.Invitation.parse(prefix+"192.168.255.255/65535/"+wire.pin+"/"+secret+suffix);
            MacWire local=new MacWire(lan.address,MacWire.newKey());
            check(lan.address.equals(local.endpoint())&&lan.extra==invite.extra&&!local.remote());
            check(!MacPairApproval.Probe.automatic(local,false,true,false));
            check(MacPairApproval.Probe.automatic(local,true,true,false));
            try{new MacPairApproval(wire,code,"",()->now,lan,false,true).attempt();throw new AssertionError();}
            catch(IOException wrongEndpoint){}
            try{new MacPairApproval(wire,code,"",()->now,MacPairApproval.Invitation.parse(base+suffix),true,true).attempt();throw new AssertionError();}
            catch(IOException invalidScope){}
        }
        check(direct==2&&confirms==0);
        for(String endpoint:new String[]{"127.0.0.1/54321","8.8.8.8/54321","192.168.1.4/1234/extra","192.168.1.4/65536","192.168.1.4/80"}){
            try{
                MacPairApproval.Invitation lan=MacPairApproval.Invitation.parse(prefix+endpoint+"/"+wire.pin+"/"+secret);
                new MacWire(lan.address,MacWire.newKey());
                throw new AssertionError();
            }catch(IOException rejected){}
        }
    }
    public static void main(String[] args)throws Exception{
        new MacPairApprovalTest().additionalLinks();
        new MacPairApprovalTest().preview();
        new MacPairApprovalTest().singleApproval();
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
