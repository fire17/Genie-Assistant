package io.akeyo.genie.qa;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** Synthetic recognition events. No mic, network or sign-in. */
public final class PhoneDictationTest {
    private static int count;
    private static void check(boolean result){
        if(!result)throw new AssertionError("Failed check "+(count+1));
        count++;
    }
    public static void main(String[] args) throws Exception {
        List<String> replies=new ArrayList<>();
        Activity activity=new Activity();
        PhoneDictation voice=new PhoneDictation(activity,()->true,(id,value)->replies.add(id+" "+value));
        voice.begin(1,"en-US");
        Build.VERSION.SDK_INT=31;
        voice.begin(2,"en-US");
        check(activity.code==0&&SpeechRecognizer.last==null);
        check(replies.remove(0).equals("1 {\"error\":\"speech-unavailable\"}"));
        check(replies.remove(0).equals("2 {\"error\":\"speech-unavailable\"}"));

        SpeechRecognizer.available=true;
        voice.begin(3,"he");
        check(!voice.permission(0)&&activity.code!=0&&SpeechRecognizer.last==null);
        voice.pause();
        check(voice.permission(activity.code)&&replies.isEmpty());
        voice.resume();
        check(replies.remove(0).equals("3 {\"error\":\"speech-denied\"}"));
        voice.begin(4,"he-IL");
        voice.pause();
        activity.grant=0;
        check(voice.permission(activity.code)&&SpeechRecognizer.last==null);
        voice.resume();
        SpeechRecognizer first=SpeechRecognizer.last;
        check(first.intent.offline&&first.intent.language.equals("he-IL"));
        first.callback.onPartialResults(new Bundle("don't send"));
        check(replies.isEmpty()&&Handler.timeout==null);
        voice.finish();
        check(first.stopped&&!first.destroyed&&Handler.timeout!=null);
        String message="שלום \"world\"";
        first.callback.onResults(new Bundle(message));
        check(first.destroyed&&Handler.timeout==null);
        check(replies.remove(0).equals("4 {\"text\":"+JSONObject.quote(message)+"}"));

        voice.begin(5,"en-US");
        SpeechRecognizer second=SpeechRecognizer.last;
        check(second!=first&&second.intent.offline&&second.intent.language.equals("en-US"));
        voice.pause();
        check(second.destroyed&&second.cancelled&&replies.isEmpty());
        second.callback.onResults(new Bundle("late"));
        voice.resume();
        check(SpeechRecognizer.last==second&&replies.remove(0).equals("5 {\"error\":\"cancelled\"}"));
        voice.begin(6,"en-US");
        second.callback.onResults(new Bundle("wrong room"));
        check(replies.isEmpty());
        SpeechRecognizer.last.callback.onEndOfSpeech();
        Handler.timeout.run();
        check(Handler.timeout==null&&SpeechRecognizer.last.destroyed);
        check(replies.remove(0).equals("6 {\"error\":\"speech-unavailable\"}"));
        voice.begin(7,"en-US");
        SpeechRecognizer.last.callback.onResults(new Bundle(" "));
        check(replies.remove(0).equals("7 {\"error\":\"speech-empty\"}"));
        voice.cancel();
        check(replies.isEmpty());
        System.out.println("PhoneDictation passed "+count+" lifecycle checks");
    }
}
