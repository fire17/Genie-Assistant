package io.akeyo.genie.qa;

import android.content.Intent;
import android.os.Bundle;
import android.service.voice.*;

public final class Sessions extends VoiceInteractionSessionService {
    // The public activity may be opened by other apps, but only this protected
    // service can issue a short-lived, single-use microphone activation.
    private static String ticket;
    private static long issued;
    private static synchronized String issue(){
        issued=android.os.SystemClock.elapsedRealtime();
        return ticket=java.util.UUID.randomUUID().toString();
    }
    static synchronized boolean consume(String value){
        if(ticket==null||!ticket.equals(value))return false;
        ticket=null;return android.os.SystemClock.elapsedRealtime()-issued<15000;
    }
    @Override public VoiceInteractionSession onNewSession(Bundle args) {
        return new VoiceInteractionSession(this) {
            @Override public void onCreate() {
                super.onCreate();
                setUiEnabled(false);
            }
            @Override public void onShow(Bundle args,int flags) {
                super.onShow(args,flags);
                // Don't copy screen data, extras or the caller's intent to the app.
                try {
                    startAssistantActivity(new Intent(Sessions.this,Invocation.class)
                        .putExtra("invocation",issue()).setAction(Intent.ACTION_ASSIST).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } finally { hide(); }
            }
        };
    }
}
