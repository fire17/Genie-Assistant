package io.akeyo.genie.qa;

/**
 * Residual echo guard, downstream of Android's acoustic echo canceller.
 * The reference is 24 kHz mono PCM accepted by AudioTrack, limited to its
 * playback head. Look for delayed copies, not merely simultaneous activity.
 * All access belongs to the call's audio thread.
 */
final class EchoFilter {
    static final int RATE=24000, FRAME=480; // 20 ms
    private static final int HISTORY=16384, MASK=HISTORY-1, TAIL=RATE*360/1000;
    // Mirroring the ring keeps each correlation window contiguous.
    private final short[] ref=new short[2*HISTORY];
    private final float[] low=new float[2*HISTORY], voice=new float[FRAME/4];
    private int end,valid,quiet=TAIL;
    private long written,expected=-1;
    private double recentGain,reflectionGain;
    private int reflectionOffset;

    // Android reports a wrapping unsigned 32-bit sample count. Only an
    // explicit flush resets our epoch. A small backwards jump is a stale read.
    static long playbackHead(long previous,int value){
        long delta=(Integer.toUnsignedLong(value)-previous)&0xffffffffL;
        return delta<0x80000000L?previous+delta:previous;
    }
    void write(short[] pcm,int start,int count){
        for(int i=start;i<start+count;i++){
            short sample=pcm[i];
            ref[end]=ref[end+HISTORY]=sample;
            int p=end+HISTORY;
            float mean=(sample+ref[p-1]+ref[p-2]+ref[p-3])*.25f;
            low[end]=low[p]=mean;
            end=(end+1)&MASK;
        }
        written+=count;
        valid=Math.min(HISTORY,valid+count);
    }

    // AudioTrack resets its playback head on flush. Retain only the already
    // audible tail so the last reflection cannot open a second turn.
    void flush(long head){
        int drop=(int)Math.min(valid,Math.max(0,written-head));
        end=(end-drop)&MASK;valid-=drop;
        written=0;expected=-1;
    }

    double level(long from,long head){
        int behind=(int)Math.max(0,written-head);
        int n=(int)Math.min(valid-behind,head-from);
        if(n<=0)return 0;
        int stop=end+HISTORY-behind;
        double energy=0;
        for(int i=stop-n;i<stop;i++)energy+=(double)ref[i]*ref[i];
        return Math.sqrt(energy/n);
    }

    void clean(short[] mic,int n,long head,boolean advanced){
        quiet=advanced?0:Math.min(TAIL,quiet+n);
        int behind=(int)Math.max(0,written-head);
        int span=Math.min(TAIL,valid-behind-n);
        long prediction=expected;
        if(expected>=0)expected+=n;
        if(quiet==TAIL||span<0||n!=FRAME)return;
        int last=end+HISTORY-behind-n;
        double energy=0;
        for(int i=0;i<n;i++)energy+=(double)mic[i]*mic[i];
        if(energy<n*9)return;
        // Search coarse lags at 6 kHz. Refine at the original sample rate so
        // a copy delayed by a non-integral number of frames still cancels.
        double power=0;
        for(int i=0;i<n;i+=4){
            float sample=(mic[i]+mic[i+1]+mic[i+2]+mic[i+3])*.25f;
            voice[i/4]=sample;power+=sample*sample;
        }
        if(power<1)return;
        // A vowel in two unrelated voices can have the same pitch. Trust a
        // weak match only on a previously established, sample-accurate path.
        int predicted=last-(int)(head-n-prediction);
        boolean locked=prediction>=0 && predicted>=last-span && predicted<=last;
        int reflected=predicted+reflectionOffset;
        if(locked&&reflected>=last-span&&reflected<=last){
            double dot=0,sq=0;
            for(int i=0;i<n;i++){
                double x=recentGain*ref[predicted+i]+reflectionGain*ref[reflected+i];
                dot+=x*mic[i];sq+=x*x;
            }
            // Reusing a known path preserves overlapping speech better than
            // fitting a new gain to a mixture of two voices on every frame.
            if(sq>n*4&&dot>.65*sq&&dot<1.4*sq&&dot*dot>.12*sq*energy){
                if(energy+sq-2*dot<.006*energy)java.util.Arrays.fill(mic,(short)0);
                else for(int i=0;i<n;i++){
                    int v=(int)Math.round(mic[i]-recentGain*ref[predicted+i]-reflectionGain*ref[reflected+i]);
                    mic[i]=(short)Math.max(-32768,Math.min(32767,v));
                }
                return;
            }
        }
        int candidate=locked?predicted:-1;
        double best=.61;
        for(int start=last;start>=last-span;start-=4){
            float dot=0,sq=0;
            for(int j=0,k=start+3;j<voice.length;j++,k+=4){
                float x=low[k];dot+=x*voice[j];sq+=x*x;
            }
            if(sq<voice.length*16)continue;
            double score=(double)dot*dot/(power*sq);
            if(score>best){candidate=start;best=score;}
        }
        if(candidate<0)return;
        double remaining=energy;
        int first=-1;
        double firstPower=0;
        // A second, weaker reflection may follow the direct path. Avoid
        // fitting unrelated speech by requiring a strong independent match.
        for(int path=0;path<2;path++){
            int reach=path==0?6:FRAME;
            int from=Math.max(last-span,candidate-reach),to=Math.min(last,candidate+reach);
            int match=-1;
            double gain=0,score=path==0?.80:.56;
            for(int start=from;start<=to;start++){
                double dot=0,sq=0;
                for(int i=0;i<n;i++){
                    double x=ref[start+i];dot+=x*mic[i];sq+=x*x;
                }
                if(sq<n*16)continue;
                double similarity=dot*dot/(remaining*sq);
                if(similarity>score){score=similarity;gain=dot/sq;match=start;}
            }
            if(match<0||Math.abs(gain)>4)return;
            double adjust=0;
            if(path==0){
                first=match;
                expected=head-(last-match);
                recentGain=gain;reflectionGain=0;reflectionOffset=0;
                for(int i=0;i<n;i++)firstPower+=(double)ref[first+i]*ref[first+i];
            }else{
                // Fit the reflection jointly with the original path. Subtract
                // only its component orthogonal to the first reference.
                double cross=0,sq=0;
                for(int i=0;i<n;i++){
                    double x=ref[match+i];cross+=x*ref[first+i];sq+=x*x;
                }
                double orthogonal=1-cross*cross/(sq*firstPower);
                if(orthogonal<.1)return;
                gain/=orthogonal;
                adjust=gain*cross/firstPower;
                recentGain-=adjust;reflectionGain=gain;reflectionOffset=match-first;
            }
            remaining=0;
            for(int i=0;i<n;i++){
                int v=(int)Math.round(mic[i]-gain*ref[match+i]+adjust*ref[first+i]);
                mic[i]=(short)Math.max(-32768,Math.min(32767,v));
                remaining+=(double)mic[i]*mic[i];
            }
            if(remaining<energy*.006||remaining<n*4){
                java.util.Arrays.fill(mic,0,n,(short)0);
                return;
            }
            candidate=match;
        }
    }
}
