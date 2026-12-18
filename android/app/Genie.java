package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Explicit app icon only. Voice invocation stays in the Android assistant window. */
public class Genie extends Activity {
    private GenieSurface surface;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        DeviceViewport.edge(getWindow());
        surface=new GenieSurface(this,null);
        setContentView(surface.panels);
    }
    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);
        if(!(this instanceof GenieChat))surface.home();
    }
    @Override public void onBackPressed(){surface.back(()->moveTaskToBack(true));}
    @Override protected void onResume(){
        super.onResume();Assistant.foreground(true,this instanceof GenieChat);surface.resume();
    }
    @Override protected void onPause(){
        surface.pause();Assistant.foreground(false,false);super.onPause();
    }
    @Override public void onTrimMemory(int level){
        super.onTrimMemory(level);
        if(surface!=null&&level>=TRIM_MEMORY_RUNNING_LOW)surface.trimImages();
    }
    @Override protected void onDestroy(){surface.destroy();super.onDestroy();}
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(surface!=null)surface.chosen(code,result,data);
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] grants){
        super.onRequestPermissionsResult(code,names,grants);
        surface.permission(code,grants);
    }
}
