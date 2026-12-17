package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.*;
import java.nio.file.*;
import java.util.Random;
import static io.akeyo.genie.qa.EchoFilter.*;

/** No phone, microphone, network or real conversations. Optional mono 24k PCM pair. */
public final class EchoFilterTest {
    static short[] clip(String path,int seed)throws IOException{
        if(path!=null){
            byte[] bytes=Files.readAllBytes(Paths.get(path));
            short[] samples=new short[bytes.length/2];
            ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(samples);
            return samples;
        }
        Random random=new Random(seed);
        short[] samples=new short[RATE*3];
        double a=0;
        for(int i=0;i<samples.length;i++){
            a=.86*a+random.nextGaussian()*1900;
            samples[i]=(short)(a*(.7+.29*Math.sin(i*.001+seed)));
        }
        return samples;
    }
    static int at(short[] signal,int i){return i<0?0:signal[i%signal.length];}
    static double db(double power,double base){return 10*Math.log10(Math.max(power,1)/Math.max(base,1));}
    static void trial(short[] speaker,short[] voice,int delay,double leak,double bounce,double person)throws Exception{
        EchoFilter guard=new EchoFilter();
        short[] mic=new short[FRAME],out=new short[FRAME],near=new short[FRAME];
        double before=0,after=0,energy=0,retained=0;
        int duration=RATE*5;
        for(int i=0;i<duration;i+=FRAME){
            for(int j=0;j<FRAME;j++){
                int t=i+j;
                out[j]=(short)at(speaker,t);
                near[j]=(short)(person*at(voice,t));
                int mixed=(int)(leak*at(speaker,t-delay)+bounce*at(speaker,t-delay-89))+near[j];
                mic[j]=(short)Math.min(32767,Math.max(-32768,mixed));
                before+=Math.pow(mic[j]-near[j],2);
                energy+=Math.pow(near[j],2);
            }
            guard.write(out,0,FRAME);
            guard.clean(mic,FRAME,i+FRAME,true);
            for(int j=0;j<FRAME;j++){
                after+=Math.pow(mic[j]-near[j],2);
                retained+=(double)mic[j]*near[j];
            }
        }
        System.out.printf("lag %d near %.2f echo %.2f reflection %.2f",delay,person,leak,bounce);
        if(before>0)System.out.printf(" residual %.2f dB",db(after,before));
        if(energy>0)System.out.printf(" near projection %.2f%%",100*retained/energy);
        System.out.println();
        if(person>0&&retained<.90*energy)throw new AssertionError("near speech lost");
        if(leak!=0&&person==0&&db(after,before)>-20)throw new AssertionError("echo escaped");
        if(leak==0&&after>energy*.01)throw new AssertionError("unrelated speech suppressed");
    }
    public static void main(String[] args)throws Exception{
        short[] far=clip(args.length>0?args[0]:null,11),near=clip(args.length>1?args[1]:null,13);
        for(int delay:new int[]{0,241,1237,3671,7068})trial(far,near,delay,.6,0,0);
        trial(far,near,1351,.48,.12,0);
        trial(far,near,1753,-.5,0,0);
        trial(far,near,2361,.45,.06,.8);
        trial(far,near,1453,0,0,.6);
        EchoFilter guard=new EchoFilter();
        short[] frame=new short[FRAME];
        System.arraycopy(far,RATE,frame,0,FRAME);
        short[] clean=frame.clone();
        guard.write(frame,0,FRAME);
        guard.clean(frame,FRAME,0,false);
        if(!java.util.Arrays.equals(frame,clean))throw new AssertionError("queued future audio");
        guard.flush(0);
        if(guard.level(0,FRAME)!=0)throw new AssertionError("discarded output");
    }
}
