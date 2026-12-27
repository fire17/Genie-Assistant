package io.akeyo.genie.qa;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.util.ArrayDeque;
import org.json.*;

/** Own the duplex stream through native start and optional panel attachment.
 * All state transitions, including stop during load, are serialized on main. */
final class VoiceBridge {
    private final Handler main=new Handler(Looper.getMainLooper());
    private final VoiceTurns gate=new VoiceTurns();
    private final ArrayDeque<String[]> backlog=new ArrayDeque<>();
    private final DirectWindow window;
    private final NativeLine line;
    private final Realtime audio;
    private GenieSurface target;
    private boolean stopped,loading,failed;
    private android.widget.Toast notice;
    private void dismissNotice(){
        if(notice!=null){notice.cancel();notice=null;}
    }
    private void connection(boolean restored){
        dismissNotice();
        boolean rtl=window.getLayoutDirection()==android.view.View.LAYOUT_DIRECTION_RTL;
        String text=restored?(rtl?"החיבור חזר. אפשר לדבר.":"Reconnected. You can speak now."):
            (rtl?"מחדשים חיבור. הדיבור מושהה.":"Reconnecting. Voice paused.");
        notice=android.widget.Toast.makeText(window.getContext(),text,android.widget.Toast.LENGTH_SHORT);
        notice.show();
    }
    private int queued;
    private final Runnable watchdog=()->{
        if(!stopped&&!loading){audioTimeout();}
    };
    private void audioTimeout(){
        audio.stop();event("failure","timeout");
    }
    private String levels="0,0",heard="";
    VoiceBridge(Context context,DirectWindow window,NativeLine line,PhoneLink link){
        this.window=window;this.line=line;
        float gain=context.getSharedPreferences("magic.line",0).getFloat("gain",1f);
        java.util.function.BiConsumer<String,String> sink=(kind,value)->main.post(()->event(kind,value));
        Realtime mic=Assistant.takePress();
        audio=mic!=null&&mic.bind(sink)?mic:new Realtime(context,gain,sink);
        main.postDelayed(watchdog,21000);
        window.setKeepScreenOn(true);
        audio.setVisual(line);
        audio.start(link,true);
    }
    void stop(){
        if(stopped)return;
        main.removeCallbacksAndMessages(null);dismissNotice();
        window.setKeepScreenOn(false);
        stopped=true;audio.stop();backlog.clear();target=null;
    }
    private void queue(String kind,String value){
        // Never drop, reorder or replay an action after a slow/failed mount.
        queued+=value.length();
        if(backlog.size()>=96||queued>512*1024){window.cancelCall();return;}
        backlog.add(new String[]{kind,value});
    }
    private void event(String kind,String value){
        if(stopped)return;
        if("lineConnection".equals(kind)){connection("resumed".equals(value));return;}
        if("failure".equals(kind)){dismissNotice();window.setKeepScreenOn(false);}
        if("J".equals(kind)||"failure".equals(kind))main.removeCallbacks(watchdog);
        if("duplex".equals(kind)){
            levels=value;
            if(target!=null)target.forward(audio,kind,value);
            return;
        }
        if(target!=null){target.forward(audio,kind,value);return;}
        if(loading){queue(kind,value);return;}
        if("failure".equals(kind)){
            failed=true;queue(kind,value);mount();return;
        }
        if(!"realtime".equals(kind))return;
        try{
            JSONObject e=new JSONObject(value);
            String type=e.getString("type");
            if("line.reset".equals(type))heard="";
            if("input_audio_buffer.committed".equals(type)&&!gate.turn.equals(e.optString("item_id")))heard="";
            if("conversation.item.input_audio_transcription.completed".equals(type)&&
                !gate.turn.isEmpty()&&gate.turn.equals(e.optString("item_id"))){
                String text=e.optString("transcript");
                if(text.length()<=2048)heard=text;
                return;
            }
            if("response.done".equals(type)){
                JSONArray out=e.getJSONObject("response").optJSONArray("output");
                for(int i=0;out!=null&&i<out.length();i++){
                    if(!"function_call".equals(out.getJSONObject(i).optString("type")))continue;
                    JSONObject state=new JSONObject().put("turn",gate.turn).put("heard",heard).put("active",gate.active)
                        .put("speaking",gate.speaking).put("pending",gate.pending).put("discard",gate.discard);
                    queue("adopt",state.toString());queue(kind,value);
                    if(!stopped)mount();
                    return;
                }
            }
            String request=gate.step(type,e.optString("item_id"));
            if(request!=null)audio.control(request);
        }catch(JSONException malformed){window.cancelCall();}
    }
    private void mount(){
        loading=true;
        window.mountPanel();
        main.postDelayed(()->{if(!stopped&&target==null)window.cancelCall();},10000);
    }
    Realtime attach(GenieSurface surface,float gain){
        if(stopped||!loading||target!=null)return null;
        target=surface;audio.volume(gain);
        if(!failed){
            surface.dispatch("J","{\"type\":\"ready\"}");
            surface.dispatch("duplex",levels);
            surface.dispatch("phase",line.phase());
        }
        for(String[] event:backlog)surface.dispatch(event[0],event[1]);
        backlog.clear();
        return audio;
    }
}
