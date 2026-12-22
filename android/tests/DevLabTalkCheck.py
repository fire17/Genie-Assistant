"""Synthetic Lab playback boundary tests. No phone, network, real audio or files outside scratch."""
from pathlib import Path
import subprocess
import tempfile

APP = Path(__file__).resolve().parents[1] / 'app'
SOURCE = {
    'android.os.Looper': 'public static Looper getMainLooper(){return new Looper();}',
    'android.os.SystemClock': 'public static long ms; public static long elapsedRealtime(){return ms;}',
    'android.os.Handler': """
        static final java.util.HashSet<Runnable> queued=new java.util.HashSet<>();
        public Handler(Looper l){}
        public boolean post(Runnable task){task.run();return true;}
        public void postDelayed(Runnable task,long t){queued.add(task);}
        public void removeCallbacks(Runnable task){queued.remove(task);}
        public static void tick(){for(Runnable r:queued.toArray(new Runnable[0])){queued.remove(r);r.run();}}
    """,
    'android.app.Activity': """
        public boolean visible=true;
        public final android.media.AudioManager audio=new android.media.AudioManager();
        public boolean isFinishing(){return false;}
        public boolean isDestroyed(){return false;}
        public boolean hasWindowFocus(){return visible;}
        public <T> T getSystemService(Class<T> c){return c.cast(audio);}
    """,
    'android.media.AudioAttributes': """
        public static final int USAGE_MEDIA=1,CONTENT_TYPE_SPEECH=2;
        public static class Builder {
            public Builder setUsage(int usage){assert usage==USAGE_MEDIA;return this;}
            public Builder setContentType(int kind){assert kind==CONTENT_TYPE_SPEECH;return this;}
            public AudioAttributes build(){return new AudioAttributes();}
        }
    """,
    'android.media.AudioFormat': """
        public static final int ENCODING_PCM_16BIT=2,CHANNEL_OUT_MONO=4;
        public static class Builder {
            public Builder setSampleRate(int rate){assert rate==24000;return this;}
            public Builder setChannelMask(int mask){assert mask==CHANNEL_OUT_MONO;return this;}
            public Builder setEncoding(int value){assert value==ENCODING_PCM_16BIT;return this;}
            public AudioFormat build(){return new AudioFormat();}
        }
    """,
    'android.media.AudioManager': """
        public static final int STREAM_MUSIC=3,MODE_NORMAL=0,AUDIOFOCUS_REQUEST_GRANTED=1,AUDIOFOCUS_GAIN_TRANSIENT=2;
        public int mode=0,grant=1,volume=3;
        public boolean muted;
        public AudioFocusRequest request;
        public interface OnAudioFocusChangeListener {void onAudioFocusChange(int value);}
        public int getMode(){return mode;}
        public boolean isStreamMute(int stream){assert stream==STREAM_MUSIC;return muted;}
        public int getStreamVolume(int stream){assert stream==STREAM_MUSIC;return volume;}
        public int requestAudioFocus(AudioFocusRequest focus){request=focus;return grant;}
        public int abandonAudioFocusRequest(AudioFocusRequest focus){assert request==focus;request=null;return 1;}
    """,
    'android.media.AudioFocusRequest': """
        public AudioManager.OnAudioFocusChangeListener listener;
        public static class Builder {
            final AudioFocusRequest request=new AudioFocusRequest();
            public Builder(int kind){assert kind==AudioManager.AUDIOFOCUS_GAIN_TRANSIENT;}
            public Builder setAudioAttributes(AudioAttributes attrs){return this;}
            public Builder setOnAudioFocusChangeListener(AudioManager.OnAudioFocusChangeListener listener,android.os.Handler h){
                request.listener=listener;return this;
            }
            public AudioFocusRequest build(){return request;}
        }
    """,
    'android.media.AudioTrack': """
        public static final int MODE_STATIC=0,WRITE_NON_BLOCKING=1,STATE_INITIALIZED=1,PLAYSTATE_PLAYING=3;
        public static int count,head,size;
        public static boolean partial;
        public static byte[] buffer;
        public static class Builder {
            public Builder setAudioAttributes(AudioAttributes attrs){return this;}
            public Builder setAudioFormat(AudioFormat fmt){return this;}
            public Builder setTransferMode(int mode){assert mode==MODE_STATIC;return this;}
            public Builder setBufferSizeInBytes(int bytes){size=bytes;return this;}
            public AudioTrack build(){return new AudioTrack();}
        }
        public int write(byte[] data,int offset,int bytes,int mode){
            assert bytes==size&&offset==0&&mode==WRITE_NON_BLOCKING&&data[0]==7;
            buffer=data;return partial?bytes-2:bytes;
        }
        public int getState(){return STATE_INITIALIZED;}
        public int getPlayState(){return count>0?PLAYSTATE_PLAYING:0;}
        public void play(){assert count++==0;head=0;}
        public void pause(){count=0;}
        public void release(){assert count==0;}
        public int getPlaybackHeadPosition(){return head;}
    """
}

