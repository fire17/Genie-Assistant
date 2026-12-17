package io.akeyo.genie.qa;

public class VoiceTurnsTest {
    static void expect(String value,String expected){
        if(!java.util.Objects.equals(value,expected))throw new AssertionError(value);
    }
    public static void main(String[] args){
        VoiceTurns g=new VoiceTurns();
        String started="input_audio_buffer.speech_started",stopped="input_audio_buffer.speech_stopped";
        String commit="input_audio_buffer.committed",done="response.done";
        expect(g.step(done,""),null);
        expect(g.step(started,""),null);
        expect(g.step(commit,""),null);
        expect(g.step(stopped,""),null);
        expect(g.step(commit,"first"),VoiceTurns.CREATE);
        expect(g.step(commit,"first"),null);
        expect(g.step(started,""),VoiceTurns.CANCEL);
        if(!g.discard||g.pending)throw new AssertionError();
        expect(g.step(stopped,""),null);
        expect(g.step(commit,"second"),null);
        expect(g.step(done,""),VoiceTurns.CREATE);
        expect(g.step(done,""),null);
        expect(g.step(commit,"second"),null);
        expect(g.step(commit,"third"),VoiceTurns.CREATE);
        if(g.discard||!g.active)throw new AssertionError();
    }
}
