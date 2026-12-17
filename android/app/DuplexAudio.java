package io.akeyo.genie.qa;

import android.content.Context;
import android.media.*;
import android.media.audiofx.*;
import android.os.Build;
import android.util.Log;
import java.util.ArrayDeque;
import static io.akeyo.genie.qa.EchoFilter.*;

/** One Android communication path for record and playout. Audio resources
 * and route changes are owned by a single worker for the duration of a call. */
final class DuplexAudio implements AutoCloseable {
    private final AudioManager manager;
    private final EchoFilter echo=new EchoFilter();
    private final ArrayDeque<short[]> pending=new ArrayDeque<>();
    private AudioRecord input;
    private AudioTrack output;
    private AcousticEchoCanceler aec;
    private NoiseSuppressor noise;
    private boolean changedMode,routed,flushing,discard,closed;
    private volatile float volume;
    private float applied=-1;
    private int offset,queued;
    private volatile long head;
    private long written;
    double speakerLevel;

    DuplexAudio(Context context,float gain){
        manager=context.getSystemService(AudioManager.class);
        volume=1f;volume(gain);
    }
    void volume(float gain){
        if(Float.isFinite(gain))volume=Math.max(0,Math.min(1,gain));
    }
    private void route(){
        if(manager.getMode()!=AudioManager.MODE_NORMAL)return;
        manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
        changedMode=true;
        // Respect existing headphones, USB, hearing aids and Bluetooth routing.
        if(Build.VERSION.SDK_INT>=31){
            AudioDeviceInfo current=manager.getCommunicationDevice();
            if(current!=null&&current.getType()!=AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)return;
            AudioDeviceInfo speaker=null;
            for(AudioDeviceInfo d:manager.getAvailableCommunicationDevices()){
                if(d.getType()==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)speaker=d;
                else if(d.getType()!=AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)return;
            }
            if(speaker!=null)routed=manager.setCommunicationDevice(speaker);
        }else if(!manager.isSpeakerphoneOn()&&!manager.isWiredHeadsetOn()&&!manager.isBluetoothScoOn()&&!manager.isBluetoothA2dpOn()){
            manager.setSpeakerphoneOn(true);routed=true;
        }
    }
    void open(){
        try{route();}catch(RuntimeException unavailable){Log.w("Genie","Keeping Android's selected audio route");}
        int encoding=AudioFormat.ENCODING_PCM_16BIT;
        int min=AudioRecord.getMinBufferSize(RATE,AudioFormat.CHANNEL_IN_MONO,encoding);
        input=new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,RATE,
            AudioFormat.CHANNEL_IN_MONO,encoding,Math.max(9600,min*2));
        int session=input.getAudioSessionId();
        try{
            if(AcousticEchoCanceler.isAvailable()){
                aec=AcousticEchoCanceler.create(session);
                if(aec!=null)aec.setEnabled(true);
            }
            Log.i("Genie","Call AEC enabled="+(aec!=null&&aec.getEnabled()));
        }catch(RuntimeException ignored){Log.w("Genie","Hardware AEC unavailable");}
        try{
            if(NoiseSuppressor.isAvailable()){
                noise=NoiseSuppressor.create(session);
                if(noise!=null)noise.setEnabled(true);
            }
        }catch(RuntimeException ignored){Log.w("Genie","Hardware noise suppression unavailable");}
        output=new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(new AudioFormat.Builder().setEncoding(encoding).setSampleRate(RATE)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setBufferSizeInBytes(Math.max(8*FRAME,AudioTrack.getMinBufferSize(RATE,AudioFormat.CHANNEL_OUT_MONO,encoding)))
            .setTransferMode(AudioTrack.MODE_STREAM).build();
        if(Build.VERSION.SDK_INT>=31)try{output.setStartThresholdInFrames(2*FRAME);}catch(RuntimeException ignored){}
        output.play();
        input.startRecording();
        if(input.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING)throw new IllegalStateException();
    }

    // Include both unsubmitted PCM and the samples still in AudioTrack.
    synchronized long remainingMs(){
        long samples=queued+(flushing?0:Math.max(0,written-head));
        return samples*1000/RATE;
    }
    synchronized void arm(){discard=false;}
    synchronized boolean enqueue(byte[] data){
        if(closed||discard)return true;
        int n=data.length/2;
        if(n==0)return true;
        if(queued+n>60*RATE)return false;
        short[] samples=new short[n];
        for(int i=0;i<n;i++)samples[i]=(short)((data[2*i]&255)|(data[2*i+1]<<8));
        pending.add(samples);queued+=n;
        return true;
    }
    synchronized void cut(){
        discard=true;pending.clear();offset=queued=0;flushing=true;
    }
    private synchronized void pump(){
        if(flushing){
            output.pause();
            echo.flush(Integer.toUnsignedLong(output.getPlaybackHeadPosition()));
            output.flush();written=head=0;output.play();flushing=false;
        }
        if(applied!=volume){applied=volume;output.setVolume(applied);}
        while(!pending.isEmpty()){
            short[] chunk=pending.peek();
            int sent=output.write(chunk,offset,chunk.length-offset,AudioTrack.WRITE_NON_BLOCKING);
            if(sent<0)throw new IllegalStateException();
            if(sent==0)break;
            echo.write(chunk,offset,sent);
            offset+=sent;queued-=sent;written+=sent;
            if(offset==chunk.length){pending.remove();offset=0;}
        }
    }
    int read(short[] frame){
        // Never block capture on the speaker or the network. Every 20 ms
        // both meters observe the samples actually heard in this interval.
        pump();
        int n=input.read(frame,0,frame.length,AudioRecord.READ_BLOCKING);
        long next=Integer.toUnsignedLong(output.getPlaybackHeadPosition());
        speakerLevel=echo.level(head,next)*applied;
        if(n>0&&applied>0)echo.clean(frame,n,next,next>head);
        head=next;
        return n;
    }
    @Override public void close(){
        synchronized(this){closed=true;pending.clear();}
        if(input!=null)try{input.stop();}catch(RuntimeException ignored){}
        if(output!=null)try{output.pause();output.flush();}catch(RuntimeException ignored){}
        if(noise!=null)try{noise.release();}catch(RuntimeException ignored){}
        if(aec!=null)try{aec.release();}catch(RuntimeException ignored){}
        if(input!=null)try{input.release();}catch(RuntimeException ignored){}
        if(output!=null)try{output.release();}catch(RuntimeException ignored){}
        try{
            if(routed){
                if(Build.VERSION.SDK_INT>=31)manager.clearCommunicationDevice();
                else manager.setSpeakerphoneOn(false);
            }
        }catch(RuntimeException ignored){}
        if(changedMode)try{manager.setMode(AudioManager.MODE_NORMAL);}catch(RuntimeException ignored){}
    }
}
