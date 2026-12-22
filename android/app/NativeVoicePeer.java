package io.akeyo.genie.qa;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.MediaRecorder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;
import org.webrtc.AudioSource;
import org.webrtc.AudioTrack;
import org.webrtc.DataChannel;
import org.webrtc.IceCandidate;
import org.webrtc.Logging;
import org.webrtc.MediaConstraints;
import org.webrtc.MediaStream;
import org.webrtc.MediaStreamTrack;
import org.webrtc.PeerConnection;
import org.webrtc.PeerConnectionFactory;
import org.webrtc.RTCStats;
import org.webrtc.RTCStatsReport;
import org.webrtc.RtpCapabilities;
import org.webrtc.RtpTransceiver;
import org.webrtc.SdpObserver;
import org.webrtc.SessionDescription;
import org.webrtc.audio.JavaAudioDeviceModule;

/** Single-use audio peer. The owner supplies signaling and authorizes capture.
 * Only libwebrtc owns audio buffers. No media passes through the WebView. */
final class NativeVoicePeer implements AutoCloseable {
    interface Sink {
        void offer(String sdp);
        void event(String type,String value);
        void level(int percent);
        default boolean monitorMic(){return false;}
        default void samples(boolean mic,byte[] pcm,int rate,int channels){}
    }
    private static boolean initialized;
    private static synchronized void initialize(Context context){
        if(initialized)return;
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context)
            .setEnableInternalTracer(false)
            .setInjectableLogger((message,severity,tag)->{},Logging.Severity.LS_NONE)
            .createInitializationOptions());
        initialized=true;
    }

    private final Context context;
    private final boolean callMode;
    private final Sink sink;
    // Redial is serialized behind release of the previous device, even when
    // hangup and a fresh tap arrive in the same UI frame. Retire the idle thread.
    private static final ScheduledThreadPoolExecutor serial=new ScheduledThreadPoolExecutor(1,r->{
        Thread t=new Thread(r,"NativeVoicePeer");t.setDaemon(true);return t;
    });
    static {
        serial.setRemoveOnCancelPolicy(true);
        serial.setKeepAliveTime(5,TimeUnit.SECONDS);
        serial.allowCoreThreadTimeOut(true);
    }
    private ScheduledFuture<?> iceDeadline;
    private final AtomicBoolean closed=new AtomicBoolean();
    private final AtomicInteger pending=new AtomicInteger();
    private volatile boolean muted=true,hushed,channelReady;
    private JavaAudioDeviceModule audio;
    private PeerConnectionFactory factory;
    private PeerConnection pc;
    private AudioSource source;
    private AudioTrack mic;
    private DataChannel channel;
    private boolean local,offered,answering,answered,connected,capturing,probing;
    private long nextLevel;
    private double peak;
    private int lastLevel;

    NativeVoicePeer(Context context,boolean callMode,Sink sink){
        this.context=context.getApplicationContext();
        this.callMode=callMode;
        this.sink=sink;
    }

    // Never dispose a peer on a WebRTC signaling, network or audio callback.
    private void post(Runnable job){
        if(closed.get())return;
        serial.execute(()->{
            if(closed.get())return;
            try{job.run();}
            catch(RuntimeException|LinkageError ex){fail("live-device");}
        });
    }
    private void fail(String reason){
        if(closed.get())return;
        try{sink.event("failure",reason);}finally{close();}
    }
    private void fault(String reason){post(()->fail(reason));}

    void start(){post(this::open);}
    private void open(){
        if(pc!=null)return;
        initialize(context);
        if(closed.get())return;
        AudioAttributes attrs=new AudioAttributes.Builder()
            .setUsage(callMode?AudioAttributes.USAGE_VOICE_COMMUNICATION:AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        audio=JavaAudioDeviceModule.builder(context)
            .setScheduler(serial).setEnableVolumeLogger(false)
            .setAudioSource(callMode?MediaRecorder.AudioSource.VOICE_COMMUNICATION:MediaRecorder.AudioSource.MIC)
            .setSampleRate(48000).setAudioFormat(AudioFormat.ENCODING_PCM_16BIT)
            .setUseStereoInput(false).setUseStereoOutput(false).setAudioAttributes(attrs)
            .setSamplesReadyCallback(sink.monitorMic()?s->{
                if(!closed.get()&&!muted&&s.getAudioFormat()==AudioFormat.ENCODING_PCM_16BIT)
                    sink.samples(true,s.getData(),s.getSampleRate(),s.getChannelCount());
            }:null)
            .setPlaybackSamplesReadyCallback(this::playback)
            .setAudioRecordErrorCallback(new JavaAudioDeviceModule.AudioRecordErrorCallback(){
                public void onWebRtcAudioRecordInitError(String ignored){fault("mic");}
                public void onWebRtcAudioRecordStartError(JavaAudioDeviceModule.AudioRecordStartErrorCode code,String ignored){fault("mic");}
                public void onWebRtcAudioRecordError(String ignored){fault("mic");}
            })
            .setAudioTrackErrorCallback(new JavaAudioDeviceModule.AudioTrackErrorCallback(){
                public void onWebRtcAudioTrackInitError(String ignored){fault("sound");}
                public void onWebRtcAudioTrackStartError(JavaAudioDeviceModule.AudioTrackStartErrorCode code,String ignored){fault("sound");}
                public void onWebRtcAudioTrackError(String ignored){fault("sound");}
            }).createAudioDeviceModule();
        audio.setMicrophoneMute(true);
        audio.setSpeakerMute(hushed);
        factory=PeerConnectionFactory.builder().setAudioDeviceModule(audio).createPeerConnectionFactory();
        if(closed.get())return;
        PeerConnection.RTCConfiguration config=new PeerConnection.RTCConfiguration(Collections.emptyList());
        config.sdpSemantics=PeerConnection.SdpSemantics.UNIFIED_PLAN;
        pc=factory.createPeerConnection(config,observer);
        if(pc==null){fail("live-device");return;}
        // Let WebRTC own AudioRecord for the lifetime of this peer. Switching
        // the module to external samples while it prepares its recorder can
        // abort the JNI worker on first capture. Gate the device with the PC.
        pc.setAudioRecording(false);
        pc.setAudioPlayout(true);
        channel=pc.createDataChannel("oai-events",new DataChannel.Init());
        if(channel==null){fail("live-link");return;}
        channel.registerObserver(events);
        source=factory.createAudioSource(new MediaConstraints());
        mic=factory.createAudioTrack("voice",source);
        if(!mic.setEnabled(false)){fail("mic");return;}
        RtpTransceiver tx=pc.addTransceiver(mic);
        if(tx==null){fail("live-sdp");return;}
        RtpCapabilities caps=factory.getRtpSenderCapabilities(MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO);
        for(RtpCapabilities.CodecCapability codec:caps.codecs){
            if("opus".equalsIgnoreCase(codec.name)&&Integer.valueOf(48000).equals(codec.clockRate)){
                // Leave native defaults intact on SDKs that decline an explicit preference.
                tx.setCodecPreferences(Collections.singletonList(codec));break;
            }
        }
        pc.createOffer(new Description(false),new MediaConstraints());
    }

    private final class Description implements SdpObserver {
        final boolean remote;
        Description(boolean remote){this.remote=remote;}
        public void onCreateSuccess(SessionDescription offer){
            post(()->pc.setLocalDescription(this,offer));
        }
        public void onSetSuccess(){
            post(()->{
                if(remote){answered=true;capture();return;}
                local=true;
                if(pc.iceGatheringState()==PeerConnection.IceGatheringState.COMPLETE)sendOffer();
                else iceDeadline=serial.schedule(()->post(NativeVoicePeer.this::sendOffer),3500,TimeUnit.MILLISECONDS);
            });
        }
        public void onCreateFailure(String ignored){fault("live-sdp");}
        public void onSetFailure(String ignored){fault("live-sdp");}
    }
    private void sendOffer(){
        if(!local||offered)return;
        if(iceDeadline!=null)iceDeadline.cancel(false);
        SessionDescription offer=pc.getLocalDescription();
        if(offer==null||!audioOnly(offer.description)){fail("live-sdp");return;}
        offered=true;sink.offer(offer.description);
    }
    private static boolean audioOnly(String sdp){
        if(sdp==null||sdp.length()>65536||!sdp.startsWith("v=0\r\n")||sdp.indexOf('\0')>=0)return false;
        int voice=0,data=0;
        for(String line:sdp.split("[\\r\\n]+")){
            if(line.startsWith("m=audio "))voice++;
            else if(line.startsWith("m=application "))data++;
            else if(line.startsWith("m="))return false;
        }
        return voice==1&&data==1;
    }
    void answer(String sdp){
        post(()->{
            if(!offered||answering||!audioOnly(sdp)){fail("live-sdp");return;}
            answering=true;
            pc.setRemoteDescription(new Description(true),new SessionDescription(SessionDescription.Type.ANSWER,sdp));
        });
    }

    // Only the foreground owner may unmute after validating session.started.
    void mute(boolean value){
        if(closed.get()||(!value&&!channelReady))return;
        muted=value;
        post(this::capture);
    }
    void hush(boolean value){
        if(closed.get())return;
        hushed=value;
        post(()->{if(audio!=null)audio.setSpeakerMute(hushed);});
    }
    private void capture(){
        boolean enable=connected&&answered&&!muted&&!closed.get();
        if(enable==capturing||mic==null)return;
        if(enable){
            pc.setAudioRecording(true);
            if(!mic.setEnabled(true)){fail("mic");return;}
            capturing=true;
            if(!muted&&!closed.get()){
                audio.setMicrophoneMute(false);
                return;
            }
        }
        // Disable the device itself as well as transmission. Do not acquire
        // a separate JADM client reference via requestStartRecording().
        audio.setMicrophoneMute(true);
        mic.setEnabled(false);
        pc.setAudioRecording(false);
        capturing=false;
    }
    private final PeerConnection.Observer observer=new PeerConnection.Observer(){
        public void onConnectionChange(PeerConnection.PeerConnectionState state){
            post(()->{
                connected=state==PeerConnection.PeerConnectionState.CONNECTED;
                capture();
                switch(state){
                    case CONNECTED:sink.event("state","connected");break;
                    case DISCONNECTED:sink.event("state","disconnected");break;
                    case FAILED:sink.event("state","failed");break;
                    case CLOSED:fail("ended");break;
                    default:break;
                }
            });
        }
        public void onIceGatheringChange(PeerConnection.IceGatheringState state){
            if(state==PeerConnection.IceGatheringState.COMPLETE)post(NativeVoicePeer.this::sendOffer);
        }
        public void onDataChannel(DataChannel extra){
            // This unsolicited wrapper owns a JNI reference even during teardown.
            serial.execute(()->{release(extra::close);release(extra::dispose);});
        }
        public void onSignalingChange(PeerConnection.SignalingState state){}
        public void onIceConnectionChange(PeerConnection.IceConnectionState state){}
        public void onIceConnectionReceivingChange(boolean receiving){}
        public void onIceCandidate(IceCandidate candidate){}
        public void onIceCandidatesRemoved(IceCandidate[] candidates){}
        public void onAddStream(MediaStream stream){}
        public void onRemoveStream(MediaStream stream){}
        public void onRenegotiationNeeded(){}
    };
    private final DataChannel.Observer events=new DataChannel.Observer(){
        public void onBufferedAmountChange(long previous){}
        public void onStateChange(){
            post(()->{if(channel.state()==DataChannel.State.CLOSED)fail("ended");});
        }
        public void onMessage(DataChannel.Buffer packet){
            if(closed.get()||packet.binary||packet.data.remaining()>65536||packet.data.remaining()<2)return;
            if(pending.incrementAndGet()>24){pending.decrementAndGet();return;}
            // WebRTC only lends this buffer during the callback.
            String json=StandardCharsets.UTF_8.decode(packet.data.duplicate()).toString().trim();
            post(()->{
                pending.decrementAndGet();
                if(!boundedObject(json))return;
                // A premature unmute must not arm a later session. The owner
                // still validates the selected model and foreground permission.
                if(!channelReady&&answering)try{
                    channelReady="session.started".equals(new JSONObject(json).optString("type"));
                }catch(org.json.JSONException malformed){return;}
                sink.event("channel",json);
            });
        }
    };

    // JSONObject parses recursively. Bound nesting before it reaches either parser.
    private static boolean boundedObject(String json){
        if(!json.startsWith("{")||!json.endsWith("}"))return false;
        int depth=0;
        boolean quoted=false;
        for(int i=0;i<json.length();i++){
            char c=json.charAt(i);
            if(quoted&&c=='\\'){i++;continue;}
            if(c=='"')quoted=!quoted;
            if(quoted)continue;
            if((c=='{'||c=='[')&&++depth>32)return false;
            if((c=='}'||c==']')&&--depth<0)return false;
        }
        return depth==0&&!quoted;
    }

    // Keep the RMS meter independent of optional, short-lived developer listening.
    private void playback(JavaAudioDeviceModule.AudioSamples samples){
        if(closed.get()||samples.getAudioFormat()!=AudioFormat.ENCODING_PCM_16BIT)return;
        byte[] data=samples.getData();
        if(data.length<2)return;
        if(!hushed)sink.samples(false,data,samples.getSampleRate(),samples.getChannelCount());
        double sum=0;
        if(!hushed)for(int i=1;i<data.length;i+=2){
            int v=(data[i]<<8)|(data[i-1]&255);
            sum+=(double)v*v;
        }
        peak=hushed?0:Math.max(peak,Math.sqrt(sum/(data.length/2))/32768);
        long now=System.nanoTime();
        if(now<nextLevel)return;
        nextLevel=now+45_000_000L;
        int value=peak>.006?Math.min(100,(int)Math.round(600*peak)):0;
        peak=0;
        if(value!=0||lastLevel!=0)post(()->sink.level(hushed?0:value));
        lastLevel=value;
    }

    void probe(){
        post(()->{
            if(pc==null||probing)return;
            probing=true;
            pc.getStats(report->post(()->{
                probing=false;
                sink.event("stats",stats(report));
            }));
        });
    }
    private static String stats(RTCStatsReport report){
        Map<String,Number> out=new HashMap<>();
        for(RTCStats row:report.getStatsMap().values()){
            if(!"inbound-rtp".equals(row.getType()))continue;
            Map<String,Object> fields=row.getMembers();
            if(!"audio".equals(fields.get("kind"))&&!"audio".equals(fields.get("mediaType")))continue;
            copy(out,"packets",fields.get("packetsReceived"));
            copy(out,"bytes",fields.get("bytesReceived"));
            copy(out,"samples",fields.get("totalSamplesReceived"));
            copy(out,"concealed",fields.get("concealedSamples"));
            copy(out,"energy",fields.get("totalAudioEnergy"));
            copy(out,"level",fields.get("audioLevel"));
        }
        return new JSONObject(out).toString();
    }
    private static void copy(Map<String,Number> out,String key,Object value){
        if(!(value instanceof Number))return;
        double n=((Number)value).doubleValue();
        if(!Double.isFinite(n)||n<0)return;
        double previous=out.containsKey(key)?out.get(key).doubleValue():0;
        if("level".equals(key))out.put(key,Math.max(previous,n));
        else if("energy".equals(key))out.put(key,previous+n);
        else out.put(key,(long)(previous+n));
    }

    public void close(){
        if(!closed.compareAndSet(false,true))return;
        muted=hushed=true;
        serial.execute(()->{
            if(iceDeadline!=null)iceDeadline.cancel(false);
            if(audio!=null){
                release(()->audio.setMicrophoneMute(true));
                release(()->audio.setSpeakerMute(true));
            }
            if(mic!=null)release(()->mic.setEnabled(false));
            if(pc!=null)release(()->pc.setAudioRecording(false));
            if(channel!=null){release(channel::unregisterObserver);release(channel::close);release(channel::dispose);}
            // The peer owns its transceivers and their sender/receiver wrappers.
            // Release the module's extra reference before killing factory threads.
            if(pc!=null)release(pc::dispose);
            if(mic!=null)release(mic::dispose);
            if(source!=null)release(source::dispose);
            if(audio!=null)release(audio::release);
            if(factory!=null)release(factory::dispose);
        });
    }
    private static void release(Runnable job){
        try{job.run();}catch(RuntimeException|LinkageError ignored){}
    }
}
