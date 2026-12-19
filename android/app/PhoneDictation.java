package io.akeyo.genie.qa;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.function.BiConsumer;
import java.util.function.BooleanSupplier;
import org.json.JSONObject;

/** Main-thread, foreground-only dictation into an editable draft. Never invoke a
 * network recognizer, send the resulting text, or resume a previous recording. */
final class PhoneDictation {
    private static final int PERMISSION=646;
    private final Activity activity;
    private final BooleanSupplier active;
    private final BiConsumer<Integer,String> reply;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable finishTimeout=()->fail("speech-unavailable");
    private int pending;
    private boolean waiting,paused,finishing;
    private String language,deferred;
    private SpeechRecognizer recognizer;

    PhoneDictation(Activity activity,BooleanSupplier active,BiConsumer<Integer,String> reply){
        this.activity=activity;this.active=active;this.reply=reply;
    }
    private boolean allowed(){
        return activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;
    }
    private void release(){
        main.removeCallbacks(finishTimeout);
        SpeechRecognizer old=recognizer;
        recognizer=null;finishing=false;
        if(old!=null){
            try{old.cancel();}catch(RuntimeException ignored){}
            try{old.destroy();}catch(RuntimeException ignored){}
        }
    }
    private void fail(String reason){
        release();
        if(pending==0)return;
        // The host drops replies while paused. Only retain the reason. Never
        // buffer speech results for a later page or process a late callback.
        if(paused||!active.getAsBoolean()){deferred=reason;return;}
        int id=pending;pending=0;deferred=null;
        reply.accept(id,"{\"error\":\""+reason+"\"}");
    }
    private void result(String text){
        if(paused||!active.getAsBoolean()){cancel();return;}
        if(text==null||text.trim().isEmpty()){fail("speech-empty");return;}
        int id=pending;pending=0;
        release();
        reply.accept(id,"{\"text\":"+JSONObject.quote(text.trim())+"}");
    }
    void begin(int id,String locale){
        if(waiting||paused||!active.getAsBoolean()){
            reply.accept(id,"{\"error\":\"cancelled\"}");return;
        }
        cancel();
        pending=id;language=("he-IL".equalsIgnoreCase(locale)||"he".equalsIgnoreCase(locale))?"he-IL":"en-US";
        try{
            if(Build.VERSION.SDK_INT<31||!SpeechRecognizer.isOnDeviceRecognitionAvailable(activity)){
                fail("speech-unavailable");return;
            }
            if(!allowed()){
                waiting=true;
                activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},PERMISSION);
            }else listen();
        }catch(RuntimeException e){waiting=false;fail("speech-unavailable");}
    }
    private void listen(){
        if(pending==0||paused||waiting||deferred!=null||recognizer!=null||!active.getAsBoolean())return;
        if(!allowed()){fail("speech-denied");return;}
        try{
            final SpeechRecognizer current=SpeechRecognizer.createOnDeviceSpeechRecognizer(activity);
            recognizer=current;
            current.setRecognitionListener(new RecognitionListener(){
                public void onReadyForSpeech(Bundle b){}
                public void onBeginningOfSpeech(){}
                public void onRmsChanged(float level){}
                public void onBufferReceived(byte[] bytes){}
                public void onEndOfSpeech(){if(recognizer==current)expectResult();}
                public void onError(int code){
                    if(recognizer!=current)return;
                    switch(code){
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:fail("speech-denied");break;
                        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                        case SpeechRecognizer.ERROR_NO_MATCH:fail("speech-empty");break;
                        default:fail("speech-unavailable");
                    }
                }
                public void onResults(Bundle b){
                    if(recognizer!=current)return;
                    ArrayList<String> words=b==null?null:b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    result(words==null||words.isEmpty()?null:words.get(0));
                }
                public void onPartialResults(Bundle b){}
                public void onEvent(int type,Bundle b){}
            });
            current.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,language)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1));
        }catch(SecurityException denied){fail("speech-denied");}
        catch(RuntimeException unavailable){fail("speech-unavailable");}
    }
    // Timeout only a missing terminal callback after speech already stopped.
    private void expectResult(){
        if(finishing)return;
        finishing=true;
        main.postDelayed(finishTimeout,10000);
    }
    void finish(){
        if(recognizer==null){cancel();return;}
        if(finishing)return;
        expectResult();
        try{recognizer.stopListening();}catch(RuntimeException e){fail("speech-unavailable");}
    }
    void cancel(){fail("cancelled");}
    void pause(){
        paused=true;
        // Android can pause the Activity for its own permission dialog, before
        // any recognition starts. Never keep an active mic in the background.
        if(!waiting&&deferred==null)cancel();
    }
    void resume(){
        paused=false;
        if(deferred!=null)fail(deferred);
        else listen();
    }
    boolean permission(int code){
        if(code!=PERMISSION)return false;
        if(!waiting)return true;
        waiting=false;
        if(pending==0||deferred!=null)return true;
        if(!allowed())fail("speech-denied");
        else listen();
        return true;
    }
}
