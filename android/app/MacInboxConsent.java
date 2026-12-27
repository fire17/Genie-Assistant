package io.akeyo.genie.qa;

import java.io.IOException;
import java.util.function.BooleanSupplier;

/** Persist the exact scope. Restoring a link can never perform an enable operation. */
final class MacInboxConsent {
    enum Mode {OFFER, OFFER_RECENT, RECENT, FULL, RETRY, STOP, OFF}
    final Mode mode;
    final String owner;
    final boolean background, media;
    final String replyGrant,photoGrant,wifiGrant;
    enum Access {REPLIES, PHOTOS, MEDIA, WIFI}

    MacInboxConsent(Mode mode,String owner){this(mode,owner,false);}
    private MacInboxConsent(Mode mode,String owner,boolean background){
        this(mode,owner,background,"","");
    }
    private MacInboxConsent(Mode mode,String owner,boolean background,String replyGrant,String photoGrant){
        this(mode,owner,background,replyGrant,photoGrant,"");
    }
    private MacInboxConsent(Mode mode,String owner,boolean background,String replyGrant,String photoGrant,String wifiGrant){
        this(mode,owner,background,replyGrant,photoGrant,wifiGrant,false);
    }
    private MacInboxConsent(Mode mode,String owner,boolean background,String replyGrant,String photoGrant,String wifiGrant,boolean media){
        if(background&&mode!=Mode.FULL||media&&photoGrant.isEmpty())throw new IllegalArgumentException();
        this.media=media;
        String accepted="";
        for(String grant:new String[]{replyGrant,photoGrant,wifiGrant}){
            if(grant.isEmpty())continue;
            if(mode!=Mode.FULL||!grant.matches("[a-f0-9]{32}")||!accepted.isEmpty()&&!grant.equals(accepted))
                throw new IllegalArgumentException();
            accepted=grant;
        }
        this.wifiGrant=wifiGrant;
        this.photoGrant=photoGrant;
        this.replyGrant=replyGrant;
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
        return new MacInboxConsent(mode,owner,on,replyGrant,photoGrant,wifiGrant,media);
    }
    MacInboxConsent withReplies(String grant){
        return with(Access.REPLIES,grant);
    }
    MacInboxConsent withPhotos(String grant){
        return with(Access.PHOTOS,grant);
    }
    // A grant is either photos only or all permitted previews. An upgrade
    // is always explicit. Revoking it never leaves a hidden photo grant.
    String grant(Access kind){
        if(kind==Access.REPLIES)return replyGrant;
        if(kind==Access.WIFI)return wifiGrant;
        return kind==(media?Access.MEDIA:Access.PHOTOS)?photoGrant:"";
    }
    MacInboxConsent with(Access kind,String grant){
        boolean preview=kind==Access.MEDIA||kind==Access.PHOTOS;
        if(preview&&!grant.isEmpty()&&!photoGrant.isEmpty()&&!photoGrant.equals(grant))throw new IllegalArgumentException();
        return new MacInboxConsent(mode,owner,background,
            kind==Access.REPLIES?grant:replyGrant,preview?grant:photoGrant,kind==Access.WIFI?grant:wifiGrant,
            preview?kind==Access.MEDIA&&!grant.isEmpty():media);
    }
    String encode(String scope){
        if(media)return "snapshot/7/"+scope+"/"+(background?"1":"0")+"/"+owner+"/"+replyGrant+"/"+photoGrant+"/"+wifiGrant;
        if(!wifiGrant.isEmpty())return "snapshot/6/"+scope+"/"+(background?"1":"0")+"/"+owner+"/"+replyGrant+"/"+photoGrant+"/"+wifiGrant;
        if(!photoGrant.isEmpty())return "snapshot/5/"+scope+"/"+(background?"1":"0")+"/"+owner+"/"+replyGrant+"/"+photoGrant;
        if(!replyGrant.isEmpty())return "snapshot/4/"+scope+"/"+(background?"1":"0")+"/"+owner+"/"+replyGrant;
        if(background)return "snapshot/3/"+scope+"/backfill/"+owner;
        return "snapshot/2/"+scope+"/"+mode.name()+"/"+owner;
    }
    static MacInboxConsent restore(String scope,String saved){
        if(saved==null)return new MacInboxConsent(Mode.OFFER,"");
        String media="snapshot/7/"+scope+"/";
        if(saved.startsWith(media)){
            String[] fields=saved.substring(media.length()).split("/",-1);
            if(fields.length==5&&fields[0].matches("[01]"))try{
                return new MacInboxConsent(Mode.FULL,fields[1],fields[0].equals("1"),fields[2],fields[3],fields[4],true);
            }catch(IllegalArgumentException ignored){}
            return new MacInboxConsent(Mode.OFF,"");
        }
        String wifi="snapshot/6/"+scope+"/";
        if(saved.startsWith(wifi)){
            String[] fields=saved.substring(wifi.length()).split("/",-1);
            if(fields.length==5&&fields[0].matches("[01]")&&!fields[4].isEmpty())try{
                return new MacInboxConsent(Mode.FULL,fields[1],fields[0].equals("1"),fields[2],fields[3],fields[4]);
            }catch(IllegalArgumentException ignored){}
            return new MacInboxConsent(Mode.OFF,"");
        }
        String photos="snapshot/5/"+scope+"/";
        if(saved.startsWith(photos)){
            String[] fields=saved.substring(photos.length()).split("/",-1);
            if(fields.length==4&&fields[0].matches("[01]")&&!fields[3].isEmpty())try{
                return new MacInboxConsent(Mode.FULL,fields[1],fields[0].equals("1"),fields[2],fields[3]);
            }catch(IllegalArgumentException ignored){}
            return new MacInboxConsent(Mode.OFF,"");
        }
        String replies="snapshot/4/"+scope+"/";
        if(saved.startsWith(replies)){
            String[] fields=saved.substring(replies.length()).split("/",-1);
            if(fields.length==3&&fields[0].matches("[01]")&&fields[1].matches("[a-f0-9]{64}")&&fields[2].matches("[a-f0-9]{32}"))
                return new MacInboxConsent(Mode.FULL,fields[1],fields[0].equals("1"),fields[2],"");
            return new MacInboxConsent(Mode.OFF,"");
        }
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

    // Only the matching-digits screen of a new personal link offers this
    // default. Keep a deliberate opt-out across retries and sync toggles.
    // A different account never inherits the initial choice.
    static final class PairChoice {
        private String owner="";
        private boolean chosen;
        boolean offer(boolean primary,String account){
            if(!primary||!account.matches("[0-9a-f]{64}"))return false;
            if(owner.isEmpty()){owner=account;chosen=true;}
            return chosen&&owner.equals(account);
        }
        void choose(String account,boolean enabled){
            if(!account.matches("[0-9a-f]{64}"))return;
            owner=account;chosen=enabled;
        }
        boolean confirmed(boolean primary,boolean sync,boolean checked,String account){
            return primary&&sync&&checked&&chosen&&!owner.isEmpty()&&owner.equals(account);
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
        String grant="";
        synchronized boolean request(MacWire wire,BooleanSupplier valid)throws IOException{
            if(used)return false;
            used=true;
            if(!valid.getAsBoolean())return false;
            MacWire.Reply r=wire.send("snapshot-enable",new byte[0],null);
            if(r.status!=200||!r.text().matches("[0-9a-f]{32}")||!valid.getAsBoolean())return false;
            grant=r.text();return true;
        }
    }
}
