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
    "AudioManager": """
package android.media;
import java.util.*;
public class AudioManager {
    public static final int MODE_NORMAL=0,MODE_IN_CALL=2,MODE_IN_COMMUNICATION=3,GET_DEVICES_OUTPUTS=2;
    public final AudioDeviceInfo ear=new AudioDeviceInfo(1),speaker=new AudioDeviceInfo(2);
    public AudioDeviceInfo route=ear;
    public AudioDeviceInfo[] devices={ear,speaker};
    public AudioDeviceCallback listener;
    public int mode,set,clear;
    public boolean fail;
    public int getMode(){return mode;}
    public AudioDeviceInfo getCommunicationDevice(){return route;}
    public AudioDeviceInfo[] getDevices(int mask){return devices;}
    public List<AudioDeviceInfo> getAvailableCommunicationDevices(){return Arrays.asList(devices);}
    public boolean setCommunicationDevice(AudioDeviceInfo d){
        if(fail)throw new SecurityException();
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
public class RouteCheck {
    public static void main(String[] args){
        for(int sdk:new int[]{29,30,31,35}){
            Build.VERSION.SDK_INT=sdk;
            Context c=new Context();
            AudioManager m=c.audio;
            JerryAudioRoute route=new JerryAudioRoute(c);
            assert m.set==0 && m.listener==null;
            m.mode=AudioManager.MODE_IN_COMMUNICATION; // WebView opened capture
            route.connect();route.connect();
            assert m.set==1 && m.route==m.speaker && m.listener==route;
            route.close();route.close();route.connect();
            assert m.clear==1 && m.route==m.ear && m.listener==null;
            assert m.mode==AudioManager.MODE_IN_COMMUNICATION;
            // A later session must survive a stale callback or a repeated release.
            m.mode=AudioManager.MODE_NORMAL;
            JerryAudioRoute next=new JerryAudioRoute(c);
            next.connect();route.close();route.onAudioDevicesAdded(new AudioDeviceInfo[]{new AudioDeviceInfo(3)});
            assert m.clear==1 && m.listener==next;
            next.onAudioDevicesAdded(new AudioDeviceInfo[]{new AudioDeviceInfo(5)});
            assert m.clear==2 && m.listener==null;
            next.connect();assert m.set==2;
            for(int type=3;type<=13;type++){
                Context phone=new Context();
                phone.audio.devices=new AudioDeviceInfo[]{phone.audio.speaker,new AudioDeviceInfo(type)};
                JerryAudioRoute keep=new JerryAudioRoute(phone);
                keep.connect();keep.close();
                assert phone.audio.set==0 && phone.audio.listener==null;
            }
            m.route=m.speaker;
            JerryAudioRoute userSpeaker=new JerryAudioRoute(c);
            userSpeaker.connect();userSpeaker.close();
            assert m.clear==2 && m.set==2;
            m.route=m.ear;
            m.mode=AudioManager.MODE_IN_CALL;
            JerryAudioRoute occupied=new JerryAudioRoute(c);
            m.mode=AudioManager.MODE_NORMAL;
            occupied.connect();occupied.close();assert m.set==2;
            m.fail=true;
            JerryAudioRoute failed=new JerryAudioRoute(c);
            failed.connect();failed.close();assert m.listener==null && m.clear==2;
            m.fail=false;
            JerryAudioRoute changed=new JerryAudioRoute(c);
            changed.connect();
            AudioDeviceInfo wired=new AudioDeviceInfo(6);
            m.route=wired;changed.close();
            assert m.route==wired && m.listener==null;
        }
        System.out.println("Jerry route passed speaker, headset, hot-plug, cleanup, late callback and failure checks");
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
