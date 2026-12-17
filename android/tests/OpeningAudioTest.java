package io.akeyo.genie.qa;

import java.util.Arrays;
import java.io.ByteArrayOutputStream;

public class OpeningAudioTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        byte[] frame=new byte[2*EchoFilter.FRAME];
        for(int delay:new int[]{0,1,50,150,500,1050}){
            ByteArrayOutputStream sent=new ByteArrayOutputStream(),source=new ByteArrayOutputStream();
            try(OpeningAudio audio=new OpeningAudio()){
                for(int i=0;i<delay+300;i++){
                    Arrays.fill(frame,(byte)i);
                    int count=i%7==0?222:frame.length;
                    source.write(frame,0,count);
                    boolean connected=i>=delay && i!=delay+3;
                    int before=sent.size();
                    check(audio.push(frame,count,connected,(data,off,n)->{
                        check(n<=12*EchoFilter.FRAME);
                        sent.write(data,off,n);return true;
                    }));
                    if(!connected)check(before==sent.size());
                }
                check(Arrays.equals(sent.toByteArray(),source.toByteArray()));
            }
        }
        OpeningAudio cancelled=new OpeningAudio();
        OpeningAudio.Sink never=(data,off,n)->{throw new AssertionError();};
        for(int i=0;i<1250;i++)check(cancelled.push(frame,frame.length,false,never));
        check(!cancelled.push(frame,frame.length,false,never));
        cancelled.close();
        check(!cancelled.push(frame,frame.length,true,never));
        System.out.println("PCM order intact through 21s delay, partial frames, backpressure, cancellation and overflow");
    }
}
