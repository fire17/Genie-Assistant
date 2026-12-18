package io.akeyo.genie.qa;

/** Distinct launcher task. No incoming intent can choose a recipient or start audio. */
public final class GenieChat extends Genie {
    @Override public void onCreate(android.os.Bundle state){
        super.onCreate(state);
        if(state==null)ChatNotifications.accept(getIntent());
    }
    @Override protected void onNewIntent(android.content.Intent intent){
        super.onNewIntent(intent);
        ChatNotifications.accept(intent);
    }
}
