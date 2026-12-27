package io.akeyo.genie.qa;

import android.content.Context;
import android.os.Handler;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** Synthetic protocol, authorization and turn boundaries. Never uses device audio. */
public final class NativeVoiceTest {
    private static final String LIVE="gpt-live-1.1", CONFIRMED=LIVE+"-codex";
    private static void advance(long ms){Handler.advance(ms);}
    private static void flush(){advance(0);}

    static final class Call implements NativeVoiceSession.Host, AutoCloseable {
        final NativeVoiceSession session;
        final NativeVoicePeer peer;
        final List<String> shown=new ArrayList<>();
        int offers,replays,interrupts,failures;
        boolean allowed=true,quiet,canReplay=true;
        String failure;
        public boolean allowed(){return allowed;}
        public boolean quiet(){return quiet;}
        public boolean replay(){assert allowed&&!quiet&&!peer.hushed;replays++;return canReplay;}
        public void interrupt(){interrupts++;}
        public void offer(String sdp){assert "synthetic-offer".equals(sdp);offers++;}
        public void display(String kind,String value){shown.add(kind+"="+value);}
        public void fail(String reason){failures++;failure=reason;}
        boolean has(String entry){return shown.contains(entry);}
        Call(){this(LIVE,false);}
        Call(String model,boolean call){
            session=new NativeVoiceSession(new Context(),call,model,this);
            peer=NativeVoicePeer.last;
            assert peer.callMode==call;
            session.start();flush();
            assert peer.starts==1&&offers==1&&peer.muted&&!session.started();
        }
        void event(String kind,String value){peer.sink.event(kind,value);flush();}
        void channel(String kind){event("channel",new JSONObject().put("type",kind).toString());}
        void model(String kind,String model){
            event("channel",new JSONObject().put("type",kind)
                .put("session",new JSONObject().put("model",model)).toString());
        }
        void answer(){
            session.fromProvider("answer","synthetic-answer");event("state","connected");
            assert peer.answers==1;
        }
        void connect(){
            answer();model("session.started",CONFIRMED);
            assert session.started()&&!peer.muted&&peer.probes==1&&has("started="+CONFIRMED);
        }
        void level(int level){peer.sink.level(level);flush();}
        void reply(){
            session.fromProvider("assistantDelta","Synthetic");
            session.fromProvider("assistantDone","Synthetic answer");
        }
        void silent(){reply();peer.advanceSilent();advance(2200);}
        public void close(){session.close();assert peer.closed&&peer.muted&&peer.hushed;}
    }

    static void consent(){
        try(Call c=new Call()){
            c.model("session.started",CONFIRMED);
            c.session.fromProvider("userDelta","ignored");
            c.level(50);
            assert !c.session.started()&&c.peer.muted&&c.shown.isEmpty();
            c.answer();c.session.fromProvider("answer","synthetic-answer");
            c.event("channel","{broken");
            c.model("session.updated",CONFIRMED);
            assert c.peer.answers==1&&!c.session.started()&&c.peer.unmutes==0;
            c.model("session.started","gpt-live-1.2");
            assert "live-model".equals(c.failure)&&c.peer.closed&&c.peer.unmutes==0;
        }
        try(Call c=new Call()){
            c.answer();c.allowed=false;c.model("session.started",CONFIRMED);
            assert "blocked".equals(c.failure)&&c.peer.closed&&c.peer.unmutes==0;
        }
        try(Call c=new Call("",true)){
            c.answer();c.model("session.started","future");
            assert c.session.started()&&c.has("started=")&&!c.has("started=future");
        }
        try(Call c=new Call()){
            c.connect();c.session.mute(true);c.model("session.updated",CONFIRMED);
            c.model("session.started",CONFIRMED);
            assert c.peer.muted&&c.peer.unmutes==1;
            c.allowed=false;c.session.mute(false);assert c.peer.muted;
            c.allowed=true;c.session.mute(false);assert !c.peer.muted;
            c.session.hush(true);c.level(80);
            assert c.peer.hushed&&!c.peer.muted&&!c.has("level=80");
            c.session.hush(false);c.level(41);assert c.has("level=41");
        }
    }

