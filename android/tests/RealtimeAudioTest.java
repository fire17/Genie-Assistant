package io.akeyo.genie.qa;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import okhttp3.WebSocket;
import org.json.JSONObject;
import org.json.JSONArray;

final class PhoneLink {JSONObject credentials(){throw new AssertionError();}}
final class NativeLine {void meter(float a,float b){}}
final class DuplexAudio implements AutoCloseable {
    boolean discard;
    double speakerLevel;
    int queued,accepted;
    DuplexAudio(android.content.Context c,float g){}
    void volume(float g){}
    void open(){throw new AssertionError();}
    int read(short[] pcm){throw new AssertionError();}
    public void close(){}
    void arm(){discard=false;}
    void cut(){discard=true;queued=0;}
    long remainingMs(){return queued;}
    boolean enqueue(byte[] bytes){if(!discard){accepted++;queued++;}return true;}
}

/** Only observed host events and accepted synthetic samples count as outcomes. */
public final class RealtimeAudioTest {
    final List<String> events=new ArrayList<>();
    final WebSocket ws=new WebSocket();
    final Realtime live;
    final DuplexAudio audio;
    static final List<String> errors=new ArrayList<>();
    static void check(boolean ok,String detail){if(!ok)errors.add(detail);}
    static Field field(String name)throws Exception{
        Field f=Realtime.class.getDeclaredField(name);f.setAccessible(true);return f;
    }
    RealtimeAudioTest()throws Exception{this(false);}
    RealtimeAudioTest(boolean layout)throws Exception{
        live=new Realtime(null,1,(k,v)->events.add(k+"/"+v),layout);
        field("socket").set(live,ws);
        audio=(DuplexAudio)field("audio").get(live);
        JSONObject vad=new JSONObject().put("type","server_vad").put("create_response",false).put("interrupt_response",false);
        JSONObject input=new JSONObject().put("turn_detection",vad);
        JSONObject session=new JSONObject().put("model","gpt-realtime-2.1").put("audio",new JSONObject().put("input",input));
        field("session").set(live,session);
        event("session.updated",new JSONObject().put("session",session));
        check(events.get(0).startsWith("J/"),"session failed to start");
    }
    void event(String type,JSONObject fields){live.onMessage(ws,fields.put("type",type).toString());}
    void request(String tag,boolean decide){
        JSONObject r=new JSONObject().put("metadata",new JSONObject().put("layout",tag))
            .put("tool_choice",decide?"required":"none");
        if(decide)r.put("output_modalities",new JSONArray().put("text"));
        live.control(new JSONObject().put("type","response.create").put("response",r).toString());
    }
    void reply(String tag,String id,String status){
        JSONObject response=new JSONObject().put("metadata",new JSONObject().put("layout",tag))
            .put("id",id).put("status",status);
        event(status==null?"response.created":"response.done",new JSONObject().put("response",response));
    }
    void chunk(String id,boolean allowed,String label){
        int n=audio.accepted;
        for(String kind:new String[]{"response.output_audio.delta","response.audio.delta"})
            event(kind,new JSONObject().put("response_id",id).put("delta","AQI="));
        check(audio.accepted==n+(allowed?2:0),label);
    }
    void cut(String tag){
        int sent=ws.sent;
        live.control(new JSONObject().put("type","stop_layout_audio").put("tag",tag).toString());
        check(ws.sent==sent,"local stop escaped to service");
    }
    void scenario(){
        chunk("unsolicited",false,"speech before first request");
        request("layout-plan",true);reply("layout-plan","plan",null);
        chunk("plan",false,"silent planning played audio");
        reply("layout-plan","plan","completed");
        request("layout-a",false);
        chunk("a",false,"speech before response.created");
        reply("layout-a","a",null);
        chunk("a",true,"legitimate answer inaudible");
        live.control("{\"type\":\"response.cancel\"}");
        check(audio.queued==0,"cancel left queued samples");
        chunk("a",false,"cancelled speech leaked");
        reply("layout-a","a","cancelled");
        request("layout-b",false);
        reply("layout-a","a",null);
        chunk("a",false,"old audio after new request");
        reply("layout-b","",null);
        chunk("",false,"empty response identity");
        reply("layout-b","b",null);
        reply("layout-b","other",null);
        reply("layout-b","other","completed");
        chunk("other",false,"second response stole playback");
        chunk(null,false,"unidentified speech");
        chunk("b",true,"valid speech lost after wrong done");
        cut("layout-a");
        check(audio.queued>0,"earlier local choice muted new answer");
        reply("layout-b","b","completed");
        check(audio.queued>0,"successful finish truncated queued speech");
        chunk("b",false,"late audio after finish");
        int before=ws.sent;
        live.control("{\"type\":\"response.create\",\"response\":{\"tool_choice\":\"auto\"}}");
        check(ws.sent==before,"layout session accepted an unscoped request");
        chunk("unowned",false,"unscoped request reopened playback");
        cut("layout-b");
        check(audio.queued==0,"local choice did not mute buffered speech after done");
        request("layout-c",false);reply("layout-c","c",null);
        chunk("c",true,"third response failed");
        event("input_audio_buffer.speech_started",new JSONObject());
        check(audio.queued==0,"barge-in did not flush");
        request("layout-d",false);reply("layout-d","d",null);
        chunk("c",false,"old speech after barge-in");
        chunk("d",true,"recovery after barge-in");
        reply("layout-d","d","failed");
        check(audio.queued==0,"failed response still audible");
        request("layout-e",false);reply("layout-e","e",null);
        chunk("e",true,"next response after failure");
        live.stop();
        check(audio.queued==0,"session closed with remaining speech");
        chunk("e",false,"speech after stop");
        check(events.stream().noneMatch(x->x.startsWith("failure/")),"session failed");
    }
    void ordinary(){
        live.control("{\"type\":\"response.create\",\"response\":{\"tool_choice\":\"auto\"}}");
        chunk("ordinary",true,"normal Android voice affected");
        live.control("{\"type\":\"session.update\",\"event_id\":\"transcriber_1\",\"session\":{\"audio\":{\"input\":{\"transcription\":{\"model\":\"gpt-4o-transcribe\"}}}}}");
        live.control("{\"type\":\"response.create\",\"event_id\":\"read_1\",\"response\":{\"conversation\":\"none\",\"metadata\":{\"readback\":\"read_1\"},\"tools\":[],\"tool_choice\":\"none\"}}");
        event("response.created",new JSONObject("{\"response\":{\"id\":\"read\",\"metadata\":{\"readback\":\"read_1\"}}}"));
        chunk("ordinary",false,"unrelated answer during readback");
        chunk("read",true,"writer readback failed");
        check(events.stream().filter(x->x.contains("read.started")).count()==1,"writer start event");
        live.stop();
    }
    // Android's event dispatch and JS control are asynchronous. Deliver both
    // fragments before the WebView can respond to speech_started.
    void immediatePointer()throws Exception{
        String delta="conversation.item.input_audio_transcription.delta";
        String start="input_audio_buffer.speech_started";
        JSONObject id=new JSONObject().put("item_id","first");
        int sent=ws.sent;
        event(start,id);
        int before=events.size();
        event(delta,new JSONObject().put("item_id","first").put("delta","אתה רואה את שדה החי").put("ignore","fixture-private"));
        event(delta,new JSONObject().put("item_id","first").put("delta","פוש?"));
        check(events.size()==before+2&&events.get(before).contains("שדה החי")&&!events.get(before).contains("fixture-private"),
            "speech prefix lost before the first WebView callback");
        live.control(new JSONObject().put("type","watch_layout_targets").put("item_id","first").toString());
        event("conversation.item.input_audio_transcription.completed",new JSONObject().put("item_id","first").put("transcript","חיפוש"));
        before=events.size();
        event(delta,new JSONObject().put("item_id","first").put("delta","ignored"));
        check(events.size()==before,"partial after completed");
        event(start,new JSONObject().put("item_id","second"));
        before=events.size();
        event(delta,new JSONObject().put("item_id","first").put("delta","ignored"));
        event(delta,new JSONObject().put("item_id","second").put("delta","Search"));
        check(events.size()==before+1&&events.get(before).contains("Search"),"new turn lost or polluted");
        event("conversation.item.input_audio_transcription.failed",new JSONObject().put("item_id","second").put("error","fixture-private"));
        check(events.size()==before+2&&events.get(before+1).contains(".failed")&&!events.get(before+1).contains("fixture-private"),"missing or unsafe reset");
        before=events.size();
        event(delta,new JSONObject().put("item_id","second").put("delta","late"));
        check(events.size()==before,"partial after failure");
        event(start,new JSONObject().put("item_id",""));
        before=events.size();
        event(delta,new JSONObject().put("item_id","").put("delta","ignored"));
        check(events.size()==before,"unspecified utterance");
        event(start,new JSONObject().put("item_id","long"));
        before=events.size();
        event(delta,new JSONObject().put("item_id","long").put("delta",new String(new char[2048]).replace('\0','a')));
        live.control(new JSONObject().put("type","watch_layout_targets").put("item_id","long").toString());
        event(delta,new JSONObject().put("item_id","long").put("delta","b"));
        check(events.size()==before+1,"late opt in reset the limit");
        check(ws.sent==sent,"local permission changed the upstream session");
        live.stop();
        before=events.size();
        event(start,new JSONObject().put("item_id","late"));
        event(delta,new JSONObject().put("item_id","late").put("delta","no"));
        check(events.size()==before,"closed grant delivered a cue");
    }
    void replayedSpeech()throws Exception{
        final String start="input_audio_buffer.speech_started",delta="conversation.item.input_audio_transcription.delta";
        event(start,new JSONObject().put("item_id","original"));
        event(start,new JSONObject().put("item_id","correction"));
        int before=events.size();
        event(start,new JSONObject().put("item_id","original"));
        event(delta,new JSONObject().put("item_id","original").put("delta","old words"));
        event(delta,new JSONObject().put("item_id","correction").put("delta","now"));
        check(events.size()==before+1&&events.get(before).contains("now"),"old start stole the active caption");
        event("conversation.item.input_audio_transcription.completed",new JSONObject().put("item_id","correction").put("transcript","now"));
        event("input_audio_buffer.committed",new JSONObject().put("item_id","correction"));
        request("layout-voice",false);
        reply("layout-voice","spoken",null);
        chunk("spoken",true,"missing first reply");
        int queued=audio.queued;
        event(start,new JSONObject().put("item_id","correction"));
        check(queued>0&&audio.queued==queued,"duplicate start cut the current speech");
        chunk("spoken",true,"duplicate prevented the next audio frame");
        event(start,new JSONObject().put("item_id","new"));
        check(audio.queued==0,"fresh speech failed to interrupt");
        chunk("spoken",false,"old audio leaked after a fresh interruption");
        live.stop();
    }
    void pointer()throws Exception{
        JSONObject id=new JSONObject().put("item_id","fixture");
        event("input_audio_buffer.speech_started",id);
        int before=events.size(),sent=ws.sent;
        String delta="conversation.item.input_audio_transcription.delta";
        event(delta,new JSONObject().put("item_id","fixture").put("delta","no opt in"));
        live.control(new JSONObject().put("type","watch_layout_targets").put("item_id","fixture").toString());
        event(delta,new JSONObject().put("item_id","old").put("delta","stale"));
        check(events.size()==before&&ws.sent==sent,"local pointer crossed speech boundary");
        event(delta,new JSONObject().put("item_id","fixture").put("delta","חיפוש").put("ignore","sensitive"));
        check(events.size()==before+1&&events.get(before).contains("חיפוש")&&!events.get(before).contains("sensitive"),"partial projection");
        event("input_audio_buffer.speech_started",new JSONObject().put("item_id","next"));
        before=events.size();
        event(delta,new JSONObject().put("item_id","fixture").put("delta","late"));
        event(delta,new JSONObject().put("item_id","next").put("delta","not granted"));
        check(events.size()==before,"opt in survived a new turn");
        live.stop();
    }
    public static void main(String[] args)throws Exception{
        new RealtimeAudioTest(true).immediatePointer();
        new RealtimeAudioTest(true).replayedSpeech();
        new RealtimeAudioTest().pointer();
        new RealtimeAudioTest().scenario();
        new RealtimeAudioTest().ordinary();
        if(!errors.isEmpty())throw new AssertionError(errors.toString());
        System.out.println("Realtime audio ownership, interruption, local choice, ordinary voice and readback passed");
    }
}
