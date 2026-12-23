package io.akeyo.genie.qa;

/** One foreground Live grant. Lab clip playback holds capture independently of user intent. */
final class DevLiveAudio {
    private boolean micMuted,voiceMuted,labHold;

    boolean muted(){return micMuted||voiceMuted;}
    boolean listeningOnly(){return micMuted&&!voiceMuted&&!labHold;}
    boolean silenced(){return voiceMuted;}
    void hold(boolean playing){labHold=playing;}
    boolean set(String source,boolean muted){
        if("mic".equals(source))micMuted=muted;
        else if("voice".equals(source))voiceMuted=muted;
        else return false;
        return true;
    }
    String state(){
        return (micMuted?"muted":labHold?"held":"on")+" "+(voiceMuted?"muted":"on");
    }
    void apply(NativeVoiceSession session){
        session.mute(micMuted||labHold);
        session.hush(voiceMuted);
    }
}
