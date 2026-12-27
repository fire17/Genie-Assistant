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
        PairChoice replies=new PairChoice();
        String other=MacWire.newKey();
        check(!replies.confirmed(true,true,true,owner));
        check(!replies.offer(false,owner)&&!replies.offer(true,"")&&!replies.offer(true,"invalid"));
        check(replies.offer(true,owner)&&replies.confirmed(true,true,true,owner));
        check(!replies.confirmed(false,true,true,owner)&&!replies.confirmed(true,false,true,owner));
        check(!replies.confirmed(true,true,false,owner)&&!replies.confirmed(true,true,true,other));
        check(!replies.offer(true,other)&&replies.offer(true,owner));
        replies.choose(owner,false);
        check(!replies.offer(true,owner)&&!replies.confirmed(true,true,true,owner));
        replies.choose(owner,true);
        check(replies.confirmed(true,true,true,owner)&&!replies.offer(true,other));
        check(recent.replyGrant.isEmpty()&&recent.declined().replyGrant.isEmpty());
        MacInboxConsent foreground=new MacInboxConsent(FULL,owner);
        check(restore(scope,foreground.encode(scope)).replyGrant.isEmpty());
        check(!restore(scope,foreground.encode(scope)).background&&!recent.background);
        MacInboxConsent extra=foreground.withBackground(true);
        String enabled=extra.encode(scope);
        check(restore(scope,enabled).background&&restore(scope,enabled).owner.equals(owner));
        check(!restore(MacWire.newKey(),enabled).background&&!restore(scope,enabled+"/").background);
        check(!restore(scope,extra.withBackground(false).encode(scope)).background);
        for(Mode mode:Mode.values()){
            if(mode==FULL)continue;
            String who=mode==RETRY||mode==RECENT||mode==OFFER_RECENT?owner:"";
            MacInboxConsent no=new MacInboxConsent(mode,who);
            try{no.withBackground(true);throw new AssertionError();}catch(IllegalArgumentException expected){}
        }
        String proof=owner.substring(0,32);
        // Historical v2/3/4/6 had no marker for disabled previews. Limit
        // disclosure to these authenticated, full, unmarked personal links.
        for(MacInboxConsent prior:new MacInboxConsent[]{foreground,extra,foreground.withReplies(proof),extra.with(Access.WIFI,proof)}){
            MacInboxConsent old=restore(scope,prior.encode(scope));
            check(old.needsMediaNotice()&&!old.media&&old.photoGrant.isEmpty());
            check(old.afterNotice(other,proof)==null&&old.afterNotice(owner,"")==null);
            if(!old.wifiGrant.isEmpty()||!old.replyGrant.isEmpty())check(old.afterNotice(owner,other.substring(0,32))==null);
            MacInboxConsent allowed=restore(scope,old.afterNotice(owner,proof).encode(scope));
            check(allowed.media&&allowed.largeMedia&&!allowed.needsMediaNotice()&&allowed.photoGrant.equals(proof));
            check(allowed.replyGrant.equals(old.replyGrant)&&allowed.wifiGrant.equals(old.wifiGrant)&&allowed.background==old.background);
            for(MacInboxConsent optedOut:new MacInboxConsent[]{old.with(Access.MEDIA,""),allowed.withPhotos(""),old.withPhotos(proof).withPhotos("")}){
                String off=optedOut.withBackground(true).withReplies(proof).with(Access.WIFI,proof).encode(scope);
                MacInboxConsent restored=restore(scope,off);
                check(!restored.needsMediaNotice()&&restored.afterNotice(owner,proof)==null&&restored.photoGrant.isEmpty());
                check(restore(scope,off.replace("/OFF","/MEDIA")).mode==OFF);
                check(restore(scope,off+"/").mode==OFF&&restore(other,off).mode==OFF);
            }
        }
        for(MacInboxConsent old:new MacInboxConsent[]{none,recent,recent.declined(),none.declined(),new MacInboxConsent(STOP,""),new MacInboxConsent(RETRY,owner),foreground.withPhotos(proof)}){
            check(!old.needsMediaNotice()&&old.afterNotice(owner,proof)==null);
        }
        String capped="snapshot/7/"+scope+"/0/"+owner+"//"+proof+"/";
        MacInboxConsent small=restore(scope,capped);
        check(small.media&&!small.largeMedia&&small.encode(scope).equals(capped));
        check(!small.needsMediaNotice()&&small.afterNotice(owner,proof)==null);
        check(!restore(scope,small.withReplies(proof).withBackground(true).encode(scope)).largeMedia);
        check(small.with(Access.MEDIA,proof).largeMedia);
        String request=proof+"\n"+other.substring(0,32);
        MacInboxConsent paired=foreground.with(Access.MEDIA,proof);
        check(!foreground.canOfferReplies()&&paired.canOfferReplies()&&paired.replyGrant.isEmpty());
        check(paired.replyRequest(request,owner).equals(proof));
        check(paired.replyRequest(request,other).isEmpty()&&paired.replyRequest(request+"1",owner).isEmpty());
        check(paired.replyRequest(other.substring(0,32)+request.substring(32),owner).isEmpty());
        check(paired.withReplies(proof).replyRequest(request,owner).isEmpty());
        check(!recent.canOfferReplies()&&!none.canOfferReplies());
        check(paired.replyGrant.isEmpty()&&paired.withReplies(proof).withReplies("").replyGrant.isEmpty());
        // No tap is needed. The notice can start after a long cold reconnect.
        Notice resumed=new Notice(15000);
        check(resumed.seconds(700000,true)==15&&resumed.seconds(701000,true)==14);
        check(resumed.seconds(1200000,true)==15&&resumed.seconds(1201000,false)==15);
        Notice notice=new Notice(0);
        check(notice.seconds(50,false)==15&&notice.seconds(100000,true)==15);
        check(notice.seconds(101000,true)==14&&notice.seconds(101002,false)==15);
        check(notice.seconds(102000,true)==15&&notice.seconds(106000,true)==15);
        for(int step=1;step<=15;step++)check(notice.seconds(106000+step*1000,true)==15-step);
        check(new Notice(90000).seconds(1,true)==90);
        MacInboxConsent all=extra.withPhotos(proof).withReplies(proof);
        for(MacInboxConsent old:new MacInboxConsent[]{recent,foreground,extra,all,all.withPhotos("")})
            check(restore(scope,old.encode(scope)).wifiGrant.isEmpty());
        MacInboxConsent wifi=all.with(Access.WIFI,proof);
        String persisted=wifi.encode(scope);
        MacInboxConsent read=restore(scope,persisted);
        check(read.wifiGrant.equals(proof)&&read.background&&read.replyGrant.equals(proof)&&read.photoGrant.equals(proof));
        check(read.withBackground(false).withPhotos("").withReplies("").wifiGrant.equals(proof));
        check(restore(scope,read.with(Access.WIFI,"").encode(scope)).wifiGrant.isEmpty());
        check(restore(scope,persisted+"extra").mode==OFF&&restore(MacWire.newKey(),persisted).mode==OFF);
        check(restore(scope,persisted.substring(0,persisted.length()-32)+MacWire.newKey().substring(0,32)).mode==OFF);
        try{recent.with(Access.WIFI,proof);throw new AssertionError();}catch(IllegalArgumentException expected){}
        Backfill window=new Backfill(1000,200000);
        check(window.allows(90999,23,true,false,false,20));
        check(!window.allows(91000,23,true,false,false,20));
        check(!window.allows(90001,24,true,false,false,20));
        check(!window.allows(1400,0,false,false,true,50));
        check(!window.allows(1400,0,true,true,true,50));
        check(!window.allows(1400,0,true,false,false,19));
        check(!window.allows(1400,0,true,false,false,Integer.MIN_VALUE));
        check(window.allows(1400,0,true,false,true,19));
        check(!new Backfill(1000,1500).allows(1500,0,true,false,true,50));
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
