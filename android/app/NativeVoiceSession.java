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

    // A successful foreground call has no lifetime cap. Limit only consecutive
    // failed handovers so a broken network cannot create a reconnect storm.
    static final class Continuity {
        private long since=-1;
        private int attempts;
        private boolean active;
        void connected(long now){active=true;since=now;}
        boolean resuming(){return active&&attempts>0;}
        long retry(String reason,long now){
            if(!active||reason==null)return -1;
            switch(reason){
                case "":case "ended":case "live-link":case "offline":break;
                case "live-closed":case "timeout":if(!resuming())return -1;break;
                default:return -1;
            }
            if(since>=0&&now-since>=60000)attempts=0;
            since=-1;
            if(attempts>=5)return -1;
            return new long[]{200,1000,3000,8000,15000}[attempts++];
        }
    }

    private final Handler main=new Handler(Looper.getMainLooper());
    private final NativeVoicePeer peer;
    private final Host host;
    private final String requested;
    private boolean closed,answered,started,muted,hushed,disconnected;
    private boolean speaking,replying,heard,waiting,retried,interrupted,reported;
    private JSONObject baseline;
    private boolean inTurn;
    private long lastActivity;
    private final Runnable rotate=this::rotateWhenQuiet;
    private void activity(){lastActivity=android.os.SystemClock.elapsedRealtime();}
    private void rotateWhenQuiet(){
        if(!started())return;
        if(!host.allowed()){fail("blocked");return;}
        // Never force a boundary through speech. An actual provider closure
        // still goes through the same recovery path if a turn is in flight.
        if(speaking||inTurn||waiting||android.os.SystemClock.elapsedRealtime()-lastActivity<4000)
            main.postDelayed(rotate,1000);
        else fail("live-link");
    }
    private void scheduleRenewal(long wait){
        main.removeCallbacks(rotate);
        main.postDelayed(rotate,Math.max(0,wait));
    }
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
            if(percent>0)activity();
            if(percent>0&&!heard){
                heard=true;
                if(retried||reported)host.display("status","live");
                cancelCheck();
            }
            host.display("level",String.valueOf(percent));
        });
    }
    void inheritAudio(NativeVoiceSession previous){
        if(started||closed)return;
        muted=previous.muted;
        hush(previous.hushed);
    }
    void mute(boolean value){
        if(closed||muted==value||(!value&&!host.allowed()))return;
        muted=value;
        if(started)peer.mute(value);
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
        if("session.expired".equals(type)){fail("live-link");return;}
        if("error".equals(type)){
            JSONObject error=event.optJSONObject("error");
            String code=error==null?"":error.optString("code","");
            fail(code.matches("session_expired|session_duration_exceeded|session_time_limit_exceeded")?"live-link":
                "rate_limit_exceeded".equals(code)?"limit":
                code.matches("model_not_found|invalid_model|unsupported_model")?"live-model":"live-event");
        }else if("session.started".equals(type)||"session.updated".equals(type)){
            JSONObject info=event.optJSONObject("session");
            String model=event.isNull("model")?"":event.optString("model","");
            if(info!=null&&!info.isNull("model"))model=info.optString("model",model);
            boolean known=model.matches("gpt-live-1[.][12](-codex)?(-[0-9]{4}-[0-9]{2}-[0-9]{2})?");
            if(!requested.isEmpty()&&!model.isEmpty()&&(!known||!model.startsWith(requested))){
                fail("live-model");return;
            }
            // Rely on the announced expiry only. A connection without one
            // can stay up indefinitely.
            long expiry=info==null?0:info.optLong("expires_at",0);
            long seconds=expiry-System.currentTimeMillis()/1000;
            if(answered&&seconds>20&&seconds<Long.MAX_VALUE/1000)
                scheduleRenewal((seconds-15)*1000);
            if(!answered||started||!"session.started".equals(type))return;
            if(!host.allowed()){fail("blocked");return;}
            started=true;activity();
            host.display("started",known?model:"");
            peer.probe();
            if(!closed&&!muted&&host.allowed())peer.mute(false);
        }else if(started){
            if("input_audio_buffer.speech_started".equals(type)){activity();speaking=inTurn=true;newTurn();host.onset();}
            if("input_audio_buffer.speech_stopped".equals(type))speaking=false;
            if("response.done".equals(type)||"response.cancelled".equals(type)){activity();inTurn=false;}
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
        if("rotate".equals(kind)){scheduleRenewal(10000);return;}
        if("replayRejected".equals(kind)){replayRejected();return;}
        boolean user="userDone".equals(kind)||"userDelta".equals(kind);
        if(user){
            activity();inTurn=true;
            if(replying||retried||reported||heard||interrupted)newTurn();
            main.removeCallbacks(unanswered);
            if("userDone".equals(kind)){speaking=false;main.postDelayed(unanswered,30000);}
        }else if("assistantDelta".equals(kind)||"assistantDone".equals(kind)){
            activity();inTurn=!"assistantDone".equals(kind);replying=true;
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
        // completed response. This never resubmits a prompt or redials.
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
        main.removeCallbacks(lost);main.removeCallbacks(rotate);
        cancelCheck();peer.close();
    }
}
