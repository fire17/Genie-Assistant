package io.akeyo.genie.qa;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

/**
 * Media is passive. Only an explicit call may select a communication device,
 * and only while it owns the change from normal mode.
 */
final class JerryAudioRoute extends AudioDeviceCallback implements AutoCloseable {
    private final AudioManager audio;
    private final boolean callMode;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable verify=this::select;
    private boolean watching, selected, changedMode, scheduled, yielded;
    private volatile boolean closed;

    JerryAudioRoute(Context context){this(context,false);}

    JerryAudioRoute(Context context,boolean callMode) {
        this.callMode=callMode;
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

    private boolean hasHeadset() {
        for(AudioDeviceInfo d:audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS))if(external(d))return true;
        return Build.VERSION.SDK_INT<31 && (audio.isWiredHeadsetOn()||
                audio.isBluetoothA2dpOn()||audio.isBluetoothScoOn());
    }

    // Ask about actual media routing, never an unrelated call's earpiece.
    private String mediaStatus(){
        if(Build.VERSION.SDK_INT>=33){
            AudioAttributes media=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
            for(AudioDeviceInfo d:audio.getAudioDevicesForAttributes(media)){
                if(external(d))return "headset";
                if(d.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)return "speaker";
                if(d.getType()==AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)return "earpiece";
            }
            return "unknown";
        }
        return hasHeadset()?"headset":"unknown";
    }

    // Coarse local indicator. Never expose device identities or alter volume.
    String status() {
        if(audio==null||closed)return "unknown";
        try {
            int mode=audio.getMode();
            if(mode!=AudioManager.MODE_NORMAL && mode!=AudioManager.MODE_IN_COMMUNICATION)return "unknown";
            int stream=callMode?AudioManager.STREAM_VOICE_CALL:AudioManager.STREAM_MUSIC;
            if(audio.isStreamMute(stream)||audio.getStreamVolume(stream)==0)return "muted";
            if(!callMode)return mediaStatus();
            if(Build.VERSION.SDK_INT>=31){
                AudioDeviceInfo current=audio.getCommunicationDevice();
                if(current==null)return "unknown";
                if(external(current))return "headset";
                if(current.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)return "speaker";
                if(current.getType()==AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)return "earpiece";
                return "unknown";
            }
            if(audio.isSpeakerphoneOn())return "speaker";
            return hasHeadset()?"headset":mode==AudioManager.MODE_IN_COMMUNICATION?"earpiece":"unknown";
        }catch(RuntimeException unavailable){return "unknown";}
    }

    void connect() {
        if(!callMode||audio==null||closed||yielded)return;
        select();
        if(!scheduled&&!closed&&!yielded){
            // A device may appear after mode selection or after WebRTC reconfigures the output.
            scheduled=true;
            main.postDelayed(verify,250);
            main.postDelayed(verify,1000);
        }
    }

    private void select(){
        if(!callMode||audio==null||closed||yielded)return;
        try {
            int mode=audio.getMode();
            // Another app can start a call between construction and microphone consent.
            if(mode!=(changedMode?AudioManager.MODE_IN_COMMUNICATION:AudioManager.MODE_NORMAL)){release();return;}
            if(hasHeadset()){release();return;}
            if(Build.VERSION.SDK_INT>=31){
                AudioDeviceInfo current=audio.getCommunicationDevice();
                if(current!=null && current.getType()!=AudioDeviceInfo.TYPE_BUILTIN_EARPIECE &&
                        current.getType()!=AudioDeviceInfo.TYPE_BUILTIN_SPEAKER){release();return;}
            }
            if(!watching){
                audio.registerAudioDeviceCallback(this,main);
                watching=true;
            }
            if(mode==AudioManager.MODE_NORMAL){
                audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
                changedMode=true;
            }
            if(audio.getMode()!=AudioManager.MODE_IN_COMMUNICATION)return;
            if(Build.VERSION.SDK_INT>=31){
                AudioDeviceInfo current=audio.getCommunicationDevice();
                if(current!=null && current.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)return;
                if(current!=null && current.getType()!=AudioDeviceInfo.TYPE_BUILTIN_EARPIECE){release();return;}
                AudioDeviceInfo speaker=null;
                for(AudioDeviceInfo d:audio.getAvailableCommunicationDevices()){
                    if(d.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)speaker=d;
                    else if(external(d)){release();return;}
                }
                if(speaker!=null && audio.setCommunicationDevice(speaker))selected=true;
            }else if(!audio.isSpeakerphoneOn()){
                audio.setSpeakerphoneOn(true);
                selected=true;
            }
        }catch(RuntimeException unavailable){release();}
    }

    @Override public void onAudioDevicesAdded(AudioDeviceInfo[] devices) {
        if(!callMode||closed||yielded)return;
        for(AudioDeviceInfo d:devices)if(external(d)){release();return;}
    }

    @Override public void close() {
        closed=true;
        release();
    }

    // Yield permanently on accessory insertion. No delayed callback may grab it back.
    private void release(){
        if(!callMode||yielded)return;
        yielded=true;
        main.removeCallbacks(verify);
        if(watching)try{audio.unregisterAudioDeviceCallback(this);}catch(RuntimeException ignored){}
        if(!changedMode)return;
        try{if(audio.getMode()!=AudioManager.MODE_IN_COMMUNICATION)return;}
        catch(RuntimeException unavailable){return;}
        if(selected)try {
            if(Build.VERSION.SDK_INT>=31){
                AudioDeviceInfo now=audio.getCommunicationDevice();
                if(now==null||now.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER||
                        now.getType()==AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)audio.clearCommunicationDevice();
            }else if(audio.isSpeakerphoneOn())audio.setSpeakerphoneOn(false);
        }catch(RuntimeException ignored){}
        try{
            if(audio.getMode()==AudioManager.MODE_IN_COMMUNICATION)audio.setMode(AudioManager.MODE_NORMAL);
        }catch(RuntimeException ignored){}
    }
}
