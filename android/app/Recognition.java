package io.akeyo.genie.qa;

import android.content.*;
import android.content.pm.*;
import android.os.*;
import android.speech.*;

/** Android requires an associated recognizer when selecting the interaction service.
 * Only system speech providers may process an unpaired, OS-requested command. */
public final class Recognition extends RecognitionService {
    private SpeechRecognizer delegate;
    private Callback current;
    static ComponentName provider(Context context){
        PackageManager pm=context.getPackageManager();
        Intent service=new Intent(RecognitionService.SERVICE_INTERFACE);
        for(ResolveInfo r:pm.queryIntentServices(service,PackageManager.MATCH_SYSTEM_ONLY)){
            ServiceInfo s=r.serviceInfo;
            if(s!=null&&s.exported&&!context.getPackageName().equals(s.packageName))
                return new ComponentName(s.packageName,s.name);
        }
        return null;
    }
    private interface Result {void deliver(Callback c)throws RemoteException;}
    private void relay(Callback expected,Result result,boolean done){
        if(current!=expected)return;
        try{result.deliver(expected);}catch(RemoteException lost){done=true;}
        if(done)release();
    }
    private void release(){
        current=null;
        if(delegate!=null){delegate.destroy();delegate=null;}
    }
    @Override protected void onStartListening(Intent input,Callback c){
        release();current=c;
        ComponentName target=provider(this);
        if(target==null||checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            relay(c,x->x.error(SpeechRecognizer.ERROR_CLIENT),true);
            return;
        }
        try{
            delegate=SpeechRecognizer.createSpeechRecognizer(this,target);
            delegate.setRecognitionListener(new RecognitionListener(){
                public void onReadyForSpeech(Bundle b){relay(c,x->x.readyForSpeech(b),false);}
                public void onBeginningOfSpeech(){relay(c,x->x.beginningOfSpeech(),false);}
                public void onRmsChanged(float v){relay(c,x->x.rmsChanged(v),false);}
                public void onBufferReceived(byte[] b){}
                public void onEndOfSpeech(){relay(c,x->x.endOfSpeech(),false);}
                public void onError(int code){relay(c,x->x.error(code),true);}
                public void onResults(Bundle b){relay(c,x->x.results(b),true);}
                public void onPartialResults(Bundle b){relay(c,x->x.partialResults(b),false);}
                public void onEvent(int e,Bundle b){}
            });
            Intent clean=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,input.getBooleanExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,false));
            if(input.hasExtra(RecognizerIntent.EXTRA_LANGUAGE))
                clean.putExtra(RecognizerIntent.EXTRA_LANGUAGE,input.getStringExtra(RecognizerIntent.EXTRA_LANGUAGE));
            delegate.startListening(clean);
        }catch(RuntimeException err){relay(c,x->x.error(SpeechRecognizer.ERROR_CLIENT),true);}
    }
    @Override protected void onCancel(Callback c){if(current==c)release();}
    @Override protected void onStopListening(Callback c){if(current==c&&delegate!=null)delegate.stopListening();}
    @Override public void onDestroy(){release();super.onDestroy();}
}
