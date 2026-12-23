package io.akeyo.genie.qa;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.UUID;

/** One foreground continuation of an opted-in, listening Live call. The
 * preference alone has no authority. No transcript, task or grant is saved. */
final class DevLiveReturn {
    private static final String CHOICE="liveUpdatesPair";
    private static final String PAIR="returnLivePair", BASE="returnLiveBase", MASK="returnLiveSources";
    private final String pair;
    private final int base,target,mask;
    final boolean page;
    private final long at;
    private static long revocations;
    private final long issued=revocations;
    private boolean confirmed;
    private String key;
    private static long now(){return SystemClock.elapsedRealtime();}
    private DevLiveReturn(String pair,int base,int target,int mask,boolean page,long at){
        this.pair=pair;this.base=base;this.target=target;this.mask=mask;this.page=page;this.at=at;
    }
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("phone.link",Context.MODE_PRIVATE);}
    static int choice(Context c){
        if(!AppUpdates.enabled(c)||DeviceDevChoice.selected(c)<0)return -1;
        String id=DeviceDevReturn.pair(c);
        return !id.isEmpty()&&id.equals(prefs(c).getString(CHOICE,""))?1:0;
    }
    // Called only after the normal trusted Start gesture and current disclosure.
    static void remember(Context c,boolean on){
        prefs(c).edit().putString(CHOICE,on?DeviceDevReturn.pair(c):"").apply();
    }
    static DevLiveReturn capture(GenieSurface s,int target,boolean page){
        if(s.devLive==null||!s.devLive.allowsUpdateReturn()||choice(s)!=1||
                !s.web.hasWindowFocus()||!interactive(s))return null;
        int base=UiUpdates.installed(s);
        if(base<=0||target<=Math.max(base,s.currentPage()))return null;
        return new DevLiveReturn(DeviceDevReturn.pair(s),base,target,DeviceDevChoice.selected(s),page,now());
    }
    // APK: save only as part of UpdateReturn's exact, same-boot install. Its
    // cancellation and consumption clear these fields in the same commit.
    static DevLiveReturn takeApk(Context c,int target){
        if(!(c instanceof GenieChat))return null;
        GenieChat host=(GenieChat)c;
        DevLiveReturn out=host.outgoingLive;
        host.outgoingLive=null;
        return out!=null&&!out.page&&out.target==target&&out.base==UiUpdates.installed(c)&&
            out.authorized(c)?out:null;
    }
    static SharedPreferences.Editor write(SharedPreferences.Editor edit,DevLiveReturn out){
        if(out==null)return edit.remove(PAIR).remove(BASE).remove(MASK);
        return edit.putString(PAIR,out.pair).putInt(BASE,out.base).putInt(MASK,out.mask);
    }
    // Stop and changes to development/update controls invalidate even an
    // unclaimed installer ticket. Re-enabling a switch cannot bring it back.
    static void revoke(Context c){
        revocations++;
        pending=null;
        SharedPreferences p=AppUpdates.prefs(c);
        if(p.contains(PAIR))write(p.edit(),null).commit();
    }
    static DevLiveReturn read(SharedPreferences p,int target,long at){
        String pair=p.getString(PAIR,"");
        if(pair.isEmpty())return null;
        return new DevLiveReturn(pair,p.getInt(BASE,0),target,p.getInt(MASK,-1),false,at);
    }
    // Only the private replacement receiver can bind a return to this process.
    // A normal launcher intent, process restart or replay cannot claim it.
    private static DevLiveReturn pending;
    private String launch;
    boolean bind(Context c,Intent intent){
        if(!authorized(c)||page||target!=UiUpdates.installed(c))return false;
        launch=UUID.randomUUID().toString();
        intent.setIdentifier(launch);
        pending=this;
        return true;
    }
    static DevLiveReturn claim(Intent intent){
        DevLiveReturn ticket=pending;
        pending=null;
        return ticket!=null&&Intent.ACTION_MAIN.equals(intent.getAction())&&
            ticket.launch.equals(intent.getIdentifier())?ticket:null;
    }
    private boolean authorized(Context c){
        return issued==revocations&&base>0&&target>base&&mask>=0&&UpdateFeed.fresh(at,now(),true)&&
            AppUpdates.development(c)&&choice(c)==1&&pair.equals(DeviceDevReturn.pair(c))&&
            mask==DeviceDevChoice.selected(c);
    }
    private static boolean interactive(Context c){
        try{return c.getSystemService(PowerManager.class).isInteractive()&&DeviceDevChoice.unlocked(c);}
        catch(RuntimeException unavailable){return false;}
    }
    private boolean valid(GenieSurface s,long id){
        return s.liveReturn==this&&DeviceDev.surface(id)==s&&s.devLive==null&&
            s.releaseReady()&&s.web.hasWindowFocus()&&s.web.isShown()&&s.devPage.base()&&s.reviewSafe()&&
            interactive(s)&&AppUpdates.audioIdle(s)&&authorized(s)&&
            UiUpdates.installed(s)==(page?base:target)&&s.currentPage()==(page?target:0);
    }
    static void cancel(GenieSurface s,String session){
        DevLiveReturn ticket=s.liveReturn;
        if(ticket==null||session!=null&&!session.equals(ticket.key))return;
        s.liveReturn=null;
        if(ticket.key!=null)DeviceDevLive.send(s,ticket.key,"stopped","",0);
    }
    // The renderer can veto or cancel. It cannot initiate the native countdown,
    // choose a return destination or supply any permissions for a continuation.
    static void connected(GenieSurface s,long id){
        DevLiveReturn ticket=s.liveReturn;
        if(ticket==null||ticket.key!=null)return;
        if(!ticket.valid(s,id)){cancel(s,null);return;}
        ticket.key=UUID.randomUUID().toString().replace("-","");
        ticket.display(s,id,false);
    }
    static String consume(GenieSurface s){
        DevLiveReturn ticket=s.liveReturn;
        if(ticket==null||!ticket.confirmed||!ticket.valid(s,DeviceDev.lease()))return null;
        s.liveReturn=null;
        ticket.confirmed=false;
        return ticket.key;
    }
    private void display(GenieSurface s,long id,boolean connect){
        if(!valid(s,id)){cancel(s,key);return;}
        s.web.evaluateJavascript("window.genieDeviceDevLiveReturn?.('"+key+"',"+connect+")",ok->{
            if(!"true".equals(ok)||!valid(s,id)){cancel(s,key);return;}
            if(!connect){
                s.web.postDelayed(()->display(s,id,true),5000);
                return;
            }
            confirmed=true;
            s.resumeUpdatedLive();
        });
    }
}
