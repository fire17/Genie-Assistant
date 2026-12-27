package io.akeyo.genie.qa;

/** Before a panel exists, request audio only after a committed utterance.
 * This class never executes an action. A tool result crosses to deviceTurns
 * with the original response and the single, unconsumed turn. */
final class VoiceTurns {
    static final String CREATE="{\"type\":\"response.create\",\"response\":{\"tool_choice\":\"auto\"}}";
    static final String CANCEL="{\"type\":\"response.cancel\"}";
    String turn="";
    boolean active,speaking,pending,discard;
    String step(String type,String id){
        switch(type){
            case "line.reset":
                turn="";active=speaking=pending=discard=false;return null;
            case "input_audio_buffer.speech_started":
                speaking=true;pending=false;discard=true;
                return active?CANCEL:null;
            case "input_audio_buffer.speech_stopped":
                speaking=false;break;
            case "input_audio_buffer.committed":
                if(id.isEmpty()||turn.equals(id))return null;
                turn=id;pending=true;break;
            case "response.done":
                active=false;break;
            default:return null;
        }
        if(!active&&!speaking&&pending){
            active=true;pending=false;discard=false;
            return CREATE;
        }
        return null;
    }
}
