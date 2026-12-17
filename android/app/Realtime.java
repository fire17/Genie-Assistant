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
    private final BiConsumer<String,String> ui;
    private volatile boolean stopped,ready;
    private volatile WebSocket socket;
    private JSONObject session;
    private boolean model;
    private final DuplexAudio audio;
    // A rapid close/reopen must not release the new call's communication route.
    private static final Object AUDIO_OWNER=new Object();
    Realtime(Context ctx,float gain,BiConsumer<String,String> ui){
        this.ui=ui;
        audio=new DuplexAudio(ctx,gain);
    }
    void volume(float gain){audio.volume(gain);}
    void start(PhoneLink link) {
        new Thread(()->{
            try{
                JSONObject cfg=link.credentials();
                session=cfg.getJSONObject("session");
                session.put("instructions",session.getString("instructions")+" Device time: "+java.time.ZonedDateTime.now());
                Request req=new Request.Builder().url(cfg.getString("url"))
                    .header("Authorization","Bearer "+cfg.getString("token")).build();
                synchronized(this){if(!stopped)socket=client.newWebSocket(req,this);}
            }catch(Exception e){fail("pair");}
        },"GenieConnect").start();
    }
    synchronized void stop(){
        stopped=true;
        if(socket!=null)socket.cancel();
    }
    private synchronized void fail(String code){
        if(stopped)return;
        stop();ui.accept("failure",code);
    }
    @Override public void onFailure(WebSocket ws,Throwable err,Response res){
        fail(res!=null&&(res.code()==401||res.code()==403)?"auth":"connection");
    }
    @Override public void onClosing(WebSocket ws,int code,String reason){fail("connection");}
    @Override public void onOpen(WebSocket ws,Response response){
        try{ws.send(new JSONObject().put("type","session.update").put("session",session).toString());}
        catch(Exception e){fail("configuration");}
    }
    @Override public void onMessage(WebSocket ws,String raw){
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
                    new Thread(this::microphone,"GenieMic").start();
                }
            }else if(type.equals("error")){
                String code=evt.getJSONObject("error").optString("code");
                if(!"response_cancel_not_active".equals(code))fail("service");
            }else if(ready){
                if(type.equals("input_audio_buffer.speech_started"))audio.cut();
                if(type.equals("response.output_audio.delta")||type.equals("response.audio.delta")){
                    if(!audio.enqueue(Base64.decode(evt.getString("delta"),Base64.DEFAULT)))fail("audio");
                }
                else if(type.equals("response.created")||type.equals("response.done")||type.startsWith("input_audio_buffer."))
                    ui.accept("realtime",raw);
            }
        }catch(Exception e){fail("configuration");}
    }
    void control(String text){
        if(!ready||stopped||text.length()>12000)return;
        try{
            JSONObject msg=new JSONObject(text);
            String type=msg.getString("type");
            if(type.equals("response.create"))audio.arm();
            if(type.equals("response.create")||type.equals("response.cancel")||
                (type.equals("conversation.item.create")&&msg.getJSONObject("item").getString("type").equals("function_call_output")))
                socket.send(text);
        }catch(Exception ignored){}
    }
    private void microphone(){
        synchronized(AUDIO_OWNER){
            if(stopped)return;
            try(DuplexAudio path=audio){
                Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
                path.open();
                short[] pcm=new short[EchoFilter.FRAME];
                byte[] frame=new byte[2*pcm.length];
                int tick=0;double speaker=0;
                while(!stopped){
                    int n=path.read(pcm);
                    if(stopped)return;
                    if(n<=0){fail("mic");return;}
                    double power=0;
                    for(int i=0;i<n;i++){
                        int sample=pcm[i];power+=sample*sample;
                        frame[2*i]=(byte)sample;frame[2*i+1]=(byte)(sample>>8);
                    }
                    speaker=Math.max(speaker,path.speakerLevel);
                    if(++tick%2==0){
                        ui.accept("duplex",Math.min(1,Math.sqrt(power/n)/3000)+","+Math.min(1,speaker/3000));
                        speaker=0;
                    }
                    if(socket.queueSize()>192000||!socket.send("{\"type\":\"input_audio_buffer.append\",\"audio\":\""+
                        Base64.encodeToString(frame,0,2*n,Base64.NO_WRAP)+"\"}")){fail("connection");return;}
                }
            }catch(Exception e){fail("mic");}
        }
    }
}
