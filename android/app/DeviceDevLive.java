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
    private final DevMedia media;
    private final boolean lab,auto;
    private boolean continueUpdates;
    boolean allowsUpdateReturn(){
        return continueUpdates&&listening&&!ending&&!audioMuted()&&pairedReplies()&&allowed();
    }
    private final DevCaptions direct,spoken;
    private final Runnable purge=this::purgeCaptions;
    private void purgeCaptions(){
        if(closed||direct==null)return;
        direct.expire(now());spoken.expire(now());
        main.postDelayed(purge,5000);
    }
    private void forward(String value,boolean done){
        if(direct==null)return;
        direct.update(PhoneCodexProtocol.cleanText(value,1600),done,now());
    }
    private String pendingId="",input="",replyCaption="";
    private long deadline;
    private final Runnable routeCheck=this::checkMedia;
    private void checkMedia(){
        if(closed)return;
        if(!allowed()){stop("stopped");return;}
        media.refresh();
        main.postDelayed(routeCheck,1000);
    }
    private final Runnable expiry=()->clearHandoff("expired");
    private long replyUntil;
    @Override public boolean pairedReplies(){return lab&&direct!=null;}
    private volatile long extendedUntil;
    @Override public boolean longHandoff(){return pairedReplies()&&now()<extendedUntil;}
    private long nextBriefing,nextRejection;
    boolean canReadout(){
        boolean fresh=replyUntil>now();
        boolean listeningOnly=audio.listeningOnly()&&now()>=nextBriefing&&labAudioAvailable();
        return listening&&!closed&&lab&&direct!=null&&!ending&&!audio.silenced()&&(fresh||listeningOnly)&&
            pendingId.isEmpty()&&proof.request().isEmpty()&&DeviceDev.talkEnabled(owner);
    }
    private long lastDialogue;
    // A short phone status, never a user request, transcript, Lab task or separate audio stream.
    void observation(DevObservation policy,DevObservation.Fact fact){
        long at=now();
        if(!pairedReplies()||!DeviceDev.talkEnabled(owner)||!labAudioAvailable())return;
        boolean quiet=at-lastDialogue>=900&&caption.isEmpty()&&replyCaption.isEmpty()&&
            pendingId.isEmpty()&&proof.request().isEmpty()&&!"requested".equals(labSpeech);
        if(policy.announce(fact,at,quiet))provider.devResult(key,fact.status(),false);
    }
    String labSource="none";
    String labSpeech="idle",route="unknown",handoffPhase="idle",toolPhase="idle";
    private boolean ending;
    private final Handler main=new Handler(Looper.getMainLooper());
    private boolean listening,closed,captionPosted,hebrew,requested;
    private String caption="";
    private long speechStart;
    private static long now(){return SystemClock.elapsedRealtime();}

    @Override public boolean autoLab(){return auto&&pairedReplies();}
    private DeviceDevLive(GenieSurface owner,PhoneProviders provider,String key,long lease,boolean lab,boolean captions,boolean auto){
        this.auto=auto;
        this.owner=owner;this.provider=provider;this.key=key;this.lease=lease;
        direct=lab&&captions?new DevCaptions():null;
        spoken=direct==null?null:new DevCaptions();
        this.lab=lab;proof=new DevLiveProof(lease,lab);
        media=new DevMedia((GenieChat)owner.getBaseContext(),value->{
            if(!allowed())return;
            route=value;send(owner,key,"route",value,0);
        });
    }
    private static boolean microphone(GenieSurface s){
        return s.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;
    }
    static int ready(GenieSurface s,PhoneProviders provider){
        // The current Codex subscription interface exposes audio, not frame input.
        if(provider==null||!DeviceDev.linked(s)||!DeviceDev.ready(s)||!microphone(s))return 0;
        return (provider.devReady()?1:0)|4|8;
    }
    static void start(GenieSurface s,PhoneProviders provider,String key,boolean video,boolean lab,boolean captions){
        start(s,provider,key,video,lab,captions,false);
    }
    static void start(GenieSurface s,PhoneProviders provider,String key,boolean video,boolean lab,boolean captions,boolean auto){
        start(s,provider,key,video,lab,captions,auto,null);
    }
    static void start(GenieSurface s,PhoneProviders provider,String key,boolean video,boolean lab,boolean captions,boolean auto,Boolean updates){
        if(key==null||!key.matches("[0-9a-f]{32}"))return;
        long id=DeviceDev.lease();
        if(video||id==0||s.devLive!=null||(ready(s,provider)&1)==0||!s.releaseReady()||
                updates!=null&&(!lab||!captions||DevLiveReturn.choice(s)<0)||
                DeviceDev.surface(id)!=s||!s.devPage.base()||!DeviceDevChoice.unlocked(s)||
                !((GenieChat)s.getBaseContext()).consumeSmsGesture()){
            DeviceDev.reportLive(id,"blocked","blocked");
            send(s,key,"failed","blocked",0);return;
        }
        DevLiveReturn.cancel(s,null);
        if(updates!=null)DevLiveReturn.remember(s,updates);
        open(s,provider,key,id,lab,captions,auto,Boolean.TRUE.equals(updates));
    }
    // Native-only completion of the one-shot return. Always create a fresh
    // Lab session with explicit-only delegation and empty caption queues.
    static void resumeUpdated(GenieSurface s,PhoneProviders provider){
        String key=DevLiveReturn.consume(s);
        if(key==null)return;
        long id=DeviceDev.lease();
        if(DeviceDev.surface(id)!=s||s.devLive!=null||(ready(s,provider)&13)!=13||DevLiveReturn.choice(s)!=1){
            send(s,key,"failed","blocked",0);return;
        }
        open(s,provider,key,id,true,true,false,true);
    }
    private static void open(GenieSurface s,PhoneProviders provider,String key,long id,boolean lab,boolean captions,boolean auto,boolean updates){
        DeviceDev.stopTalk(s);
        DeviceDevLive call=new DeviceDevLive(s,provider,key,id,lab,captions,auto);
        call.continueUpdates=updates;
        s.devLive=call;
        DeviceDev.reportLive(id,"connecting","none");
        try{call.media.open();provider.devStart(key,call);}catch(RuntimeException e){call.stop("failed");}
    }
    private final DevLiveAudio audio=new DevLiveAudio();
    boolean audioMuted(){return audio.muted();}
    private void applyAudio(){
        if(!allowed()||!provider.devAudio(key,audio)){stop("stopped");return;}
        send(owner,key,"audio",audio.state(),0);
    }
    void mute(String session,String source,boolean muted){
        if(!key.equals(session)||!listening||ending||!allowed())return;
        if(!((GenieChat)owner.getBaseContext()).consumeSmsGesture()){
            send(owner,key,"audio-denied","",0);return;
        }
        if(audio.set(source,muted))applyAudio();
    }
    private final Runnable releaseTalk=()->holdMic(false);
    private void holdMic(boolean hold){
        if(closed||!listening)return;
        audio.hold(hold);
        applyAudio();
    }
    boolean labAudioAvailable(){
        return listening&&!ending&&allowed()&&("speaker".equals(route)||"headset".equals(route)||"earpiece".equals(route))
                &&provider.devQuiet(key);
    }
    void labPlayback(boolean playing){
        main.removeCallbacks(releaseTalk);
        if(closed||!listening)return;
        if(playing)holdMic(true);
        else main.postDelayed(releaseTalk,250);
    }
    void volume(String session){
        if(key.equals(session)&&allowed()&&((GenieChat)owner.getBaseContext()).consumeSmsGesture())media.volume();
    }
    static void end(GenieSurface s,String key){
        if(key!=null)DevLiveReturn.cancel(s,key);
        DeviceDevLive current=s.devLive;
        if(current!=null&&(key==null||current.key.equals(key)))current.stop("stopped");
    }
    private void stop(String reason){stop(reason,"unknown");}
    private void stop(String reason,String code){
        if(closed)return;
        DeviceDev.clearObservations(owner);
        closed=true;listening=false;DeviceDev.stopTalk(owner);proof.close();pendingId=input=replyCaption=caption="";speechStart=0;
        main.removeCallbacksAndMessages(null);media.close();
        if(direct!=null){direct.clear();spoken.clear();}
        if(owner.devLive==this)owner.devLive=null;
        boolean failed="failed".equals(reason);
        String safe=code!=null&&code.matches("live-model|mic|busy|account|live-start|live-sdp|live-event|limit|blocked|timeout|cancelled|unsafe|unavailable|offline|live-session|live-link|live-version|live-closed|subscription|credits|rejected")?code:"unknown";
        DeviceDev.reportLive(lease,failed?"failed":"ended",failed?safe:"none");
        try{provider.devStop(key);}finally{send(owner,key,reason,failed?safe:"",0);}
    }
    static void send(GenieSurface s,String key,String kind,String value,long elapsed){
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
            proof.clear();DeviceDev.reportLive(lease,"listening","none");send(owner,key,"lab-timeout","",0);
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
        if("status".equals(type)&&"renewing".equals(data)){
            if(ending){stop("stopped");return;}
            main.removeCallbacks(flush);captionPosted=false;
            caption=replyCaption="";speechStart=0;
            DeviceDev.reportLive(lease,"connecting","none");
            send(owner,key,"renewing","",0);return;
        }
        if("started".equals(type)){
            requested=data==null||data.isEmpty();
            DeviceDev.reportLive(lease,"listening","none");
            if(!listening){listening=true;purgeCaptions();checkMedia();}
            String model=requested?"":data.startsWith("gpt-live-1.1")?"Live 1.1":"Live 1.2";
            send(owner,key,requested?"listening-requested":"listening",model,0);
            send(owner,key,"audio",audio.state(),0);
            send(owner,key,"route",route,0);return;
        }
        if(!listening||data==null)return;
        if("userDelta".equals(type)||"userDone".equals(type)||"assistantDelta".equals(type)||
           "assistantDone".equals(type))lastDialogue=now();
        if("live-request".equals(type)){
            if(pairedReplies()&&!ending&&PhoneCodexProtocol.labIntent(data)&&PhoneCodexProtocol.directLab(data))
                queueRequest(data,"live",now());
        }else if("lab-speech".equals(type)){
            labSpeech=data;send(owner,key,type,data,0);
        }else if("tool-status".equals(type)){
            toolPhase=data;
            send(owner,key,type,data,0);
            if(listening&&!ending&&pendingId.isEmpty()&&proof.request().isEmpty()){
                String reason="too-long".equals(data)?"That request was too long. Nothing was sent. Please split it into shorter requests.":
                    "invalid".equals(data)?"The phone rejected that action. Please rephrase it.":
                    "no-action".equals(data)?"No action was taken on that request. Please ask again briefly.":"";
                if(!reason.isEmpty()){
                    handoffPhase="idle";labSource="none";
                    if(!"requested".equals(labSpeech))labSpeech="idle";
                    if(now()>=nextRejection&&DeviceDev.talkEnabled(owner)&&!audio.silenced()){
                        nextRejection=now()+5000;
                        provider.devResult(key,reason,false);
                    }
                }
            }
        }else if("handoff".equals(type)){
            toolPhase="delegated";
            send(owner,key,"local-handoff",data,0);
        }else if("assistantDelta".equals(type)){
            replyCaption=tail(replyCaption+data);
            if(spoken!=null)spoken.update(PhoneCodexProtocol.cleanText(replyCaption,1600),false,now());
            send(owner,key,"assistant-caption",replyCaption,0);
        }else if("assistantDone".equals(type)){
            String answer=data.isEmpty()?replyCaption:tail(data);
            if(spoken!=null)spoken.update(PhoneCodexProtocol.cleanText(answer,1600),true,now());
            send(owner,key,"assistant-caption-done",answer,0);
            replyCaption="";
        }else if("userDelta".equals(type)){
            if(speechStart==0){speechStart=now();hebrew=false;}
            caption=tail(caption+data);forward(caption,false);
            if(data.matches("(?s).*[֐-׿].*"))hebrew=true;
            if(!captionPosted){captionPosted=true;main.postDelayed(flush,40);}
        }else if("userDone".equals(type)){
            if(speechStart==0){speechStart=now();hebrew=false;}
            main.removeCallbacks(flush);captionPosted=false;
            if(data.matches("(?s).*[֐-׿].*"))hebrew=true;
            forward(data.isEmpty()?caption:data,true);
            send(owner,key,"transcript-done",data.isEmpty()?caption:tail(data),0);caption="";
        }
    }
    private void phase(String value){
        handoffPhase=value;
        if(allowed())send(owner,key,"handoff",value,0);
    }
    private void clearHandoff(String value){
        main.removeCallbacks(expiry);
        pendingId=input="";deadline=0;phase(value);
    }
    private void queueRequest(String value,String source,long at){
        if(!pendingId.isEmpty())clearHandoff("expired");
        toolPhase="lab";labSource=source;
        pendingId=UUID.randomUUID().toString().replace("-","").substring(16);
        input=value;deadline=at+45000;
        phase("pending");
        main.postDelayed(expiry,45000);
    }
    public boolean emoji(String tool,String value){
        long at=now();
        if(!listening||!allowed())return false;
        if(ending)return false;
        if("hang_up".equals(tool)){
            ending=true;toolPhase="ending";send(owner,key,"tool-status","ending",0);
            main.postDelayed(()->{if(owner.devLive==this)stop("stopped");},1500);
            return true;
        }
        if("display_text".equals(tool)){
            if(value.isEmpty())return false;
            toolPhase="text";send(owner,key,"local-text",value,0);
            provider.devResult(key,"The phone displayed the requested text.",false);
            return true;
        }
        if("send_to_agent".equals(tool)){
            toolPhase="lab";
            if(!lab||value.isEmpty())return false;
            queueRequest(value,"tool",at);
            return true;
        }
        String symbol=DevLiveProof.symbol(value);
        if(symbol.isEmpty())return false;
        if("live_emoji".equals(tool)){
            toolPhase="local";DeviceDev.reportLive(lease,"local","none");
            send(owner,key,"local-tool",symbol,speechStart>0?Math.max(0,at-speechStart):0);
            provider.devResult(key,"The phone displayed the requested local emoji "+symbol,false);
        }else if("lab_emoji".equals(tool)){
            String id=UUID.randomUUID().toString().replace("-","").substring(16);
            if(!proof.offer(id,symbol,at))return false;
            main.removeCallbacks(expire);main.postDelayed(expire,DevLiveProof.TTL);
            toolPhase="lab";DeviceDev.reportLive(lease,"pending","none");
            send(owner,key,"lab-pending",symbol,0);
        }else return false;
        speechStart=0;
        return true;
    }
    // A matching, authenticated developer receipt is independent of the final
    // answer. Polling, captions and ordinary bulletins never acknowledge work.
    private String taskReceived="",symbolReceived="";
    boolean received(long id,String request){
        if(!allowed()||id!=lease||!pairedReplies()||!listening||ending||!request.matches("[0-9a-f]{16}"))return false;
        long at=now();
        boolean symbol=proof.valid(id,at)&&proof.request().equals(request);
        if(symbol){
            if(symbolReceived.equals(request))return false;
            symbolReceived=request;
        }else{
            if(!pendingId.equals(request)||!"accepted".equals(handoffPhase)||at>=deadline||taskReceived.equals(request))return false;
            taskReceived=request;
        }
        send(owner,key,"lab-delivered",symbol?"emoji":"task",0);
        provider.devResult(key,"The Lab received the request. The answer is pending.",false);
        return true;
    }
    JSONObject command(long id,String op)throws Exception{
        JSONObject result=new JSONObject();
        if(!allowed()||id!=lease)return result.put("error","stale");
        // A legacy listener can only read the user's queue.
        boolean live=op.equals("caption.live")||op.startsWith("caption.live.ack.");
        DevCaptions queue=live?spoken:direct;
        if("caption.poll".equals(op)||"caption.live".equals(op)){
            DevCaptions.Line line=queue!=null&&listening?queue.peek(now()):null;
            if(live&&line!=null)result.put("role","live");
            if(line!=null)result.put("id",line.id).put("seq",line.seq).put("done",line.done).put("input",line.text);
            return result.put("ok",true);
        }
        String ack=live?"caption.live.ack.":"caption.ack.";
        if(op.startsWith(ack)){
            if(!listening||queue==null||!queue.ack(op.substring(ack.length()),now()))
                return result.put("error","stale");
            if(!live){
                replyUntil=now()+45000;
                send(owner,key,"caption-received","",0);
            }
            return result.put("ok",true);
        }
        boolean extended="handoff.extended".equals(op);
        boolean handoff=extended||"handoff.poll".equals(op);
        if(!listening)return handoff||"lab.poll".equals(op)?
            result.put("ok",true):result.put("error","stale");
        long at=now();
        if(!pendingId.isEmpty()&&at>=deadline)clearHandoff("expired");
        if(handoff){
            if(extended&&pairedReplies())extendedUntil=at+10000;
            if(lab&&!pendingId.isEmpty()){
                if(!extended&&input.codePointCount(0,input.length())>PhoneCodexProtocol.SHORT_HANDOFF)
                    return result.put("error","unsupported");
                if("pending".equals(handoffPhase))phase("accepted");
                result.put("id",pendingId).put("input",input);
            }
            return result.put("ok",true);
        }
        if(op.startsWith("readout.")){
            if(!canReadout())return result.put("error","stale");
            String text=DevBulletin.decode("bulletin."+op.substring("readout.".length()));
            if(text.isEmpty())return result.put("error","invalid");
            replyUntil=0;
            nextBriefing=at+120000;
            send(owner,key,"direct-note",text,0);
            labSpeech="requested";
            provider.devLabAnswer(key,text);
            return result.put("ok",true);
        }
        if(op.startsWith("respond.")){
            String prefix="respond."+pendingId+".";
            if(!lab||pendingId.isEmpty()||!"accepted".equals(handoffPhase)||!op.startsWith(prefix))
                return result.put("error","stale");
            String text=DevBulletin.decode("bulletin."+op.substring(prefix.length()));
            if(text.isEmpty())return result.put("error","invalid");
            long elapsed=Math.max(0,at-(deadline-45000));
            replyUntil=0;clearHandoff("returned");
            send(owner,key,"lab-answer",text,0);
            // A deliberate single-symbol answer to a matching task is a
            // developer action. It must never satisfy a pending emoji tool.
            String symbol=DevLiveProof.symbol(text);
            labSpeech="requested";
            if(!symbol.isEmpty()&&proof.request().isEmpty()){
                send(owner,key,"lab-task-symbol",symbol,elapsed);
                provider.devLabReceipt(key,hebrew);
            }else provider.devLabAnswer(key,text);
            return result.put("ok",true);
        }
        if("lab.poll".equals(op)){
            if(proof.valid(id,at))result.put("id",proof.request()).put("emoji",proof.hex());
            return result.put("ok",true);
        }
        String value=proof.consume(id,op,at);
        if(value.isEmpty())return result.put("error","stale");
        main.removeCallbacks(expire);
        DeviceDev.reportLive(lease,"returned","none");
        send(owner,key,"lab-reply",value,proof.elapsed(at));
        if(pendingId.isEmpty()){replyUntil=0;labSpeech="requested";provider.devLabReceipt(key,hebrew);}
        return result.put("ok",true);
    }
}
