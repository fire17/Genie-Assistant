package io.akeyo.genie.qa;

import java.lang.reflect.Field;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import okhttp3.WebSocket;
import org.json.JSONObject;
import org.json.JSONArray;

final class DebugStory {
    static final List<String> signals=new ArrayList<>();
    static void event(String name){signals.add(name);}
}
final class PhoneProviders {static final String LIMIT="test";}
final class PhoneChatGPT {
    static okhttp3.Request plan;
    static boolean fail;
    static okhttp3.Request lineRequest(android.content.Context c,java.util.function.BooleanSupplier a,
            java.util.function.Predicate<String> allowed)throws java.io.IOException{
        if(fail)throw new java.io.IOException("account");
        return plan;
    }
}
final class PhoneCodex {
    static int attempts;
    static String binding="synthetic";
    static okhttp3.Request plan;
    static okhttp3.Request lineRequest(android.content.Context c,java.util.function.BooleanSupplier a,
            java.util.function.Predicate<String> approved)throws java.io.IOException{
        attempts++;if(plan!=null&&!approved.test(binding))throw new java.io.IOException("account");return plan;
    }
}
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
    static void storage(String tmp)throws Exception{
        Path root=Files.createDirectory(Paths.get(tmp,"private"));
        Path alias=Files.createSymbolicLink(Paths.get(tmp,"app-alias"),root);
        Path home=Files.createDirectories(root.resolve("phone-codex/home"));
        Path file=home.resolve("auth.json");
        JSONObject record=new JSONObject().put("auth_mode","chatgpt").put("OPENAI_API_KEY",JSONObject.NULL)
            .put("tokens",new JSONObject().put("access_token","synthetic-session-for-voice"));
        Files.write(file,record.toString().getBytes(StandardCharsets.UTF_8));
        for(Path base:new Path[]{root,alias})
            check(CodexLineSession.request(base.toFile()).url().equals("https://api.openai.com/v1/realtime?model=gpt-realtime-2.1"),
                "trusted private root alias or wrong endpoint");
        Files.write(file,record.put("auth_mode","ChatGPT").put("OPENAI_API_KEY","").toString().getBytes(StandardCharsets.UTF_8));
        check(CodexLineSession.request(alias.toFile())!=null,"optional empty key field");
        Files.copy(file,root.resolve("elsewhere"));
        Files.copy(file,root.resolve("auth.json"));
        Files.write(file,new byte[131073]);
        try{CodexLineSession.request(alias.toFile());errors.add("oversize accepted");}
        catch(java.io.IOException e){check("voice_storage".equals(e.getMessage()),"oversize storage");}
        for(String bad:new String[]{"{}","invalid",record.put("auth_mode","apikey").toString(),
            record.put("auth_mode","chatgpt").put("OPENAI_API_KEY","denied").toString()}){
            Files.write(file,bad.getBytes(StandardCharsets.UTF_8));
            try{CodexLineSession.request(alias.toFile());errors.add("unexpected login accepted");}
            catch(java.io.IOException e){check("voice_session".equals(e.getMessage()),"session error leaked details");}
        }
        Files.delete(file);Files.createSymbolicLink(file,root.resolve("elsewhere"));
        try{CodexLineSession.request(alias.toFile());errors.add("linked record accepted");}
        catch(java.io.IOException e){check("voice_storage".equals(e.getMessage()),"unsafe storage");}
        Files.delete(file);Files.delete(home);Files.createSymbolicLink(home,root);
        try{CodexLineSession.request(alias.toFile());errors.add("linked home accepted");}
        catch(java.io.IOException e){check("voice_storage".equals(e.getMessage()),"unsafe home");}
    }
    static void personalRoute()throws Exception{
        PhoneCodex.attempts=0;
        String url="https://api.openai.com/v1/realtime?model=gpt-realtime-2.1";
        PhoneChatGPT.plan=new okhttp3.Request(url);
        PhoneCodex.plan=new okhttp3.Request(url);
        PhoneChatGPT.fail=true;
        check(new AssistantLine().direct(null,()->true)==PhoneCodex.plan&&PhoneCodex.attempts==1
            &&DebugStory.signals.contains("line_codex"),"prefer connected Codex without opening ChatGPT");
        AssistantLine fixed=new AssistantLine();
        fixed.direct(null,()->true);
        PhoneCodex.binding="unrelated";
        try{fixed.direct(null,()->true);errors.add("changed owner during renewal");}
        catch(java.io.IOException expected){check("account".equals(expected.getMessage()),"failed binding");}
        PhoneCodex.binding="synthetic";
        PhoneCodex.plan=null;
        try{fixed.direct(null,()->true);errors.add("switched accounts on loss of original");}
        catch(java.io.IOException expected){check("account".equals(expected.getMessage()),"unexpected provider");}
        PhoneCodex.plan=PhoneChatGPT.plan;
        int[] checks={0};
        try{new AssistantLine().direct(null,()->++checks[0]==1);errors.add("late call after stop");}
        catch(java.io.IOException expected){check("cancelled".equals(expected.getMessage()),"switched after stop");}
        PhoneChatGPT.fail=false;
        PhoneCodex.plan=new okhttp3.Request(url.replace("api.openai.com","example.invalid"));
        try{new AssistantLine().direct(null,()->true);errors.add("untrusted host");}
        catch(java.io.IOException expected){check("unsafe".equals(expected.getMessage()),"switched after unsafe url");}
        PhoneCodex.plan=null;
        check(new AssistantLine().direct(null,()->true)==PhoneChatGPT.plan&&DebugStory.signals.contains("line_chatgpt"),
            "use approved ChatGPT when Codex is absent");
        PhoneChatGPT.fail=true;
        try{new AssistantLine().direct(null,()->true);errors.add("retried failed account");}
        catch(java.io.IOException expected){check("account".equals(expected.getMessage()),"masked plan error");}
        PhoneChatGPT.fail=false;
        PhoneChatGPT.plan=null;
        check(new AssistantLine().direct(null,()->true)==null,"preserve configured line without either plan");
    }
    void lateError()throws Exception{
        field("external").set(live,true);
        event("input_audio_buffer.committed",new JSONObject().put("item_id","first"));
        event("conversation.item.input_audio_transcription.failed",new JSONObject().put("item_id","first")
            .put("error",new JSONObject().put("code","missing_compute_residency_info")));
        event("response.done",new JSONObject().put("response",new JSONObject().put("status","completed")));
        check(events.stream().noneMatch(x->x.startsWith("failure/")),"transcription alone stopped voice");
        event("input_audio_buffer.committed",new JSONObject().put("item_id","second"));
        event("conversation.item.input_audio_transcription.failed",new JSONObject().put("item_id","first")
            .put("error",new JSONObject().put("code","missing_compute_residency_info")));
        event("response.done",new JSONObject().put("response",new JSONObject().put("status","failed")
            .put("status_details",new JSONObject().put("error",new JSONObject().put("type","server_error")))));
        check(events.contains("failure/voice_reply"),"stale item changed failure reason");
    }
    void lineFailure()throws Exception{
        field("external").set(live,true);
        event("input_audio_buffer.committed",new JSONObject().put("item_id","synthetic"));
        event("conversation.item.input_audio_transcription.failed",new JSONObject().put("item_id","synthetic")
            .put("error",new JSONObject().put("message","missing_compute_residency_info")));
        event("response.done",new JSONObject().put("response",new JSONObject().put("status","failed")
            .put("status_details",new JSONObject().put("error",new JSONObject().put("type","server_error")
            .put("message","private-fixture")))));
        event("error",new JSONObject().put("error",new JSONObject().put("message","private-fixture")));
        check(events.stream().filter(s->s.startsWith("failure/")).count()==1&&events.contains("failure/voice_region"),
            "specific failure lost or delivered twice");
        check(DebugStory.signals.contains("line_commit")&&DebugStory.signals.contains("voice_region")&&
            !events.toString().contains("private-fixture"),"private error or missing diagnostic");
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
    private void tick(long ms)throws Exception{
        java.lang.reflect.Method renew=Realtime.class.getDeclaredMethod("renew",long.class);
        renew.setAccessible(true);renew.invoke(live,ms);
    }
    private WebSocket spare()throws Exception{
        for(int i=0;i<200;i++){
            synchronized(live){
                WebSocket next=(WebSocket)field("spare").get(live);
                if(next!=null)return next;
            }
            Thread.sleep(5);
        }
        throw new AssertionError("no replacement socket");
    }
    private void acknowledge(WebSocket socket)throws Exception{
        live.onOpen(socket,null);
        live.onMessage(socket,new JSONObject().put("type","session.updated")
            .put("session",field("session").get(live)).toString());
    }
    private void personal()throws Exception{
        PhoneCodex.plan=new okhttp3.Request("https://api.openai.com/v1/realtime?model=gpt-realtime-2.1");
        field("external").set(live,true);
        field("directAccount").set(live,true);
    }
    private void rollover()throws Exception{
        personal();
        LineContinuity state=(LineContinuity)field("continuity").get(live);
        long t=java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(System.nanoTime());
        long wall=1234567890000L;
        check(LineContinuity.deadline(new JSONObject().put("expires_at",wall/1000+3600),wall,t)==t+3480000,
            "honor reported expiry with lead");
        state.renewAt=t;
        tick(t);
        WebSocket next=spare();
        event("input_audio_buffer.speech_started",new JSONObject().put("item_id","live"));
        acknowledge(next);
        check(ws.cancelled==0&&next.sent==1,"spare interrupted active user or received speech");
        event("input_audio_buffer.speech_stopped",new JSONObject());
        event("input_audio_buffer.committed",new JSONObject().put("item_id","live"));
        live.control(VoiceTurns.CREATE);
        event("conversation.item.input_audio_transcription.completed",new JSONObject().put("item_id","live").put("transcript","synthetic question"));
        tick(t+5000);
        check(ws.cancelled==0,"renewal during pending reply");
        JSONObject message=new JSONObject().put("type","message").put("role","assistant")
            .put("content",new JSONArray().put(new JSONObject().put("transcript","synthetic reply")));
        event("response.done",new JSONObject().put("response",new JSONObject().put("status","completed")
            .put("output",new JSONArray().put(message))));
        audio.queued=1;tick(t+7000);check(ws.cancelled==0,"renewal during speaker drain");
        audio.queued=0;tick(t+8000);
        check(ws.cancelled==1&&field("socket").get(live)==next&&next.sent==3,"uninterrupted replacement and recent pair");
        check(next.data.get(1).contains("synthetic question")&&next.data.get(2).contains("synthetic reply")
            &&!next.data.toString().contains("response.create"),"warm-up replayed an action or lost roles");
        int before=events.size();
        live.onClosing(ws,1000,"old");live.onFailure(ws,new Exception(),null);
        event("input_audio_buffer.committed",new JSONObject().put("item_id","old"));
        check(events.size()==before,"retired connection still owns call");
        live.onMessage(next,"{\"type\":\"input_audio_buffer.committed\",\"item_id\":\"fresh\"}");
        live.control(VoiceTurns.CREATE);
        check(next.sent==4,"new utterance after renewal was ignored");
        live.onMessage(next,"{\"type\":\"error\",\"error\":{\"code\":\"session_expired\"}}");
        WebSocket replacement=spare();
        check(next.cancelled==1&&!field("ready").getBoolean(live),"expired connection stayed active");
        acknowledge(replacement);
        check(field("ready").getBoolean(live)&&replacement.sent==3,"expiry recovery replayed a pending turn");
        live.onClosing(replacement,1001,"");
        WebSocket cancelled=spare();
        live.stop();acknowledge(cancelled);
        check(cancelled.cancelled==1&&cancelled.sent==0&&!field("ready").getBoolean(live),"resurrected stopped stream");
    }
    private static void days()throws Exception{
        LineContinuity state=new LineContinuity();
        long t=0;
        for(int i=0;i<168;i++){
            t=LineContinuity.deadline(new JSONObject(),0,t);
            state.reset(t);
            state.observe("input_audio_buffer.committed",new JSONObject().put("item_id","id"),t);
            state.requested();
            state.observe("conversation.item.input_audio_transcription.completed",new JSONObject()
                .put("item_id","id").put("transcript","line "+i),t);
            JSONObject item=new JSONObject().put("type","message").put("role","assistant")
                .put("content",new JSONArray().put(new JSONObject().put("transcript","ok")));
            state.observe("response.done",new JSONObject().put("response",new JSONObject().put("status","completed")
                .put("output",new JSONArray().put(item))),t);
            WebSocket fresh=new WebSocket();
            check(state.restore(fresh)&&fresh.sent==2*Math.min(i+1,6),"unbounded memory");
            check(state.idle(t+2000)&&!state.idle(t+10),"quiet point");
        }
        check(t>6L*86400000,"short fake clock");
        state.requested();
        state.observe("response.done",new JSONObject().put("response",new JSONObject().put("status","completed")
            .put("output",new JSONArray().put(new JSONObject().put("type","function_call").put("arguments","private")))),t);
        WebSocket restored=new WebSocket();state.restore(restored);
        check(!state.idle(t+5000)&&!restored.data.toString().contains("private"),"tool result retained or action interrupted");
        state.clear();restored=new WebSocket();state.restore(restored);
        check(restored.sent==0,"call memory retained after clear");
        check(EchoFilter.playbackHead(0xffffffffL,4)==0x100000004L
            &&EchoFilter.playbackHead(0x1ffffffffL,3)==0x200000003L
            &&EchoFilter.playbackHead(500,492)==500,"multi-day audio head");
    }
    public static void main(String[] args)throws Exception{
        days();
        new RealtimeAudioTest().rollover();
        storage(args[0]);
        personalRoute();
        new RealtimeAudioTest().lateError();
        new RealtimeAudioTest().lineFailure();
        new RealtimeAudioTest(true).immediatePointer();
        new RealtimeAudioTest(true).replayedSpeech();
        new RealtimeAudioTest().pointer();
        new RealtimeAudioTest().scenario();
        new RealtimeAudioTest().ordinary();
        if(!errors.isEmpty())throw new AssertionError(errors.toString());
        System.out.println("Realtime audio ownership, interruption, local choice, ordinary voice and readback passed");
    }
}
