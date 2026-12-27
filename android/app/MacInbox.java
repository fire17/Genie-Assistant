package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import static io.akeyo.genie.qa.MacPhotos.l;

/** One explicit phone consent for one primary Mac and one WhatsApp account.
 * Neither pairing nor status/settings sync enables this path. */
final class MacInbox {
    private static final class Grant {
        final MacWire target;
        final String owner;
        final MacInboxTransfer transfer=new MacInboxTransfer();
        Grant(MacWire target,String owner){this.target=target;this.owner=owner;}
        boolean stopping(){return owner.equals("stop");}
    }
    private static final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private static WeakReference<Activity> foreground=new WeakReference<>(null);
    private static WeakReference<Button> toggle=new WeakReference<>(null);
    private static WeakReference<TextView> detail=new WeakReference<>(null);
    private static ScheduledFuture<?> timer;
    private static volatile long epoch;
    private static volatile Grant approved;

    private static AtomicFile file(Context app){
        return new AtomicFile(new File(app.getNoBackupFilesDir(),"mac-inbox-v1"));
    }
    static synchronized void clear(Context app){
        approved=null;
        file(app).delete();
    }
    static synchronized void restore(Context app,MacWire target){
        approved=null;
        if(!file(app).getBaseFile().isFile())return;
        try{
            String saved=new String(MacPhotos.open(file(app).readFully()),StandardCharsets.UTF_8);
            String prefix="snapshot/1/"+target.snapshotScope+"/";
            if(saved.startsWith(prefix)&&saved.substring(prefix.length()).matches("[0-9a-f]{64}|stop"))
                approved=new Grant(target,saved.substring(prefix.length()));
        }catch(Exception ignored){} // Never infer permission from a broken record.
    }
    private static synchronized boolean save(Context app,Grant value){
        if(!MacPhotos.current(value.target))return false;
        AtomicFile store=file(app);
        if(value.stopping()){
            // Stop first. Even a lost acknowledgement or disk failure must
            // never resurrect permission to send another message.
            approved=value;
            store.delete();
        }
        try{
            String text="snapshot/1/"+value.target.snapshotScope+"/"+value.owner;
            byte[] bytes=MacPhotos.seal(text.getBytes(StandardCharsets.UTF_8));
            FileOutputStream out=store.startWrite();
            try{out.write(bytes);store.finishWrite(out);}
            catch(Exception e){store.failWrite(out);throw e;}
            approved=value;
            return true;
        }catch(Exception e){return false;}
    }

    static void accountChanged(Context app,String owner){
        Grant g=approved;
        if(g==null||g.stopping()||g.owner.equals(owner))return;
        synchronized(MacInbox.class){
            if(g!=approved)return;
            save(app,new Grant(g.target,"stop"));
        }
        MacPhotos.main.post(()->{
            render(l("WhatsApp account changed · Sharing stopped","חשבון WhatsApp השתנה · השיתוף הופסק"));
            Activity a=foreground.get();
            if(a!=null)resume(a);
        });
    }
    static void controls(Activity a,LinearLayout panel,MacWire target){
        if(!MacPhotos.current(target))return;
        String name=MacDirectory.primaryTitle(target);
        TextView description=new TextView(a);
        description.setText(l("Optional · Copy recent WhatsApp text, names, group messages and unread counts to "+name+
            " while Genie is open. Saved offline on this Mac. Enable receiving there too. If offline when stopping, remove the copy on the Mac.",
            "אפשר להעתיק אל "+name+" הודעות טקסט אחרונות מ־WhatsApp, כולל שמות, קבוצות ומספר הודעות שלא נקראו, כשג׳יני פתוחה. העותק יישמר במק גם ללא רשת. יש לאשר קבלה גם במק. אם עוצרים בלי חיבור, יש להסיר את העותק גם במק."));
        description.setGravity(Gravity.CENTER);description.setTextSize(15);description.setTextColor(0xffd3d8ed);
        panel.addView(description,-1,-2);
        Button button=new Button(a);
        button.setFilterTouchesWhenObscured(true);
        button.setAllCaps(false);
        button.setTextColor(0xff95f5e4);button.setBackgroundColor(0x00222b3b);
        panel.addView(button,-1,-2);
        TextView state=new TextView(a);
        state.setGravity(Gravity.CENTER);state.setTextSize(14);state.setTextColor(0xffd3d8ed);
        panel.addView(state,-1,-2);
        toggle=new WeakReference<>(button);
        detail=new WeakReference<>(state);
        render("");
        button.setOnClickListener(v->{
            if(!MacPhotos.current(target)||foreground.get()!=a)return;
            Context app=a.getApplicationContext();
            if(approved!=null){
                if(!approved.stopping())save(app,new Grant(target,"stop"));
                render(l("Sharing stopped · Removing the Mac copy…","השיתוף הופסק · מסירים את העותק מהמק…"));
            }else{
                if(!available(app,target)){
                    render(l("Unlock Genie and leave incognito mode.","יש לפתוח את הנעילה ולצאת ממצב גלישה בסתר."));
                    return;
                }
                String stamp=MacInboxTransfer.stamp(input->WhatsApp.macSnapshot(app,input));
                if(stamp.isEmpty()){
                    render(l("Connect WhatsApp on this phone first.","יש לחבר קודם את WhatsApp בטלפון הזה."));
                    return;
                }
                if(!save(app,new Grant(target,stamp.substring(0,64)))){
                    render(l("Couldn’t save this choice. Try again.","שמירת הבחירה נכשלה. נסו שוב."));
                    return;
                }
                render(l("Checking the Mac…","בדיקת המק…"));
            }
            resume(a);
        });
    }
    private static void render(String status){
        Button button=toggle.get();
        TextView state=detail.get();
        if(button==null||state==null)return;
        Grant g=approved;
        button.setText(g==null?l("Sync recent WhatsApp texts","סנכרון הודעות WhatsApp אחרונות"):
            g.stopping()?l("Retry removal","ניסיון הסרה נוסף"):l("Stop syncing WhatsApp texts","הפסקת סנכרון הודעות WhatsApp"));
        state.setText(status);
    }

