package io.akeyo.genie.qa;

import java.util.Arrays;

/** Single producer. Hold the beginning of a request in RAM while the socket
 * negotiates. Never overwrite a syllable or let new audio jump the queue. */
final class OpeningAudio implements AutoCloseable {
    interface Sink { boolean write(byte[] data,int offset,int length); }
    private static final int LIMIT=2*EchoFilter.RATE*25;
    private byte[] buffer;
    private int start,end;
    private boolean closed;

    boolean push(byte[] frame,int n,boolean ready,Sink sink){
        if(closed||n<=0||n>frame.length)return false;
        if(ready&&buffer==null)return sink.write(frame,0,n);
        if(buffer==null)buffer=new byte[LIMIT];
        if(end+n>LIMIT){
            if(end-start+n>LIMIT)return false;
            System.arraycopy(buffer,start,buffer,0,end-start);
            end-=start;start=0;
        }
        System.arraycopy(frame,0,buffer,end,n);end+=n;
        if(!ready)return true;
        // A single packet, at most 120ms, per input tick while catching up.
        int size=Math.min(end-start,12*EchoFilter.FRAME);
        if(!sink.write(buffer,start,size))return false;
        start+=size;
        if(start==end)clear();
        return true;
    }
    private void clear(){
        if(buffer!=null)Arrays.fill(buffer,(byte)0);
        buffer=null;start=end=0;
    }
    @Override public void close(){closed=true;clear();}
}
