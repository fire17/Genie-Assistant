package io.akeyo.genie.qa;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/** Normalize Android AVC codec buffers for the WhatsApp Annex B transport. */
final class VideoFrames {
    private static final byte[] PREFIX={0,0,0,1};
    private static final int MAX=4<<20;
    private byte[] config=new byte[0];

    void configure(ByteBuffer sps,ByteBuffer pps) {
        if(sps==null)return;
        byte[] a=annex(sps);
        byte[] b=pps==null?new byte[0]:annex(pps);
        if(a.length+b.length>0)config=join(a,b);
    }

    byte[] frame(ByteBuffer raw,boolean key) {
        byte[] accessUnit=annex(raw);
        return key&&accessUnit.length!=0?join(config,accessUnit):accessUnit;
    }

    private static byte[] join(byte[] a,byte[] b) {
        if(a.length==0)return b;
        if(b.length==0)return a;
        if(a.length>MAX-b.length)return new byte[0];
        byte[] bytes=new byte[a.length+b.length];
        System.arraycopy(a,0,bytes,0,a.length);
        System.arraycopy(b,0,bytes,a.length,b.length);
        return bytes;
    }

    private static byte[] annex(ByteBuffer data) {
        ByteBuffer src=data.duplicate();
        if(!src.hasRemaining()||src.remaining()>MAX)return new byte[0];
        byte[] bytes=new byte[src.remaining()];
        src.get(bytes);
        if(bytes.length>=4&&bytes[0]==0&&bytes[1]==0&&
            (bytes[2]==1||bytes[2]==0&&bytes[3]==1))return bytes;
        if(bytes[0]!=0)return join(PREFIX,bytes);
        // Some encoders return length-prefixed AVCC instead. Reject truncated access units.
        ByteBuffer nalus=ByteBuffer.wrap(bytes);
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        while(nalus.hasRemaining()){
            if(nalus.remaining()<4)return new byte[0];
            int n=nalus.getInt();
            if(n<=0||n>nalus.remaining())return new byte[0];
            out.write(PREFIX,0,PREFIX.length);
            out.write(bytes,nalus.position(),n);
            nalus.position(nalus.position()+n);
        }
        return out.toByteArray();
    }
}
