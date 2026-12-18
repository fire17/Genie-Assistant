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
    private static final String RETRIED="retryVersion",RETRY_AT="retryAt";

    static boolean canAttempt(Context app,UpdateFeed feed,boolean idle){
        SharedPreferences state=AppUpdates.prefs(app);
        int manual=state.getInt(MANUAL,0);
        long retry=state.getLong(RETRY_AT,0);
        if(manual==feed.version&&state.getInt(RETRIED,0)==feed.version&&retry>0&&System.currentTimeMillis()>=retry)
            manual=0;
        return feed.automatic(Build.VERSION.SDK_INT,AppUpdates.enabled(app),
            app.getPackageManager().canRequestPackageInstalls(),idle,manual);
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

    // Record the build before committing. A lost callback cannot cause repeated installation attempts.
    static boolean submit(Context app,UpdateFeed feed,int id){
        if(id>=0){
            try(Session session=app.getPackageManager().getPackageInstaller().openSession(id)){
                Intent result=new Intent(app,UpdateInstaller.class).setAction(ACTION);
                PendingIntent status=PendingIntent.getBroadcast(app,id,result,
                    PendingIntent.FLAG_MUTABLE|PendingIntent.FLAG_ONE_SHOT|PendingIntent.FLAG_CANCEL_CURRENT);
                AppUpdates.prefs(app).edit().putInt(MANUAL,feed.version).putInt(SESSION,id).remove(RETRY_AT)
                    .putLong(UNTIL,System.currentTimeMillis()+120_000).apply();
                session.commit(status.getIntentSender());
                return true;
            }catch(IOException|RuntimeException failed){abandon(app,id);}
        }
        AppUpdates.prefs(app).edit().putInt(MANUAL,feed.version).remove(SESSION).remove(UNTIL).remove(RETRY_AT).apply();
        return false;
    }

    @Override public void onReceive(Context context,Intent result){
        if(Intent.ACTION_MY_PACKAGE_REPLACED.equals(result.getAction())){
            AppUpdates.schedule(context);
            UpdateReturn.replaced(context);
            return;
        }
        int id=result.getIntExtra(PackageInstaller.EXTRA_SESSION_ID,-1);
        SharedPreferences state=AppUpdates.prefs(context);
        if(!ACTION.equals(result.getAction())||id<0||state.getInt(SESSION,-1)!=id)return;
        int status=result.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        if(status!=PackageInstaller.STATUS_SUCCESS)UpdateReturn.clear(context);
        int version=state.getInt(MANUAL,0);
        // Only a timeout or storage error earns one later retry during a normal idle check.
        // Missing permission, denial or a pending confirmation always ends this automatic attempt.
        if((status==PackageInstaller.STATUS_FAILURE_TIMEOUT||status==PackageInstaller.STATUS_FAILURE_STORAGE)
            &&version>0&&state.getInt(RETRIED,0)!=version){
            state.edit().remove(SESSION).remove(UNTIL).putInt(RETRIED,version)
                .putLong(RETRY_AT,System.currentTimeMillis()+30*60_000L).apply();
        }else state.edit().remove(SESSION).remove(UNTIL).remove(RETRY_AT).apply();
        // Discard Android's pending session. Never forward a result intent or request UI.
        if(status==PackageInstaller.STATUS_PENDING_USER_ACTION)abandon(context,id);
    }
}
