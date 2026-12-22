package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import org.webrtc.AudioSource;
import org.webrtc.AudioTrack;
import org.webrtc.DataChannel;
import org.webrtc.IceCandidate;
import org.webrtc.MediaConstraints;
import org.webrtc.MediaStream;
import org.webrtc.PeerConnection;
import org.webrtc.PeerConnectionFactory;
import org.webrtc.SdpObserver;
import org.webrtc.SessionDescription;
import org.webrtc.audio.JavaAudioDeviceModule;

/** Two actual JNI peers, local ICE only. The production caller owns its real
 * capture and playback path. The answering peer sends only generated PCM. */
public final class NativeVoiceSmoke extends Instrumentation {
    public static final class Foreground extends Activity {}
    private String stage="emulator";
    private volatile boolean failed;
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private interface Condition { boolean satisfied() throws Exception; }
    private void await(String label,Condition condition) throws Exception {
        stage=label;android.util.Log.i("GenieLab","GENIE_LAB_"+label);
        long limit=SystemClock.elapsedRealtime()+10000;
        while(!condition.satisfied()){
            check(!failed&&SystemClock.elapsedRealtime()<limit);
            SystemClock.sleep(15);
        }
        check(!failed);
    }

    @Override public void onCreate(Bundle args){start();}
    @Override public void onStart(){
        Bundle result=new Bundle();
        boolean passed=false;
        Activity activity=null;
        try{
            check(Build.VERSION.SDK_INT==34&&"x86_64".equals(Build.SUPPORTED_ABIS[0])
                    &&"ranchu".equals(Build.HARDWARE));
            stage="foreground";
            activity=startActivitySync(new Intent(getTargetContext(),Foreground.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            waitForIdleSync();
            Round first=new Round(),next=new Round();
            try{
                runOnMainSync(first::start);
                first.exercise();
                stage="redial";
                runOnMainSync(()->{first.stop();next.start();});
                first.disposeAnswerer();
                next.exercise();
            }finally{
                runOnMainSync(()->{first.stop();next.stop();});
                first.disposeAnswerer();
                next.disposeAnswerer();
            }
            stage="cleanup";
            worker().submit(()->{}).get(6,TimeUnit.SECONDS);
            check(!failed);
            passed=true;
        }catch(Throwable ignored){
            // Never print exception payloads or SDP. Report only the local test phase.
        }finally{
            if(activity!=null)runOnMainSync(activity::finish);
            result.putString("native_voice_lab",passed?"passed":stage);
            finish(passed?Activity.RESULT_OK:Activity.RESULT_CANCELED,result);
        }
    }

    // Read the private capture gate on its own worker without adding test hooks
    // or changing production behavior. No microphone samples leave the emulator.
    private static Object field(Class<?> type,String name,Object target) throws Exception {
        Field f=type.getDeclaredField(name);
        f.setAccessible(true);
        return f.get(target);
    }
    private static ScheduledExecutorService worker() throws Exception {
        return (ScheduledExecutorService)field(NativeVoicePeer.class,"serial",null);
    }

    private final class Round implements NativeVoiceSession.Host,PeerConnection.Observer,SdpObserver {
        private final ScheduledExecutorService scheduler=Executors.newSingleThreadScheduledExecutor();
        private NativeVoiceSession session;
        private JavaAudioDeviceModule audio;
        private PeerConnectionFactory factory;
        private PeerConnection pc;
        private AudioSource source;
        private AudioTrack track;
        private volatile String offer;
        private volatile SessionDescription answer;
        private volatile DataChannel events;
        private volatile boolean set,started,tone;
        private volatile int levels;
        private long deadline;
        private int sample;

        void start(){
            session=new NativeVoiceSession(getTargetContext(),false,"",this);
            session.start();
        }
        void stop(){if(session!=null)session.close();}
        public boolean allowed(){return true;}
        public boolean quiet(){return false;}
        public boolean replay(){failed=true;return false;}
        public void interrupt(){}
        public void offer(String sdp){offer=sdp;}
        public void display(String kind,String value){
            if("started".equals(kind))started="gpt-live-1.1-codex".equals(value);
            if("level".equals(kind)&&Integer.parseInt(value)>0)levels++;
            if("fault".equals(kind))failed=true;
        }
        public void fail(String reason){failed=true;}

        private boolean capturing() throws Exception {
            Object peer=field(NativeVoiceSession.class,"peer",session);
            return worker().submit(()->(Boolean)field(NativeVoicePeer.class,"capturing",peer))
                    .get(4,TimeUnit.SECONDS);
        }

        // With AudioRecord disabled the SDK supplies an empty frame and no
        // hardware clock. Replace all 10 ms with silence or a 440 Hz tone.
        private long buffer(ByteBuffer bytes,int format,int channels,int rate,int count,long timestamp){
            long now=System.nanoTime();
            deadline=Math.max(deadline+10_000_000L,now);
            LockSupport.parkNanos(deadline-now);
            bytes.clear();
            bytes.order(ByteOrder.LITTLE_ENDIAN);
            boolean enabled=tone;
            while(bytes.remaining()>=2){
                bytes.putShort((short)(enabled?10000*Math.sin(2*Math.PI*440*sample/rate):0));
                sample=(sample+1)%rate;
            }
            bytes.rewind();
            return System.nanoTime();
        }

        void exercise() throws Exception {
            // Wait for the production peer to initialize WebRTC exactly once.
            await("offer",()->offer!=null);
            check(offer.contains("opus/48000")&&!offer.contains("m=video"));
            stage="answerer";
            audio=JavaAudioDeviceModule.builder(getTargetContext()).setScheduler(scheduler)
                    .setSampleRate(48000).setUseStereoInput(false).setEnableVolumeLogger(false)
                    .setUseHardwareAcousticEchoCanceler(false).setUseHardwareNoiseSuppressor(false)
                    .setAudioBufferCallback(this::buffer).createAudioDeviceModule();
            audio.setAudioRecordEnabled(false);
            factory=PeerConnectionFactory.builder().setAudioDeviceModule(audio).createPeerConnectionFactory();
            PeerConnection.RTCConfiguration config=new PeerConnection.RTCConfiguration(Collections.emptyList());
            config.sdpSemantics=PeerConnection.SdpSemantics.UNIFIED_PLAN;
            pc=factory.createPeerConnection(config,this);
            check(pc!=null);
            pc.setAudioPlayout(false);
            pc.setRemoteDescription(this,new SessionDescription(SessionDescription.Type.OFFER,offer));
            await("remote_sdp",()->set);
            source=factory.createAudioSource(new MediaConstraints());
            track=factory.createAudioTrack("tone",source);
            pc.addTrack(track,Collections.singletonList("fixture"));
            pc.createAnswer(this,new MediaConstraints());
            await("answer",()->answer!=null);
            set=false;
            pc.setLocalDescription(this,answer);
            await("local_ice",()->set&&pc.iceGatheringState()==PeerConnection.IceGatheringState.COMPLETE);
            String sdp=pc.getLocalDescription().description;
            runOnMainSync(()->session.fromProvider("answer",sdp));
            await("channel",()->events!=null&&events.state()==DataChannel.State.OPEN);
            check("oai-events".equals(events.label()));
            stage="early_capture";
            check(!started&&!capturing()&&levels==0);
            String json="{\"type\":\"session.started\",\"session\":{\"model\":\"gpt-live-1.1-codex\"}}";
            check(events.send(new DataChannel.Buffer(ByteBuffer.wrap(json.getBytes(StandardCharsets.UTF_8)),false)));
            await("started",()->started);
            await("capture",this::capturing);
            tone=true;
            await("playback",()->levels>=3);
            runOnMainSync(()->session.mute(true));
            await("mic_off",()->!capturing());
            int before=levels;
            await("listen_muted",()->levels>=before+2);
            runOnMainSync(()->session.mute(false));
            await("mic_on",this::capturing);
            stage="speaker_off";
            runOnMainSync(()->session.hush(true));
            int quiet=levels;
            SystemClock.sleep(300);
            check(levels==quiet&&!failed);
            runOnMainSync(()->session.hush(false));
            await("speaker_on",()->levels>=quiet+2);
        }
        void disposeAnswerer(){
            if(scheduler.isShutdown())return;
            tone=false;
            if(pc!=null)pc.dispose();
            if(events!=null)events.dispose();
            if(track!=null)track.dispose();
            if(source!=null)source.dispose();
            if(audio!=null)audio.release();
            if(factory!=null)factory.dispose();
            scheduler.shutdownNow();
        }
        public void onCreateSuccess(SessionDescription value){answer=value;}
        public void onSetSuccess(){set=true;}
        public void onCreateFailure(String ignored){failed=true;}
        public void onSetFailure(String ignored){failed=true;}
        public void onDataChannel(DataChannel c){events=c;}
        public void onIceGatheringChange(PeerConnection.IceGatheringState state){}
        public void onSignalingChange(PeerConnection.SignalingState state){}
        public void onIceConnectionChange(PeerConnection.IceConnectionState state){}
        public void onIceConnectionReceivingChange(boolean receiving){}
        public void onIceCandidate(IceCandidate candidate){}
        public void onIceCandidatesRemoved(IceCandidate[] candidates){}
        public void onAddStream(MediaStream stream){}
        public void onRemoveStream(MediaStream stream){}
        public void onRenegotiationNeeded(){}
    }
}
