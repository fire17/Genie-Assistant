package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import java.io.File;
import java.net.URL;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

final class CodexPackage {
    static final String RELEASE="https://github.com/fire17/Genie-Assistant/releases/download/genie-codex/";
    static final String PKG="io.akeyo.genie.codex";
    static boolean supported(){return Arrays.asList(android.os.Build.SUPPORTED_ABIS).contains("arm64-v8a");}
    private static PackageInfo signed(Activity activity) throws Exception {
        PackageManager pm=activity.getPackageManager();
        PackageInfo info=pm.getPackageInfo(PKG,PackageManager.GET_PERMISSIONS|PackageManager.GET_ACTIVITIES|
            PackageManager.GET_RECEIVERS|PackageManager.GET_PROVIDERS|PackageManager.GET_SERVICES);
        if(pm.checkSignatures(activity.getPackageName(),PKG)!=PackageManager.SIGNATURE_MATCH||
            info.applicationInfo==null||!info.applicationInfo.enabled||(info.applicationInfo.flags&ApplicationInfo.FLAG_HAS_CODE)!=0||
            info.activities!=null||info.receivers!=null||info.providers!=null||info.services!=null||info.requestedPermissions!=null)
            throw new SecurityException();
        return info;
    }
    static File executable(Activity activity) {
        try{
            ApplicationInfo info=signed(activity).applicationInfo;
            if(info.nativeLibraryDir==null)return null;
            File path=new File(info.nativeLibraryDir,"libcodex_app_server.so");
            return path.isFile()&&path.canExecute()&&path.equals(path.getCanonicalFile())?path:null;
        }catch(Exception ignored){return null;}
    }
    static long installed(Activity activity) {
        try{return signed(activity).getLongVersionCode();}catch(Exception e){return 0;}
    }
    // Discovery only. Android installs and authenticates the actual package.
    static long latest() throws Exception {
        HttpsURLConnection c=(HttpsURLConnection)new URL(RELEASE+"runtime-version.txt").openConnection();
        c.setConnectTimeout(6500);c.setReadTimeout(6500);
        try(java.io.InputStream in=c.getInputStream()){
            StringBuilder b=new StringBuilder();
            for(int v;(v=in.read())!=-1&&b.length()<40;)b.append((char)v);
            String version=b.toString().trim();
            if(!version.matches("[0-9]{1,4}\\.[0-9]{1,3}\\.[0-9]{1,3}"))return 0;
            long code=0;
            for(String part:version.split("\\."))code=code*1000+Integer.parseInt(part);
            return code;
        }finally{c.disconnect();}
    }
}
