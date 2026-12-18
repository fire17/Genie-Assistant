package io.akeyo.genie.qa;

import java.nio.ByteBuffer;
import java.util.Arrays;

public final class VideoFramesTest {
    static void check(byte[] data,byte... expected){
        if(!Arrays.equals(data,expected))throw new AssertionError(Arrays.toString(data));
    }
    public static void main(String[] args){
        VideoFrames f=new VideoFrames();
        f.configure(ByteBuffer.wrap(new byte[]{0,0,0,1,103}),ByteBuffer.wrap(new byte[]{104}));
        ByteBuffer source=ByteBuffer.wrap(new byte[]{9,0,0,0,2,101,33,7},1,6);
        check(f.frame(source,true),new byte[]{0,0,0,1,103,0,0,0,1,104,0,0,0,1,101,33});
        if(source.position()!=1)throw new AssertionError("mutated buffer");
        check(f.frame(ByteBuffer.wrap(new byte[]{0,0,1,65}),false),new byte[]{0,0,1,65});
        check(f.frame(ByteBuffer.wrap(new byte[]{0,0,0,8,1}),true));
        check(f.frame(ByteBuffer.allocate(0),true));
        check(f.frame(ByteBuffer.wrap(new byte[]{0,0,0,2,13,4,0,0,0,2,12,3}),false),
              new byte[]{0,0,0,1,13,4,0,0,0,1,12,3});
        System.out.println("AVC config, keyframes, Annex B, AVCC, offsets and truncation passed");
    }
}
