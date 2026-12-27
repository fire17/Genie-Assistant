package io.akeyo.genie.qa;

import java.io.IOException;
import java.util.function.BooleanSupplier;

/** Persist the exact scope. Restoring a link can never perform an enable operation. */
final class MacInboxConsent {
    enum Mode {OFFER, OFFER_RECENT, RECENT, FULL, RETRY, STOP, OFF}
    final Mode mode;
    final String owner;

    MacInboxConsent(Mode mode,String owner){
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
    String encode(String scope){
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
        String prefix="snapshot/2/"+scope+"/";
        if(saved.startsWith(prefix)){
            String[] fields=saved.substring(prefix.length()).split("/",-1);
            if(fields.length==2)try{
                return new MacInboxConsent(Mode.valueOf(fields[0]),fields[1]);
            }catch(IllegalArgumentException ignored){}
        }
        return new MacInboxConsent(Mode.OFF,"");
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
