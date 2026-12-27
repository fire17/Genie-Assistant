package io.akeyo.genie.qa;

import android.content.Context;
import android.os.SystemClock;
import java.util.Arrays;

/** One optional profile handoff at digit confirmation. Never persisted, replayed or restored. */
final class MacPersonal {
    private final MacWire target;
    private final GenieIdentity expected;
    final boolean defaultOn;
    private boolean used;
    private MacPersonal(MacWire target,GenieIdentity expected,boolean defaultOn){
        this.target=target;this.expected=expected;this.defaultOn=defaultOn;
    }
    static MacPersonal prepare(Context app,MacWire target){
        if(!MacInbox.unlocked(app)||MacAccount.enabled()||MacPhotos.saved(app))return null;
        try{return new MacPersonal(target,GenieIdentity.read(app),MacAccount.personalDefault(app));}
        catch(Exception unavailable){return null;} // a locked or damaged record is never an empty ID
    }
    boolean creating(){return expected==null;}
    private boolean current(Context app,long generation,long expires)throws Exception{
        if(SystemClock.elapsedRealtime()>=expires||!MacPhotos.current(target)||!MacDirectory.owns(target)
            ||MacDirectory.secondaryPhone(target)||!MacInbox.unlocked(app)||!MacAccount.available(generation))return false;
        GenieIdentity now=GenieIdentity.read(app);
        return expected==null?now==null:now!=null&&Arrays.equals(expected.data(),now.data());
    }
    // Called once after both devices confirmed. An empty, authenticated probe must
    // establish that this is a fresh, approved primary and the Mac profile is empty.
    synchronized boolean send(Context app,String label,long generation,long expires){
        if(used)return false;
        used=true;
        try{
            if(!current(app,generation,expires)||target.send("personal",MacPhotos.EMPTY,null).status!=204
                ||!current(app,generation,expires))return false;
            GenieIdentity value=creating()?GenieIdentity.propose(label):expected;
            if(target.send("personal",value.data(),null).status!=204)return false;
            // Match the lock order of MacPhotos.forget. Never hold these over I/O to a peer.
            synchronized(MacPhotos.class){
                synchronized(MacAccount.class){
                    synchronized(GenieIdentity.class){
                        if(!current(app,generation,expires))return false;
                        if(creating())GenieIdentity.keep(app,value.id,value.name);
                        MacAccount.acceptPersonal(app,target,value);
                    }
                }
            }
            return true;
        }catch(Exception unavailable){return false;}
    }
}
