package io.akeyo.genie.qa;

import android.Manifest;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.content.pm.PackageManager;
import android.media.*;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Build;
import android.telephony.*;
import android.webkit.*;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;

/** Only installed on the bundled, navigation-locked Genie Chat page. */
final class WhatsApp {
    private static native byte[] exchange(String path,int channel,byte[] input);
    private static final ExecutorService tasks=Executors.newFixedThreadPool(3);
    private final GenieChat host;
    private final WebView web;
    private final String path;
    private boolean destroyed,visible,prompting,dialing,resumeNumber;
    private int pending;
    private volatile int handoff;
    private int heldId;
    private String heldApproval;
    private static final String[] PACKAGES={"com.whatsapp","com.whatsapp.w4b"};
    private JSONObject call;
    private Sound sound;
    private static final int NUMBER=81,MIC=82;
    private static final Set<String> allowed=new HashSet<>(Arrays.asList(
        "state","watchPair","pair","pairQR","cancel","logout","list","thread","media","calls","send","dial","mute","hangup","fav","archive","seen","retry"));
    WhatsApp(GenieChat host,WebView web){
        this.host=host;this.web=web;
        path=new File(host.getNoBackupFilesDir(),"whatsapp").getAbsolutePath();
        web.addJavascriptInterface(this,"GenieWhatsApp");
    }
    private void reply(int id,String result){
        if(!destroyed)web.evaluateJavascript("window.waReply?.("+id+","+JSONObject.quote(result)+")",null);
    }
    private void error(int id){reply(id,"{\"error\":\"cancelled\"}");}
    @JavascriptInterface public void request(int id,String data){
        if(data==null||data.length()>100000)return;
        host.runOnUiThread(()->{
            if(destroyed||!visible){error(id);return;}
            try{
                JSONObject r=new JSONObject(data);
                String op=r.getString("op");
                if("number".equals(op)){
                    if(prompting){error(id);return;}
                    if(granted(Manifest.permission.READ_PHONE_NUMBERS))number(id);
                    else if(r.optBoolean("silent"))reply(id,"{\"phone\":\"\"}");
                    else ask(id,Manifest.permission.READ_PHONE_NUMBERS,NUMBER);
                    return;
                }
                if("openQR".equals(op)||"open".equals(op)){
                    openWhatsApp(id,"openQR".equals(op));return;
                }
                if("pairQR".equals(op)||"pair".equals(op)||"cancel".equals(op)||"logout".equals(op))handoff++;
                if(!allowed.contains(op)){error(id);return;}
                if("send".equals(op)||"dial".equals(op)||"logout".equals(op)){
                    if(prompting){error(id);return;}
                    prompting=true;
                    boolean dial="dial".equals(op),send="send".equals(op);
                    String target=r.optString("jid").split("@")[0].replaceAll("[^0-9-]","");
                    String title=dial?"Call on WhatsApp?":send?"Send on WhatsApp?":"Unlink WhatsApp?";
                    String body=dial||send?
                        target+"\n"+r.optString("name")+(send?"\n\n"+r.optString("text"):""):
                        "Remove this linked device and its synced chats from Genie Chat.";
                    new AlertDialog.Builder(host).setTitle(title).setMessage(body)
                        .setNegativeButton(android.R.string.cancel,(d,w)->{prompting=false;error(id);})
                        .setOnCancelListener(d->{prompting=false;error(id);})
                        .setPositiveButton(dial?"Call":send?"Send":"Unlink",(d,w)->{
                            prompting=false;
                            if(!visible||destroyed){error(id);return;}
                            if(dial&&!granted(Manifest.permission.RECORD_AUDIO)){call=r;ask(id,Manifest.permission.RECORD_AUDIO,MIC);}
                            else run(id,r);
                        }).show();
                }else run(id,r);
            }catch(Exception e){prompting=false;error(id);}
        });
    }
    private void openWhatsApp(int id,boolean qr){
        int ticket=++handoff;
        tasks.execute(()->{
            // Channel 2 never accepts a URL from JavaScript. Only the current
            // local QR may be handed to a package that handles Linked devices.
            Uri link=null;
            if(qr)try{
                String raw=new String(exchange(path,2,new byte[1]),StandardCharsets.UTF_8);
                if(raw.startsWith("https://wa.me/settings/linked_devices#"))link=Uri.parse(raw);
            }catch(LinkageError|RuntimeException ignored){}
            final Uri target=link;
            host.runOnUiThread(()->{
                if(destroyed||!visible||ticket!=handoff||(qr&&target==null)){error(id);return;}
                for(String pkg:PACKAGES){
                    try{
                        Intent i=qr?new Intent(Intent.ACTION_VIEW,target).setPackage(pkg):
                            host.getPackageManager().getLaunchIntentForPackage(pkg);
                        if(i==null)continue;
                        host.startActivity(i);
                        reply(id,"{}");
                        watchApproval(ticket,qr?"qr":"code");
                        return;
                    }catch(RuntimeException ignored){} // Never log the intent or send it to a browser.
                }
                error(id);
            });
        });
    }
    // Android can suspend the WebView while WhatsApp is on top. Keep listening
    // natively only for this handoff, independently of the page's visibility.
    private void watchApproval(int ticket,String phase){
        tasks.execute(()->{
            long until=SystemClock.elapsedRealtime()+180000;
            String request="{\"op\":\"watchPair\",\"phase\":\""+phase+"\"}";
            while(handoff==ticket&&SystemClock.elapsedRealtime()<until){
                try{
                    JSONObject result=new JSONObject(invoke(request));
                    if(result.optBoolean("linked")){
                        host.runOnUiThread(()->{
                            if(ticket!=handoff||visible||destroyed||host.isFinishing())return;
                            handoff++;
                            try{
                                host.startActivity(new Intent(host,GenieChat.class)
                                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP));
                            }catch(RuntimeException ignored){} // Resume normally if Android blocks a foreground switch.
                        });
                        return;
                    }
                    if(!phase.equals(result.optString("phase")))return;
                }catch(Exception ignored){return;}
            }
        });
    }
    private boolean granted(String s){return host.checkSelfPermission(s)==PackageManager.PERMISSION_GRANTED;}
    private void ask(int id,String permission,int code){
        pending=id;prompting=true;host.requestPermissions(new String[]{permission},code);
    }
    boolean permission(int code){
        if(code!=NUMBER&&code!=MIC)return false;
        prompting=false;
        if(code==NUMBER){
            // A permission result may arrive while the activity is paused.
            // Wait for the foreground before the page starts pairing.
            if(visible)number(pending);else resumeNumber=true;
        }
        else if(call!=null&&granted(Manifest.permission.RECORD_AUDIO))run(pending,call);
        else reply(pending,"{\"error\":\"microphone\"}");
        call=null;return true;
    }
    @SuppressWarnings("deprecation")
    private void number(int id){
        String phone="";
        if(granted(Manifest.permission.READ_PHONE_NUMBERS))try{
            TelephonyManager t=host.getSystemService(TelephonyManager.class);
            int sim=SubscriptionManager.getDefaultSmsSubscriptionId();
            if(SubscriptionManager.isValidSubscriptionId(sim))t=t.createForSubscriptionId(sim);
            String n=Build.VERSION.SDK_INT>=33&&SubscriptionManager.isValidSubscriptionId(sim)?
                host.getSystemService(SubscriptionManager.class).getPhoneNumber(sim):t.getLine1Number();
            if(n!=null&&!n.isEmpty()){
                String international=PhoneNumberUtils.formatNumberToE164(n,t.getSimCountryIso().toUpperCase(Locale.ROOT));
                if(international!=null)phone=international;
                else if(n.startsWith("+"))phone=PhoneNumberUtils.normalizeNumber(n);
            }
        }catch(RuntimeException unavailable){}
        reply(id,"{\"phone\":"+JSONObject.quote(phone)+"}");
    }
    private String invoke(String data){
        try{
            System.loadLibrary("geniewa");
            return new String(exchange(path,0,data.getBytes(StandardCharsets.UTF_8)),StandardCharsets.UTF_8);
        }catch(LinkageError|RuntimeException unavailable){return "{\"error\":\"unavailable\"}";}
    }
    private void run(int id,JSONObject r){
        String op=r.optString("op");
        if("dial".equals(op))dialing=true;
        tasks.execute(()->{
            String result=invoke(r.toString());
            host.runOnUiThread(()->{
                if(destroyed){if(op.equals("dial"))hangup();return;}
                if(!visible&&op.equals("watchPair")){
                    // Do not let the success animation finish underneath WhatsApp.
                    try{if(new JSONObject(result).optBoolean("linked")){
                        heldId=id;heldApproval=result;return;
                    }}catch(Exception ignored){}
                }
                if(op.equals("state")||op.equals("dial")||op.equals("hangup")||op.equals("logout")){
                    try{
                        JSONObject response=new JSONObject(result);
                        JSONObject info=response.optJSONObject("call");
                        if(info==null&&!response.has("error")){dialing=false;stopSound();}
                        else if(info!=null&&visible&&"active".equals(info.optString("phase"))&&sound==null){
                            sound=new Sound();sound.start();
                        }else if(info!=null&&!visible)hangup();
                    }catch(Exception ignored){}
                }
                reply(id,result);
            });
        });
    }
    private void stopSound(){if(sound!=null){sound.running=false;sound=null;}}
    private void hangup(){dialing=false;stopSound();tasks.execute(()->invoke("{\"op\":\"hangup\"}"));}
    void resume(){
        visible=true;handoff++;
        if(heldApproval!=null){reply(heldId,heldApproval);heldApproval=null;}
        if(resumeNumber){resumeNumber=false;number(pending);}
    }
    void pause(){visible=false;if(dialing||sound!=null)hangup();}
    void destroy(){destroyed=true;handoff++;heldApproval=null;hangup();web.removeJavascriptInterface("GenieWhatsApp");}

    private final class Sound extends Thread {
        volatile boolean running=true;
        public void run(){
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
            AudioManager manager=host.getSystemService(AudioManager.class);
            int previous=manager.getMode();
            AudioRecord mic=null;AudioTrack speaker=null;AcousticEchoCanceler aec=null;
            AudioAttributes attrs=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
            AudioFocusRequest focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attrs).setOnAudioFocusChangeListener(change->{if(change<0)running=false;}).build();
            try{
                if(manager.requestAudioFocus(focus)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)throw new IllegalStateException();
                manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                int input=AudioFormat.CHANNEL_IN_MONO,output=AudioFormat.CHANNEL_OUT_MONO,pcm=AudioFormat.ENCODING_PCM_16BIT;
                mic=new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,16000,input,pcm,
                    Math.max(7680,AudioRecord.getMinBufferSize(16000,input,pcm)));
                if(AcousticEchoCanceler.isAvailable()){
                    aec=AcousticEchoCanceler.create(mic.getAudioSessionId());if(aec!=null)aec.setEnabled(true);
                }
                speaker=new AudioTrack.Builder().setAudioAttributes(attrs)
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(16000).setChannelMask(output).setEncoding(pcm).build())
                    .setBufferSizeInBytes(Math.max(7680,AudioTrack.getMinBufferSize(16000,output,pcm))).build();
                byte[] frame=new byte[1920];mic.startRecording();speaker.play();
                while(running){
                    int n=0;
                    while(n<frame.length&&running){
                        int count=mic.read(frame,n,frame.length-n);
                        if(count<=0)throw new IllegalStateException();
                        n+=count;
                    }
                    if(!running)break;
                    byte[] out=exchange(path,1,frame);
                    if(out.length>0)speaker.write(out,0,out.length);
                }
            }catch(RuntimeException failure){}
            finally{
                if(aec!=null)aec.release();if(mic!=null)mic.release();if(speaker!=null)speaker.release();
                manager.setMode(previous);manager.abandonAudioFocusRequest(focus);
                host.runOnUiThread(()->{if(sound==this)hangup();});
            }
        }
    }
}
