package io.akeyo.genie.qa;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import static io.akeyo.genie.qa.MacPairApproval.Result.*;

/** Only the synthetic Go harness can drive this subprocess. No device or network. */
public final class Direct implements MacWire.Channel {
    private final BufferedReader input=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
    private int probes,confirms;

    public void stop(){}
    private static void check(boolean value){if(!value)throw new AssertionError();}

    public byte[] exchange(String path,byte[] data)throws IOException{
        if(path.equals("request")){
            check(data.length==0);
            probes++;
        }else{
            check(path.equals("confirm-v3"));
            confirms++;
        }
        System.out.println(path+":"+Base64.getEncoder().encodeToString(data));
        System.out.flush();
        return Base64.getDecoder().decode(input.readLine());
    }

    private void run()throws Exception{
        String route=input.readLine(),mode=input.readLine();
        boolean profile=mode.equals("approved")||mode.equals("mac-declines");
        String tested=route;
        if(mode.equals("bad-proof"))tested=route.substring(0,route.length()-1)+(route.endsWith("a")?"b":"a");
        MacPairApproval.Invitation invite=MacPairApproval.Invitation.parse(tested);
        MacWire wire=new MacWire(invite.address,MacWire.newKey());
        wire.use(this);
        String digits=new MacPairApproval.Probe(wire,()->0L).read();
        check(digits.matches("[0-9]{6}")&&probes==1&&confirms==0);
        if(mode.equals("stale-digits"))digits=digits.equals("999999")?"888888":"999999";
        MacPairApproval tap=new MacPairApproval(wire,digits,"טלפון",()->0L,invite,profile);
        if(mode.equals("cancel"))tap.stop();
        boolean ok=profile||mode.equals("android-declines");
        check(tap.attempt()==(ok?LINKED:STOPPED));
        check(tap.attempt()==STOPPED);
        if(ok){
            // Force a second parser instance to check the receiver's rejection too.
            MacPairApproval.Invitation again=MacPairApproval.Invitation.parse(route);
            check(new MacPairApproval(wire,digits,"טלפון",()->0L,again,profile).attempt()==STOPPED);
        }
        check(probes==1&&confirms==(ok?2:mode.equals("cancel")?0:1));
    }

    public static void main(String[] args)throws Exception{new Direct().run();}
}
