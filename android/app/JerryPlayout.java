package io.akeyo.genie.qa;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import java.util.ArrayDeque;
import java.util.Base64;

/** Foreground Jerry fallback. Only the writer thread owns the AudioTrack. */
final class JerryPlayout implements AutoCloseable {
    private static final int MAX_BYTES=4096, MAX_BLOCKS=16;
    private static final long STALE_NS=180_000_000L;
    private static final class Block {
        final byte[] pcm;
        final long at=System.nanoTime();
        Block(byte[] pcm){this.pcm=pcm;}
    }
    private final ArrayDeque<Block> queue=new ArrayDeque<>();
    private int rate,queued;
    private long generation,lastAdvance;
    private boolean started,closed,failed;

    synchronized boolean push(int sampleRate,String base64){
        if(closed||failed||sampleRate<8000||sampleRate>96000||base64==null||
                base64.isEmpty()||base64.length()>((MAX_BYTES+2)/3)*4)return false;
        final byte[] bytes;
        try{bytes=Base64.getDecoder().decode(base64);}
        catch(IllegalArgumentException invalid){return false;}
        if(bytes.length==0||bytes.length>MAX_BYTES||(bytes.length&1)!=0)return false;
        if(rate!=sampleRate){reset();rate=sampleRate;}
        // Roughly 100ms maximum queued audio, keeping at least the latest whole block.
        while(!queue.isEmpty()&&(queue.size()>=MAX_BLOCKS||queued+bytes.length>sampleRate/5))
            queued-=queue.removeFirst().pcm.length;
        queue.addLast(new Block(bytes));
        queued+=bytes.length;
        if(!started){
            Thread thread=new Thread(this::run,"JerryPlayout");
            thread.setDaemon(true);
            thread.start();
            started=true;
        }
        notifyAll();
        return true;
    }

    synchronized String status(){
        if(closed)return "closed";
        if(failed)return "failed";
        return lastAdvance!=0&&System.nanoTime()-lastAdvance<450_000_000L?"playing":"ready";
    }
    private void reset(){
        generation++;
        lastAdvance=0;
        queue.clear();
        queued=rate=0;
        failed=false;
        notifyAll();
    }
    synchronized void stop(){if(!closed)reset();}
    @Override public synchronized void close(){
        if(!closed){closed=true;reset();}
    }
    private static AudioTrack open(int rate){
        int minimum=AudioTrack.getMinBufferSize(rate,AudioFormat.CHANNEL_OUT_MONO,AudioFormat.ENCODING_PCM_16BIT);
        if(minimum<=0)throw new IllegalStateException();
        return new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setBufferSizeInBytes(Math.max(minimum,2*(rate/25)))
            .setTransferMode(AudioTrack.MODE_STREAM).build();
    }
    private static void release(AudioTrack track){
        if(track==null)return;
        try{track.pause();}catch(RuntimeException ignored){}
        try{track.flush();}catch(RuntimeException ignored){}
        try{track.release();}catch(RuntimeException ignored){}
    }
    private void run(){
        try{android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);}
        catch(RuntimeException ignored){}
        try{
            while(true){
                final long epoch;
                final int hz;
                synchronized(this){
                    while(queue.isEmpty()&&!closed)wait();
                    if(closed)return;
                    epoch=generation;
                    hz=rate;
                }
                try{play(epoch,hz);}
                catch(RuntimeException error){
                    synchronized(this){
                        if(epoch==generation){reset();failed=true;}
                    }
                }
            }
        }catch(InterruptedException interrupted){
            synchronized(this){reset();failed=true;started=false;}
            Thread.currentThread().interrupt();
        }
    }
    private void play(long epoch,int hz)throws InterruptedException {
        AudioTrack track=open(hz);
        try{
            if(track.getState()!=AudioTrack.STATE_INITIALIZED)throw new IllegalStateException();
            synchronized(this){if(generation!=epoch)return;}
            int head=track.getPlaybackHeadPosition();
            track.play();
            long lastWrite=System.nanoTime(),pendingSince=0;
            Block current=null;
            int offset=0;
            while(true){
                int position=track.getPlaybackHeadPosition();
                synchronized(this){
                    if(epoch!=generation)return;
                    long now=System.nanoTime();
                    if(position!=head){
                        lastAdvance=now;
                        head=position;
                        pendingSince=0;
                    }
                    if(current!=null&&now-current.at>STALE_NS+offset*500_000_000L/hz)current=null;
                    while(current==null&&!queue.isEmpty()){
                        Block block=queue.removeFirst();
                        queued-=block.pcm.length;
                        if(now-block.at<=STALE_NS){current=block;offset=0;}
                    }
                    if(current==null){
                        if(now-lastWrite>2_000_000_000L||(pendingSince!=0&&now-pendingSince>900_000_000L))return;
                        wait(now-lastWrite<350_000_000L?15:300);
                        continue;
                    }
                    if(pendingSince==0)pendingSince=now;
                    if(now-pendingSince>900_000_000L)throw new IllegalStateException();
                }
                int n=track.write(current.pcm,offset,current.pcm.length-offset,AudioTrack.WRITE_NON_BLOCKING);
                if(n<0)throw new IllegalStateException();
                if(n==0){
                    synchronized(this){if(epoch!=generation)return;wait(4);}
                }else{
                    offset+=n;
                    lastWrite=System.nanoTime();
                    if(offset==current.pcm.length)current=null;
                }
            }
        }finally{release(track);}
    }
}
