package io.akeyo.genie.qa;

import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.provider.Settings;
import android.view.*;
import java.util.LinkedHashMap;
import java.util.Map;

/** A temporary assistant window. It does not navigate the chat, own a task or start a call. */
final class ToolWindow extends Dialog implements GenieSurface.Overlay {
    private final GenieSurface owner,tools;
    private final Map<Integer,String> pending=new LinkedHashMap<>();
    private boolean loaded,closed;
    ToolWindow(GenieChat chat,GenieSurface owner){
        super(chat,android.R.style.Theme_Material_NoActionBar_TranslucentDecor);
        this.owner=owner;
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window window=getWindow();
        if(Settings.canDrawOverlays(chat))window.setType(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY);
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.setTitle("Genie tools");
        window.setWindowAnimations(0);
        DeviceViewport.edge(window);
        tools=new GenieSurface(getContext(),this);
        setContentView(tools.panels);
        window.setLayout(-1,-1);
    }
    void showTool(int id,String input){
        if(closed||pending.containsKey(id))return;
        pending.put(id,input);
        if(!isShowing()){
            try{
                show();
                getWindow().setLayout(-1,-1);
                tools.resume();
            }catch(RuntimeException blocked){dismiss();return;}
        }
        if(loaded)tools.dispatch("tool",input);
    }
    void ready(){
        if(closed||loaded)return;
        loaded=true;
        for(String input:pending.values())tools.dispatch("tool",input);
    }
    void result(int id,String json){
        if(!closed&&pending.remove(id)!=null)owner.toolResult(id,json);
    }
    @Override public void region(float top,float bottom,boolean panel){}
    @Override public void rendered(){}
    @Override public void onBackPressed(){tools.back(this::dismiss);}
    @Override public void dismiss(){
        if(closed)return;
        closed=true;
        for(int id:pending.keySet())owner.toolResult(id,null);
        pending.clear();
        tools.pause();
        super.dismiss();
        tools.destroy();
        owner.toolsClosed(this);
    }
}
