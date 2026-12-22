package io.akeyo.genie.qa;

import android.app.Activity;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import java.util.function.Consumer;

/** Transient foreground voice playback. Never override volume, headset choice or call mode. */
final class DevMedia implements AutoCloseable {
    private final Activity host;
    private final Consumer<String> changed;
    private final AudioManager audio;
    private final JerryAudioRoute route;
    private AudioFocusRequest request;
    private int previous;
    private boolean keys,closed;
    private String focus="",last="";

    DevMedia(Activity host,Consumer<String> changed){
        this.host=host;this.changed=changed;
        audio=host.getSystemService(AudioManager.class);
        route=new JerryAudioRoute(host,false);
    }
    void open(){
        if(audio==null||closed||request!=null)return;
        try{
            previous=host.getVolumeControlStream();
            host.setVolumeControlStream(AudioManager.STREAM_MUSIC);
            keys=true;
            if(audio.getMode()!=AudioManager.MODE_NORMAL){focus="interrupted";refresh();return;}
            AudioAttributes attrs=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
            request=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attrs).setOnAudioFocusChangeListener(value->{
                    if(!closed){focus=value>0?"":"interrupted";refresh();}
                }).build();
            if(audio.requestAudioFocus(request)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)focus="focus-denied";
        }catch(RuntimeException failure){focus="focus-denied";}
        refresh();
    }
    void refresh(){
        if(closed)return;
        String state=focus.isEmpty()?route.status():focus;
        if(!state.equals(last)){last=state;changed.accept(state);}
    }
    void volume(){
        if(audio!=null&&!closed)try{
            audio.adjustStreamVolume(AudioManager.STREAM_MUSIC,AudioManager.ADJUST_SAME,AudioManager.FLAG_SHOW_UI);
            refresh();
        }catch(RuntimeException ignored){}
    }
    public void close(){
        if(closed)return;
        closed=true;
        route.close();
        if(request!=null)try{audio.abandonAudioFocusRequest(request);}catch(RuntimeException ignored){}
        if(keys)try{if(host.getVolumeControlStream()==AudioManager.STREAM_MUSIC)host.setVolumeControlStream(previous);}catch(RuntimeException ignored){}
    }
}
