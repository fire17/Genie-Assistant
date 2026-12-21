package io.akeyo.genie.qa;

import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.res.ColorStateList;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.View;
import android.view.Window;
import android.widget.Button;

/** Shared appearance for Genie-owned native prompts. The caller owns every decision. */
final class GenieDialogs {
    private GenieDialogs(){}

    static AlertDialog.Builder builder(Context context){
        return new AlertDialog.Builder(context){
            @Override public AlertDialog create(){
                AlertDialog dialog=super.create();
                style(dialog);
                return dialog;
            }
        };
    }

    // Keep Android's own title, scrollable content, choice controls, IME and button semantics.
    // The standard date and time pickers are also AlertDialogs.
    static void style(AlertDialog dialog){
        float density=dialog.getContext().getResources().getDisplayMetrics().density;
        Window window=dialog.getWindow();
        if(window!=null){
            GradientDrawable panel=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xff223e52,0xff1d2943,0xff2b2644});
            panel.setCornerRadius(24*density);
            panel.setStroke(Math.max(1,Math.round(density)),0x559effea);
            window.setBackgroundDrawable(new InsetDrawable(panel,Math.round(8*density)));
            window.setElevation(16*density);
            window.setDimAmount(0.54f);
        }
        dialog.setOnShowListener(shown->{
            action(dialog.getButton(DialogInterface.BUTTON_NEGATIVE),false,density);
            action(dialog.getButton(DialogInterface.BUTTON_NEUTRAL),false,density);
            action(dialog.getButton(DialogInterface.BUTTON_POSITIVE),true,density);
        });
    }

    private static void action(Button button,boolean primary,float density){
        if(button==null||button.getVisibility()!=View.VISIBLE)return;
        GradientDrawable fill=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
            primary?new int[]{0xff9ef5ee,0xffd4d4ff}:new int[]{0x11adf9ff,0x16d4d4ff});
        fill.setCornerRadius(22*density);
        int gap=Math.round(3*density);
        RippleDrawable touch=new RippleDrawable(ColorStateList.valueOf(primary?0x33132645:0x33adf9ff),fill,null);
        button.setBackground(new InsetDrawable(touch,gap));
        button.setTextColor(new ColorStateList(new int[][]{{-android.R.attr.state_enabled},{}},
            new int[]{primary?0xff62748a:0xff8d9ab5,primary?0xff11223b:0xffb6fbf3}));
        button.setAllCaps(false);
        button.setSingleLine(false);
        button.setEllipsize(null);
        button.setMinHeight(Math.round(48*density));
        int x=Math.round(14*density),y=Math.round(9*density);
        button.setPaddingRelative(x,y,x,y);
    }
}
