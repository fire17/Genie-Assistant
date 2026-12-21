package io.akeyo.genie.qa;

/** Foreground-only, short-lived authorization. No text, JIDs or account
 * identifiers survive a request. A privacy change invalidates queued hints
 * even if the user leaves Incognito before the worker becomes available. */
final class ChatTyping {
    private volatile long epoch;
    private long latest;
    long epoch(){return epoch;}
    synchronized void clear(){epoch++;}
    private boolean allowed(long generation,boolean foreground,int receiptMode){
        return generation==epoch&&foreground&&(receiptMode&1)==0;
    }
    synchronized long start(long generation,boolean foreground,int receiptMode){
        return allowed(generation,foreground,receiptMode)?++latest:0;
    }
    synchronized boolean dispatch(long generation,long ticket,boolean paused,boolean foreground,int receiptMode,long ageMs){
        // Let an old chat stop before the next begins. The transport checks
        // that a matching start really went out for that exact chat.
        return ticket>0&&(paused||ticket==latest)&&ageMs>=0&&ageMs<1000&&allowed(generation,foreground,receiptMode);
    }

    // At most one native listener and one delayed UI callback per host.
    // A callback from before onPause cannot wake a resumed or replaced page.
    static final class Watch {
        private long version;
        private boolean active,running,pending;
        synchronized boolean start(){
            active=true;
            if(running)return false;
            running=true;
            return true;
        }
        synchronized boolean stop(){
            if(!active)return false;
            active=false;pending=false;version++;
            return running;
        }
        synchronized long current(){return active?version:-1;}
        synchronized boolean queue(long observed){
            if(!active||observed!=version||pending)return false;
            pending=true;
            return true;
        }
        synchronized boolean deliver(long observed){
            if(!active||observed!=version||!pending)return false;
            pending=false;
            return true;
        }
        synchronized void done(){running=false;}
    }
}
