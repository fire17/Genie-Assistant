package io.akeyo.genie.qa;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.*;

/** One passive default-network observer shared by the visible task and the
 * opted-in service. No wake lock, forced network request or background poll. */
final class ChatConnectivity extends ConnectivityManager.NetworkCallback {
    private static final ExecutorService worker=new ThreadPoolExecutor(
        0,1,10,TimeUnit.SECONDS,new LinkedBlockingQueue<Runnable>());
    private static ChatConnectivity current;
    private final Context app;
    private final ConnectivityManager manager;
    private Network network;
    private boolean blocked;
    private boolean registered;

    private ChatConnectivity(Context c){
        app=c.getApplicationContext();
        manager=app.getSystemService(ConnectivityManager.class);
    }
    // All callbacks and lifecycle transitions run on main. Serialize native
    // delivery off main so even a cold library load cannot delay the inbox.
    static void observe(Context c,boolean active,boolean wake){
        if(!active){
            ChatConnectivity old=current;
            current=null;
            if(old==null)return;
            if(old.registered)try{old.manager.unregisterNetworkCallback(old);}catch(RuntimeException ignored){}
            old.signal(false);
        }else if(current==null){
            ChatConnectivity next=current=new ChatConnectivity(c);
            try{
                next.manager.registerDefaultNetworkCallback(next,new Handler(Looper.getMainLooper()));
                next.registered=true;
                next.network=next.manager.getActiveNetwork();
                next.signal(next.network!=null);
            }catch(RuntimeException unavailable){
                // Never strand a linked session on a device that denies observation.
                next.signal(true);
            }
        }else if(wake)current.signal(!current.registered||current.network!=null&&!current.blocked);
    }
    private void signal(boolean usable){worker.execute(()->WhatsApp.connection(app,usable));}
    @Override public void onAvailable(Network n){
        if(current!=this||n.equals(network))return;
        network=n;
        blocked=false;
        signal(true);
    }
    @Override public void onLost(Network n){
        if(current!=this||!n.equals(network))return;
        network=null;
        blocked=false;
        signal(false);
    }
    @Override public void onBlockedStatusChanged(Network n,boolean value){
        if(current!=this||!n.equals(network)||blocked==value)return;
        blocked=value;
        signal(!blocked);
    }
}
