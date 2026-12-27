package io.akeyo.genie.qa;

import android.app.Activity;
import android.graphics.*;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
public final class MacPhotoViewer extends Activity {
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        Bitmap photo=MacPhotos.take(this);
        if(photo==null){finish();return;}
        FrameLayout frame=new FrameLayout(this);
        frame.setBackgroundColor(0xff101327);
        ImageView view=new ImageView(this);view.setImageBitmap(photo);view.setScaleType(ImageView.ScaleType.FIT_CENTER);
        view.setContentDescription(MacPhotos.l("Photo from your Mac","תמונה מהמק שלך"));
        frame.addView(view,-1,-1);
        TextView close=new TextView(this);close.setText("×");close.setTextSize(28);close.setTextColor(Color.WHITE);close.setGravity(Gravity.CENTER);
        close.setContentDescription(MacPhotos.l("Close","סגירה"));close.setOnClickListener(v->finish());
        int size=(int)(56*getResources().getDisplayMetrics().density);
        frame.addView(close,new FrameLayout.LayoutParams(size,size,Gravity.TOP|Gravity.END));
        setContentView(frame);
    }
}
