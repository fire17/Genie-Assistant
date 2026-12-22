package io.akeyo.genie.qa;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.io.IOException;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.function.Consumer;

/** One explicit setup gesture. No microphone, conversation, or message operations. */
final class CodexSetup {
    interface Host {
        void inspect(Consumer<String> result);
        void progress(boolean jerry, String phase, int percent);
        boolean visible();
        void signIn(boolean deviceCode) throws IOException;
        void stopLogin();
        String error(Exception e);
        void changed();
    }
    private final Activity activity;
    private final Executor workers;
    private final Host host;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private volatile Attempt current;
    private boolean paused,closed;
    private boolean pendingJerry;
    private volatile String pending;
    private int generation;
    CodexSetup(Activity activity,Executor workers,Host host){
        this.activity=activity;this.workers=workers;this.host=host;
    }
    boolean busy(){return current!=null;}
    boolean holdsPage(){return busy()||pending!=null;}
    private boolean foreground(){return !closed&&!paused&&host.visible();}
    private void output(boolean jerry,String phase,int percent){
        if(foreground())host.progress(jerry,phase,percent);
        else if(!closed){pending=phase;pendingJerry=jerry;}
    }
    void status(){
        if(!foreground())return;
        Attempt a=current;
        if(a!=null){output(true,a.jerry?a.phase:"busy",a.jerry?a.percent:-1);return;}
        int ticket=++generation;
        host.inspect(phase->ui.post(()->{
            if(ticket==generation&&current==null)output(true,phase,-1);
        }));
    }
    void start(boolean jerry){start(jerry,false);}
    void start(boolean jerry,boolean deviceCode){
        if(!foreground()||!activity.hasWindowFocus())return;
        if(current!=null){
            if(current.jerry==jerry)output(jerry,current.phase,current.percent);
            else output(jerry,"busy",-1);
            return;
        }
        ++generation;pending=null;
        Attempt a=current=new Attempt(jerry,deviceCode);
        a.show("checking",-1);
        a.later(()->a.finish("cancelled"),20*60*1000);
        host.inspect(phase->a.post(()->{
            if("missing".equals(phase)||"update".equals(phase))a.download();
            else if("signin".equals(phase))a.login();
            else a.finish(phase);
        }));
    }
    void cancel(boolean jerry){
        Attempt a=current;
        if(a!=null&&a.jerry==jerry)a.finish("cancelled");
        if(jerry)++generation;
    }
    void pause(){paused=true;if(current!=null&&current.awaiting)current.left=true;}
    void resume(){
        paused=false;
        if(!foreground())return;
        if(pending!=null){String value=pending;pending=null;output(pendingJerry,value,-1);}
        Attempt a=current;
        if(a!=null){
            output(a.jerry,a.phase,a.percent);
            if(a.awaiting&&a.left){
                a.awaiting=false;a.left=false;
                if("permission".equals(a.phase)){
                    if(activity.getPackageManager().canRequestPackageInstalls())a.install();
                    else a.finish("cancelled");
                }else a.checkInstalled(0);
            }else a.runVisible();
        }
    }
    void destroy(){
        closed=true;pending=null;
        if(current!=null)current.finish("cancelled");
        ui.removeCallbacksAndMessages(null);
    }
    private final class Attempt {
        final boolean jerry,deviceCode;
        final CodexInstaller installer=new CodexInstaller(activity);
        String phase;
        int percent=-1,launch=0;
        boolean left,awaiting;
        volatile boolean inLogin;
        Runnable next;
        Attempt(boolean jerry,boolean deviceCode){this.jerry=jerry;this.deviceCode=deviceCode;}
        void later(Runnable action,long delay){
            ui.postAtTime(()->{if(current==this)action.run();},this,SystemClock.uptimeMillis()+delay);
        }
        void post(Runnable action){later(action,0);}
        void show(String value,int n){
            phase=value;percent=n;output(jerry,value,n);
        }
        void runVisible(){
            if(next==null||!foreground())return;
            if(!activity.hasWindowFocus()){
                ui.removeCallbacks(focus);ui.postAtTime(focus,this,SystemClock.uptimeMillis()+250);return;
            }
            Runnable action=next;next=null;action.run();
        }
        final Runnable focus=()->{if(current==this)runVisible();};
        void visible(Runnable action){next=action;runVisible();}
        void work(Runnable task){
            try{workers.execute(()->{if(current==this)task.run();});}
            catch(RejectedExecutionException e){finish("busy");}
        }
        void download(){
            show("downloading",-1);
            work(()->{
                try{
                    installer.prepare(n->post(()->{
                        if("downloading".equals(phase)&&n!=percent)show("downloading",n);
                    }));
                    post(this::install);
                }catch(Exception e){post(()->finish(e instanceof SecurityException?"blocked":
                    "storage".equals(e.getMessage())?"storage":
                    "verification".equals(e.getMessage())?"verification":
                    "download".equals(e.getMessage())?"download":
                    e instanceof java.net.UnknownHostException||e instanceof java.net.ConnectException?"offline":"preparation"));}
            });
        }
        void install(){
            visible(()->{
                try{
                    if(++launch>2){finish("cancelled");return;}
                    left=false;awaiting=true;
                    boolean installing=installer.launch();
                    show(installing?"installing":"permission",-1);
                    int started=launch;
                    later(()->{if(launch==started&&awaiting&&!left)finish("failed");},15000);
                }catch(Exception e){finish("blocked");}
            });
        }
        void checkInstalled(int tries){
            show("checking",-1);
            host.inspect(phase->post(()->{
                // The package manager may publish a successful install after onResume.
                if("missing".equals(phase)||"update".equals(phase)){
                    if(tries<10)later(()->checkInstalled(tries+1),450);
                    else finish("cancelled");
                }else if("signin".equals(phase))login();
                else finish(phase);
            }));
        }
        void login(){
            visible(()->{
                show("authorizing",-1);
                work(()->{
                    inLogin=true;
                    String result;
                    try{
                        if(current!=this)return;
                        host.signIn(deviceCode);
                        result="ready";
                    }catch(Exception e){result=host.error(e);}
                    finally{inLogin=false;}
                    String done=result;
                    post(()->finish(done));
                });
            });
        }
        void finish(String result){
            if(current!=this)return;
            current=null;next=null;ui.removeCallbacksAndMessages(this);
            if(inLogin)host.stopLogin();
            installer.cancel();

            if(!closed){output(jerry,result,-1);host.changed();}
        }
    }
}
