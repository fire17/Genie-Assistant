package io.akeyo.genie.qa;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONObject;

/**
 * One foreground duplex session. The host owns identity and signaling, the peer
 * owns media. All state transitions run on the main looper, never an audio thread.
 */
final class NativeVoiceSession implements NativeVoicePeer.Sink, AutoCloseable {
    interface Host {
        boolean allowed();
        boolean quiet();
        boolean replay();
        void interrupt();
        default void onset(){}
        void offer(String sdp);
        void display(String type,String value);
        void fail(String reason);
        default boolean monitorMic(){return false;}
        default void samples(boolean mic,byte[] pcm,int rate,int channels){}
    }

    private final Handler main=new Handler(Looper.getMainLooper());
    private final NativeVoicePeer peer;
    private final Host host;
    private final String requested;
    private boolean closed,answered,started,muted,hushed,disconnected;
    private boolean speaking,replying,heard,waiting,retried,interrupted,reported;
    private JSONObject baseline;
    private final Runnable lost=()->fail("offline");
    private final Runnable unanswered=()->{
        if(!closed&&!replying&&!heard&&!hushed&&!muted)fault("timeout");
    };
    private final Runnable probe=this::measure;
    private final Runnable noStats=()->{
        if(waiting){waiting=false;fault("configuration");}
    };

