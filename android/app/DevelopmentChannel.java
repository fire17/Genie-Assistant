package io.akeyo.genie.qa;

import android.content.Context;
import java.io.IOException;
import java.io.InputStream;

/** A private APK explicitly includes this asset. Never infer ownership from an account or link. */
final class DevelopmentChannel {
    private static Boolean owner;
    static synchronized boolean ownerBuild(Context app){
        if(owner==null){
            try(InputStream marker=app.getAssets().open("jerry-profile.txt")){
                owner=marker.available()>0;
            }catch(IOException|RuntimeException absent){owner=false;}
        }
        return owner;
    }
}
