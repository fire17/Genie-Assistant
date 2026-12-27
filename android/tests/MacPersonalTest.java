package io.akeyo.genie.qa;

import android.content.Context;
import javax.crypto.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

class MacPhotos {
    static final byte[] EMPTY=new byte[0];
    static SecretKey key;
    static MacWire peer;
    static boolean saved(Context c){return peer!=null;}
    static boolean current(MacWire t){return peer==t;}
    static SecretKey secret(boolean create)throws Exception{
        if(key==null&&create)key=KeyGenerator.getInstance("AES").generateKey();
        if(key==null)throw new IOException();
        return key;
    }
}
class MacAccount {
    static long generation;
    static GenieIdentity accepted;
    static boolean enabled(){return accepted!=null;}
    static boolean personalDefault(Context c){return generation==0;}
    static boolean available(long expected){return !enabled()&&generation==expected;}
    static void acceptPersonal(Context c,MacWire w,GenieIdentity value){accepted=value;}
}
class MacInbox {
    static boolean open=true;
    static boolean unlocked(Context c){return open;}
}
class MacDirectory {
    static boolean secondary;
    static boolean secondaryPhone(MacWire w){return secondary;}
    static boolean owns(MacWire w){return MacPhotos.current(w);}
}

public class MacPersonalTest implements MacWire.Channel {
    private static final Context app=new Context();
    private final MacWire target;
    private int probes,writes;
    private String probe="204",response="204";
    private byte[] packet;
    private Runnable beforeReply;
    private MacPersonalTest()throws Exception{
        target=new MacWire("genie-mac://connect/v2/"+MacWire.newKey(),MacWire.newKey());
        target.use(this);
    }
    private MacPersonal approve(){
        MacPhotos.peer=null;
        MacPersonal choice=MacPersonal.prepare(app,target);
        MacPhotos.peer=target;
        return choice;
    }
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    public void stop(){}
    public byte[] exchange(String header,byte[] data)throws IOException{
        check("personal".equals(header));
        if(data.length==0){probes++;return (probe+"\n").getBytes(StandardCharsets.UTF_8);}
        writes++;
        packet=data;
        if(beforeReply!=null)beforeReply.run();
        if(response==null)throw new IOException();
        return (response+"\n").getBytes(StandardCharsets.UTF_8);
    }
    public static void main(String[] args)throws Exception{
        MacPersonalTest link=new MacPersonalTest();
        MacPersonal choice=link.approve();
        check(choice.creating()&&choice.defaultOn&&MacPersonal.prepare(app,link.target)==null);
        check(!choice.send(app,"Android",0,10));
        check(!choice.send(app,"Android",0,120));
        MacDirectory.secondary=true;
        check(!link.approve().send(app,"Android",0,120));
        MacDirectory.secondary=false;
        choice=link.approve();
        MacInbox.open=false;
        check(!choice.send(app,"Android",0,120)&&link.approve()==null);
        MacInbox.open=true;
        choice=link.approve();
        MacPhotos.peer=null;
        check(!choice.send(app,"Android",0,120)&&link.probes==0);
        link.probe="412";
        check(!link.approve().send(app,"Android",0,120)&&link.writes==0);
        link.probe="204";
        for(String status:new String[]{"412",null}){
            link.response=status;
            choice=link.approve();
            int n=link.writes;
            check(!choice.send(app,"Android",0,120));
            check(!choice.send(app,"Android",0,120)&&link.writes==n+1);
            check(GenieIdentity.read(app)==null&&!MacAccount.enabled());
        }
        link.response="204";
        link.beforeReply=()->MacAccount.generation++;
        check(!link.approve().send(app,"Android",0,120));
        check(GenieIdentity.read(app)==null&&!MacAccount.enabled());
        link.beforeReply=null;
        choice=link.approve();
        check(!choice.defaultOn&&choice.send(app,"טלפון",1,120));
        GenieIdentity kept=GenieIdentity.read(app);
        check(kept.name.equals("טלפון")&&MacAccount.accepted.id.equals(kept.id));
        check(Arrays.equals(kept.data(),link.packet));
        check(!choice.send(app,"retry",1,120));
        MacAccount.accepted=null;
        choice=link.approve();
        int count=link.probes;
        GenieIdentity.keep(app,kept.id,"Renamed");
        check(!choice.send(app,"Android",1,120)&&count==link.probes);
        choice=link.approve();
        check(!choice.creating()&&choice.send(app,"Android",1,120));
        check(Arrays.equals(GenieIdentity.read(app).data(),link.packet));
        check(MacAccount.accepted.name.equals("Renamed")&&MacAccount.accepted.id.equals(kept.id));
        System.out.println("Primary profile approval, occupied Mac, expiry, account change, lost reply, stop and identity reuse passed");
    }
}
