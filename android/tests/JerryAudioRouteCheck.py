"""Offline route tests using the real call owner and a synthetic AudioManager."""
import subprocess
import tempfile
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"

SOURCES = {
    "Context": """
package android.content;
public class Context {
    public final android.media.AudioManager audio=new android.media.AudioManager();
    public <T> T getSystemService(Class<T> service){return service.cast(audio);}
}
""",
    "Looper": """
package android.os;
public class Looper { public static Looper getMainLooper(){return new Looper();} }
""",
    "Handler": """
package android.os;
import java.util.*;
public class Handler {
    static final List<Runnable> work=new ArrayList<>();
    public Handler(Looper l){}
    public void removeCallbacks(Runnable r){work.removeIf(job->job==r);}
    public boolean postDelayed(Runnable r,long delay){work.add(r);return true;}
    public static int count(){return work.size();}
    public static void advance(){work.remove(0).run();}
}
""",
    "Build": """
package android.os;
public class Build { public static class VERSION {public static int SDK_INT;} }
""",
    "AudioDeviceCallback": """
package android.media;
public class AudioDeviceCallback { public void onAudioDevicesAdded(AudioDeviceInfo[] devices){} }
""",
    "AudioDeviceInfo": """
package android.media;
public class AudioDeviceInfo {
    public static final int TYPE_BUILTIN_EARPIECE=1,TYPE_BUILTIN_SPEAKER=2,
        TYPE_BLUETOOTH_SCO=3,TYPE_BLUETOOTH_A2DP=4,TYPE_USB_HEADSET=5,TYPE_WIRED_HEADSET=6,
        TYPE_HEARING_AID=7,TYPE_BLE_HEADSET=8,TYPE_BLE_SPEAKER=9,TYPE_BLE_BROADCAST=10,
        TYPE_WIRED_HEADPHONES=11,TYPE_USB_ACCESSORY=12,TYPE_USB_DEVICE=13;
    private final int type;
    public AudioDeviceInfo(int type){this.type=type;}
    public boolean isSink(){return true;}
    public int getType(){return type;}
}
""",
    "AudioAttributes": """
package android.media;
public class AudioAttributes {
    public static final int USAGE_MEDIA=1, CONTENT_TYPE_SPEECH=1;
    public static class Builder {
        public Builder setUsage(int value){assert value==USAGE_MEDIA;return this;}
        public Builder setContentType(int value){assert value==CONTENT_TYPE_SPEECH;return this;}
        public AudioAttributes build(){return new AudioAttributes();}
    }
}
""",
    "AudioManager": """
package android.media;
import java.util.*;
public class AudioManager {
    public static final int MODE_NORMAL=0,MODE_IN_CALL=2,MODE_IN_COMMUNICATION=3,GET_DEVICES_OUTPUTS=2;
    public final AudioDeviceInfo ear=new AudioDeviceInfo(1),speaker=new AudioDeviceInfo(2);
    public AudioDeviceInfo route=ear;
    public AudioDeviceInfo[] devices={ear,speaker};
    public AudioDeviceCallback listener;
    public int mode,set,clear,streamRead=-1,commReads;
    public static final int STREAM_MUSIC=3,STREAM_VOICE_CALL=0;
    public boolean fail,quiet,refuse,notReady;
    public int modeWrites,volume=4;
    public void setMode(int m){modeWrites++;mode=m;}
    public int getStreamVolume(int stream){streamRead=stream;return volume;}
    public boolean isStreamMute(int stream){streamRead=stream;return quiet;}
    public int getMode(){return mode;}
    public AudioDeviceInfo getCommunicationDevice(){commReads++;return route;}
    public AudioDeviceInfo media=speaker;
    public List<AudioDeviceInfo> getAudioDevicesForAttributes(AudioAttributes attrs){
        assert android.os.Build.VERSION.SDK_INT>=33&&attrs!=null;
        return Arrays.asList(media);
    }
    public AudioDeviceInfo[] getDevices(int mask){return devices;}
    public List<AudioDeviceInfo> getAvailableCommunicationDevices(){return notReady?Collections.emptyList():Arrays.asList(devices);}
    public boolean setCommunicationDevice(AudioDeviceInfo d){
        assert mode==MODE_IN_COMMUNICATION;
        if(fail)throw new SecurityException();
        if(refuse)return false;
        route=d;set++;return true;
    }
    public void clearCommunicationDevice(){clear++;route=ear;}
    public boolean isSpeakerphoneOn(){return route==speaker;}
    public void setSpeakerphoneOn(boolean on){if(on)setCommunicationDevice(speaker);else clearCommunicationDevice();}
    public boolean isWiredHeadsetOn(){return false;}
    public boolean isBluetoothA2dpOn(){return false;}
    public boolean isBluetoothScoOn(){return false;}
    public void registerAudioDeviceCallback(AudioDeviceCallback c,Object h){assert listener==null;listener=c;}
    public void unregisterAudioDeviceCallback(AudioDeviceCallback c){assert listener==c;listener=null;}
}
""",
    "RouteCheck": """
package io.akeyo.genie.qa;
import android.content.Context;
import android.media.*;
import android.os.Build;
import android.os.Handler;
public class RouteCheck {
    public static void main(String[] args){
        for(int sdk:new int[]{29,30,31,32,33,35}){
            Build.VERSION.SDK_INT=sdk;
            Context c=new Context();
            AudioManager m=c.audio;
            for(JerryAudioRoute media:new JerryAudioRoute[]{new JerryAudioRoute(c),new JerryAudioRoute(c,false)}){
                media.connect();media.connect();
                assert media.status().equals(sdk>=33?"speaker":"unknown");
                assert m.streamRead==AudioManager.STREAM_MUSIC;
                m.media=new AudioDeviceInfo(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP);
                m.devices=new AudioDeviceInfo[]{m.ear,m.speaker,m.media};
                media.onAudioDevicesAdded(m.devices);
                assert media.status().equals("headset");
                m.mode=AudioManager.MODE_IN_COMMUNICATION;
                m.quiet=true;assert media.status().equals("muted")&&m.streamRead==AudioManager.STREAM_MUSIC;
                m.quiet=false;m.volume=0;assert media.status().equals("muted");m.volume=4;
                media.close();media.connect();
                assert media.status().equals("unknown")&&Handler.count()==0;
                assert m.listener==null&&m.modeWrites==0&&m.set==0&&m.clear==0&&m.commReads==0;
                m.mode=AudioManager.MODE_NORMAL;m.media=m.speaker;
                m.devices=new AudioDeviceInfo[]{m.ear,m.speaker};
            }
            JerryAudioRoute raced=new JerryAudioRoute(c,true);
            m.mode=AudioManager.MODE_IN_COMMUNICATION;
            raced.connect();raced.close();
            assert m.mode==AudioManager.MODE_IN_COMMUNICATION&&m.modeWrites==0&&m.set==0&&m.listener==null;
            m.mode=AudioManager.MODE_NORMAL;
            JerryAudioRoute route=new JerryAudioRoute(c,true);
            assert m.set==0 && m.listener==null;
            route.connect();route.connect();
            assert m.set==1 && m.route==m.speaker && m.listener==route;
            assert route.status().equals("speaker")&&m.streamRead==AudioManager.STREAM_VOICE_CALL;
            route.close();route.close();route.connect();
            assert m.clear==1 && m.route==m.ear && m.listener==null;
            assert m.mode==AudioManager.MODE_NORMAL;
            // A later session must survive a stale callback or a repeated release.
            m.mode=AudioManager.MODE_NORMAL;
            JerryAudioRoute next=new JerryAudioRoute(c,true);
            next.connect();route.close();route.onAudioDevicesAdded(new AudioDeviceInfo[]{new AudioDeviceInfo(3)});
            assert m.clear==1 && m.listener==next;
            assert m.mode==AudioManager.MODE_IN_COMMUNICATION && next.status().equals("speaker");
            m.quiet=true;assert next.status().equals("muted");m.quiet=false;
            m.volume=0;assert next.status().equals("muted");m.volume=4;
            assert Handler.count()==2;
            next.onAudioDevicesAdded(new AudioDeviceInfo[]{new AudioDeviceInfo(5)});
            assert m.clear==2 && m.listener==null;
            next.connect();assert m.set==2;
            assert Handler.count()==0 && m.mode==AudioManager.MODE_NORMAL;
            next.close();assert next.status().equals("unknown");
            for(int type=3;type<=13;type++){
                Context phone=new Context();
                phone.audio.devices=new AudioDeviceInfo[]{phone.audio.speaker,new AudioDeviceInfo(type)};
                JerryAudioRoute keep=new JerryAudioRoute(phone,true);
                phone.audio.route=phone.audio.devices[1];
                keep.connect();
                assert keep.status().equals("headset");
                keep.close();
                assert phone.audio.modeWrites==0;
                assert phone.audio.set==0 && phone.audio.listener==null;
            }
            m.route=m.speaker;
            JerryAudioRoute userSpeaker=new JerryAudioRoute(c,true);
            userSpeaker.connect();userSpeaker.close();
            assert m.clear==2 && m.set==2;
            m.route=m.ear;
            m.mode=AudioManager.MODE_IN_CALL;
            JerryAudioRoute occupied=new JerryAudioRoute(c,true);
            m.mode=AudioManager.MODE_NORMAL;
            occupied.connect();occupied.close();assert m.set==2;
            m.fail=true;
            JerryAudioRoute failed=new JerryAudioRoute(c,true);
            failed.connect();failed.close();assert m.listener==null && m.clear==2;
            assert m.mode==AudioManager.MODE_NORMAL && Handler.count()==0;
            m.fail=false;
            JerryAudioRoute changed=new JerryAudioRoute(c,true);
            changed.connect();
            AudioDeviceInfo wired=new AudioDeviceInfo(6);
            m.route=wired;changed.close();
            assert m.route==wired && m.listener==null;
            assert m.mode==AudioManager.MODE_NORMAL && Handler.count()==0;
            Context phone=new Context();
            m=phone.audio;
            JerryAudioRoute delayed=new JerryAudioRoute(phone,true);
            m.route=null;m.notReady=true;m.refuse=true;
            delayed.connect();
            assert m.mode==AudioManager.MODE_IN_COMMUNICATION && m.set==0;
            m.notReady=false;Handler.advance();assert m.set==0;
            m.refuse=false;Handler.advance();assert m.route==m.speaker && m.set==1;
            m.route=m.ear;assert delayed.status().equals("earpiece");
            delayed.connect();assert m.set==2;
            delayed.close();assert m.mode==AudioManager.MODE_NORMAL;
            assert m.listener==null && Handler.count()==0;
            JerryAudioRoute takeover=new JerryAudioRoute(phone,true);
            takeover.connect();m.mode=AudioManager.MODE_IN_CALL;
            int clears=m.clear,writes=m.modeWrites;
            takeover.close();assert m.mode==AudioManager.MODE_IN_CALL;
            assert m.clear==clears&&m.modeWrites==writes;
            assert m.listener==null && Handler.count()==0;
        }
        System.out.println("Jerry route passed passive media, explicit call speaker, headset, hot-plug, cleanup, late callback and failure checks");
    }
}
""",
}

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for name, source in SOURCES.items():
            (root / (name + ".java")).write_text(source)
        subprocess.run(["javac", "--release", "8", "-d", root, APP / "JerryAudioRoute.java",
                        *root.glob("*.java")], check=True)
        subprocess.run(["java", "-ea", "-cp", root, "io.akeyo.genie.qa.RouteCheck"], check=True, timeout=20)
