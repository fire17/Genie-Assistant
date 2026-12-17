package io.akeyo.genie.qa;

import android.media.*;
import android.media.audiofx.AcousticEchoCanceler;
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
    Realtime(BiConsumer<String,String> ui){this.ui=ui;}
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
                if(type.equals("response.output_audio.delta")||type.equals("response.audio.delta"))
                    ui.accept("audio",evt.getString("delta"));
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
            if(type.equals("response.create")||type.equals("response.cancel")||
                (type.equals("conversation.item.create")&&msg.getJSONObject("item").getString("type").equals("function_call_output")))
                socket.send(text);
        }catch(Exception ignored){}
    }
    private void microphone(){
        AudioRecord recorder=null;
        AcousticEchoCanceler echo=null;
        try{
            int channel=AudioFormat.CHANNEL_IN_MONO, pcm=AudioFormat.ENCODING_PCM_16BIT;
            int size=Math.max(9600,AudioRecord.getMinBufferSize(24000,channel,pcm)*2);
            if(stopped)return;
            recorder=new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,24000,channel,pcm,size);
            if(AcousticEchoCanceler.isAvailable()){
                echo=AcousticEchoCanceler.create(recorder.getAudioSessionId());
                if(echo!=null)echo.setEnabled(true);
            }
            if(stopped)return;
            recorder.startRecording();
            if(recorder.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING){fail("mic");return;}
            byte[] frame=new byte[960];int tick=0;
            while(!stopped){
                int n=recorder.read(frame,0,frame.length);
                if(stopped)return;
                if(n<2){fail("mic");return;}
                if(++tick%3==0){
                    double power=0;
                    for(int i=0;i+1<n;i+=2){int v=(frame[i]&255)|(frame[i+1]<<8);power+=v*v;}
                    ui.accept("level",Double.toString(Math.min(1,Math.sqrt(power*2/n)/3000)));
                }
                if(socket.queueSize()>192000||!socket.send("{\"type\":\"input_audio_buffer.append\",\"audio\":\""+
                    Base64.encodeToString(frame,0,n,Base64.NO_WRAP)+"\"}")){fail("connection");return;}
            }
        }catch(Exception e){fail("mic");}
        finally{
            if(echo!=null)echo.release();
            if(recorder!=null)recorder.release();
        }
    }
}
