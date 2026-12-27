package io.akeyo.genie.qa;

import android.content.Context;
import android.os.Process;
import android.util.Base64;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;
import okhttp3.*;
import org.json.JSONObject;

/** One foreground session. Credentials and microphone PCM stay on the native side. */
final class Realtime extends WebSocketListener {
    private static final OkHttpClient client=new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).pingInterval(15,TimeUnit.SECONDS).build();
    private volatile BiConsumer<String,String> ui;
    private volatile NativeLine visual;
    void setVisual(NativeLine line){visual=line;}
    private final Context context;
    private boolean capturing;
    private boolean external,directAccount,missingRegion;
    private String committedItem="";
    private volatile int playState;
    synchronized void prime(){
        if(stopped||capturing)return;
        capturing=true;
        new Thread(this::microphone,"GenieMic").start();
    }
    synchronized boolean bind(BiConsumer<String,String> events){
        if(stopped)return false;
        ui=events;
        return true;
    }
    private volatile boolean stopped,ready;
    private volatile WebSocket socket;
    private JSONObject session;
    private boolean model,writing,readingStarted;
    private String readTag="",readResponse="";
    // A layout call stays scoped until this foreground session ends. The
    // speaker can still hold samples after the server finishes a response.
    private boolean requested,layoutMode,layoutSpeech;
    private String layoutTag="",layoutResponse="",layoutPlayback="";
    private String heardItem="";
    private static final int POINTER_LIMIT=2048;
    // Match the page's per-session replay guard before cutting hardware audio.
    // Provider item IDs only, never words or samples. Cleared on shutdown.
    private final java.util.Set<String> layoutInputs;
    private int pointerBudget;
    private volatile boolean finishing;
    private final DuplexAudio audio;
    // A rapid close/reopen must not release the new call's communication route.
    private static final Object AUDIO_OWNER=new Object();
    Realtime(Context ctx,float gain,BiConsumer<String,String> ui){
        this(ctx,gain,ui,false);
    }
    Realtime(Context ctx,float gain,BiConsumer<String,String> ui,boolean layout){
        context=ctx;
        layoutMode=layout;
        layoutInputs=layout?new java.util.HashSet<>():null;
        this.ui=ui;
        audio=new DuplexAudio(ctx,gain);
    }
    void volume(float gain){audio.volume(gain);}
    void start(PhoneLink link,boolean externalLine) {
        external=externalLine&&!layoutMode;
        prime();
        new Thread(()->{
            try{
                JSONObject cfg=link.credentials();
                session=cfg.getJSONObject("session");
                String instructions=session.getString("instructions")
                    .replace("Remind once that alarms need the demo open and calendar saves are local.","Calendar saves are local.");
                session.put("instructions",instructions+" This is the installed Android assistant. Never mention a web page, tab or demo needing to stay open. State the actual scheduling status returned by the tool. "
                    +"When using phone_action respond first with just the function call, without any speech or preamble. Use phone_action immediately for open chat / בוא נפתח את הצ׳אט (messages), calendar / קלנדר / קאלנדר / יומן (agenda list, never apps or wishes), and show my alarms / השעונים המעוררים שלי (alarm list, never new). Keep alarm (שעון מעורר) and timer (טיימר) distinct. A relative alarm stays an alarm. לעוד שתי דקות means 120 seconds, never a ten minute preset. Never stop an alert for general feedback or a complaint. Preserve the original words in text. Device time: "+java.time.ZonedDateTime.now());
                Request req=null;
                if(external){
                    // The sealed local session holds the existing Android tool
                    // policy. Do not send a personal login to its provisioned URL.
                    try{req=AssistantLine.direct(context,()->!stopped);}
                    catch(Exception blocked){
                        String reason=blocked.getMessage();
                        if("voice_login".equals(reason)||"voice_runtime".equals(reason)||"voice_plan".equals(reason)
                            ||"voice_storage".equals(reason)||"voice_session".equals(reason))fail(reason);
                        else fail("limit".equals(reason)||"credits".equals(reason)||"subscription".equals(reason)?
                            "voice_limit":"voice_account");
                        return;
                    }
                    directAccount=req!=null;
                    if(!directAccount)DebugStory.event("line_paired");
                }
                if(req==null)req=new Request.Builder().url(cfg.getString("url"))
                    .header("Authorization","Bearer "+cfg.getString("token")).build();
                synchronized(this){if(!stopped)socket=client.newWebSocket(req,this);}
            }catch(Exception e){fail("pair");}
        },"GenieConnect").start();
    }
    synchronized void stop(){
        stopped=true;visual=null;heardItem="";pointerBudget=0;
        if(layoutInputs!=null)layoutInputs.clear();
        if(layoutMode)silence();
        if(socket!=null)socket.cancel();
    }
    private synchronized void fail(String code){
        if(stopped)return;
        if(external&&code.startsWith("voice_"))DebugStory.event(code);
        stop();ui.accept("failure",code);
    }
    @Override public void onFailure(WebSocket ws,Throwable err,Response res){
        fail(res!=null&&(res.code()==401||res.code()==403)?(directAccount?"voice_account":"auth"):
            external&&res!=null&&res.code()==429?"voice_limit":"connection");
    }
    @Override public void onClosing(WebSocket ws,int code,String reason){fail("connection");}
    @Override public void onOpen(WebSocket ws,Response response){
        try{ws.send(new JSONObject().put("type","session.update").put("session",session).toString());}
        catch(Exception e){fail("configuration");}
    }
    private String voiceFailure(JSONObject error){
        String code=error==null?"":error.optString("code");
        if("invalid_api_key".equals(code)||"token_expired".equals(code)||"unauthorized".equals(code))
            return directAccount?"voice_account":"auth";
        if(code.contains("rate_limit")||code.contains("quota"))return "voice_limit";
        if(missingRegion||"missing_compute_residency_info".equals(code)
            ||error!=null&&"missing_compute_residency_info".equals(error.optString("message")))return "voice_region";
        return ready?"voice_reply":"voice_setup";
    }
    @Override public synchronized void onMessage(WebSocket ws,String raw){
        if(stopped)return;
        try {
            JSONObject evt=new JSONObject(raw);
            String type=evt.getString("type");
            if(type.equals("session.created")||type.equals("session.updated")){
                JSONObject info=evt.getJSONObject("session");
                if(info.has("model")){
                    model="gpt-realtime-2.1".equals(info.getString("model"));
                    if(!model){fail("model");return;}
                }
                if(!ready&&type.equals("session.updated")){
                    JSONObject vad=info.getJSONObject("audio").getJSONObject("input").getJSONObject("turn_detection");
                    if(!model||!vad.getString("type").equals("server_vad")||vad.getBoolean("create_response")
                         ||vad.getBoolean("interrupt_response")){fail("configuration");return;}
                    ready=true;ui.accept("J","{\"type\":\"ready\"}");
                }
            }else if(type.equals("error")){
                JSONObject error=evt.getJSONObject("error");
                String code=error.optString("code"),id=error.optString("event_id");
                if(writing&&(id.startsWith("transcriber_")||id.startsWith("writer_")||id.startsWith("read_"))){
                    ui.accept("realtime",raw);
                }else if(!"response_cancel_not_active".equals(code))fail(external&&!writing?voiceFailure(error):"service");
            }else if(ready){
                if(external&&!writing&&!layoutMode){
                    if(type.equals("conversation.item.input_audio_transcription.failed")){
                        if(!committedItem.isEmpty()&&committedItem.equals(inputId(evt)))
                            missingRegion="voice_region".equals(voiceFailure(evt.optJSONObject("error")));
                    }else if(type.equals("input_audio_buffer.speech_started")){
                        committedItem="";missingRegion=false;playState=0;
                    }else if(type.equals("input_audio_buffer.committed")){
                        committedItem=inputId(evt);missingRegion=false;
                        DebugStory.event("line_commit");
                    }else if(type.equals("response.done")){
                        JSONObject response=evt.getJSONObject("response");
                        if("failed".equals(response.optString("status"))){
                            JSONObject details=response.optJSONObject("status_details");
                            fail(voiceFailure(details==null?null:details.optJSONObject("error")));
                            return;
                        }
                        if("completed".equals(response.optString("status"))){committedItem="";missingRegion=false;}
                    }
                }
                if(type.equals("input_audio_buffer.speech_started")){
                    String id=inputId(evt);
                    if(layoutInputs!=null&&!id.isEmpty()&&!layoutInputs.add(id))return;
                    silence();
                    heardItem=id;
                    // The foreground layout entry grants projection for this
                    // call only. Do not buffer words before a scoped request.
                    pointerBudget=heardItem.isEmpty()?0:layoutInputs!=null?POINTER_LIMIT:-1;
                }else if(layoutInputs!=null&&type.equals("input_audio_buffer.committed")){
                    // A host can provide a commit without a speech start.
                    String id=inputId(evt);
                    if(!id.isEmpty())layoutInputs.add(id);
                }
                if(!writing&&type.equals("conversation.item.input_audio_transcription.delta")){
                    Object delta=evt.opt("delta");
                    if(pointerBudget>0&&heardItem.equals(evt.opt("item_id"))&&delta instanceof String){
                        int size=((String)delta).length();
                        if(size>0&&size<=pointerBudget){
                            pointerBudget-=size;
                            ui.accept("realtime",new JSONObject().put("type",type)
                                .put("item_id",heardItem).put("delta",delta).toString());
                        }else pointerBudget=0;
                    }
                    return;
                }
                if((type.equals("conversation.item.input_audio_transcription.completed")||
                    type.equals("conversation.item.input_audio_transcription.failed"))&&heardItem.equals(evt.opt("item_id"))){
                    if(!writing&&type.endsWith(".failed")&&pointerBudget>=0&&!heardItem.isEmpty()){
                        ui.accept("realtime",new JSONObject().put("type",type).put("item_id",heardItem).toString());
                    }
                    heardItem="";
                    pointerBudget=0;
                }
                if(type.equals("response.output_audio.delta")||type.equals("response.audio.delta")){
                    // A cancelled response may still be in flight. During writing
                    // the only audible response is a specifically requested read.
                    if(!requested)return;
                    if(writing&&(readResponse.isEmpty()||!readResponse.equals(evt.optString("response_id"))))return;
                    if(layoutMode&&(layoutPlayback.isEmpty()||layoutResponse.isEmpty()
                            ||!layoutResponse.equals(evt.opt("response_id"))))return;
                    if(!audio.enqueue(Base64.decode(evt.getString("delta"),Base64.DEFAULT))){fail("audio");return;}
                    if(external&&playState==0&&!writing&&!layoutMode)playState=1;
                    if(writing&&!readingStarted){
                        readingStarted=true;
                        ui.accept("realtime",new JSONObject().put("type","read.started").put("tag",readTag).toString());
                    }
                }else if(type.equals("response.output_item.done")){
                    if(!writing)forwardLayoutItem(evt);
                }else if(type.equals("response.created")||type.equals("response.done")){
                    JSONObject response=evt.getJSONObject("response");
                    JSONObject meta=response.optJSONObject("metadata");
                    if(layoutMode&&!layoutTag.isEmpty()&&meta!=null&&layoutTag.equals(meta.opt("layout"))){
                        Object id=response.opt("id");
                        if(type.equals("response.created")){
                            if(layoutResponse.isEmpty()&&id instanceof String&&!((String)id).isEmpty()&&((String)id).length()<=256){
                                layoutResponse=(String)id;
                                if(layoutSpeech){layoutPlayback=layoutTag;audio.arm();}
                            }
                        }else if(layoutResponse.isEmpty()||layoutResponse.equals(id)){
                            if(!"completed".equals(response.opt("status")))silence();
                            // Drain already accepted samples. Late deltas are never accepted.
                            layoutTag=layoutResponse="";
                        }
                    }
                    if(writing&&meta!=null&&meta.has("readback")){
                        if(readTag.isEmpty()||!readTag.equals(meta.optString("readback")))return;
                        if(type.equals("response.created"))readResponse=response.getString("id");
                        else {readResponse="";raw=evt.put("remainingMs",audio.remainingMs()).toString();}
                    }
                    ui.accept("realtime",raw);
                }else if(type.startsWith("input_audio_buffer.")||type.equals("conversation.item.input_audio_transcription.completed")||
                        (writing&&type.startsWith("conversation.item.input_audio_transcription."))){
                    ui.accept("realtime",raw);
                }
            }
        }catch(Exception e){fail("configuration");}
    }
    private static String inputId(JSONObject event){
        Object id=event.opt("item_id");
        return id instanceof String&&((String)id).length()<=256?(String)id:"";
    }
    // Forward a complete display call only within the requested voice turn.
    // Never forward argument fragments, audio, transcripts or unrelated tools.
    private void forwardLayoutItem(JSONObject evt)throws Exception{
        if(layoutResponse.isEmpty()||!layoutResponse.equals(evt.opt("response_id")))return;
        JSONObject item=evt.optJSONObject("item");
        if(item==null||!"function_call".equals(item.opt("type"))||!"completed".equals(item.opt("status")))return;
        String name=item.optString("name");
        if(!"inbox_view".equals(name)&&!"surface_view".equals(name))return;
        JSONObject payload=new JSONObject();
        for(String key:new String[]{"id","type","call_id","status","name","arguments"}){
            Object value=item.opt(key);
            if(!(value instanceof String)||((String)value).length()>(key.equals("arguments")?8192:256))return;
            payload.put(key,value);
        }
        ui.accept("realtime",new JSONObject().put("type","response.output_item.done")
            .put("response_id",layoutResponse).put("item",payload).toString());
    }
    private void silence(){
        layoutTag=layoutResponse=layoutPlayback="";layoutSpeech=false;
        readResponse=readTag="";readingStarted=false;audio.cut();
    }
    // Only change transcription. Preserve the provisioned model, VAD,
    // credentials and voice settings. No phone tools are available to edits.
    private void configureWriter(JSONObject request)throws Exception{
        JSONObject source=request.getJSONObject("session").getJSONObject("audio")
            .getJSONObject("input").getJSONObject("transcription");
        String name=source.getString("model"),lang=source.optString("language");
        boolean stream=name.equals("gpt-realtime-whisper");
        if(!stream&&!name.equals("gpt-4o-transcribe"))return;
        JSONObject transcription=new JSONObject().put("model",name);
        if(stream)transcription.put("delay","minimal");
        if(lang.equals("he")||lang.equals("en"))transcription.put("language",lang);
        JSONObject input=new JSONObject(session.getJSONObject("audio").getJSONObject("input").toString());
        input.put("transcription",transcription);
        JSONObject update=new JSONObject().put("type","realtime")
            .put("audio",new JSONObject().put("input",input));
        if(!writing){writing=true;silence();}
        socket.send(new JSONObject().put("type","session.update").put("event_id",request.getString("event_id"))
            .put("session",update).toString());
    }
    synchronized void control(String text){
        if(!ready||stopped||text.length()>160000)return;
        try{
            JSONObject msg=new JSONObject(text);
            String type=msg.getString("type");
            // Local, opt-in and limited to a single active utterance. This
            // never starts transcription or changes the provider session.
            if(type.equals("watch_layout_targets")){
                if(!writing&&!heardItem.isEmpty()&&heardItem.equals(msg.opt("item_id"))&&pointerBudget<0)
                    pointerBudget=POINTER_LIMIT;
                return;
            }
            if(type.equals("stop_layout_audio")){
                // This is a local playback control, never a service message.
                if(!layoutPlayback.isEmpty()&&layoutPlayback.equals(msg.opt("tag")))silence();
                return;
            }
            if(type.equals("session.update")&&msg.optString("event_id").startsWith("transcriber_")){
                if(layoutMode)return;
                configureWriter(msg);return;
            }
            if(type.equals("finish_writing")&&writing){finishing=true;silence();return;}
            if(type.equals("stop_reading")&&writing){
                if(readTag.equals(msg.optString("tag")))silence();
                return;
            }
            if(type.equals("response.cancel")&&layoutMode)silence();
            if(type.equals("response.create")){
                JSONObject r=msg.getJSONObject("response");
                JSONObject metadata=r.optJSONObject("metadata");
                Object tagValue=metadata==null?null:metadata.opt("layout");
                String layout=tagValue instanceof String?(String)tagValue:"";
                boolean scoped=layout.startsWith("layout-")&&layout.length()>7&&layout.length()<=256;
                if(layoutMode&&!scoped)return;
                if(writing){
                    if(!"none".equals(r.optString("conversation")))return;
                    JSONObject meta=r.getJSONObject("metadata");
                    String tag=msg.getString("event_id");
                    if(tag.startsWith("read_")&&tag.equals(meta.optString("readback"))){
                        if(finishing||r.getJSONArray("tools").length()!=0||!"none".equals(r.optString("tool_choice")))return;
                        readTag=tag;readResponse="";readingStarted=false;audio.arm();
                    }else if(!tag.startsWith("writer_")||!tag.equals(meta.optString("writer"))||
                        r.getJSONArray("tools").length()!=1||
                        !"revise_draft".equals(r.getJSONArray("tools").getJSONObject(0).optString("name")))return;
                }else if(scoped){
                    if(!layoutMode||!layoutPlayback.isEmpty())silence();
                    layoutMode=true;
                    layoutTag=layout;layoutResponse="";
                    // A required tool call is a silent planning step. Only
                    // a matching response.created can open the speaker.
                    String choice=r.optString("tool_choice");
                    org.json.JSONArray modes=r.optJSONArray("output_modalities");
                    layoutSpeech=("auto".equals(choice)||"none".equals(choice))&&
                        (!r.has("output_modalities")||(modes!=null&&modes.length()==1&&"audio".equals(modes.opt(0))));
                }else audio.arm();
                requested=true;
            }
            if(type.equals("response.create")||type.equals("response.cancel")||
                (type.equals("conversation.item.create")&&msg.getJSONObject("item").getString("type").equals("function_call_output")))
                socket.send(text);
        }catch(Exception ignored){}
    }
    private boolean sendMic(byte[] bytes,int offset,int count){
        WebSocket ws=socket;
        return !stopped&&ready&&ws!=null&&ws.queueSize()<=192000&&ws.send(
            "{\"type\":\"input_audio_buffer.append\",\"audio\":\""+
            Base64.encodeToString(bytes,offset,count,Base64.NO_WRAP)+"\"}");
    }
    private void microphone(){
        synchronized(AUDIO_OWNER){
            if(stopped)return;
            try(DuplexAudio path=audio;OpeningAudio opening=new OpeningAudio()){
                OpeningAudio.Sink send=this::sendMic;
                Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
                path.open();
                short[] pcm=new short[EchoFilter.FRAME];
                byte[] frame=new byte[2*pcm.length];
                int tick=0;double speaker=0;
                int silenceLeft=EchoFilter.RATE*8/10;
                while(!stopped){
                    int n=path.read(pcm);
                    if(stopped)return;
                    if(n<=0){fail("mic");return;}
                    // Drain the last phrase through server VAD. Never send speech
                    // captured after Finish, including during the final edit.
                    if(finishing){
                        if(silenceLeft<=0)continue;
                        java.util.Arrays.fill(pcm,(short)0);silenceLeft-=n;
                    }
                    double power=0;
                    for(int i=0;i<n;i++){
                        int sample=pcm[i];power+=sample*sample;
                        frame[2*i]=(byte)sample;frame[2*i+1]=(byte)(sample>>8);
                    }
                    if(playState==1&&path.speakerLevel>0){
                        playState=2;DebugStory.event("line_play");
                    }
                    speaker=Math.max(speaker,path.speakerLevel);
                    if(++tick%2==0){
                        float own=(float)Math.min(1,Math.sqrt(power/n)/3000),reply=(float)Math.min(1,speaker/3000);
                        NativeLine line=visual;
                        if(line!=null)line.meter(own,reply);
                        ui.accept("duplex",own+","+reply);
                        speaker=0;
                    }
                    WebSocket ws=socket;
                    boolean writable=ready&&ws!=null&&ws.queueSize()<128000;
                    if(!opening.push(frame,2*n,writable,send)){fail("connection");return;}
                }
            }catch(Exception e){fail("mic");}
        }
    }
}
