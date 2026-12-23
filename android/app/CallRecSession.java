package io.akeyo.genie.qa;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.UUID;

/** One process-local recording session. No stored caller identifiers or authorization. */
final class CallRecSession {
    static final int RATE=16000, WAIT_MS=15*60_000, REPEAT_MS=8*60*60_000, MAX_MS=120*60_000;
    static final long MAX_BYTES=MAX_MS*(2L*RATE)/1000;
    // Stop is scoped to the explicit request, while each saved call has its own id.
    final String ticket=UUID.randomUUID().toString();
    volatile String id=ticket;
    final boolean next,repeat,persistent;
    final long requested;
    private boolean ended,cancelled;
    volatile String phase="starting", error="", source="";
    volatile long since, duration;
    volatile int level;
    String title="";
    private int line=-1;
    volatile Mix mix;

    CallRecSession(boolean next,long now,long wall){
        this(next,false,now,wall);
    }
    CallRecSession(boolean next,boolean repeat,long now,long wall){
        this(next,repeat,false,now,wall);
    }
    static CallRecSession automatic(long now,long wall){
        return new CallRecSession(true,true,true,now,wall);
    }
    private CallRecSession(boolean next,boolean repeat,boolean persistent,long now,long wall){
        if(repeat&&!next||persistent&&!repeat)throw new IllegalArgumentException();
        this.persistent=persistent;
        this.next=next;this.repeat=repeat;requested=now;since=wall;
    }
    long remaining(long now){return persistent?Long.MAX_VALUE:Math.max(0,requested+(repeat?REPEAT_MS:WAIT_MS)-now);}
    boolean expired(long now){return next&&remaining(now)==0;}
    synchronized boolean rearm(boolean saved,String result,long now,long wall){
        // A global Stop always wins, including during file finalization.
        // A short/unsupported clip must not disarm future independent calls.
        if(!repeat||!ended||cancelled||!phase.equals("stopping")||!error.isEmpty()||
            (!persistent&&(!saved||!result.isEmpty()))||expired(now))return false;
        line=-1;ended=false;mix=null;title="";source="";duration=0;level=0;
        since=wall;id=UUID.randomUUID().toString();phase="armed";
        return true;
    }
    boolean busy(){
        String p=phase;
        return p.equals("starting")||p.equals("armed")||p.equals("recording")||p.equals("stopping");
    }
    synchronized boolean arm(long now){
        if(!next||!phase.equals("starting"))return false;
        if(expired(now)){stop("timeout");return false;}
        phase="armed";
        return true;
    }
    // Bind to the first off-hook SIM only. A different SIM's idle
    // callback must never terminate or re-arm this recording.
    synchronized boolean connected(int sim,long now){
        if(sim<0)return false;
        if(repeat&&!persistent&&line>=0&&sim!=line)stop("busy");
        if(!phase.equals("armed"))return false;
        if(expired(now)){stop("timeout");return false;}
        line=sim;phase="starting";
        return true;
    }
    synchronized boolean connectWhatsApp(Object call,String name){
        if(!persistent||call==null||!phase.equals("armed"))return false;
        source="whatsapp";title=name!=null&&name.length()<=100?name.trim():"";
        mix=new Mix(call);phase="starting";return true;
    }
    synchronized void disconnected(int sim){
        if(line>=0&&sim==line)hangup();
    }
    synchronized void hangup(){
        if(!next||line<0&&mix==null){stop("");return;}
        if(!phase.equals("recording"))return;
        ended=true;phase="stopping";level=0;
    }
    synchronized boolean begin(long wall){
        if(!phase.equals("starting")||next&&line<0&&mix==null)return false;
        since=wall;phase="recording";
        return true;
    }
    boolean recording(Object call){
        Mix m=mix;
        return m!=null&&m.call==call&&"recording".equals(phase);
    }
    synchronized void phoneAudioClaimed(){
        if(persistent){
            if(line>=0)hangup();
        }else if(mix==null&&(repeat||!next||line>=0))stop("busy");
    }
    void frame(Object call,byte[] up,int offset,byte[] down,boolean muted){
        Mix m=mix;
        if(m!=null&&m.call==call&&"recording".equals(phase))m.offer(up,offset,down,muted);
    }
    synchronized void stopCall(Object call){
        Mix m=mix;
        if(m!=null&&m.call==call)hangup();
    }
    synchronized boolean nextPart(long wall){
        if(!persistent||!phase.equals("recording")||cancelled)return false;
        id=UUID.randomUUID().toString();since=wall;duration=0;level=0;
        return true;
    }
    synchronized void stop(String reason){
        if(!busy()||cancelled)return;
        cancelled=true;error=reason;phase="stopping";level=0;
    }
    synchronized void finish(boolean saved,String reason){
        if(!busy())return;
        mix=null;title="";
        if(error.isEmpty())error=reason;
        level=0;
        phase=saved?"saved":error.isEmpty()?"idle":"error";
    }

