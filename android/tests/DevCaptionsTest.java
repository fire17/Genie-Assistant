package io.akeyo.genie.qa;

public final class DevCaptionsTest {
    public static void main(String[] args){
        DevCaptions captions=new DevCaptions();
        captions.update("בד",false,5);
        DevCaptions.Line preview=captions.peek(5);
        assert !preview.done&&!captions.ack(preview.id,5);
        captions.update("בדיקה",false,10);
        assert captions.peek(12).seq==2;
        captions.update("בדיקה",true,15);
        captions.update("next",true,20);
        DevCaptions.Line first=captions.peek(23);
        assert first.seq==3&&first.done&&first.id.equals(preview.id)&&first.text.equals("בדיקה");
        assert !captions.ack("wrong",24)&&captions.ack(first.id,25)&&!captions.ack(first.id,26);
        assert captions.peek(27).text.equals("next");
        assert captions.peek(20+DevCaptions.TTL)==null;
        for(int i=0;i<9;i++)captions.update("turn "+i,true,40000+i);
        assert captions.peek(40010).text.equals("turn 1");
        captions.clear();
        assert captions.peek(40011)==null;
        System.out.println("OK preview, final, ordered ACK, replay, timeout, bounds and exit");
    }
}
