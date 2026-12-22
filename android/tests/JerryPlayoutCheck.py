"""Exercise the native PCM sink with synthetic bytes and an offline fake Android mixer."""
from pathlib import Path
import subprocess
import tempfile

SOURCE = Path(__file__).resolve().parents[1] / "app" / "JerryPlayout.java"
STUBS = {
    "android.os.Process": """
public final class Process {
    public static final int THREAD_PRIORITY_AUDIO=-16;
    public static void setThreadPriority(int priority){assert priority==THREAD_PRIORITY_AUDIO;}
}""",
    "android.media.AudioAttributes": """
public final class AudioAttributes {
    public static final int USAGE_VOICE_COMMUNICATION=2, CONTENT_TYPE_SPEECH=1;
    public static class Builder {
        int usage,type;
        public Builder setUsage(int n){usage=n;return this;}
        public Builder setContentType(int n){type=n;return this;}
        public AudioAttributes build(){
            assert usage==USAGE_VOICE_COMMUNICATION&&type==CONTENT_TYPE_SPEECH;
            return new AudioAttributes();
        }
    }
}""",
    "android.media.AudioFormat": """
public final class AudioFormat {
    public static final int CHANNEL_OUT_MONO=4, ENCODING_PCM_16BIT=2;
    int rate;
    public static class Builder {
        int rate,channels,encoding;
        public Builder setChannelMask(int v){channels=v;return this;}
        public Builder setEncoding(int v){encoding=v;return this;}
        public Builder setSampleRate(int v){rate=v;return this;}
        public AudioFormat build(){
            assert channels==CHANNEL_OUT_MONO&&encoding==ENCODING_PCM_16BIT;
            AudioFormat format=new AudioFormat();format.rate=rate;return format;
        }
    }
}""",
    "android.media.AudioTrack": """
public final class AudioTrack {
    public static final int MODE_STREAM=1, STATE_INITIALIZED=1, WRITE_NON_BLOCKING=1;
    public static volatile int opened,released,flushed,total,attempts,lastByte,hz;
    public static volatile boolean blocked,stalled,error,invalid;
    public static volatile Thread writer;
    int position;
    boolean started,paused,cleared;
    public static int getMinBufferSize(int rate,int mask,int encoding){
        assert Thread.currentThread().getName().equals("JerryPlayout");
        assert mask==4&&encoding==2;
        return 512;
    }
    public static class Builder {
        AudioAttributes attrs;
        AudioFormat format;
        int buffer,mode;
        public Builder setAudioAttributes(AudioAttributes v){attrs=v;return this;}
        public Builder setAudioFormat(AudioFormat v){format=v;return this;}
        public Builder setBufferSizeInBytes(int bytes){buffer=bytes;return this;}
        public Builder setTransferMode(int v){mode=v;return this;}
        public AudioTrack build(){
            assert buffer>=512&&mode==MODE_STREAM&&attrs!=null;
            assert released==opened;
            writer=Thread.currentThread();hz=format.rate;opened++;return new AudioTrack();
        }
    }
    public int getState(){return invalid?0:1;}
    public int getPlaybackHeadPosition(){return stalled?0:position;}
    public void play(){assert !started;started=true;}
    public int write(byte[] data,int offset,int length,int mode){
        assert writer==Thread.currentThread()&&started&&!paused&&mode==WRITE_NON_BLOCKING;
        attempts++;
        if(error)return -6;
        if(blocked)return 0;
        int n=Math.min(126,length);
        lastByte=data[offset+n-1]&255;
        position+=n/2;
        total+=n;
        return n;
    }
    public void pause(){paused=true;}
    public void flush(){assert paused;cleared=true;flushed++;}
    public void release(){assert cleared;released++;}
}""",
    "io.akeyo.genie.qa.JerryPlayoutTest": """
import android.media.AudioTrack;
import java.util.Base64;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
public class JerryPlayoutTest {
    static void await(BooleanSupplier condition)throws Exception{
        long until=System.nanoTime()+2_000_000_000L;
        while(!condition.getAsBoolean()){
            if(System.nanoTime()>until)throw new AssertionError("Timed out at "+AudioTrack.opened);
            Thread.sleep(2);
        }
    }
    static String bytes(int n,int marker){
        byte[] data=new byte[n];Arrays.fill(data,(byte)marker);return Base64.getEncoder().encodeToString(data);
    }
    public static void main(String[] args)throws Exception{
        JerryPlayout p=new JerryPlayout();
        assert p.status().equals("ready");
        String shortFrame=bytes(1024,37);
        for(String s:new String[]{null,"","A","A\\nA=","!","AQ==",bytes(7,4),bytes(4097,5),bytes(4098,6),bytes(4099,7)})
            assert !p.push(48000,s);
        assert !p.push(7999,shortFrame)&&!p.push(96001,shortFrame);
        assert AudioTrack.opened==0;
        for(int rate:new int[]{8000,16000,24000,44100,48000,96000}){
            int total=AudioTrack.total;
            assert p.push(rate,bytes(4096,183));
            await(()->p.status().equals("playing")&&AudioTrack.total==total+4096);
            assert AudioTrack.hz==rate&&AudioTrack.lastByte==183;
        }
        p.stop();
        await(()->AudioTrack.released==AudioTrack.opened);
        assert AudioTrack.flushed==AudioTrack.released&&p.status().equals("ready");
        AudioTrack.stalled=true;
        int old=AudioTrack.total;
        assert p.push(16000,shortFrame);
        await(()->AudioTrack.total==old+1024);
        assert p.status().equals("ready");
        p.stop();
        AudioTrack.stalled=false;
        AudioTrack.blocked=true;
        int before=AudioTrack.attempts;
        assert p.push(48000,shortFrame);
        await(()->AudioTrack.attempts>before);
        for(int n=0;n<300;n++)assert p.push(48000,shortFrame);
        Thread.sleep(240);
        AudioTrack.blocked=false;
        assert p.push(48000,bytes(256,104));
        await(()->AudioTrack.lastByte==104);
        assert AudioTrack.total==old+1024+256;
        p.stop();
        await(()->AudioTrack.released==AudioTrack.opened);
        AudioTrack.blocked=true;
        int first=AudioTrack.attempts;
        assert p.push(24000,shortFrame);
        await(()->AudioTrack.attempts>first);
        p.stop();
        await(()->AudioTrack.released==AudioTrack.opened);
        AudioTrack.blocked=false;AudioTrack.error=true;
        assert p.push(48000,shortFrame);
        await(()->p.status().equals("failed"));
        assert !p.push(48000,shortFrame);
        p.stop();AudioTrack.error=false;AudioTrack.invalid=true;
        assert p.push(48000,shortFrame);
        await(()->p.status().equals("failed"));
        p.stop();AudioTrack.invalid=false;
        assert p.push(48000,shortFrame);
        await(()->p.status().equals("playing"));
        p.close();p.close();p.stop();
        AudioTrack.writer.join(1000);
        assert !AudioTrack.writer.isAlive()&&AudioTrack.opened==AudioTrack.released;
        assert p.status().equals("closed")&&!p.push(24000,shortFrame);
        System.out.println("Jerry playout passed PCM validation, timing, queue, flush, fault and release checks");
    }
}"""
}

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as base:
        inputs = [SOURCE]
        for name, code in STUBS.items():
            package, _, cls = name.rpartition(".")
            filename = Path(base, cls + ".java")
            filename.write_text("package " + package + ";\n" + code)
            inputs.append(filename)
        subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-d", base, *inputs], check=True)
        subprocess.run(["java", "-ea", "-cp", base, "io.akeyo.genie.qa.JerryPlayoutTest"],
                       check=True, timeout=15)