    static void resume(Activity a){
        foreground=new WeakReference<>(a);
        if(timer!=null)timer.cancel(false);
        long run=++epoch;
        Grant g=approved;
        if(g==null||!MacPhotos.current(g.target))return;
        Context app=a.getApplicationContext();
        timer=worker.schedule(()->tick(app,g,run,0),0,TimeUnit.SECONDS);
    }
    static void pause(Activity a){
        if(foreground.get()!=a)return;
        foreground.clear();
        epoch++;
        if(timer!=null)timer.cancel(false);
    }
    private static boolean available(Context c,MacWire target){
        KeyguardManager lock=c.getSystemService(KeyguardManager.class);
        return MacPhotos.current(target)&&!MacDirectory.secondaryPhone(target)&&
            lock!=null&&!lock.isDeviceLocked()&&(ChatNotifications.receiptMode(c)&1)==0;
    }
    private static boolean current(Grant g,long run){
        return run==epoch&&approved==g&&MacPhotos.current(g.target);
    }

    private static void tick(Context app,Grant g,long run,int failures){
        if(!current(g,run))return;
        String message=l("Waiting for the Mac · Retrying automatically","ממתינים למק · ננסה שוב אוטומטית");
        int delay=Math.min(60,5<<Math.min(4,failures));
        boolean retry=true;
        try{
            if(g.stopping()){
                int code=g.target.send("snapshot-stop",MacPhotos.EMPTY,null).status;
                if(code==204){
                    synchronized(MacInbox.class){if(!current(g,run))return;clear(app);}
                    MacPhotos.main.post(()->{if(approved==null)render(l("Sync stopped · Mac removal requested","הסנכרון הופסק · נשלחה בקשת הסרה למק"));});
                    return;
                }
                message=l("Sharing off · Mac removal pending","השיתוף כבוי · הסרה מהמק בהמתנה");
            }else if(!available(app,g.target)){
                message=l("Sync paused","הסנכרון מושהה");retry=false;
            }else{
                MacInboxTransfer.Status result=g.transfer.sync(g.target,g.owner,
                    input->WhatsApp.macSnapshot(app,input),()->current(g,run)&&available(app,g.target),
                    SystemClock.elapsedRealtime());
                retry=result==MacInboxTransfer.Status.RETRY;
                switch(result){
                    case READY: message=l("Last transfer confirmed","ההעברה האחרונה אושרה");break;
                    case WAITING: message=l("Enable receiving on your Mac","יש לאשר קבלה במק");break;
                    case CHANGED:
                        if(current(g,run))accountChanged(app,"");
                        return;
                    case CANCELLED: message=l("Refreshing…","מתבצע רענון…");break;
                    default: break;
                }
            }
        }catch(Exception ignored){} // No exception text or packet data in logs.
        String status=message;
        int next=retry?failures+1:0;
        MacPhotos.main.post(()->{
            if(!current(g,run))return;
            render(status);
            timer=worker.schedule(()->tick(app,g,run,next),next==0?4:delay,TimeUnit.SECONDS);
        });
    }
}
