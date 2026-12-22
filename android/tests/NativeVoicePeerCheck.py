"""Offline checks with the release WebRTC jar, no JNI, audio devices or accounts."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TEST = r'''
package io.akeyo.genie.qa;

import android.content.Context;
import java.lang.reflect.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;
import org.webrtc.*;
import org.webrtc.audio.JavaAudioDeviceModule.AudioSamples;

final class PeerTest implements NativeVoicePeer.Sink {
    final List<Integer> levels=new ArrayList<>();
    final List<String> events=new ArrayList<>();
    final NativeVoicePeer peer=new NativeVoicePeer(new Context(),false,this);
    public void offer(String s){throw new AssertionError();}
    public void event(String kind,String value){events.add(kind);}
    public void level(int value){levels.add(value);}

    static Field field(String name)throws Exception{
        Field f=NativeVoicePeer.class.getDeclaredField(name);f.setAccessible(true);return f;
    }
    static Method method(String name,Class<?> type)throws Exception{
        Method m=NativeVoicePeer.class.getDeclaredMethod(name,type);m.setAccessible(true);return m;
    }
    static void drain()throws Exception{
        ScheduledThreadPoolExecutor serial=(ScheduledThreadPoolExecutor)field("serial").get(null);
        serial.submit(()->{}).get(2,TimeUnit.SECONDS);
    }
    void message(String json,boolean binary)throws Exception{
        DataChannel.Observer channel=(DataChannel.Observer)field("events").get(peer);
        channel.onMessage(new DataChannel.Buffer(ByteBuffer.wrap(json.getBytes(StandardCharsets.UTF_8)),binary));
    }
    void audio(int level)throws Exception{
        byte[] data=new byte[960];Arrays.fill(data,(byte)level);
        field("nextLevel").setLong(peer,0); // deterministic 10ms PCM frame, no wall-clock sleeps
        method("playback",AudioSamples.class).invoke(peer,new AudioSamples(2,1,48000,data));
        drain();
    }
    static void stats()throws Exception{
        Map<String,Object> fields=new HashMap<>();
        fields.put("kind","audio");fields.put("audioLevel",.1);fields.put("totalAudioEnergy",.25);
        fields.put("packetsReceived",100L);fields.put("bytesReceived",300L);
        fields.put("totalSamplesReceived",234L);fields.put("concealedSamples",7L);fields.put("other","PRIVATE");
        Map<String,RTCStats> rows=new HashMap<>();
        rows.put("one",new RTCStats(0,"inbound-rtp","x",fields));
        rows.put("two",new RTCStats(0,"outbound-rtp","x",fields));
        String data=(String)method("stats",RTCStatsReport.class).invoke(null,new RTCStatsReport(0,rows));
        JSONObject stats=new JSONObject(data);
        assert stats.getLong("packets")==100&&stats.getLong("bytes")==300;
        assert stats.getLong("samples")==234&&stats.getLong("concealed")==7;
        assert stats.getDouble("energy")==.25&&stats.getDouble("level")==.1;
        assert stats.length()==6&&!data.contains("PRIVATE");
    }
    public static void main(String[] args)throws Exception{
        Method sdp=method("audioOnly",String.class);
        String offer="v=0\r\nm=audio 1 UDP/TLS/RTP/SAVPF 109\r\nm=application 2 WEBRTC\r\n";
        assert (boolean)sdp.invoke(null,offer);
        assert !(boolean)sdp.invoke(null,offer+"m=video 123\r\n");
        assert !(boolean)sdp.invoke(null,offer+offer);
        PeerTest first=new PeerTest();
        NativeVoicePeer p=first.peer;
        p.mute(false);drain();
        assert field("muted").getBoolean(p);
        field("answering").setBoolean(p,true);
        first.message("{}",true);
        first.message("{"+String.join("",Collections.nCopies(66000," "))+"}",false);
        first.message("{"+String.join("",Collections.nCopies(500,"["))+"}",false);
        first.message("bad",false);
        first.message("{\"type\":\"session.updated\"}",false);drain();
        assert first.events.equals(Arrays.asList("channel"));
        assert !field("channelReady").getBoolean(p);
        first.message("{\"type\":\"session.started\"}",false);drain();
        assert field("channelReady").getBoolean(p)&&field("muted").getBoolean(p);
        p.mute(false);drain();
        assert !field("capturing").getBoolean(p); // no established connection yet
        first.audio(16);first.audio(0);first.audio(0);
        p.hush(true);first.audio(16);
        assert first.levels.equals(Arrays.asList(75,0)):first.levels;
        p.close();p.close();p.start();p.mute(false);p.hush(false);p.probe();
        first.audio(16);first.message("{}",false);
        PeerTest next=new PeerTest();
        next.audio(8);next.audio(0);next.peer.close();drain();
        assert field("muted").getBoolean(p)&&first.levels.size()==2&&first.events.size()==2;
        assert next.levels.size()==2&&next.events.isEmpty();
        stats();
        System.out.println("Native voice peer passed SDP, events, early mute, metering, stats and redial isolation");
    }
}
'''

if __name__ == "__main__":
    peer = (ROOT / "app/NativeVoicePeer.java").read_text()
    assert "setAudioRecordEnabled(" not in peer, "never switch a live peer to external input"
    assert peer.index("pc.setAudioRecording(false)") < peer.index("pc.addTransceiver(mic)")
    assert peer.count("pc.setAudioRecording(true)") == 1
    assert "connected&&answered&&!muted&&!closed.get()" in peer
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        jar = deps["dependency"](deps["DESKTOP"][1], directory, "--ci" in sys.argv)
        rtc = Path(os.environ.get("WEBRTC_JAR", ROOT.parent / "build/native/webrtc.jar"))
        if not rtc.is_file():
            raise SystemExit("Set WEBRTC_JAR or run android/native.sh before the native voice peer test.")
        platform = Path(os.environ["ANDROID_HOME"]) / "platforms/android-35/android.jar"
        cp = os.pathsep.join(map(str, [directory, jar, rtc, platform]))
        (directory / "PeerTest.java").write_text(TEST)
        (directory / "Context.java").write_text(
            "package android.content; public class Context { public Context getApplicationContext(){return this;} }")
        subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", cp, "-d", tmp,
                        ROOT / "app/NativeVoicePeer.java", directory / "Context.java", directory / "PeerTest.java"],
                       check=True)
        subprocess.run(["java", "-ea", "-cp", cp, "io.akeyo.genie.qa.PeerTest"], check=True, timeout=15)
