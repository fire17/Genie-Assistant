package io.akeyo.genie.qa;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import java.io.*;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.function.BooleanSupplier;

/** Worker-only verification and persistence. A cold cache never grants an install. */
final class ReleaseControlClient {
    private static final String PROOF="releasePolicy1",SEED="releaseSeed1";
    private static volatile ReleaseControlClient current;
    private static volatile boolean retryCommit;
    private final ReleaseControl policy;
    private final byte[] seed;
    private ReleaseControlClient(ReleaseControl policy,byte[] seed){this.policy=policy;this.seed=seed;}
    private static long now(){return System.currentTimeMillis()/1000L;}

    static boolean enrolled(Context app){return AppUpdates.prefs(app).contains(PROOF);}
    static void refresh(Context app,BooleanSupplier active)throws Exception{
        if(!AppUpdates.enabled(app)||!active.getAsBoolean())throw new InterruptedIOException();
        SharedPreferences state=AppUpdates.prefs(app);
        String previous=state.getString(PROOF,null);
        ByteArrayOutputStream raw=new ByteArrayOutputStream();
        try{UpdateFeed.fetch("control-v1.bin",raw,ReleaseControl.MAX_WIRE,null,active);}
        catch(UpdateFeed.PolicyMissing replacing){
            // The publisher writes a signed reserve before replacing the primary.
            // Fresh installations must observe restrictions during that gap too.
            try{UpdateFeed.fetch("control-v1-reserve.bin",raw,ReleaseControl.MAX_WIRE,null,active);}
            catch(UpdateFeed.PolicyMissing missing){
                if(previous!=null)throw missing;
                return; // Legacy QA only when neither policy exists and never enrolled.
            }
        }
        byte[] wire=raw.toByteArray();
        String receipt=Base64.getEncoder().encodeToString(wire);
        ReleaseControlClient old=current;
        if(old!=null&&receipt.equals(previous)&&!retryCommit){
            if(!old.policy.fresh(now()))throw new IOException("Policy expired");
            return;
        }
        PublicKey key=UiUpdates.key(app);
        ReleaseControl next=ReleaseControl.verify(wire,key);
        if(!next.fresh(now()))throw new IOException("Policy outside validity window");
        if(previous!=null)next.follows(ReleaseControl.verify(Base64.getDecoder().decode(previous),key));
        String local=state.getString(SEED,null);
        byte[] seed;
        if(local==null){
            seed=new byte[16];
            new SecureRandom().nextBytes(seed);
            local=Base64.getEncoder().encodeToString(seed);
        }else seed=Base64.getDecoder().decode(local);
        if(seed.length!=16||!active.getAsBoolean()||!AppUpdates.enabled(app))throw new InterruptedIOException();
        if(!receipt.equals(previous)||retryCommit){
            // SharedPreferences may have changed in memory even if the disk write failed.
            retryCommit=true;
            if(!state.edit().putString(SEED,local).putString(PROOF,receipt).commit())throw new IOException("Policy not saved");
            retryCommit=false;
        }
        current=new ReleaseControlClient(next,seed);
    }
    static ReleaseControl.Decision decision(Context app,int version,boolean preload){
        ReleaseControlClient snapshot=current;
        if(retryCommit)return ReleaseControl.Decision.HIDDEN;
        if(snapshot==null)return !enrolled(app)&&AppUpdates.enabled(app)?
            ReleaseControl.Decision.OFFER:ReleaseControl.Decision.HIDDEN;
        return snapshot.policy.decision(version,snapshot.seed,now(),AppUpdates.enabled(app),preload);
    }
    static boolean offered(Context app,int version){
        return decision(app,version,false)==ReleaseControl.Decision.OFFER;
    }
    static boolean mayStage(Context app,int version){
        return decision(app,version,true)==ReleaseControl.Decision.STAGE&&AppUpdates.development(app)&&
            !app.getSystemService(ConnectivityManager.class).isActiveNetworkMetered();
    }
    static boolean recover(Context app,int page){
        ReleaseControlClient snapshot=current;
        return snapshot!=null&&!retryCommit&&page>0&&snapshot.policy.restoreBundled(UiUpdates.installed(app),page,now(),AppUpdates.enabled(app));
    }
}