    NativeVoiceSession(Context context,boolean callMode,String model,Host host){
        this.host=host;
        requested=model;
        peer=new NativeVoicePeer(context,callMode,this);
    }
    void start(){if(!closed)peer.start();}
    boolean started(){return started&&!closed;}
    boolean quietForLab(){return started()&&!speaking&&!hushed&&!disconnected;}
    public void offer(String sdp){main.post(()->{if(!closed)host.offer(sdp);});}
    public void event(String type,String value){
        main.post(()->{
            if(closed)return;
            switch(type){
                case "state": state(value);break;
                case "failure": fail(value);break;
                case "channel": channel(value);break;
                case "stats": stats(value);break;
            }
        });
    }
    public boolean monitorMic(){return host.monitorMic();}
    public void samples(boolean mic,byte[] pcm,int rate,int channels){host.samples(mic,pcm,rate,channels);}
    public void level(int percent){
        main.post(()->{
            if(!started()||hushed)return;
            if(percent>0&&!heard){
                heard=true;
                if(retried||reported)host.display("status","live");
                cancelCheck();
            }
            host.display("level",String.valueOf(percent));
        });
    }
    void mute(boolean value){
        if(!started()||muted==value||(!value&&!host.allowed()))return;
        muted=value;peer.mute(value);
        if(value)main.removeCallbacks(unanswered);
    }
    void hush(boolean value){
        if(closed||hushed==value)return;
        hushed=value;peer.hush(value);
        if(value){interrupted=true;cancelCheck();}
    }
    private void state(String value){
        if("failed".equals(value)){fail("offline");return;}
        main.removeCallbacks(lost);
        if("disconnected".equals(value)){
            disconnected=true;
            host.display("status","connection");
            main.postDelayed(lost,12000);
        }else if("connected".equals(value)&&disconnected){
            disconnected=false;
            if(started)host.display("status","live");
        }
    }
    private void channel(String data){
        JSONObject event;
        try{event=new JSONObject(data);}catch(Exception malformed){return;}
        String type=event.optString("type","");
        if("error".equals(type)){
            JSONObject error=event.optJSONObject("error");
            String code=error==null?"":error.optString("code","");
            fail("rate_limit_exceeded".equals(code)?"limit":
                code.matches("model_not_found|invalid_model|unsupported_model")?"live-model":"live-event");
        }else if("session.started".equals(type)||"session.updated".equals(type)){
            JSONObject info=event.optJSONObject("session");
            String model=event.isNull("model")?"":event.optString("model","");
            if(info!=null&&!info.isNull("model"))model=info.optString("model",model);
            boolean known=model.matches("gpt-live-1[.][12](-codex)?(-[0-9]{4}-[0-9]{2}-[0-9]{2})?");
            if(!requested.isEmpty()&&!model.isEmpty()&&(!known||!model.startsWith(requested))){
                fail("live-model");return;
            }
            if(!answered||started||!"session.started".equals(type))return;
            if(!host.allowed()){fail("blocked");return;}
            started=true;
            host.display("started",known?model:"");
            peer.probe();
            peer.mute(false);
        }else if(started){
            if("input_audio_buffer.speech_started".equals(type)){speaking=true;newTurn();host.onset();}
            if("input_audio_buffer.speech_stopped".equals(type))speaking=false;
            if("response.cancelled".equals(type)){interrupted=true;cancelCheck();}
        }
    }
    void fromProvider(String kind,String value){
        if(closed)return;
        if("answer".equals(kind)){
            if(!answered){answered=true;peer.answer(value);}
            return;
        }
        if(!started)return;
        if("replayRejected".equals(kind)){replayRejected();return;}
        boolean user="userDone".equals(kind)||"userDelta".equals(kind);
        if(user){
            if(replying||retried||reported||heard||interrupted)newTurn();
            main.removeCallbacks(unanswered);
            if("userDone".equals(kind)){speaking=false;main.postDelayed(unanswered,30000);}
        }else if("assistantDelta".equals(kind)||"assistantDone".equals(kind)){
            replying=true;
            main.removeCallbacks(unanswered);
            if(!speaking&&!retried&&!heard&&!interrupted&&!hushed){
                main.removeCallbacks(probe);
                if("assistantDone".equals(kind))main.postDelayed(probe,2100);
            }
        }else return;
        host.display(kind,value);
    }
    private void newTurn(){
        cancelCheck();
        replying=heard=retried=interrupted=reported=false;
        baseline=null;
        peer.probe();
    }
    private void cancelCheck(){
        main.removeCallbacks(probe);main.removeCallbacks(unanswered);main.removeCallbacks(noStats);
        waiting=false;
        host.interrupt();
    }
    private void measure(){
        if(!started()||hushed||interrupted||heard)return;
        if(host.quiet()){host.display("status","muted");return;}
        waiting=true;
        main.postDelayed(noStats,2200);
        peer.probe();
    }
    private void stats(String json){
        JSONObject current;
        try{current=new JSONObject(json);}catch(Exception malformed){return;}
        if(!waiting){baseline=current;return;}
        waiting=false;main.removeCallbacks(noStats);
        if(heard||hushed||interrupted||!started())return;
        if(host.quiet()){host.display("status","muted");return;}
        // Use only deltas for this turn. Old RTP activity or a previous
        // audible reply must not determine the outcome of a later reply.
        JSONObject prev=baseline;baseline=current;
        if(disconnected){fault("connection");return;}
        if(prev==null||!current.has("packets")){fault("unavailable");return;}
        long packets=current.optLong("packets")-prev.optLong("packets");
        long samples=current.optLong("samples")-prev.optLong("samples");
        long concealed=current.optLong("concealed")-prev.optLong("concealed");
        double energy=current.optDouble("energy")-prev.optDouble("energy",0);
        if(packets<=0||current.optLong("bytes")<=prev.optLong("bytes")||concealed>samples*.85){
            fault("connection");return;
        }
        if(samples<=0||!Double.isFinite(energy)||energy<0||energy>.00001||current.optDouble("level",0)>.006){
            fault("configuration");return;
        }
        // A single short-lived token can repeat only the runtime's own
        // completed response. Never resubmit a prompt or redial automatically.
        if(!retried&&host.allowed()&&host.replay()){
            retried=true;
            host.display("status","recovery");
            main.postDelayed(probe,4500);
        }else fault("service");
    }
    void replayRejected(){
        if(retried&&!heard&&!hushed&&!interrupted&&!closed)fault("service");
    }
    private void fault(String reason){
        if(closed||reported)return;
        reported=true;
        cancelCheck();
        host.display("status","timeout".equals(reason)?"waiting":"silent");
        host.display("fault",reason);
    }
    private void fail(String reason){
        if(!closed){close();host.fail(reason);}
    }
    public void close(){
        if(closed)return;
        closed=true;
        main.removeCallbacks(lost);
        cancelCheck();peer.close();
    }
}
