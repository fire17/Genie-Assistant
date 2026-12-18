package io.akeyo.genie.qa;

import android.app.PendingIntent;
import android.content.*;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageInstaller.Session;
import android.content.pm.PackageInstaller.SessionParams;
import android.os.Build;
import java.io.*;
import java.util.function.BooleanSupplier;

/** Self-update only. No exported receiver and no activity launch from a status callback. */
public final class UpdateInstaller extends BroadcastReceiver {
    private static final String ACTION=UpdateFeed.PACKAGE+".UPDATE_RESULT";
    private static final String MANUAL="manualVersion",SESSION="installId",UNTIL="installUntil";

    static boolean canAttempt(Context app,UpdateFeed feed,boolean idle){
        return feed.automatic(Build.VERSION.SDK_INT,AppUpdates.enabled(app),
            app.getPackageManager().canRequestPackageInstalls(),idle,AppUpdates.prefs(app).getInt(MANUAL,0));
    }
    static boolean pending(Context app){
        SharedPreferences state=AppUpdates.prefs(app);
        long remaining=state.getLong(UNTIL,0)-System.currentTimeMillis();
        return remaining>0&&remaining<=120_000;
    }

    // Worker thread. The verified cache is private, but also check the actual bytes we stage.
    static int write(Context app,UpdateFeed feed,BooleanSupplier active)throws IOException{
        PackageInstaller installer=app.getPackageManager().getPackageInstaller();
        SessionParams params=new SessionParams(SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(UpdateFeed.PACKAGE);
        params.setSize(feed.bytes);
        params.setRequireUserAction(SessionParams.USER_ACTION_NOT_REQUIRED);
        int id=installer.createSession(params);
        try(Session session=installer.openSession(id);
            InputStream in=new FileInputStream(new File(UpdateProvider.directory(app),feed.name));
            OutputStream out=session.openWrite("base.apk",0,feed.bytes)){
            UpdateFeed.copy(in,out,feed.bytes,feed.sha,active);
            session.fsync(out);
            return id;
        }catch(IOException|RuntimeException failed){
            abandon(app,id);
            throw failed;
        }
    }

    static void abandon(Context app,int id){
        try{app.getPackageManager().getPackageInstaller().abandonSession(id);}
        catch(RuntimeException finished){}
    }

    // One automatic submission per build. A failed or interrupted attempt remains user-installable.
    static boolean submit(Context app,UpdateFeed feed,int id){
        if(id>=0){
            try(Session session=app.getPackageManager().getPackageInstaller().openSession(id)){
                Intent result=new Intent(app,UpdateInstaller.class).setAction(ACTION);
                PendingIntent status=PendingIntent.getBroadcast(app,id,result,
                    PendingIntent.FLAG_MUTABLE|PendingIntent.FLAG_ONE_SHOT|PendingIntent.FLAG_CANCEL_CURRENT);
                AppUpdates.prefs(app).edit().putInt(MANUAL,feed.version).putInt(SESSION,id)
                    .putLong(UNTIL,System.currentTimeMillis()+120_000).apply();
                session.commit(status.getIntentSender());
                return true;
            }catch(IOException|RuntimeException failed){abandon(app,id);}
        }
        AppUpdates.prefs(app).edit().putInt(MANUAL,feed.version).remove(SESSION).remove(UNTIL).apply();
        return false;
    }

    @Override public void onReceive(Context context,Intent result){
        int id=result.getIntExtra(PackageInstaller.EXTRA_SESSION_ID,-1);
        SharedPreferences state=AppUpdates.prefs(context);
        if(!ACTION.equals(result.getAction())||id<0||state.getInt(SESSION,-1)!=id)return;
        int status=result.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        state.edit().remove(SESSION).remove(UNTIL).apply();
        if(status==PackageInstaller.STATUS_SUCCESS)return;
        // Keep the verified cache and manual marker. Use the existing installer button next time
        // the user is idle, never launch a nested intent from the system's pending callback.
        if(status==PackageInstaller.STATUS_PENDING_USER_ACTION)abandon(context,id);
        AppUpdates.retryManual();
    }
}
