package io.akeyo.genie.lab;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Base64;
import android.view.accessibility.AccessibilityNodeInfo;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Pre-session CI guest only. A moving WebView never satisfies uiautomator's idle wait.
 * Read the current visible controls directly, without stopping the app or its animation.
 * No permissions, background service, files, log output or network connection. */
public final class Layout extends Instrumentation {
    private static final String APP="io.akeyo.genie.qa";
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    private static void controls(AccessibilityNodeInfo view,JSONArray rows,int depth) throws JSONException {
        if(view==null||depth>48||rows.length()>=200||!APP.contentEquals(view.getPackageName()==null?"":view.getPackageName()))return;
        if(view.isVisibleToUser()&&!view.isPassword()&&(view.getText()!=null||view.getContentDescription()!=null)){
            Rect box=new Rect();
            view.getBoundsInScreen(box);
            if(!box.isEmpty())rows.put(new JSONObject().put("package",APP)
                .put("text",view.getText()==null?"":view.getText().toString())
                .put("content-desc",view.getContentDescription()==null?"":view.getContentDescription().toString())
                .put("enabled",Boolean.toString(view.isEnabled()))
                .put("clickable",Boolean.toString(view.isClickable()))
                .put("bounds",box.toShortString()));
        }
        for(int i=0;i<view.getChildCount();i++)controls(view.getChild(i),rows,depth+1);
    }
    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            UiAutomation ui=getUiAutomation();
            for(int i=0;i<8;i++){
                SystemClock.sleep(150);
                AccessibilityNodeInfo root=ui.getRootInActiveWindow();
                if(root==null)continue;
                if(!APP.equals(String.valueOf(root.getPackageName())))break;
                JSONArray rows=new JSONArray();
                controls(root,rows,0);
                if(rows.length()>=2){
                    result.putString("layout",Base64.encodeToString(rows.toString().getBytes(StandardCharsets.UTF_8),Base64.NO_WRAP));
                    break;
                }
            }
        }catch(JSONException ignored){}
        finish(0,result);
    }
}
