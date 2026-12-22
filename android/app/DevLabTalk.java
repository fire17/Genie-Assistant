package io.akeyo.genie.qa;

import android.app.Activity;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import java.io.Closeable;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.Callable;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** One foreground sharing lease, one short PCM16-LE Lab message, no storage or replay. */
final class DevLabTalk {
    private static final int RATE=24000;
    private static final Handler main=new Handler(Looper.getMainLooper());
    private final Activity host;
    private final BooleanSupplier allowed,live;
    private final Consumer<String> changed;
    private final AudioManager audio;
    private final HashSet<String> seen=new HashSet<>();
    private volatile Transfer clip;
    private AudioTrack output;
    private AudioFocusRequest focus;
    private int frames;
    private long expires;
    private boolean sharedFocus;
    private final Runnable watch=this::watch;
    private final Runnable discard=this::discard;

    DevLabTalk(Activity host,BooleanSupplier allowed,BooleanSupplier live,Consumer<String> changed){
        this.host=host;this.allowed=allowed;this.live=live;this.changed=changed;
        audio=host.getSystemService(AudioManager.class);
    }

    private static long now(){return SystemClock.elapsedRealtime();}
    private static <T> T foreground(Callable<T> job,T fallback){
        FutureTask<T> task=new FutureTask<>(job);
        if(!main.post(task))return fallback;
        try{return task.get(1400,TimeUnit.MILLISECONDS);}
        catch(Exception e){
            task.cancel(false);main.removeCallbacks(task);
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            return fallback;
        }
    }

    private boolean ready(){
        try{
            return allowed.getAsBoolean()&&!host.isFinishing()&&!host.isDestroyed()&&host.hasWindowFocus()&&
                audio!=null&&audio.getMode()==AudioManager.MODE_NORMAL&&
                !audio.isStreamMute(AudioManager.STREAM_MUSIC)&&audio.getStreamVolume(AudioManager.STREAM_MUSIC)>0;
        }catch(RuntimeException unavailable){return false;}
    }

    // The stream is authenticated and sequential. Only approve the data frame after
    // checking the current share. The separate play command rechecks that share.
    static Transfer begin(long lease,String id,int size,String hash){
        if(lease==0||id==null||!id.matches("[0-9a-f]{16}")||hash==null||!hash.matches("[0-9a-f]{64}")||
            size<4800||size>12*RATE*2||size%2!=0)return null;
        return foreground(()->{
            DevLabTalk t=DeviceDev.talkFor(lease);
            if(t==null||!t.ready()||t.clip!=null||t.playing()||t.seen.size()>=8192||!t.seen.add(id))return null;
            t.clip=new Transfer(t,id,size,hash);
            main.postDelayed(t.discard,12000);
            return t.clip;
        },null);
    }

    static final class Transfer implements Closeable {
        private final DevLabTalk owner;
        private final String id,hash;
        private final byte[] pcm;
        private int offset;
        private long until=now()+12000;
        private boolean staged;
        private Transfer(DevLabTalk owner,String id,int size,String hash){
            this.owner=owner;this.id=id;this.hash=hash;pcm=new byte[size];
        }

        // Drain the bounded frame after local cancellation so revoking playback
        // does not break an unrelated caption or delegation on the same link.
        public synchronized void write(byte[] data){
            if(owner.clip!=this||staged||offset<0)return;
            if(data.length==0||data.length>pcm.length-offset||now()>=until){offset=-1;return;}
            System.arraycopy(data,0,pcm,offset,data.length);offset+=data.length;
        }
        private synchronized boolean complete(){
            return owner.clip==this&&!staged&&offset==pcm.length&&hash.equals(UpdateFeed.hex(UpdateFeed.digest().digest(pcm)));
        }
        public boolean finish(){
            if(!complete())return false;
            return foreground(()->{
                if(owner.clip!=this||!owner.ready()||now()>=until)return false;
                staged=true;until=now()+8000;
                main.removeCallbacks(owner.discard);main.postDelayed(owner.discard,8000);
                return true;
            },false);
        }
        public void close(){
            main.post(()->{if(owner.clip==this&&!staged)owner.discard();});
        }
        private synchronized void wipe(){Arrays.fill(pcm,(byte)0);}
    }

    private void discard(){
        main.removeCallbacks(discard);
        Transfer old=clip;clip=null;
        if(old!=null)old.wipe();
    }

    boolean playing(){return output!=null;}

    // UI thread only. A matching play consumes the clip even when playback fails.
    boolean play(String id){
        Transfer item=clip;
        if(item==null||!item.staged||!item.id.equals(id))return false;
        try{
            if(!ready()||now()>=item.until)return false;
            sharedFocus=live.getAsBoolean();
            AudioAttributes attrs=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
            AudioFormat format=new AudioFormat.Builder().setSampleRate(RATE)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build();
            output=new AudioTrack.Builder().setAudioAttributes(attrs).setAudioFormat(format)
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(item.pcm.length).build();
            AudioTrack track=output;
            if(track.write(item.pcm,0,item.pcm.length,AudioTrack.WRITE_NON_BLOCKING)!=item.pcm.length||
                track.getState()!=AudioTrack.STATE_INITIALIZED)throw new IllegalStateException();
            if(!sharedFocus){
                focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs).setOnAudioFocusChangeListener(value->{
                        if(value<0&&output==track)stop();
                    },main).build();
                if(audio.requestAudioFocus(focus)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)throw new IllegalStateException();
            }
            if(!ready()||now()>=item.until)throw new IllegalStateException();
            frames=item.pcm.length/2;
            expires=now()+frames*1000L/RATE+1500;
            track.play();
            if(track.getPlayState()!=AudioTrack.PLAYSTATE_PLAYING)throw new IllegalStateException();
            changed.accept("playing");
            main.postDelayed(watch,80);
            return true;
        }catch(RuntimeException failed){
            release("failed");return false;
        }finally{discard();}
    }

    private void watch(){
        if(output==null)return;
        try{
            if(!ready()||sharedFocus!=live.getAsBoolean()){stop();return;}
            if(output.getPlaybackHeadPosition()>=frames){release("played");return;}
            if(now()>=expires||output.getPlayState()!=AudioTrack.PLAYSTATE_PLAYING){release("failed");return;}
            main.postDelayed(watch,80);
        }catch(RuntimeException failed){release("failed");}
    }

    void stop(){discard();if(playing())release("stopped");}
    private void release(String state){
        main.removeCallbacks(watch);
        AudioTrack old=output;output=null;
        if(old!=null){
            try{old.pause();}catch(RuntimeException ignored){}
            try{old.release();}catch(RuntimeException ignored){}
        }
        if(focus!=null){
            try{audio.abandonAudioFocusRequest(focus);}catch(RuntimeException ignored){}
            focus=null;
        }
        try{changed.accept(state);}catch(RuntimeException ignored){}
    }
}
