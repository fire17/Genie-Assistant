package io.akeyo.genie.qa;

import android.app.*;
import android.app.role.RoleManager;
import android.content.*;
import android.content.pm.*;
import android.provider.Settings;
import android.service.voice.VoiceInteractionService;
import android.os.*;
import android.speech.*;
import android.view.*;
import android.webkit.*;
import org.json.*;
import java.io.*;
import java.util.*;

public final class Genie extends Activity {
    private WebView web;
    private static boolean invocation(Intent i) {
        return Intent.ACTION_ASSIST.equals(i.getAction()) && Sessions.consume(i.getStringExtra("invocation"));
    }
    private boolean selected(){
        RoleManager r=getSystemService(RoleManager.class);
        return (r.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && r.isRoleHeld(RoleManager.ROLE_ASSISTANT))
            || VoiceInteractionService.isActiveService(this,new ComponentName(this,Assistant.class));
    }
    private void defaults(boolean picker) {
        if(!foreground)return;
        // Some system images immediately dismiss a role request without a chooser.
        // Use the assistant settings screen and leave final selection to the owner.
        String direct=Settings.ACTION_VOICE_INPUT_SETTINGS,apps=Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS;
        for(String action:new String[]{picker?direct:apps,picker?apps:direct,Settings.ACTION_SETTINGS}) {
            try{startActivity(new Intent(action));return;}catch(ActivityNotFoundException|SecurityException ignored){}
        }
        dispatch("defaultsUnavailable","");
    }
    private SpeechRecognizer recognizer;
    private LabPort lab;
    private PhoneLink phone;
    private Realtime live;
    private int epoch;
    private boolean retryMic;
    private boolean loaded, assist, foreground, requesting;
    private final String asset = "https://appassets.androidplatform.net/index.html";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        assist = invocation(getIntent());
        phone=new PhoneLink(this);
        web = new WebView(this);
        web.setBackgroundColor(0x00000000);
        if(Build.HARDWARE.contains("ranchu"))web.setLayerType(View.LAYER_TYPE_SOFTWARE,null);
        web.setOnApplyWindowInsetsListener((v, in) -> {
            v.setPadding(in.getSystemWindowInsetLeft(),in.getSystemWindowInsetTop(),
                         in.getSystemWindowInsetRight(),in.getSystemWindowInsetBottom());
            return in;
        });
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Host(), "GenieHost");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.equals(asset) && req.isForMainFrame()) {
                    try{return new WebResourceResponse("text/html","utf-8",getAssets().open("index.html"));}
                    catch(IOException err){android.util.Log.e("Genie","Missing device UI");}
                }
                if(!req.isForMainFrame() && (url.equals("https://appassets.androidplatform.net/irohman_web.js")
                    ||url.equals("https://appassets.androidplatform.net/irohman_web_bg.wasm"))){
                    try{return new WebResourceResponse(url.endsWith(".js")?"application/javascript":"application/wasm",null,
                            getAssets().open(req.getUrl().getLastPathSegment()));}
                    catch(IOException ignored){}
                }
                String host=req.getUrl().getHost();
                if(!req.isForMainFrame()&&"https".equals(req.getUrl().getScheme())&&host!=null&&
                   (host.endsWith(".iroh.link")||host.endsWith(".iroh.link.")||host.endsWith(".iroh.computer")||host.endsWith(".n0.computer")))return null;
                if (url.startsWith("https://api.open-meteo.com/") ||
                    url.startsWith("https://geocoding-api.open-meteo.com/")) return null;
                return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view,String url) {
                if (!asset.equals(url) || loaded) return;
                android.util.Log.i("Genie","Loaded, hardware="+Build.HARDWARE);
                view.evaluateJavascript("typeof window.deviceEvent", r -> android.util.Log.i("Genie","Device adapter "+r));
                view.setBackgroundColor(0xff0b1122);
                loaded = true;
                if (Build.HARDWARE.contains("ranchu") || Build.HARDWARE.contains("goldfish") || Build.PRODUCT.startsWith("sdk_gphone")) {
                    lab = new LabPort(Genie.this::dispatch);
                    lab.start();
                }
                showAssist();
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onConsoleMessage(ConsoleMessage msg) {
                if (msg.messageLevel()==ConsoleMessage.MessageLevel.ERROR)
                    android.util.Log.w("Genie","script error at line "+msg.lineNumber()+" "+
                            (msg.message().matches(".*(SyntaxError|TypeError|ReferenceError|SecurityError).*")?msg.message().split(":",2)[0]:"runtime"));
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(asset);
    }

    private void dispatch(String type, String data) {
        runOnUiThread(() -> {
            if (loaded) web.evaluateJavascript("window.deviceEvent("+JSONObject.quote(type)+","+JSONObject.quote(data)+")",null);
        });
    }
    private void showAssist() {
        if (loaded && foreground && assist) {assist=false;dispatch("assist","");}
    }
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        assist = invocation(i);
        if (!assist && loaded) dispatch("home","");
        showAssist();
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.deviceBack()", r -> {if (!"true".equals(r)) moveTaskToBack(true);});
    }
    @Override protected void onResume() {
        super.onResume();foreground=true;Assistant.foreground(true);web.onResume();
        if(loaded)dispatch("resume","");
        if(retryMic){retryMic=false;dispatch("permission","yes");}
        showAssist();
    }
    @Override protected void onPause(){
        foreground=false;Assistant.foreground(false);endLive();
        if(loaded && !requesting) dispatch("pause","");
        if(recognizer!=null)recognizer.cancel();
        web.onPause();super.onPause();
    }
    @Override protected void onDestroy() {
        loaded=false;endLive();phone.cancel();
        if(lab!=null)lab.shutdown();
        if(recognizer!=null)recognizer.destroy();
        web.destroy();super.onDestroy();
    }
    private void speech() {
        if(!foreground)return;
        if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            requesting=true;
            requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},7);
            return;
        }
        ComponentName speechProvider=Recognition.provider(this);
        if(speechProvider==null){dispatch("unavailable","");return;}
        if(recognizer!=null)recognizer.destroy();
        recognizer=SpeechRecognizer.createSpeechRecognizer(this,speechProvider);
        recognizer.setRecognitionListener(new RecognitionListener(){
            public void onReadyForSpeech(Bundle b){}
            public void onBeginningOfSpeech(){}
            public void onRmsChanged(float rms){dispatch("level",Float.toString(rms));}
            public void onBufferReceived(byte[] b){}
            public void onEndOfSpeech(){}
            public void onError(int e){dispatch("unavailable","");}
            public void onResults(Bundle b){
                ArrayList<String> a=b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if(a!=null && !a.isEmpty())dispatch("words",a.get(0));else onError(0);
            }
            public void onPartialResults(Bundle b){}
            public void onEvent(int e,Bundle b){}
        });
        Intent i=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        recognizer.startListening(i);
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] grants){
        super.onRequestPermissionsResult(code,names,grants);
        requesting=false;
        if(code==7){
            boolean granted=grants.length>0&&grants[0]==0;
            if(granted&&!foreground)retryMic=true;else dispatch("permission",granted?"yes":"no");
        }
    }
    private void endLive(){
        epoch++;
        if(live!=null){live.stop();live=null;}
    }
    private void beginLive(){
        endLive();
        if(!foreground||!phone.paired())return;
        if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            requesting=true;
            requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},7);
            return;
        }
        int id=epoch;
        live=new Realtime((kind,value)->runOnUiThread(()->{
            if(foreground&&id==epoch)dispatch(kind,value);
        }));
        live.start(phone);
    }

    public final class Host {
        @JavascriptInterface public boolean exportInvite(String line,boolean share){
            if(line==null||!line.matches("GENIE-ASSISTANT [a-f0-9]{64}:[2-9A-HJ-NP-Z]{20}"))return false;
            try{
                ClipData clip=ClipData.newPlainText("Genie Link",line);
                PersistableBundle extras=new PersistableBundle();
                extras.putBoolean("android.content.extra.IS_SENSITIVE",true);
                clip.getDescription().setExtras(extras);
                if(!share){
                    getSystemService(ClipboardManager.class).setPrimaryClip(clip);
                    return true;
                }
                Intent send=new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT,line).putExtra(Intent.EXTRA_TITLE,"Genie Link");
                send.setClipData(clip);
                runOnUiThread(()->{
                    if(!foreground)return;
                    try{startActivity(Intent.createChooser(send,"Share Genie Link"));}
                    catch(ActivityNotFoundException|SecurityException e){dispatch("shareUnavailable","");}
                });
                return true;
            }catch(RuntimeException e){return false;}
        }
        @JavascriptInterface public boolean paired(){return phone.paired();}
        @JavascriptInterface public String requestKey(){return phone.request();}
        @JavascriptInterface public void cancelKey(){phone.cancel();}
        @JavascriptInterface public String challenge(String box){return phone.challenge(box);}
        @JavascriptInterface public boolean install(String sealed){
            if(!phone.install(sealed))return false;
            CompanionLink.share(false);
            CompanionLink.reconnect();
            return true;
        }
        @JavascriptInterface public String linkState(){return CompanionLink.status();}
        @JavascriptInterface public void pauseLink(boolean pause){CompanionLink.pause(pause);}
        @JavascriptInterface public void shareHealth(boolean share){CompanionLink.share(share);}
        @JavascriptInterface public boolean sharingHealth(){return CompanionLink.sharing();}
        @JavascriptInterface public void linkHealth(String state,String fault){CompanionLink.update(state,fault);}
        @JavascriptInterface public void forget(){runOnUiThread(Genie.this::endLive);phone.forget();CompanionLink.reconnect();}
        @JavascriptInterface public void realtime(boolean start){
            runOnUiThread(()->{if(start)beginLive();else endLive();});
        }
        @JavascriptInterface public void control(String data){
            runOnUiThread(()->{if(live!=null)live.control(data);});
        }
        @JavascriptInterface public String lineMode(){return Assistant.mode(Genie.this);}
        @JavascriptInterface public boolean overlayAllowed(){return Settings.canDrawOverlays(Genie.this);}
        @JavascriptInterface public boolean homeAccess(){return Assistant.usage(Genie.this);}
        @JavascriptInterface public void setLineMode(String mode){
            runOnUiThread(()->{Assistant.choose(Genie.this,mode);dispatch("lineChanged","");});
        }
        @JavascriptInterface public void linePermission(boolean overlay){
            runOnUiThread(()->{
                if(!foreground)return;
                String action=overlay?Settings.ACTION_MANAGE_OVERLAY_PERMISSION:Settings.ACTION_USAGE_ACCESS_SETTINGS;
                for(boolean specific:new boolean[]{true,false}){
                    Intent intent=new Intent(action);
                    if(specific)intent.setData(android.net.Uri.parse("package:"+getPackageName()));
                    try{startActivity(intent);return;}
                    catch(ActivityNotFoundException|SecurityException ignored){}
                }
                dispatch("defaultsUnavailable","");
            });
        }
        @JavascriptInterface public boolean selected(){return Genie.this.selected();}
        @JavascriptInterface public void select(boolean picker){runOnUiThread(()->defaults(picker));}
        @JavascriptInterface public void listen(boolean enabled){
            runOnUiThread(()->{if(enabled)speech();else if(recognizer!=null)recognizer.cancel();});
        }
        @JavascriptInterface public void send(String type,String data){
            if(lab!=null)lab.offer(type,data);
        }
    }
}
