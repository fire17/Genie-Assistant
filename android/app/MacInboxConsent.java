package io.akeyo.genie.qa;

import java.io.IOException;
import java.util.function.BooleanSupplier;

/** Persist the exact scope. Restoring a link can never perform an enable operation. */
final class MacInboxConsent {
    enum Mode {OFFER, OFFER_RECENT, RECENT, FULL, RETRY, STOP, OFF}
    final Mode mode;
    final String owner;
    final boolean background;

    MacInboxConsent(Mode mode,String owner){this(mode,owner,false);}
    private MacInboxConsent(Mode mode,String owner,boolean background){
        if(background&&mode!=Mode.FULL)throw new IllegalArgumentException();
        this.background=background;
        this.mode=mode;
        this.owner=owner;
        if((sending()||mode==Mode.RETRY)?!owner.matches("[0-9a-f]{64}"):!owner.isEmpty())
            throw new IllegalArgumentException();
    }
    boolean sending(){return mode==Mode.FULL||mode==Mode.OFFER_RECENT||mode==Mode.RECENT;}
    boolean offer(){return mode==Mode.OFFER||mode==Mode.OFFER_RECENT;}
    MacInboxConsent declined(){
        if(!offer())return this;
        return new MacInboxConsent(mode==Mode.OFFER_RECENT?Mode.RECENT:Mode.OFF,owner);
    }
    MacInboxConsent withBackground(boolean on){
        return new MacInboxConsent(mode,owner,on);
    }
    String encode(String scope){
        if(background)return "snapshot/3/"+scope+"/backfill/"+owner;
        return "snapshot/2/"+scope+"/"+mode.name()+"/"+owner;
    }
    static MacInboxConsent restore(String scope,String saved){
        if(saved==null)return new MacInboxConsent(Mode.OFFER,"");
        String legacy="snapshot/1/"+scope+"/";
        if(saved.equals(legacy+"stop"))return new MacInboxConsent(Mode.STOP,"");
        if(saved.startsWith(legacy)){
            String old=saved.substring(legacy.length());
            if(old.matches("[0-9a-f]{64}"))return new MacInboxConsent(Mode.OFFER_RECENT,old);
        }
        String background="snapshot/3/"+scope+"/backfill/";
        if(saved.startsWith(background)){
            String account=saved.substring(background.length());
            if(account.matches("[0-9a-f]{64}"))return new MacInboxConsent(Mode.FULL,account,true);
        }
        String prefix="snapshot/2/"+scope+"/";
        if(saved.startsWith(prefix)){
            String[] fields=saved.substring(prefix.length()).split("/",-1);
            if(fields.length==2)try{
                return new MacInboxConsent(Mode.valueOf(fields[0]),fields[1]);
            }catch(IllegalArgumentException ignored){}
        }
        return new MacInboxConsent(Mode.OFF,"");
    }

    // A single existing transport window. 24 archive packets at 512 KiB
    // maximum cap this continuation at 12 MiB of message payload.
    static final class Backfill {
        static final int MAX_PAGES=24;
        final long deadline;
        Backfill(long now,long linkDeadline){deadline=Math.min(now+90000L,linkDeadline);}
        boolean allows(long now,int sent,boolean unmetered,boolean saver,boolean charging,int percent){
            return now<deadline&&sent<MAX_PAGES&&unmetered&&!saver
                &&(charging||percent>=20&&percent<=100);
        }
    }

    // A cold scan can precede WhatsApp startup. Consume just the first
    // account state, including signed-out, within this foreground handoff.
    static final class FirstAccount {
        private final long until;
        private boolean used;
        FirstAccount(long now){until=now+60000;}
        synchronized boolean accept(long now,String owner){
            if(used)return false;
            used=true;
            return now<until&&owner.matches("[0-9a-f]{64}");
        }
    }

    /** Only a fresh local gesture can create an Enable. No timer or restore retains one. */
    static final class Enable {
        private boolean used;
        synchronized boolean request(MacWire wire,BooleanSupplier valid)throws IOException{
            if(used)return false;
            used=true;
            if(!valid.getAsBoolean())return false;
            MacWire.Reply r=wire.send("snapshot-enable",new byte[0],null);
            return r.status==200&&r.text().matches("[0-9a-f]{32}")&&valid.getAsBoolean();
        }
    }
}