    static void liveAudio(){
        try(Call c=new Call()){
            c.connect();
            DevLiveAudio a=new DevLiveAudio();
            assert !a.muted()&&"on on".equals(a.state())&&!a.set("media",true);
            assert a.set("voice",true);a.apply(c.session);
            assert !c.peer.muted&&c.peer.hushed&&a.muted()&&"on muted".equals(a.state());
            c.session.fromProvider("userDone","Synthetic question");
            c.level(80);c.silent();advance(33000);
            assert c.has("userDone=Synthetic question")&&c.has("assistantDelta=Synthetic")&&
                c.has("assistantDone=Synthetic answer")&&!c.has("level=80")&&c.failures==0&&c.replays==0;
            assert a.set("mic",true);a.apply(c.session);
            assert c.peer.muted&&c.peer.hushed&&"muted muted".equals(a.state());
            c.event("state","disconnected");c.event("state","connected");
            c.model("session.started",CONFIRMED);
            assert c.peer.muted&&c.peer.hushed&&c.peer.unmutes==1;
            assert a.set("voice",false);a.apply(c.session);
            c.level(42);
            assert c.has("level=42")&&c.peer.muted&&!c.peer.hushed&&a.muted()&&"muted on".equals(a.state());
            a.hold(true);a.apply(c.session);
            a.hold(false);a.apply(c.session);
            assert c.peer.muted&&c.peer.unmutes==1; // The clip cannot undo a prior user mute.
            a.hold(true);assert a.set("mic",false);a.apply(c.session);
            assert c.peer.muted&&"held on".equals(a.state());
            assert a.set("mic",true);a.apply(c.session);
            a.hold(false);a.apply(c.session);
            assert c.peer.muted&&c.peer.unmutes==1; // A mute during a clip also survives release.
            assert a.set("mic",false);a.apply(c.session);
            assert !c.peer.muted&&!c.peer.hushed&&c.peer.unmutes==2&&!a.muted();
            a.hold(true);a.apply(c.session);assert c.peer.muted;
            a.hold(false);a.apply(c.session);assert !c.peer.muted&&c.peer.unmutes==3;
        }
    }

    static void recovery(){
        try(Call c=new Call()){
            c.connect();c.reply();c.peer.advanceSilent();advance(1999);
            assert c.replays==0;
            advance(201);
            assert c.replays==1&&c.has("status=recovery");
            c.reply();c.peer.advanceSilent();advance(5000);
            assert c.replays==1&&c.has("fault=service");
            c.level(50);
            assert c.has("status=live")&&c.has("level=50");
        }
        try(Call c=new Call()){
            c.connect();c.reply();c.peer.advanceSilent();advance(1800);c.level(67);
            advance(4000);assert c.replays==0;
            c.peer.energy=1.2;
            c.channel("input_audio_buffer.speech_started");
            c.session.fromProvider("userDone","A second turn");flush();
            assert c.peer.probes==2;
            c.silent();assert c.replays==1;
            c.level(12);advance(5000);assert !c.has("fault=service");
            c.session.fromProvider("userDelta","New turn");flush();
            c.silent();assert c.replays==2;
            c.session.replayRejected();assert c.has("fault=service");
        }
        try(Call c=new Call()){
            c.connect();c.reply();c.peer.advanceSilent();c.session.hush(true);
            c.session.hush(false);advance(5000);assert c.replays==0;
        }
        try(Call c=new Call()){
            c.connect();c.reply();c.peer.advanceSilent();c.channel("response.cancelled");
            advance(5000);assert c.replays==0;
        }
        try(Call c=new Call()){
            c.connect();c.reply();c.peer.advanceSilent();c.channel("input_audio_buffer.speech_started");
            c.reply(); // A late transcript must not talk over fresh input.
            advance(5000);assert c.replays==0;
        }
        try(Call c=new Call()){
            c.connect();c.reply();c.peer.advanceSilent();c.allowed=false;
            advance(5000);assert c.replays==0;
        }
        try(Call c=new Call()){
            c.connect();c.quiet=true;c.silent();assert c.replays==0&&c.has("status=muted");
        }
    }

    static void pending(){
        // The stats callback can already be queued when the owner interrupts.
        for(boolean hush:new boolean[]{true,false})try(Call c=new Call()){
            c.connect();c.peer.defer=true;c.silent();assert c.peer.probes==2;
            int before=c.interrupts;
            if(hush){c.session.hush(true);c.session.hush(false);}
            else c.channel("input_audio_buffer.speech_started");
            assert c.interrupts>before;
            c.event("stats",new JSONObject().put("packets",150).put("bytes",480)
                .put("samples",144000).put("concealed",0).put("energy",0).toString());
            advance(6000);
            assert c.replays==0&&!c.has("fault=service")&&!c.has("fault=configuration");
        }
        try(Call c=new Call()){
            c.connect();c.silent();assert c.replays==1;
            c.channel("input_audio_buffer.speech_started");c.session.replayRejected();
            advance(5000);assert !c.has("fault=service");
        }
        try(Call c=new Call()){
            c.connect();c.canReplay=false;c.silent();
            assert c.replays==1&&c.has("fault=service");
        }
    }

