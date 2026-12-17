package io.akeyo.genie.qa;

import android.content.Intent;
import android.os.Bundle;
import android.service.voice.*;

public final class Sessions extends VoiceInteractionSessionService {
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
                    startAssistantActivity(new Intent(Sessions.this,Genie.class)
                        .setAction(Intent.ACTION_ASSIST).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } finally { hide(); }
            }
        };
    }
}
