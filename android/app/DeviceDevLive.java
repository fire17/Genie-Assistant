package io.akeyo.genie.qa;

import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONObject;
import java.util.UUID;

/** Foreground voice is always an explicit, one-shot grant separate from remembered sharing. */
final class DeviceDevLive implements PhoneProviders.DevListener {
    private final GenieSurface owner;
    private final PhoneProviders provider;
    private final long lease;
    private final String key;
    private final DevLiveProof proof;
    private final Handler main=new Handler(Looper.getMainLooper());
    private boolean listening,closed,captionPosted,hebrew,requested;
    private String caption="";
    private long speechStart;
    private static long now(){return SystemClock.elapsedRealtime();}

    private DeviceDevLive(GenieSurface owner,PhoneProviders provider,String key,long lease,boolean lab){
        this.owner=owner;this.provider=provider;this.key=key;this.lease=lease;
        proof=new DevLiveProof(lease,lab);
    }
    private static boolean microphone(GenieSurface s){
        return s.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;
    }
    static int ready(GenieSurface s,PhoneProviders provider){
        // The current Codex subscription interface exposes audio, not frame input.
        if(provider==null||!DeviceDev.linked(s)||!DeviceDev.ready(s)||!microphone(s))return 0;
        return (provider.devReady()?1:0)|4;
    }
    static void start(GenieSurface s,PhoneProviders provider,String key,boolean video,boolean lab){
        if(key==null||!key.matches("[0-9a-f]{32}"))return;
        long id=DeviceDev.lease();
        if(video||id==0||s.devLive!=null||(ready(s,provider)&1)==0||!s.releaseReady()||
                DeviceDev.surface(id)!=s||!s.devPage.base()||!DeviceDevChoice.unlocked(s)||
                !((GenieChat)s.getBaseContext()).consumeSmsGesture()){
            DeviceDev.reportLive(id,"blocked","blocked");
            send(s,key,"failed","blocked",0);return;
        }
        DeviceDevLive call=new DeviceDevLive(s,provider,key,id,lab);
        s.devLive=call;
        DeviceDev.reportLive(id,"connecting","none");
        try{provider.devStart(key,call);}catch(RuntimeException e){call.stop("failed");}
    }
    static void end(GenieSurface s,String key){
        DeviceDevLive current=s.devLive;
        if(current!=null&&(key==null||current.key.equals(key)))current.stop("stopped");
    }
    private void stop(String reason){stop(reason,"unknown");}
    private void stop(String reason,String code){
        if(closed)return;
        closed=true;listening=false;proof.close();caption="";speechStart=0;
        main.removeCallbacksAndMessages(null);
        if(owner.devLive==this)owner.devLive=null;
        boolean failed="failed".equals(reason);
        String safe=code!=null&&code.matches("live-model|mic|busy|account|live-start|live-sdp|live-event|limit|blocked|timeout")?code:"unknown";
        DeviceDev.reportLive(lease,failed?"failed":"ended",failed?safe:"none");
        try{provider.devStop(key);}finally{send(owner,key,reason,failed?safe:"",0);}
    }
    private static void send(GenieSurface s,String key,String kind,String value,long elapsed){
        if(!s.releaseReady())return;
        s.web.evaluateJavascript("window.genieDeviceDevLive?.("+JSONObject.quote(key)+","+
            JSONObject.quote(kind)+","+JSONObject.quote(value)+","+elapsed+")",null);
    }
    public boolean allowed(){
        return !closed&&owner.devLive==this&&DeviceDev.surface(lease)==owner&&owner.releaseReady()&&
            owner.devPage.base()&&DeviceDevChoice.unlocked(owner)&&microphone(owner);
    }
    private final Runnable flush=this::flushCaption;
    private void flushCaption(){
        captionPosted=false;
        if(allowed()&&listening)send(owner,key,"transcript",caption,0);
    }
    private final Runnable expire=this::expireRequest;
    private void expireRequest(){
        if(allowed()&&!proof.request().isEmpty()){
            proof.clear();DeviceDev.reportLive(lease,requested?"requested":"listening","none");send(owner,key,"lab-timeout","",0);
        }
    }
    private static String tail(String data){
        if(data.length()<=1200)return data;
        int from=data.length()-1200;
        if(Character.isLowSurrogate(data.charAt(from)))from++;
        return data.substring(from);
    }
    public void event(String type,String data){
        if(closed)return;
        if(!allowed()){stop("stopped");return;}
        if("end".equals(type)||"fault".equals(type)){
            stop("end".equals(type)&&("".equals(data)||"stopped".equals(data))?"stopped":"failed",data);return;
        }
        if("started".equals(type)){
            requested=data==null||data.isEmpty();
            if(!requested&&!data.matches("gpt-live-1[.]2(-codex)?(-[0-9]{4}-[0-9]{2}-[0-9]{2})?")){
                stop("failed","live-model");return;
            }
            // NativeVoiceSession rejects any explicitly different model before unmuting.
            DeviceDev.reportLive(lease,requested?"requested":"listening","none");
            listening=true;send(owner,key,requested?"listening-requested":"listening","",0);return;
        }
        if(!listening||data==null)return;
        if("userDelta".equals(type)){
            if(speechStart==0){speechStart=now();hebrew=false;}
            caption=tail(caption+data);
            if(data.matches("(?s).*[֐-׿].*"))hebrew=true;
            if(!captionPosted){captionPosted=true;main.postDelayed(flush,40);}
        }else if("userDone".equals(type)){
            if(speechStart==0){speechStart=now();hebrew=false;}
            main.removeCallbacks(flush);captionPosted=false;
            if(data.matches("(?s).*[֐-׿].*"))hebrew=true;
            send(owner,key,"transcript-done",data.isEmpty()?caption:tail(data),0);caption="";
        }
    }
    public boolean emoji(String tool,String value){
        long at=now();
        if(!listening||!allowed())return false;
        String symbol=DevLiveProof.symbol(value);
        if(symbol.isEmpty())return false;
        if("live_emoji".equals(tool)){
            DeviceDev.reportLive(lease,"local","none");
            send(owner,key,"local-tool",symbol,speechStart>0?Math.max(0,at-speechStart):0);
        }else if("lab_emoji".equals(tool)){
            String id=UUID.randomUUID().toString().replace("-","").substring(16);
            if(!proof.offer(id,symbol,at))return false;
            main.removeCallbacks(expire);main.postDelayed(expire,DevLiveProof.TTL);
            DeviceDev.reportLive(lease,"pending","none");
            send(owner,key,"lab-pending",symbol,0);
        }else return false;
        speechStart=0;
        return true;
    }
    JSONObject command(long id,String op)throws Exception{
        JSONObject result=new JSONObject();
        if(!listening||!allowed()||id!=lease)return result.put("error","stale");
        long at=now();
        if("lab.poll".equals(op)){
            if(proof.valid(id,at))result.put("id",proof.request()).put("emoji",proof.hex());
            return result.put("ok",true);
        }
        String value=proof.consume(id,op,at);
        if(value.isEmpty())return result.put("error","stale");
        main.removeCallbacks(expire);
        DeviceDev.reportLive(lease,"returned","none");
        send(owner,key,"lab-reply",value,proof.elapsed(at));
        provider.devLabReceipt(key,hebrew);
        return result.put("ok",true);
    }
}
