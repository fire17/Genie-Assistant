package io.akeyo.genie.qa;

import java.util.ArrayDeque;
import org.json.JSONArray;
import org.json.JSONObject;
import okhttp3.WebSocket;

/** Call-local state. Only completed, spoken exchanges travel to a replacement
 * connection. No audio, action arguments, results or in-flight turns. */
final class LineContinuity {
    private static final long MINUTE=60_000L;
    private final ArrayDeque<String[]> recent=new ArrayDeque<>();
    private String utterance="",heard="",said="";
    private boolean speaking,pending,responding,tool;
    private long quietAfter;
    long renewAt=Long.MAX_VALUE;
    static long deadline(JSONObject info,long wallMs,long now){
        long expires=info.optLong("expires_at",0);
        // An advertised deadline wins. If none is available, prepare during
        // a later quiet interval. This is never a hang-up timer.
        long life=expires>wallMs/1000 && expires<=wallMs/1000+86400*30L?
            expires*1000-wallMs:57*MINUTE;
        return now+Math.max(10_000L,life-Math.min(2*MINUTE,life/5));
    }
    boolean idle(long now){
        return !speaking&&!pending&&!responding&&!tool&&now>=quietAfter;
    }
    void reset(long now){
        speaking=pending=responding=tool=false;
        utterance=heard=said="";
        quietAfter=now+1500;
    }
    void clear(){recent.clear();reset(0);}
    void requested(){responding=true;pending=false;}
    void observe(String type,JSONObject e,long now){
        switch(type){
            case "input_audio_buffer.speech_started":
                speaking=true;
                utterance=heard=said="";pending=false;
                break;
            case "input_audio_buffer.speech_stopped":
                speaking=false;
                break;
            case "input_audio_buffer.committed":
                pending=true;
                utterance=e.optString("item_id");heard=said="";
                break;
            case "conversation.item.input_audio_transcription.completed":
                if(!utterance.isEmpty()&&utterance.equals(e.optString("item_id"))){
                    heard=shortText(e.optString("transcript"));remember();
                }
                break;
            case "response.created":
                responding=true;break;
            case "response.done":
                responding=false;
                JSONObject r=e.optJSONObject("response");
                if(r==null||!"completed".equals(r.optString("status"))||speaking||pending)break;
                tool=false;
                JSONArray items=r.optJSONArray("output");
                for(int i=0;items!=null&&i<items.length();i++){
                    JSONObject item=items.optJSONObject(i);
                    if(item==null)continue;
                    if("function_call".equals(item.optString("type"))){
                        tool=true;
                        utterance=heard=said="";
                        break;
                    }
                    if(!"message".equals(item.optString("type"))||!"assistant".equals(item.optString("role")))continue;
                    JSONArray parts=item.optJSONArray("content");
                    for(int j=0;parts!=null&&j<parts.length();j++){
                        JSONObject part=parts.optJSONObject(j);
                        if(part!=null&&part.has("transcript"))said=shortText(part.optString("transcript"));
                    }
                }
                remember();break;
            default:return;
        }
        quietAfter=now+1500;
    }
    private static String shortText(String s){return s.length()<=1024?s:"";}
    private void remember(){
        if(!heard.isEmpty()&&!said.isEmpty()&&!utterance.isEmpty()&&!tool){
            if(recent.size()==6)recent.removeFirst();
            recent.addLast(new String[]{heard,said});
            utterance=heard=said="";
        }
    }
    boolean restore(WebSocket next)throws Exception{
        for(String[] turn:recent){
            if(!message(next,"user","input_text",turn[0])||
               !message(next,"assistant","output_text",turn[1]))return false;
        }
        return true;
    }
    private static boolean message(WebSocket ws,String role,String type,String text)throws Exception{
        JSONObject part=new JSONObject().put("type",type).put("text",text);
        JSONObject item=new JSONObject().put("type","message").put("role",role)
            .put("content",new JSONArray().put(part));
        return ws.send(new JSONObject().put("type","conversation.item.create").put("item",item).toString());
    }
}
