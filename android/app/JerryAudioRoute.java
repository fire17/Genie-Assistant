package io.akeyo.genie.qa;

import android.content.Context;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;

/**
 * One foreground WebRTC call, on the main thread. WebView manages audio focus,
 * capture and communication mode. Only correct the built-in earpiece route.
 */
final class JerryAudioRoute extends AudioDeviceCallback implements AutoCloseable {
    private final AudioManager audio;
    private boolean watching, selected, closed;

    JerryAudioRoute(Context context) {
        AudioManager manager=null;
        try {
            AudioManager candidate=context.getSystemService(AudioManager.class);
            // Snapshot before getUserMedia. Leave an existing phone or VoIP call alone.
            if(candidate!=null && candidate.getMode()==AudioManager.MODE_NORMAL)manager=candidate;
        }catch(RuntimeException ignored){}
        audio=manager;
    }

    private static boolean external(AudioDeviceInfo d) {
        if(!d.isSink())return false;
        switch(d.getType()){
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_BLE_SPEAKER:
            case AudioDeviceInfo.TYPE_BLE_BROADCAST:
            case AudioDeviceInfo.TYPE_HEARING_AID:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_ACCESSORY:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
                return true;
            default:return false;
        }
    }

    private boolean canSelect() {
        int mode=audio.getMode();
        if(mode!=AudioManager.MODE_NORMAL && mode!=AudioManager.MODE_IN_COMMUNICATION)return false;
        for(AudioDeviceInfo d:audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS))if(external(d))return false;
        return true;
    }

    // WebView can enter communication mode as it opens the microphone.
    // Check after capture and once again when the remote answer arrives.
    void connect() {
        if(closed||audio==null||selected)return;
        try {
            if(!canSelect())return;
            AudioDeviceInfo speaker=null;
            if(Build.VERSION.SDK_INT>=31){
                AudioDeviceInfo current=audio.getCommunicationDevice();
                if(current==null||current.getType()!=AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)return;
                for(AudioDeviceInfo d:audio.getAvailableCommunicationDevices()){
                    if(d.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)speaker=d;
                    else if(d.getType()!=AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)return;
                }
                if(speaker==null)return;
            }else if(audio.isSpeakerphoneOn()||audio.isWiredHeadsetOn()||
                     audio.isBluetoothA2dpOn()||audio.isBluetoothScoOn())return;
            // A pinned speaker can otherwise override headphones connected mid-call.
            if(!watching){
                audio.registerAudioDeviceCallback(this,null);
                watching=true;
            }
            if(Build.VERSION.SDK_INT>=31)selected=audio.setCommunicationDevice(speaker);
            else {audio.setSpeakerphoneOn(true);selected=true;}
        }catch(RuntimeException unavailable){close();}
    }

    @Override public void onAudioDevicesAdded(AudioDeviceInfo[] devices) {
        if(closed)return;
        for(AudioDeviceInfo d:devices)if(external(d)){close();return;}
    }

    @Override public void close() {
        if(closed)return;
        closed=true;
        if(watching)try{audio.unregisterAudioDeviceCallback(this);}catch(RuntimeException ignored){}
        if(!selected)return;
        try {
            if(Build.VERSION.SDK_INT>=31){
                AudioDeviceInfo now=audio.getCommunicationDevice();
                // Never clear an external route selected after ours.
                if(now==null||now.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER||
                        now.getType()==AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)audio.clearCommunicationDevice();
            }else if(audio.isSpeakerphoneOn())audio.setSpeakerphoneOn(false);
        }catch(RuntimeException ignored){}
    }
}