    static void stats(){
        try(Call c=new Call()){
            c.connect();c.reply();advance(2200);
            assert c.replays==0&&c.has("fault=connection");
        }
        try(Call c=new Call()){
            c.connect();c.peer.concealed=92000;c.silent();
            assert c.replays==0&&c.has("fault=connection");
        }
        try(Call c=new Call()){
            c.connect();c.peer.energy=.05;c.silent();
            assert c.replays==0&&c.has("fault=configuration");
        }
        try(Call c=new Call()){
            c.connect();c.peer.defer=true;c.silent();advance(2300);
            assert c.replays==0&&c.has("fault=configuration");
        }
        try(Call c=new Call()){
            c.connect();c.session.fromProvider("userDone","Synthetic input");advance(31000);
            assert c.has("fault=timeout")&&c.replays==0;
        }
    }

    static void lifecycle(){
        try(Call c=new Call()){
            c.connect();c.event("state","disconnected");advance(11000);
            assert c.has("status=connection")&&c.failure==null;
            c.event("state","connected");advance(3000);assert c.has("status=live")&&c.session.started();
            c.event("state","disconnected");advance(13000);
            assert "offline".equals(c.failure)&&c.failures==1&&c.peer.closed;
        }
        try(Call c=new Call()){
            c.connect();c.reply();c.peer.advanceSilent();c.event("state","disconnected");
            int before=c.shown.size();
            c.peer.sink.level(91);c.session.close();c.session.close();
            c.session.fromProvider("assistantDone","expired");c.model("session.started",CONFIRMED);
            c.event("failure","mic");advance(45000);
            assert !c.session.started()&&c.shown.size()==before&&c.failures==0&&c.replays==0;
        }
    }

    static void continuity(){
        NativeVoiceSession.Continuity c=new NativeVoiceSession.Continuity();
        assert c.retry("ended",1)==-1;
        c.connected(1000);
        long now=1000;
        // Several days of hourly provider closures without a total call deadline.
        for(int hour=0;hour<120;hour++){
            now+=3600000;
            assert c.retry("",now)==200;
            assert c.resuming();
            c.connected(now+=1000);
        }
        for(String reason:new String[]{"account","subscription","limit","blocked","cancelled","live-model","mic","unsafe"})
            assert c.retry(reason,now)==-1;
        now+=60000;
        for(long wait:new long[]{200,1000,3000,8000,15000}){
            assert c.retry("live-link",now)==wait;
            c.connected(now+=wait+2000);
        }
        assert c.retry("offline",now)==-1;
        try(Call longCall=new Call()){
            longCall.connect();advance(3L*86400000);
            assert longCall.session.started()&&longCall.failure==null;
            longCall.event("channel",new JSONObject().put("type","session.updated")
                .put("session",new JSONObject().put("expires_at",System.currentTimeMillis()/1000+45)).toString());
            advance(24000);longCall.channel("input_audio_buffer.speech_started");
            advance(10000);assert longCall.failure==null;
            longCall.channel("input_audio_buffer.speech_stopped");
            longCall.channel("response.done");longCall.level(45);
            advance(3000);assert longCall.failure==null;
            advance(2000);assert "live-link".equals(longCall.failure);
        }
        try(Call old=new Call();Call next=new Call()){
            old.connect();old.session.mute(true);old.session.hush(true);
            old.channel("session.expired");
            assert "live-link".equals(old.failure)&&old.peer.closed;
            next.session.inheritAudio(old.session);
            next.answer();next.model("session.started",CONFIRMED);
            assert next.session.started()&&next.peer.muted&&next.peer.hushed&&next.peer.unmutes==0;
            next.session.mute(false);assert !next.peer.muted&&next.peer.unmutes==1;
            next.session.hush(false);assert !next.peer.hushed;
            next.event("channel","{\"type\":\"error\",\"error\":{\"code\":\"session_expired\"}}");
            assert "live-link".equals(next.failure);
        }
    }

    public static void main(String[] args){
        continuity();
        consent();liveAudio();recovery();pending();stats();lifecycle();
        System.out.println("Native voice passed");
    }
}
