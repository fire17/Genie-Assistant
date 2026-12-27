package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Context;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import static io.akeyo.genie.qa.MacPhotos.l;
import static io.akeyo.genie.qa.MacInboxConsent.Mode;
import static io.akeyo.genie.qa.MacInboxConsent.Mode.*;

/** Consent belongs to one primary Mac and one WhatsApp account. Directory
 * registration and profile sharing alone can never activate inbox uploads. */
final class MacInbox {
    private static final class Grant {
        final MacWire target;
        final MacInboxConsent choice;
        final MacInboxTransfer transfer;
        private long lastRevision=Long.MIN_VALUE;
        private volatile long changes;
        Grant(MacWire target,MacInboxConsent choice){
            this.target=target;this.choice=choice;
            transfer=choice.sending()?new MacInboxTransfer(choice.mode==FULL):null;
        }
    }
    private static final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private static WeakReference<Activity> foreground=new WeakReference<>(null);
    private static WeakReference<Button> toggle=new WeakReference<>(null),stopRecent=new WeakReference<>(null);
    private static WeakReference<TextView> detail=new WeakReference<>(null);
    private static WeakReference<AlertDialog> dialog=new WeakReference<>(null);
    private static ScheduledFuture<?> timer;
    private static volatile long epoch;
    private static long idleEpoch=-1;
    private static volatile Grant approved;
    private static volatile Grant enabling;
    // A cold camera launch may precede the very first WhatsApp state.
    private static Grant cold;
    private static MacInboxConsent.FirstAccount firstAccount;

