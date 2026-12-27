package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import static io.akeyo.genie.qa.MacInboxConsent.*;
import static io.akeyo.genie.qa.MacInboxConsent.Mode.*;

/** No device, credentials or network. Exercise the wire format and storage migration. */
public final class MacConsentTest implements MacWire.Channel {
    private int sent;
    private String response;
    public void stop(){}
    public byte[] exchange(String path,byte[] data)throws IOException{
        check(path.equals("snapshot-enable")&&data.length==0);
        sent++;
        if(response==null)throw new IOException();
        return response.getBytes(StandardCharsets.US_ASCII);
    }
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        String scope=MacWire.newKey(),owner=MacWire.newKey();
        String legacy="snapshot/1/"+scope+"/";
        MacInboxConsent none=restore(scope,null),recent=restore(scope,legacy+owner);
        check(none.offer()&&!none.sending()&&none.declined().mode==OFF);
        check(recent.offer()&&recent.sending()&&recent.mode==OFFER_RECENT);
        check(recent.declined().mode==RECENT&&recent.declined().owner.equals(owner));
        check(restore(scope,legacy+"stop").mode==STOP);
        for(String damaged:new String[]{"","broken",legacy+"",legacy+"0",legacy+owner+"/","snapshot/2/"+scope+"/FULL/"}){
            MacInboxConsent c=restore(scope,damaged);
            check(c.mode==OFF&&!c.sending()&&!c.offer());
        }
        for(Mode mode:new Mode[]{RECENT,FULL,OFF,STOP,RETRY}){
            MacInboxConsent consent=new MacInboxConsent(mode,mode==OFF||mode==STOP?"":owner);
            String encoded=consent.encode(scope);
            MacInboxConsent reopened=restore(scope,encoded);
            check(reopened.mode==mode&&!reopened.offer());
            check(reopened.sending()==(mode==FULL||mode==RECENT));
            check(restore(MacWire.newKey(),encoded).mode==OFF);
        }
        FirstAccount cold=new FirstAccount(400);
        check(!cold.accept(420,"")&&!cold.accept(430,owner));
        cold=new FirstAccount(400);
        check(cold.accept(410,owner)&&!cold.accept(420,MacWire.newKey()));
        check(!new FirstAccount(400).accept(60400,owner));
        MacConsentTest transport=new MacConsentTest();
        MacWire wire=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        wire.use(transport);
        Enable cancelled=new Enable();
        check(!cancelled.request(wire,()->false)&&!cancelled.request(wire,()->true)&&transport.sent==0);
        String grant="200\n"+owner.substring(0,32);
        for(String frame:new String[]{grant,"200\nbad","412\n","403\n",null}){
            transport.response=frame;
            int count=transport.sent;
            Enable approval=new Enable();
            try{check(approval.request(wire,()->true)==grant.equals(frame));}
            catch(IOException e){check(frame==null);}
            check(!approval.request(wire,()->true)&&transport.sent==count+1);
        }
        transport.response=grant;
        int count=transport.sent;
        check(!new Enable().request(wire,()->transport.sent==count));
        System.out.println("Legacy and recent migration, opt-out, scope, cold start and single-use approval passed");
    }
}
