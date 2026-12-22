package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import java.io.File;
import java.io.IOException;
import java.net.URL;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import javax.net.ssl.HttpsURLConnection;

final class CodexPackage {
    static final String RELEASE="https://github.com/fire17/Genie-Assistant/releases/download/genie-codex/";
    static final String PKG="io.akeyo.genie.codex";
    static final String ASSET="Genie-Codex-arm64.apk";
    static final int FLAGS=PackageManager.GET_PERMISSIONS|PackageManager.GET_ACTIVITIES|
        PackageManager.GET_RECEIVERS|PackageManager.GET_PROVIDERS|PackageManager.GET_SERVICES|
        PackageManager.GET_INSTRUMENTATION|PackageManager.MATCH_DISABLED_COMPONENTS;
    static boolean supported(){return Arrays.asList(android.os.Build.SUPPORTED_ABIS).contains("arm64-v8a");}
    private static boolean empty(Object[] values){return values==null||values.length==0;}
    static boolean runtime(PackageInfo info){
        return info!=null&&PKG.equals(info.packageName)&&info.applicationInfo!=null&&info.applicationInfo.enabled&&
            (info.applicationInfo.flags&ApplicationInfo.FLAG_HAS_CODE)==0&&info.sharedUserId==null&&
            empty(info.activities)&&empty(info.receivers)&&empty(info.providers)&&empty(info.services)&&
            empty(info.instrumentation)&&empty(info.requestedPermissions)&&empty(info.permissions);
    }
    private static PackageInfo signed(Activity activity) throws Exception {
        PackageManager pm=activity.getPackageManager();
        PackageInfo info=pm.getPackageInfo(PKG,FLAGS);
        if(pm.checkSignatures(activity.getPackageName(),PKG)!=PackageManager.SIGNATURE_MATCH||!runtime(info))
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
    // The standalone probe also compiles this class without the app updater.
    static HttpsURLConnection open(boolean apk,BooleanSupplier active)throws IOException{
        URL url=new URL(RELEASE+(apk?ASSET:"runtime-version.txt"));
        for(int redirects=0;redirects<=3;redirects++){
            if(!active.getAsBoolean())throw new java.io.InterruptedIOException();
            if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null||url.getPort()!=-1||
                    !Arrays.asList("github.com","release-assets.githubusercontent.com","objects.githubusercontent.com").contains(url.getHost()))
                throw new IOException();
            HttpsURLConnection c=(HttpsURLConnection)url.openConnection();
            boolean ready=false;
            try{
                c.setInstanceFollowRedirects(false);c.setUseCaches(false);
                c.setConnectTimeout(6500);c.setReadTimeout(apk?15000:6500);
                c.setRequestProperty("Accept-Encoding","identity");
                int status=c.getResponseCode();
                if(status==200){ready=true;return c;}
                if(status!=301&&status!=302&&status!=303&&status!=307&&status!=308)throw new IOException();
                String location=c.getHeaderField("Location");
                if(location==null)throw new IOException();
                url=new URL(url,location);
            }finally{if(!ready)c.disconnect();}
        }
        throw new IOException();
    }
    static long latest() throws IOException {return latest(()->true);}
    static long latest(BooleanSupplier active)throws IOException{
        HttpsURLConnection c=open(false,active);
        try(java.io.InputStream in=c.getInputStream()){
            StringBuilder b=new StringBuilder();
            for(int v;(v=in.read())!=-1;){
                if(!active.getAsBoolean()||b.length()>=40)throw new IOException();
                b.append((char)v);
            }
            String version=b.toString().trim();
            if(!version.matches("[0-9]{1,4}\\.[0-9]{1,3}\\.[0-9]{1,3}"))return 0;
            long code=0;
            for(String part:version.split("\\."))code=code*1000+Integer.parseInt(part);
            return code;
        }finally{c.disconnect();}
    }
}
