package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

/** Transparent, non-exported host for the system prompt. No content or launcher task. */
public final class Microphone extends Activity {
    static void ask(Context c,boolean direct){
        c.startActivity(new Intent(c,Microphone.class).putExtra("direct",direct).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
            |Intent.FLAG_ACTIVITY_NO_ANIMATION|Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS));
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        if(state==null)requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},7);
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] grants){
        super.onRequestPermissionsResult(code,names,grants);
        boolean approved=code==7&&grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED;
        boolean direct=getIntent().getBooleanExtra("direct",false);
        finishAndRemoveTask();
        if(approved)new Handler(Looper.getMainLooper()).postDelayed(()->Assistant.invoke(direct),220);
        else Toast.makeText(this,"Allow microphone access to talk to Genie.",Toast.LENGTH_SHORT).show();
    }
}
