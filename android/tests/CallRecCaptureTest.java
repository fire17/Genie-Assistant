package io.akeyo.genie.qa;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.util.Arrays;

/** No Android runtime, microphone, phone number or recorded calls. */
public final class CallRecCaptureTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static void transitions(){
        CallRecSession s=new CallRecSession(true,42,555);
        check(s.busy()&&!s.begin(556)&&!s.connected(1,50));
        check(s.arm(50)&&!s.begin(557));s.phoneAudioClaimed();
        check(s.phase.equals("armed"));
        check(!s.connected(-1,55)&&s.connected(2,60)&&!s.connected(3,61));
        check(s.begin(5555)&&s.since==5555&&!s.begin(5556));
        s.disconnected(3);check(s.phase.equals("recording"));
        s.disconnected(2);check(s.phase.equals("stopping"));
        check(!s.connected(2,80)&&!s.arm(81));
        s.finish(true,"");check(s.phase.equals("saved")&&!s.busy());
        s.finish(false,"unavailable");check(s.phase.equals("saved"));
        s=new CallRecSession(true,42,555);
        check(s.arm(43)&&!s.connected(2,42+CallRecSession.WAIT_MS));
        s.finish(false,"");check(s.phase.equals("error")&&s.error.equals("timeout"));
        s=new CallRecSession(true,42,555);
        s.stop("");check(!s.arm(44)&&!s.begin(50));
        s.finish(false,"");check(s.phase.equals("idle"));
        s=new CallRecSession(false,42,555);
        check(!s.arm(43)&&s.begin(44));s.stop("notifications");
        s.finish(true,"");check(s.phase.equals("saved")&&s.error.equals("notifications"));
        s=new CallRecSession(false,42,555);
        s.phoneAudioClaimed();check(!s.begin(44));
    }
    private static CallRecSession repeat(){
        CallRecSession s=new CallRecSession(true,true,50,500);
        check(s.arm(51)&&s.connected(1,52)&&s.begin(502));
        return s;
    }
    private static void repeatedCalls(){
        long end=50+8*60*60_000;
        try{new CallRecSession(false,true,50,500);throw new AssertionError();}
        catch(IllegalArgumentException expected){}
        CallRecSession s=repeat();
        String ticket=s.ticket,id=s.id;
        check(s.repeat&&s.remaining(end-5)==5&&!s.expired(end-1)&&s.expired(end));
        check(!s.rearm(true,"",55,505)); // no idle event
        s.disconnected(2);check(s.phase.equals("recording"));
        s.source="vr";s.duration=1034;s.level=46;
        s.disconnected(1);
        check(s.phase.equals("stopping")&&!s.connected(1,65));
        check(s.rearm(true,"",100,550));
        check(s.ticket.equals(ticket)&&!s.id.equals(id)&&s.phase.equals("armed")&&
            s.duration==0&&s.level==0&&s.source.isEmpty()&&s.remaining(end-5)==5);
        check(!s.rearm(true,"",105,555)&&!s.begin(556));
        id=s.id;
        check(s.connected(2,200)&&s.begin(650));
        s.disconnected(1);check(s.phase.equals("recording"));
        s.disconnected(2);
        check(s.rearm(true,"",201,660)&&!s.id.equals(id));
        check(!s.connected(3,end)&&s.error.equals("timeout"));
        // The same stop ticket is valid while finalizing and between calls.
        for(String reason:new String[]{"","permission","notifications","phone","busy"}){
            s=repeat();s.disconnected(1);s.stop(reason);
            check(!s.rearm(true,"",100,550)&&!s.connected(1,102));
            s.finish(true,"");check(!s.busy()&&s.error.equals(reason));
        }
        s=repeat();s.hangup();check(s.rearm(true,"",200,650));s.stop("");
        check(!s.connected(1,201)&&!s.arm(202));
        s=repeat();s.hangup();check(!s.rearm(true,"",end,650));
        s=repeat();s.hangup();check(!s.rearm(false,"",200,650));
        s=repeat();s.hangup();check(!s.rearm(true,"unsupported",200,650));
        s=repeat();check(!s.connected(2,200)&&s.phase.equals("stopping")&&s.error.equals("busy"));
        s.disconnected(1);check(!s.rearm(true,"",201,650));
        s=repeat();s.hangup();s.phoneAudioClaimed();check(!s.rearm(true,"",201,650));
        s=new CallRecSession(true,true,50,500);
        check(s.arm(51));s.phoneAudioClaimed();check(!s.connected(1,52));
        s=new CallRecSession(true,50,500);
        check(s.arm(51)&&s.connected(1,52)&&s.begin(502));s.hangup();
        check(!s.rearm(true,"",200,650));
    }
    private static void persistent(){
        long month=31L*24*3600*1000;
        Object first=new Object(),second=new Object();
        CallRecSession s=CallRecSession.automatic(33,100);
        check(s.persistent&&s.next&&s.repeat&&s.arm(34)&&!s.expired(month));
        String ticket=s.ticket,firstId=s.id;
        s.phoneAudioClaimed();
        check(s.connectWhatsApp(first,"Sample")&&s.begin(123));
        check(!s.connected(1,month)&&!s.connectWhatsApp(second,"Other"));
        s.stopCall(second);s.disconnected(1);
        check(s.recording(first)&&!s.recording(second));
        CallRecSession.Mix firstMix=s.mix;
        check(s.nextPart(month)&&!s.id.equals(firstId)&&s.mix==firstMix&&s.recording(first));
        s.stopCall(first);
        check(!s.nextPart(month+1)&&s.rearm(true,"",month,300)&&s.mix==null&&s.title.isEmpty());
        check(s.connected(7,month)&&s.begin(302)&&!s.recording(first));
        s.stopCall(first);s.disconnected(2);check(s.phase.equals("recording"));
        s.disconnected(7);check(s.rearm(false,"short",month+1,303));
        check(s.ticket.equals(ticket)&&s.connected(2,month+2)&&s.begin(304));
        s.phoneAudioClaimed();check(s.rearm(false,"unsupported",month+3,305));
        check(s.connectWhatsApp(second,"Second")&&s.begin(306)&&s.mix!=firstMix);
        s.stopCall(first);check(s.recording(second));
        s.stopCall(second);s.stop("");
        check(!s.rearm(true,"",month+4,308)&&!s.connectWhatsApp(first,""));
        check(!s.connected(7,month+5));
        // A restored process starts with a fresh stop ticket, never an old
        // call, playback lease or audio buffer.
        CallRecSession restored=CallRecSession.automatic(2,month);
        check(restored.arm(3)&&restored.mix==null&&!restored.ticket.equals(ticket));
        check(restored.connected(1,month)&&restored.begin(402));
        restored.stop("permission");check(!restored.rearm(false,"",month,411));
        for(int i=0;i<500;i++){
            if(i==0){s=CallRecSession.automatic(0,0);check(s.arm(1));}
            if(i%2==0)check(s.connectWhatsApp(first,"Test"));
            else check(s.connected(i,month+i));
            check(s.begin(month+i));s.hangup();check(s.rearm(true,"",month+i,month+i));
            check(s.mix==null&&s.source.isEmpty()&&s.title.isEmpty()&&s.phase.equals("armed"));
        }
    }
    static void callFrames(){
        Object call=new Object(),other=new Object();
        CallRecSession s=new CallRecSession(false,0,0);
        CallRecSession.Mix m=s.mix=new CallRecSession.Mix(call);
        int n=CallRecSession.Mix.SIZE;
        byte[] up=new byte[11+n],down=new byte[2*n],out=new byte[n];
        Arrays.fill(up,(byte)12);
        ByteBuffer b=ByteBuffer.wrap(up).order(ByteOrder.LITTLE_ENDIAN);
        b.putShort(11,(short)25600).putShort(13,(short)-25000);
        ByteBuffer.wrap(down).order(ByteOrder.LITTLE_ENDIAN)
            .putShort(0,(short)20000).putShort(2,(short)-10000).putShort(n,(short)21);
        s.frame(call,up,11,down,false);check(!m.poll(out)); // not yet visible
        check(!s.recording(call)&&s.begin(100));s.stopCall(other);s.phoneAudioClaimed();
        check(s.recording(call)&&!s.recording(other));
        s.frame(other,up,11,down,false);check(!m.poll(out));
        s.frame(call,up,11,down,false);Arrays.fill(down,(byte)66);
        check(m.poll(out)&&CallRecSession.Mix.sample(out,0)==32767&&CallRecSession.Mix.sample(out,2)==-32768);
        s.frame(call,up,11,null,true);
        check(m.poll(out)&&CallRecSession.Mix.sample(out,0)==21);
        for(int i=2;i<n;i++)check(out[i]==0); // no muted microphone bytes
        s.frame(call,up,11,new byte[]{5,0,17},true);check(m.poll(out)&&out[0]==5&&out[2]==0);
        s.frame(call,up,11,null,false);check(m.poll(out)&&CallRecSession.Mix.sample(out,0)==25600);
        for(int i=0;i<13;i++)s.frame(call,up,11,null,false);
        check(m.dropped==1);
        for(int i=0;i<12;i++)check(m.poll(out));
        s.stopCall(call);s.frame(call,up,11,down,false);
        check(s.phase.equals("stopping")&&!s.recording(call)&&!m.poll(out));
        s.finish(false,"unsupported");check(s.mix==null);
        s=new CallRecSession(false,0,0);s.mix=new CallRecSession.Mix(call);
        s.stopCall(call);check(!s.begin(1));
    }
    static void wave()throws IOException{
        File file=File.createTempFile("genie-wave-test-",".part");
        try{
            byte[] block=new byte[3200];
            try(CallRecSession.Wave wave=new CallRecSession.Wave(file)){
                wave.write(block,2);check(wave.finish().equals("short"));
            }
            check(!CallRecSession.Wave.recover(file));
            try(CallRecSession.Wave wave=new CallRecSession.Wave(file)){
                for(int i=0;i<80;i++)wave.write(block,block.length);
                check(wave.flatStart()&&wave.silent()&&wave.duration()==8000&&wave.finish().equals("unsupported"));
            }
            check(!CallRecSession.Wave.recover(file));
            block[1]=(byte)128;
            try(CallRecSession.Wave wave=new CallRecSession.Wave(file)){
                for(int i=0;i<10;i++)wave.write(block,block.length);
                check(wave.duration()==1000&&wave.level==100&&!wave.silent()&&wave.finish().isEmpty());
            }
            ByteBuffer header=ByteBuffer.wrap(Files.readAllBytes(file.toPath())).order(ByteOrder.LITTLE_ENDIAN);
            check(header.capacity()==32044&&header.getInt(4)==32036&&header.getShort(22)==1&&
                header.getInt(24)==16000&&header.getShort(34)==16&&header.getInt(40)==32000);
            try(CallRecSession.Wave wave=new CallRecSession.Wave(file)){
                for(int i=0;i<10;i++)wave.write(block,block.length);
                // Simulate process termination before the header was committed.
            }
            check(CallRecSession.Wave.recover(file));
            check(Arrays.equals(header.array(),Files.readAllBytes(file.toPath())));
        }finally{Files.deleteIfExists(file.toPath());}
    }
    public static void main(String[] args)throws Exception{
        transitions();repeatedCalls();persistent();callFrames();wave();
        System.out.println("CallRec lifecycle, repeated cellular calls, exact call, mute, PCM mix, silence and interrupted WAV recovery passed");
    }
}
