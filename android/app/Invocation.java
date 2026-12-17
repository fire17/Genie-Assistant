package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Android's assistant task has a different activity type from the normal app.
 * Keep that task windowless and hand the request to the existing Genie task.
 */
public final class Invocation extends Activity {
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        if(state==null){
            startActivity(new Intent(this,Genie.class).setAction(Intent.ACTION_ASSIST)
                .putExtra("invocation",getIntent().getStringExtra("invocation"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP));
        }
        finish();
    }
}
