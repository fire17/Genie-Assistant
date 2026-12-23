package io.akeyo.genie.qa;

import java.util.HashMap;

/** One sharing lease. No UI text, identifiers, audio or user content in reports. UI thread only. */
final class DevObservation {
    static final class Fact {
        final int seq;
        final String kind,target;
        final long at;
        Fact(int seq,String kind,String target,long at){
            this.seq=seq;this.kind=kind;this.target=target;this.at=at;
        }
        String status(){
            switch(kind){
                case "clipped":return "A "+target+" button appears partially cut off.";
                case "slow":return "The app took over half a second to draw the next frame.";
                case "repeated":return "I noticed repeated taps on the same control. It may be slow to respond.";
                case "error":return "Genie reported an interface error.";
                default:
                    boolean back=kind.equals("recovered");
                    if(target.equals("send"))return back?"The outgoing bubble appeared. Delivery is unconfirmed.":
                        "The outgoing bubble hasn't appeared yet. Delivery is unknown.";
                    String item;
                    switch(target){
                        case "back":item="inbox";break;
                        case "calls":item="Calls tab";break;
                        case "wishes":item="Wishes tab";break;
                        case "projects":item="Projects tab";break;
                        case "chat":item="Chats tab";break;
                        default:item=target;
                    }
                    return "The "+item+(back?" is visible now.":" isn't visible yet. It may be delayed.");
            }
        }
    }

    private final HashMap<String,Long> recent=new HashMap<>();
    private Fact last,delayed,spoken;
    private int sequence;

    private static boolean action(String target){
        switch(target){
            case "chat":case "calls":case "wishes":case "projects":case "conversation":
            case "menu":case "back":case "send":return true;
            default:return false;
        }
    }
    static boolean valid(String kind,String target){
        if(kind==null||target==null)return false;
        switch(kind){
            case "delay":case "recovered":case "repeated":return action(target);
            case "clipped":return target.equals("navigation")||target.equals("header")||target.equals("composer");
            case "slow":case "error":return target.equals("interface");
            default:return false;
        }
    }
    Fact record(String kind,String target,long now){
        if(!valid(kind,target))return null;
        if(kind.equals("recovered")){
            if(delayed==null||!delayed.target.equals(target)||now-delayed.at>5500)return null;
            delayed=null;
        }else{
            String key=kind+"/"+target;
            Long at=recent.get(key);
            if(at!=null&&now-at<6000)return null;
            recent.put(key,now);
        }
        last=new Fact(++sequence,kind,target,now);
        if(kind.equals("delay"))delayed=last;
        return last;
    }
    Fact current(long now){
        return last!=null&&now-last.at<5000?last:null;
    }
    // The monitor can observe a delay silently. Never announce a recovery out of context.
    boolean announce(Fact f,long now,boolean quiet){
        if(!quiet||f==null||f!=current(now)||now-f.at>1200||f==spoken)return false;
        if(f.kind.equals("recovered")){
            if(spoken==null||!spoken.kind.equals("delay")||!spoken.target.equals(f.target)||now-spoken.at<1100)return false;
        }else if(spoken!=null&&now-spoken.at<5000)return false;
        spoken=f;
        return true;
    }
    void reset(){last=delayed=spoken=null;recent.clear();}
}
