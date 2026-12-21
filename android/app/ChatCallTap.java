package io.akeyo.genie.qa;

import java.util.UUID;

/** A notification authorizes one action on the matching offer after unlock. Its opaque Android
 * identifiers are separate from the engine's call ID and never persisted. */
final class ChatCallTap {
    private String offer="",answer="",decline="",pending="";
    synchronized void show(String id){
        offer=id;
        pending="";
        answer=id.isEmpty()?"":UUID.randomUUID().toString();
        decline=id.isEmpty()?"":UUID.randomUUID().toString();
    }
    synchronized String ticket(boolean accept){return accept?answer:decline;}
    synchronized boolean choose(String key){
        if(key==null||key.isEmpty()||offer.isEmpty())return false;
        if(key.equals(answer))pending="answer";
        else if(key.equals(decline))pending="reject";
        else return false;
        answer=decline="";
        return true;
    }
    synchronized boolean waiting(){return !pending.isEmpty();}
    synchronized String take(String incoming,boolean unlocked){
        if(!unlocked||pending.isEmpty())return "";
        String result=offer.equals(incoming)?pending:"";
        pending="";
        return result;
    }

    // One instance per active service call. End survives a mute refresh, but
    // an old Unmute must never reopen a mic muted again later in the call.
    static final class Ongoing {
        private String end=UUID.randomUUID().toString(),mic="";
        private boolean muted;
        String endTicket(){return end;}
        String microphoneTicket(boolean muted){
            this.muted=muted;
            mic=UUID.randomUUID().toString();
            return mic;
        }
        String take(String key){
            if(key==null||key.isEmpty()||end.isEmpty())return "";
            if(key.equals(end)){
                end=mic="";
                return "hangup";
            }
            if(!key.equals(mic))return "";
            mic="";
            return muted?"unmute":"mute";
        }
    }
}
