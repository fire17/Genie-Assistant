package io.akeyo.genie.qa;

import android.os.SystemClock;
import android.util.Base64;
import java.util.Arrays;
import org.json.JSONObject;

/** Last 500ms per source, mono PCM16. Consumer takes only new samples.
 * Audio callbacks never wait for I/O, encoding, transport, or a UI callback. */
final class DeviceAudio {
    private static final int LIMIT=8000;
    private final Ring[] rings={new Ring(),new Ring(),new Ring()};
    private int seq;
    private static final class Ring {
        final short[] data=new short[LIMIT];
        int count,head,remainder;
        long last;
        volatile boolean enabled;
        void clear(){Arrays.fill(data,(short)0);count=head=remainder=0;last=0;}
        void expire(long now){if(count>0&&now-last>=500)clear();}
    }
    DeviceAudio(boolean voice,boolean mic,boolean media){
        rings[0].enabled=voice;rings[1].enabled=mic;rings[2].enabled=media;
    }
    boolean enabled(int i){return rings[i].enabled;}
    synchronized void disable(int i){rings[i].enabled=false;rings[i].clear();}
    void close(){for(int i=0;i<rings.length;i++)disable(i);}
    synchronized void append(int i,byte[] b,int length,int rate,int channels){
        Ring r=rings[i];
        if(!r.enabled||b==null||length<2||length>b.length||length>32768||rate<8000||rate>192000||channels<1||channels>2)return;
        long time=SystemClock.elapsedRealtime();r.expire(time);r.last=time;
        int stride=2*channels;
        for(int p=0;p+stride<=length;p+=stride){
            int sample=(b[p]&255)|(b[p+1]<<8);
            if(channels==2)sample=(sample+((b[p+2]&255)|(b[p+3]<<8)))/2;
            r.remainder+=16000;
            while(r.remainder>=rate){
                r.remainder-=rate;
                r.data[r.head]=(short)sample;r.head=(r.head+1)%LIMIT;
                if(r.count<LIMIT)r.count++;
            }
        }
    }
    synchronized void expire(){
        long t=SystemClock.elapsedRealtime();
        for(Ring r:rings)r.expire(t);
    }
    JSONObject take(int source)throws Exception{
        int[] mix=new int[LIMIT];int count=0;
        synchronized(this){
            expire();
            for(int i=0;i<rings.length;i++){
                if(source>=0&&source!=i)continue;
                Ring r=rings[i];if(!r.enabled)continue;
                count=Math.max(count,r.count);
                for(int j=0;j<r.count;j++){
                    int k=(r.head+LIMIT-1-j)%LIMIT;
                    mix[j]+=r.data[k];r.data[k]=0;
                }
                r.count=0;
            }
        }
        byte[] bytes=new byte[2*count];
        for(int i=0;i<count;i++){
            int v=Math.max(-32768,Math.min(32767,mix[count-1-i]));
            bytes[i*2]=(byte)v;bytes[i*2+1]=(byte)(v>>8);
        }
        return new JSONObject().put("format","pcm16").put("rate",16000).put("channels",1)
            .put("seq",++seq).put("data",Base64.encodeToString(bytes,Base64.NO_WRAP));
    }
}