    /** Single producer (the connected call) and single consumer (the WAV writer).
     * The call thread never waits on storage or allocates a second microphone.
     * Received packets can straddle 60 ms call ticks. Keep at most five ticks,
     * and bound the writer backlog to 720 ms, even on a stalled disk. */
    static final class Mix {
        static final int SIZE=1920;
        final Object call;
        private final byte[][] ring=new byte[12][SIZE];
        private final byte[] pending=new byte[5*SIZE];
        private int used;
        private volatile long take,put;
        volatile int dropped;
        Mix(Object call){this.call=call;}
        void offer(byte[] up,int offset,byte[] down,boolean muted){
            if(offset<0||!muted&&(up==null||offset>up.length-SIZE))return;
            if(put-take>=ring.length){dropped++;used=0;return;}
            if(down!=null){
                int n=Math.min(down.length&~1,pending.length-used);
                System.arraycopy(down,0,pending,used,n);
                used+=n;
            }
            byte[] mixed=ring[(int)(put%ring.length)];
            for(int i=0;i<SIZE;i+=2){
                int value=i<used?sample(pending,i):0;
                if(!muted)value+=sample(up,offset+i);
                int limited=Math.max(-32768,Math.min(32767,value));
                mixed[i]=(byte)limited;mixed[i+1]=(byte)(limited>>8);
            }
            used=Math.max(0,used-SIZE);
            if(used>0)System.arraycopy(pending,SIZE,pending,0,used);
            put++;
        }
        boolean poll(byte[] target){
            if(take==put)return false;
            System.arraycopy(ring[(int)(take%ring.length)],0,target,0,SIZE);
            take++;return true;
        }
        static int sample(byte[] pcm,int i){return (pcm[i]&255)|(pcm[i+1]<<8);}
    }

    /** PCM is written once to a private temporary file. Only a valid,
     * finalized RIFF file can become a recording in the Calls library. */
    static final class Wave implements Closeable {
        private final RandomAccessFile out;
        private long bytes, silent;
        private boolean signal;
        int level;
        Wave(File file)throws IOException{
            out=new RandomAccessFile(file,"rw");
            try{out.setLength(0);out.seek(44);}
            catch(IOException e){out.close();throw e;}
        }
        long duration(){return bytes*1000/(2*RATE);}
        boolean full(){return bytes>=MAX_BYTES;}
        boolean fits(int n){return n>=0&&bytes<=MAX_BYTES-n;}
        boolean flatStart(){return !signal&&duration()>=2000;}
        boolean silent(){return silent>=8*RATE*2||!signal&&duration()>=8000;}
        void write(byte[] buf,int n)throws IOException{
            if(n<0||n>buf.length||(n&1)!=0)throw new IOException();
            n=(int)Math.min(n,MAX_BYTES-bytes);
            int peak=0;
            for(int i=0;i<n;i+=2){
                int sample=(buf[i]&255)|(buf[i+1]<<8);
                peak=Math.max(peak,Math.abs(sample));
            }
            out.write(buf,0,n);
            bytes+=n;
            level=(int)(100*Math.sqrt(peak/32768.0));
            signal|=peak>=30;
            silent=peak==0?silent+n:0;
        }
        String finish()throws IOException{
            if(duration()<300)return "short";
            if(!signal)return "unsupported";
            header(out,bytes);
            return "";
        }
        static boolean recover(File file)throws IOException{
            try(RandomAccessFile f=new RandomAccessFile(file,"rw")){
                long bytes=(f.length()-44)&~1L;
                if(bytes<300*RATE*2/1000||bytes>MAX_BYTES)return false;
                f.seek(44);
                byte[] buffer=new byte[16*1024];
                for(long remain=bytes;remain>0;){
                    int n=(int)Math.min(buffer.length,remain);
                    f.readFully(buffer,0,n);
                    for(int i=0;i<n;i+=2)if(Math.abs(Mix.sample(buffer,i))>=30){
                        header(f,bytes);return true;
                    }
                    remain-=n;
                }
                return false;
            }
        }
        private static void header(RandomAccessFile out,long bytes)throws IOException{
            ByteBuffer header=ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
            header.putInt(0x46464952).putInt((int)bytes+36).putInt(0x45564157); // RIFF / WAVE
            header.putInt(0x20746d66).putInt(16).putShort((short)1).putShort((short)1);
            header.putInt(RATE).putInt(RATE*2).putShort((short)2).putShort((short)16);
            header.putInt(0x61746164).putInt((int)bytes);
            out.setLength(44+bytes);
            out.seek(0);out.write(header.array());out.getFD().sync();
        }
        @Override public void close()throws IOException{out.close();}
    }
}