HARNESS = """
package io.akeyo.genie.qa;
import android.os.Handler;
import android.os.SystemClock;
import android.media.AudioTrack;
import android.app.Activity;
import java.util.Arrays;

final class DeviceDev {
    static Activity activity=new Activity();
    static boolean enabled=true,live;
    static String latest;
    static DevLabTalk talk=new DevLabTalk(activity,()->enabled,()->live,state->latest=state);
    static DevLabTalk talkFor(long lease){return lease==9?talk:null;}
    static String id(int i){return String.format("%016x",i);}
    static byte[] raw=new byte[4800];
    static String hash;
    static DevLabTalk.Transfer begin(int i){return DevLabTalk.begin(9,id(i),raw.length,hash);}
    static void stage(int i){
        try(DevLabTalk.Transfer t=begin(i)){
            assert t!=null;
            t.write(Arrays.copyOfRange(raw,0,512));t.write(Arrays.copyOfRange(raw,512,raw.length));
            assert !talk.play(id(i))&&t.finish()&&!t.finish()&&AudioTrack.count==0;
        }
    }
    public static void main(String[] args){
        raw[0]=7;hash=UpdateFeed.hex(UpdateFeed.digest().digest(raw));
        for(int size:new int[]{-1,0,4798,4801,576002})assert DevLabTalk.begin(9,id(1),size,hash)==null;
        assert DevLabTalk.begin(7,id(1),4800,hash)==null;
        assert DevLabTalk.begin(9,"../invalid",4800,hash)==null;
        assert DevLabTalk.begin(9,id(1),4800,"bad")==null;
        try(DevLabTalk.Transfer t=begin(1)){t.write(new byte[2]);assert !t.finish();}
        try(DevLabTalk.Transfer t=begin(2)){t.write(new byte[4800]);assert !t.finish();}
        try(DevLabTalk.Transfer t=begin(3)){t.write(raw);t.write(raw);assert !t.finish();}
        try(DevLabTalk.Transfer t=begin(4)){talk.stop();t.write(raw);assert !t.finish();}
        try(DevLabTalk.Transfer t=begin(5)){t.write(raw);SystemClock.ms+=12000;assert !t.finish();}
        stage(6);SystemClock.ms+=8000;assert !talk.play(id(6));
        stage(7);enabled=false;assert !talk.play(id(7))&&begin(8)==null;
        enabled=true;assert begin(7)==null&&!talk.play(id(7));
        stage(8);assert !talk.play(id(1))&&begin(9)==null&&talk.play(id(8));
        assert AudioTrack.buffer[0]==0&&talk.playing()&&latest.equals("playing")&&begin(9)==null;
        assert !talk.play(id(8));AudioTrack.head=2400;Handler.tick();
        assert !talk.playing()&&latest.equals("played")&&activity.audio.request==null&&begin(8)==null;
        activity.audio.mode=3;assert begin(9)==null;activity.audio.mode=0;
        activity.audio.muted=true;assert begin(9)==null;activity.audio.muted=false;
        activity.audio.volume=0;assert begin(9)==null;activity.audio.volume=3;
        stage(9);activity.audio.grant=0;assert !talk.play(id(9))&&activity.audio.request==null;
        activity.audio.grant=1;stage(10);assert talk.play(id(10));
        activity.audio.request.listener.onAudioFocusChange(-1);assert !talk.playing()&&latest.equals("stopped");
        stage(11);assert talk.play(id(11));enabled=false;Handler.tick();assert !talk.playing();
        enabled=true;stage(12);assert talk.play(id(12));activity.visible=false;Handler.tick();assert !talk.playing();
        activity.visible=true;stage(13);assert talk.play(id(13));activity.audio.mode=2;Handler.tick();assert !talk.playing();
        activity.audio.mode=0;stage(14);AudioTrack.partial=true;assert !talk.play(id(14));AudioTrack.partial=false;
        stage(15);live=true;assert talk.play(id(15))&&activity.audio.request==null;
        live=false;Handler.tick();assert !talk.playing();
        stage(16);assert talk.play(id(16));talk.stop();assert !talk.playing()&&AudioTrack.count==0;
        stage(17);assert talk.play(id(17));SystemClock.ms+=2000;Handler.tick();
        assert !talk.playing()&&latest.equals("failed");
        stage(18);Handler.tick();assert !talk.play(id(18));
        System.out.println("Lab talk transfer, framing, replay, revocation and playback checks passed");
    }
}
"""

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    for name, body in SOURCE.items():
        package, cls = name.rsplit('.', 1)
        (root / f'{cls}.java').write_text(f'package {package}; public class {cls} {{ {body} }}')
    (root / 'DeviceDev.java').write_text(HARNESS)
    subprocess.run(['javac', '-J-Xmx96m', '--release', '8', '-d', root, APP / 'DevLabTalk.java',
                    APP / 'UpdateFeed.java', *root.glob('*.java')], check=True)
    subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.DeviceDev'], check=True)
