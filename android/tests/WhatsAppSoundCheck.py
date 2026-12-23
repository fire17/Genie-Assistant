"""Run the actual WhatsApp.Sound worker against deterministic, local audio doubles."""
from pathlib import Path
import subprocess
import tempfile

APP = Path(__file__).resolve().parents[1] / "app"
SOUND = (APP / "WhatsApp.java").read_text()
SOUND = SOUND[SOUND.index("    static final class Sound extends Thread"):SOUND.rindex("}")]
SERVICE = (APP / "ChatCallService.java").read_text()
IN_CALL = next(line for line in SERVICE.splitlines() if "static boolean inCall()" in line)

HARNESS = """
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
class android {
    static class content {static class Context {
        AudioManager audio=new AudioManager();
        Context getApplicationContext(){return this;}
        File getNoBackupFilesDir(){return new File(".");}
        <T>T getSystemService(Class<T> c){return c.cast(audio);}
    }}
    static class os {
        static class Process {static int THREAD_PRIORITY_AUDIO;static void setThreadPriority(int p){}}
        static class Looper {static Looper getMainLooper(){return new Looper();}}
        static class Handler {Handler(Looper l){}void post(Runnable task){task.run();}}
    }
}
class SystemClock {
    static long millis;
    static long elapsedRealtime(){return millis;}
    static void sleep(long ms){millis+=ms;if(millis>2000)throw new AssertionError("worker did not release");}
}
class Build {static class VERSION {static int SDK_INT=35;}}
class AudioManager {
    static final int MODE_NORMAL=0, MODE_IN_COMMUNICATION=3, AUDIOFOCUS_GAIN_TRANSIENT=2,
        AUDIOFOCUS_LOSS=-1, AUDIOFOCUS_REQUEST_GRANTED=1;
    int mode, abandoned, writes, clear;
    boolean denied;
    int getMode(){return mode;}
    void setMode(int m){writes++;mode=m;}
    int requestAudioFocus(AudioFocusRequest f){return denied?0:1;}
    void abandonAudioFocusRequest(AudioFocusRequest f){abandoned++;}
    AudioDeviceInfo getCommunicationDevice(){return null;}
    void clearCommunicationDevice(){clear++;}
    List<AudioDeviceInfo> getAvailableCommunicationDevices(){return List.of(new AudioDeviceInfo());}
    boolean setCommunicationDevice(AudioDeviceInfo device){return true;}
    boolean isSpeakerphoneOn(){return false;}
    void setSpeakerphoneOn(boolean b){}
}
class AudioDeviceInfo {
    static int TYPE_BUILTIN_SPEAKER=2,TYPE_BUILTIN_EARPIECE=1;
    int getType(){return 2;}
}
class AudioFocusRequest {static class Builder {
    Builder(int f){} Builder setAudioAttributes(AudioAttributes a){return this;}
    Builder setOnAudioFocusChangeListener(java.util.function.IntConsumer c){return this;}
    AudioFocusRequest build(){return new AudioFocusRequest();}
}}
class AudioAttributes {
    static int USAGE_VOICE_COMMUNICATION,CONTENT_TYPE_SPEECH;
    static class Builder {Builder setUsage(int u){return this;} Builder setContentType(int t){return this;}
        AudioAttributes build(){return new AudioAttributes();}}
}
class AudioFormat {
    static int CHANNEL_IN_MONO, CHANNEL_OUT_MONO, ENCODING_PCM_16BIT;
    static class Builder {Builder setSampleRate(int r){return this;} Builder setChannelMask(int m){return this;}
        Builder setEncoding(int e){return this;} AudioFormat build(){return new AudioFormat();}}
}
class MediaRecorder {static class AudioSource {static int VOICE_COMMUNICATION;}}
class AudioRecord {
    static int READ_NON_BLOCKING=1, released;
    static boolean fail, stall;
    AudioRecord(int s,int r,int c,int p,int b){}
    static int getMinBufferSize(int r,int mask,int p){return 1;}
    int getAudioSessionId(){return 3;} void startRecording(){} void stop(){}
    int read(byte[] data,int start,int length,int mode){assert mode==READ_NON_BLOCKING;return stall?0:length;}
    void release(){released++;if(fail)throw new IllegalStateException();}
}
class AcousticEchoCanceler {
    static boolean isAvailable(){return false;}
    static AcousticEchoCanceler create(int id){return null;}
    void setEnabled(boolean on){} void release(){}
}
class AudioTrack {
    static int WRITE_NON_BLOCKING=1,released,writes;
    static class Builder {
        Builder setAudioAttributes(AudioAttributes a){return this;}
        Builder setAudioFormat(AudioFormat f){return this;} Builder setBufferSizeInBytes(int n){return this;}
        AudioTrack build(){return new AudioTrack();}
    }
    static int getMinBufferSize(int r,int mask,int p){return 1;}
    void play(){}void pause(){}void flush(){}void release(){released++;}
    int write(byte[] data,int off,int length,int mode){
        assert mode==WRITE_NON_BLOCKING && off+length==4;
        writes++;return Math.min(2,length);
    }
}
class JSONObject {
    String value="";
    JSONObject(){}
    JSONObject(String data){value=data;}
    JSONObject put(String k,String v){value+=k+"="+v+";";return this;}
    public String toString(){return value;}
    boolean optBoolean(String key){return "active".equals(key)&&"yes".equals(value);}
}
class GeniePhone {static boolean busy;static boolean controlsAudio(){return busy;}}
class CallRecCapture {
    static int frames;
    static boolean record;
    static boolean recording(Object o){return record;}
    static WhatsApp.Sound claimed;
    static void stopWhatsApp(Object o){if(o==claimed)claimed=null;}
    static void phoneAudioClaimed(WhatsApp.Sound sound){assert sound==WhatsApp.Sound.connected();claimed=sound;}
    static void frame(Object owner,byte[] up,int offset,byte[] down,boolean muted){assert owner==claimed && muted==(frames==0);frames++;}
}
class ChatCallService {
    static String owner="";
    IN_CALL
}
public class WhatsApp {
    static int reads, packets, done;
    static String token="one";
    static CountDownLatch inside, resume;
    static byte[] callControl(android.content.Context c,byte[] packet){
        assert new String(packet,StandardCharsets.UTF_8).equals("op=state;id="+token+";");
        return (++reads<4?"yes":"no").getBytes(StandardCharsets.UTF_8);
    }
    static byte[] exchange(String path,int channel,byte[] frame){
        assert ChatCallService.inCall() && channel==14 && frame.length==token.length()+1921;
        if(inside!=null){
            inside.countDown();
            try{assert resume.await(2,TimeUnit.SECONDS);}catch(Exception e){throw new AssertionError(e);}
            return new byte[0];
        }
        if(++packets==1)return new byte[]{1}; // live silence
        if(packets==2)return new byte[]{1,2,3,4,2};
        if(packets==3)return new byte[0]; // authoritative token loss
        throw new AssertionError("capture continued after hangup");
    }
    SOUND
    static void check(android.content.Context ctx,int mode,int changes){
        reads=packets=done=0;SystemClock.millis=0;
        ctx.audio.mode=mode;
        String clip="a".repeat(64);
        Sound sound=new Sound(ctx,token,clip,"Sample",()->done++);
        assert clip.equals(sound.recordingKey) && "Sample".equals(sound.displayName);
        sound.run();
        assert CallRecCapture.claimed==null && done==1 && !sound.running && !ChatCallService.inCall();
        assert ctx.audio.mode==mode && ctx.audio.writes==changes;
        assert ctx.audio.abandoned==(ctx.audio.denied?0:1);
    }
    public static void main(String[] args)throws Exception{
        check(new android.content.Context(),0,2);
        assert packets==3 && AudioTrack.writes==2 && CallRecCapture.frames==0;
        assert AudioRecord.released==1 && AudioTrack.released==1;
        CallRecCapture.record=true;AudioRecord.fail=true;
        check(new android.content.Context(),0,2);
        assert CallRecCapture.frames==2 && AudioTrack.released==2;
        CallRecCapture.record=false;AudioRecord.fail=false;
        check(new android.content.Context(),3,0); // pre-existing communications mode
        android.content.Context denied=new android.content.Context();
        denied.audio.denied=true;check(denied,0,0);
        assert packets==0;
        GeniePhone.busy=true;check(new android.content.Context(),2,0);
        assert reads==4 && packets==0;
        GeniePhone.busy=false;AudioRecord.stall=true;
        check(new android.content.Context(),0,2);
        assert reads==4 && packets==0;
        AudioRecord.stall=false;
        android.content.Context c=new android.content.Context();
        reads=done=0;inside=new CountDownLatch(1);resume=new CountDownLatch(1);
        Sound first=new Sound(c,token,"invalid","",()->done++), second=new Sound(c,token,null,null,()->done++);
        assert first.recordingKey.isEmpty() && second.recordingKey.isEmpty();
        first.start();assert inside.await(2,TimeUnit.SECONDS);
        assert first.route(true);
        assert Sound.recordable(token)==first && Sound.matching("wrong")==null;
        GeniePhone.busy=true;
        assert Sound.recordable(token)==null && Sound.matching(token)==first;
        Sound.matching(token).excludeRecording();
        GeniePhone.busy=false;
        assert !first.allowsAutoRecording() && !second.allowsAutoRecording();
        assert new Sound(c,"next",null,"",()->{}).allowsAutoRecording();
        second.start();resume.countDown();
        first.join(2000);second.join(2000);
        assert !second.allowsAutoRecording();
        second.resumeRecording();
        assert second.allowsAutoRecording();
        assert !first.isAlive() && !second.isAlive() && !Sound.talking();
        assert c.audio.mode==0 && c.audio.writes==4 && c.audio.abandoned==2 && c.audio.clear==1;
    }
}
""".replace("    IN_CALL", IN_CALL).replace("    SOUND", SOUND)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "WhatsApp.java"
        source.write_text(HARNESS)
        subprocess.run(["javac", "--release", "17", source.name], cwd=tmp, check=True)
        subprocess.run(["java", "-ea", "WhatsApp"], cwd=tmp, timeout=10, check=True)
        print("WhatsApp call ownership and cleanup checks passed.")
