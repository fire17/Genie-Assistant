package io.akeyo.genie.qa;

import android.content.*;

/** Package replacement only. Neither discovery nor a failed install schedules a retry. */
public final class UpdateInstaller extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent result){
        if(Intent.ACTION_MY_PACKAGE_REPLACED.equals(result.getAction())){
            AppUpdates.schedule(context);
            UpdateReturn.replaced(context);
        }
    }
}