    private static AtomicFile file(Context app){
        return new AtomicFile(new java.io.File(app.getNoBackupFilesDir(),"mac-inbox-v1"));
    }
    static synchronized void clear(Context app){
        approved=null;cold=null;enabling=null;
        file(app).delete();
    }
    static synchronized void restore(Context app,MacWire target){
        String saved=null;
        try{
            AtomicFile f=file(app);
            if(f.getBaseFile().isFile())saved=new String(MacPhotos.open(f.readFully()),StandardCharsets.UTF_8);
        }catch(Exception ignored){saved="";} // malformed records fail closed
        approved=new Grant(target,MacInboxConsent.restore(target.snapshotScope,saved));
        cold=null;enabling=null;
    }
    private static synchronized Grant replace(Context app,Grant expected,MacWire target,MacInboxConsent choice){
        if(expected!=approved||!MacPhotos.current(target))return null;
        Grant next=new Grant(target,choice);
        AtomicFile store=file(app);
        if(choice.mode==STOP||choice.mode==OFF){
            approved=next;
            store.delete();
        }
        try{
            byte[] bytes=MacPhotos.seal(choice.encode(target.snapshotScope).getBytes(StandardCharsets.UTF_8));
            FileOutputStream out=store.startWrite();
            try{out.write(bytes);store.finishWrite(out);}
            catch(Exception e){store.failWrite(out);throw e;}
            approved=next;
            return next;
        }catch(Exception e){return null;}
    }
    static boolean unlocked(Context c){
        KeyguardManager lock=c.getSystemService(KeyguardManager.class);
        return lock!=null&&!lock.isDeviceLocked()&&(ChatNotifications.receiptMode(c)&1)==0;
    }
    static String owner(Context app){
        String stamp=MacInboxTransfer.stamp(input->WhatsApp.macSnapshot(app,input));
        return stamp.isEmpty()?"":stamp.substring(0,64);
    }
    static String scope(){
        return l("Copy all available WhatsApp text history, including groups, names and unread counts, to this personal Mac for offline use. New messages sync while Genie is open. Primary phone only. Media and login sessions stay on your phone.",
            "כל היסטוריית הטקסט הזמינה ב־WhatsApp, כולל קבוצות, שמות ומספר הודעות שלא נקראו, תישמר במק האישי לקריאה ללא חיבור. הודעות חדשות יסונכרנו כשג׳יני פתוחה. מהטלפון הראשי בלבד. קובצי מדיה והרשאות כניסה יישארו בטלפון.");
    }
    // Called once after both parties confirmed, never on launch or restore.
    static void paired(Context app,MacWire target,boolean include,String expectedOwner){
        Grant off=replace(app,null,target,new MacInboxConsent(OFF,""));
        if(off==null||!include||!unlocked(app))return;
        String current=owner(app);
        if(!expectedOwner.isEmpty()&&!current.equals(expectedOwner))return;
        if(!current.isEmpty()){enable(app,off,current);return;}
        synchronized(MacInbox.class){
            if(approved==off){cold=off;firstAccount=new MacInboxConsent.FirstAccount(SystemClock.elapsedRealtime());}
        }
    }
    static void accountChanged(Context app,String account){
        Grant g=approved;
        if(g==null)return;
        synchronized(MacInbox.class){
            if(cold==g){
                cold=null;
                if(firstAccount.accept(SystemClock.elapsedRealtime(),account))
                    MacPhotos.main.post(()->enable(app,g,account));
                return;
            }
        }
        if(g.choice.owner.isEmpty()||g.choice.owner.equals(account))return;
        replace(app,g,g.target,new MacInboxConsent(STOP,""));
        refresh(l("Account changed · Sharing stopped","החשבון השתנה · השיתוף הופסק"));
    }
    private static void refresh(String message){
        MacPhotos.main.post(()->{
            render(message);
            Activity a=foreground.get();
            if(a!=null)resume(a);
        });
    }
    // A response lost in transit cannot authorize an automatic second enable.
    private static void enable(Context app,Grant before,String account){
        if(before==null||before!=approved||before==enabling||account.isEmpty()||!unlocked(app)
            ||!account.equals(owner(app))||MacDirectory.secondaryPhone(before.target))return;
        MacWire target=before.target;
        MacInboxConsent fallback=before.choice.sending()?before.choice.declined():new MacInboxConsent(RETRY,account);
        Grant pending=replace(app,before,target,fallback);
        if(pending==null){refresh(l("Couldn’t save this choice.","שמירת הבחירה נכשלה."));return;}
        enabling=pending;
        MacInboxConsent.Enable gesture=new MacInboxConsent.Enable();
        refresh(l("Checking the Mac…","בדיקת המק…"));
        worker.execute(()->{
            boolean ok=false;
            try{
                ok=gesture.request(target,()->approved==pending&&MacPhotos.current(target)&&unlocked(app)
                    &&!MacDirectory.secondaryPhone(target)&&account.equals(owner(app)));
            }catch(Exception ignored){}
            if(enabling==pending)enabling=null;
            if(approved!=pending)return;
            if(ok&&replace(app,pending,target,new MacInboxConsent(FULL,account))!=null){
                refresh(l("Syncing WhatsApp…","מסנכרנים את WhatsApp…"));
            }else{
                String error=l("Update or reconnect your Mac and retry in My connections.","עדכנו את המק או חברו אותו שוב ונסו דרך ״החיבורים שלי״.");
                refresh(error);
                MacPhotos.main.post(()->{
                    if(approved==pending&&foreground.get()!=null)Toast.makeText(app,error,Toast.LENGTH_LONG).show();
                });
            }
        });
    }
    private static void stop(Context app,Grant g){
        replace(app,g,g.target,new MacInboxConsent(STOP,""));
        refresh(l("Sharing stopped · Requesting removal…","השיתוף הופסק · בקשת הסרה נשלחת…"));
    }
    static void controls(Activity a,LinearLayout panel,MacWire target){
        if(!MacPhotos.current(target))return;
        TextView description=new TextView(a);
        description.setText(MacDirectory.primaryTitle(target)+"\n"+scope()+" "+
            l("If offline when stopping, remove the copy on the Mac.","אם עוצרים ללא רשת, הסירו את העותק גם במק."));
        description.setGravity(Gravity.CENTER);description.setTextSize(15);description.setTextColor(0xffd3d8ed);
        panel.addView(description,-1,-2);
        Button button=control(a,panel),stop=control(a,panel);
        TextView state=new TextView(a);
        state.setGravity(Gravity.CENTER);state.setTextSize(14);state.setTextColor(0xffd3d8ed);
        panel.addView(state,-1,-2);
        toggle=new WeakReference<>(button);stopRecent=new WeakReference<>(stop);
        detail=new WeakReference<>(state);
        render("");
        View.OnClickListener listener=v->{
            Grant g=approved;
            if(g==null||g.target!=target||!MacPhotos.current(target)||foreground.get()!=a)return;
            Context app=a.getApplicationContext();
            if(v==stop||g.choice.mode==FULL||g.choice.mode==STOP||g==enabling){stop(app,g);return;}
            if(!primary(target)){render(l("Waiting for the primary phone…","ממתינים לטלפון הראשי…"));return;}
            if(!unlocked(app)){render(l("Unlock Genie and leave incognito mode.","יש לפתוח את הנעילה ולצאת ממצב גלישה בסתר."));return;}
            String account=owner(app);
            if(account.isEmpty()){render(l("Connect WhatsApp on this phone first.","יש לחבר קודם את WhatsApp בטלפון הזה."));return;}
            if(!g.choice.owner.isEmpty()&&!account.equals(g.choice.owner)){accountChanged(app,account);return;}
            enable(app,g,account);
        };
        button.setOnClickListener(listener);stop.setOnClickListener(listener);
    }
    private static Button control(Activity a,LinearLayout panel){
        Button button=new Button(a);
        button.setFilterTouchesWhenObscured(true);
        button.setAllCaps(false);button.setTextColor(0xff95f5e4);button.setBackgroundColor(0x00222b3b);
        panel.addView(button,-1,-2);return button;
    }
    private static String title(){return l("Sync with my Mac","סנכרון עם המק שלי");}
    private static void render(String status){
        Button button=toggle.get(),stop=stopRecent.get();TextView state=detail.get();
        if(button==null||stop==null||state==null)return;
        Grant g=approved;
        Mode mode=g==null?OFF:g.choice.mode;
        String stopLabel=l("Stop syncing WhatsApp texts","הפסקת סנכרון הודעות WhatsApp");
        button.setText(mode==STOP?l("Retry removal","ניסיון הסרה נוסף"):
            mode==FULL||g!=null&&g==enabling?stopLabel:mode==RETRY?l("Retry sync with my Mac","ניסיון סנכרון נוסף עם המק שלי"):title());
        stop.setText(stopLabel);
        stop.setVisibility(g!=null&&g.choice.sending()&&mode!=FULL&&g!=enabling?View.VISIBLE:View.GONE);
        state.setText(status);
    }
    static void directoryReady(MacWire target){
        Activity a=foreground.get();
        if(MacPhotos.current(target)&&a!=null)resume(a);
    }
    private static void offer(GenieChat a,Grant g,long run,int tries){
        if(!current(g,run)||foreground.get()!=a||dialog.get()!=null||a.isFinishing()||a.isDestroyed())return;
        if(!a.hasWindowFocus()||a.surface==null||!a.surface.idleInbox()||WhatsApp.Sound.talking()
            ||!CallRecCapture.playbackAllowed()||!available(a,g.target)||owner(a).isEmpty()){
            if(tries>0)MacPhotos.main.postDelayed(()->offer(a,g,run,tries-1),1250);
            return;
        }
        Context app=a.getApplicationContext();
        String account=owner(app);
        if(!g.choice.owner.isEmpty()&&!g.choice.owner.equals(account)){accountChanged(app,account);return;}
        // Record presentation before showing. Dismissal or a restart must
        // leave the previous scope intact and never prompt on every launch.
        Grant shown=replace(app,g,g.target,g.choice.declined());
        if(shown==null)return;
        AlertDialog prompt=new AlertDialog.Builder(a).setTitle(title())
            .setMessage(MacDirectory.primaryTitle(g.target)+"\n\n"+scope())
            .setPositiveButton(title(),(d,b)->{
                if(foreground.get()==a&&primary(g.target))enable(app,shown,account);
            })
            .setNegativeButton(g.choice.sending()?l("Keep recent only","רק הודעות אחרונות"):l("Don’t sync","ללא סנכרון"),null)
            .create();
        prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prompt.setOnDismissListener(d->{dialog.clear();if(foreground.get()==a&&approved==shown)resume(a);});
        dialog=new WeakReference<>(prompt);
        prompt.show();
        prompt.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
    }
    static void resume(Activity a){
        foreground=new WeakReference<>(a);
        if(timer!=null)timer.cancel(false);
        long run=++epoch;
        Grant g=approved;
        if(g==null||!MacPhotos.current(g.target)||g==enabling)return;
        if(g.choice.offer()&&a instanceof GenieChat&&primary(g.target))
            MacPhotos.main.postDelayed(()->offer((GenieChat)a,g,run,4),650);
        if(!g.choice.sending()&&g.choice.mode!=STOP)return;
        Context app=a.getApplicationContext();
        timer=worker.schedule(()->tick(app,g,run,0),0,TimeUnit.SECONDS);
    }
    static void pause(Activity a){
        if(foreground.get()!=a)return;
        foreground.clear();epoch++;
        if(a instanceof GenieChat)synchronized(MacInbox.class){cold=null;}
        if(timer!=null)timer.cancel(false);
        AlertDialog current=dialog.get();
        if(current!=null)current.dismiss();
    }
    private static boolean primary(MacWire target){
        // A pre-directory pair publishes no status. It remains a local first
        // Mac only, and the remote worker must confirm primary on every probe.
        return MacPhotos.current(target)&&(!MacDirectory.active(target)||MacDirectory.primaryPhone(target));
    }
    private static boolean available(Context c,MacWire target){
        return primary(target)&&unlocked(c);
    }
    private static boolean current(Grant g,long run){
        return run==epoch&&approved==g&&MacPhotos.current(g.target);
    }
    // Reuse the foreground WhatsApp state observer. Wake only a healthy
    // sleeping transfer. Never interrupt an upload or bypass a retry delay.
    static void changed(long revision){
        Grant g=approved;
        if(g==null||g.choice.mode!=FULL)return;
        synchronized(g){
            if(revision>=0&&revision==g.lastRevision)return;
            if(revision>=0)g.lastRevision=revision;
            g.changes++;
        }
        MacPhotos.main.post(()->{
            Activity a=foreground.get();
            if(a==null||!current(g,idleEpoch)||timer==null||timer.getDelay(TimeUnit.MILLISECONDS)<=40)return;
            timer.cancel(false);
            long run=++epoch;
            Context app=a.getApplicationContext();
            timer=worker.schedule(()->tick(app,g,run,0),35,TimeUnit.MILLISECONDS);
        });
    }
    private static void tick(Context app,Grant g,long run,int failures){
        if(!current(g,run))return;
        long changes=g.changes;
        boolean ready=false;
        String message=l("Waiting for the Mac · Retrying automatically","ממתינים למק · ננסה שוב אוטומטית");
        int delay=Math.min(60,5<<Math.min(4,failures))*1000;
        boolean retry=true;
        try{
            if(g.choice.mode==STOP){
                int code=g.target.send("snapshot-stop",MacPhotos.EMPTY,null).status;
                if(code==204){
                    Grant off=replace(app,g,g.target,new MacInboxConsent(OFF,""));
                    MacPhotos.main.post(()->{if(approved==off)render(l("Sync stopped · Mac removal requested","הסנכרון הופסק · נשלחה בקשת הסרה למק"));});
                    return;
                }
                message=l("Sharing off · Mac removal pending","השיתוף כבוי · הסרה מהמק בהמתנה");
            }else if(!available(app,g.target)){
                message=l("Sync paused","הסנכרון מושהה");retry=false;
            }else{
                MacInboxTransfer.Status result=g.transfer.sync(g.target,g.choice.owner,
                    input->WhatsApp.macSnapshot(app,input),()->current(g,run)&&available(app,g.target),
                    SystemClock.elapsedRealtime());
                retry=result==MacInboxTransfer.Status.RETRY;
                switch(result){
                    case READY: ready=true;message=l("Last transfer confirmed","ההעברה האחרונה אושרה");break;
                    case WAITING: message=l("Check your primary phone and Mac sync settings.","בדקו את הטלפון הראשי והגדרות הסנכרון במק.");break;
                    case CHANGED:
                        if(current(g,run))accountChanged(app,"");
                        return;
                    case PROGRESS: message=l("Copying chat history…","מעתיקים את היסטוריית השיחות…");delay=35;break;
                    case RECENT_ONLY: message=l("Recent messages only · Update your Mac","הודעות אחרונות בלבד · עדכנו את המק");break;
                    case CANCELLED: message=l("Refreshing…","מתבצע רענון…");delay=100;break;
                    default:break;
                }
            }
        }catch(Exception ignored){} // No exception text or packet data in logs.
        String status=message;
        boolean sleep=ready&&g.choice.mode==FULL;
        int next=retry?failures+1:0,millis=retry||delay<=100?delay:4000;
        MacPhotos.main.post(()->{
            if(!current(g,run))return;
            render(status);
            idleEpoch=sleep?run:-1;
            int wait=sleep&&changes!=g.changes?35:millis;
            timer=worker.schedule(()->tick(app,g,run,next),wait,TimeUnit.MILLISECONDS);
        });
    }
}
