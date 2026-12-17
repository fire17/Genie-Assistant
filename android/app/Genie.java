package io.akeyo.genie.qa;

import android.app.*;
import android.app.role.RoleManager;
import android.content.*;
import android.content.pm.*;
import android.provider.Settings;
import android.service.voice.VoiceInteractionService;
import android.os.*;
import android.speech.*;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import org.json.*;
import java.io.*;
import java.util.*;

public final class Genie extends Activity {
    private WebView web;
    private static boolean invocation(Intent i) {
        return Intent.ACTION_ASSIST.equals(i.getAction()) || "android.intent.action.VOICE_ASSIST".equals(i.getAction());
    }
    private boolean selected(){
        RoleManager r=getSystemService(RoleManager.class);
        return (r.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && r.isRoleHeld(RoleManager.ROLE_ASSISTANT))
            || VoiceInteractionService.isActiveService(this,new ComponentName(this,Assistant.class));
    }
    private void defaults(boolean picker) {
        if(!foreground)return;
        RoleManager r=getSystemService(RoleManager.class);
        if(picker && !selected() && r.isRoleAvailable(RoleManager.ROLE_ASSISTANT)){
            try{startActivityForResult(r.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT),5);return;}
            catch(ActivityNotFoundException|SecurityException ignored){}
        }
        for(String action:new String[]{Settings.ACTION_VOICE_INPUT_SETTINGS,Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS,Settings.ACTION_SETTINGS}) {
            try{startActivity(new Intent(action));return;}catch(ActivityNotFoundException|SecurityException ignored){}
        }
        dispatch("defaultsUnavailable","");
    }
    private SpeechRecognizer recognizer;
    private LabPort lab;
    private boolean loaded, assist, foreground, requesting;
    private final String asset = "https://appassets.androidplatform.net/index.html";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        assist = invocation(getIntent());
        web = new WebView(this);
        web.setBackgroundColor(0xff0b1122);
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
                if (url.startsWith("https://api.open-meteo.com/") ||
                    url.startsWith("https://geocoding-api.open-meteo.com/")) return null;
                return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view,String url) {
                if (!asset.equals(url) || loaded) return;
                android.util.Log.i("Genie","Loaded, hardware="+Build.HARDWARE);
                view.evaluateJavascript("typeof window.deviceEvent", r -> android.util.Log.i("Genie","Device adapter "+r));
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
        super.onResume();foreground=true;web.onResume();
        if(loaded)dispatch("resume","");
        showAssist();
    }
    @Override protected void onPause(){
        foreground=false;
        if(loaded && !requesting) dispatch("pause","");
        if(recognizer!=null)recognizer.cancel();
        web.onPause();super.onPause();
    }
    @Override protected void onDestroy() {
        loaded=false;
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
        if(!SpeechRecognizer.isRecognitionAvailable(this)){dispatch("unavailable","");return;}
        if(recognizer!=null)recognizer.destroy();
        recognizer=SpeechRecognizer.createSpeechRecognizer(this);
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
        if(code==7)dispatch("permission",grants.length>0 && grants[0]==0?"yes":"no");
    }

    public final class Host {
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
