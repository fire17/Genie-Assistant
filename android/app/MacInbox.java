package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Switch;
import android.widget.Toast;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.EnumMap;
import java.util.function.BooleanSupplier;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import static io.akeyo.genie.qa.MacPhotos.l;
import static io.akeyo.genie.qa.MacInboxConsent.Access;
import static io.akeyo.genie.qa.MacInboxConsent.Mode;
import static io.akeyo.genie.qa.MacInboxConsent.Mode.*;

/** Consent belongs to one primary Mac and one WhatsApp account. Directory
 * registration and profile sharing alone can never activate inbox uploads. */
final class MacInbox {
    private static final class Grant {
        final MacWire target;
        final MacInboxConsent choice;
        final MacInboxTransfer transfer;
        MacPhotoQuery.Preview preview=new MacPhotoQuery.Preview(); // serial preview worker only
        volatile MacPhotoQuery.Status previewStatus;
        private long lastRevision=Long.MIN_VALUE;
        private volatile long changes;
        private volatile boolean historyReady;
        private boolean previewCheck, checkingRequest;
        private long requestAfter;
        Grant(MacWire target,MacInboxConsent choice){
            this.target=target;this.choice=choice;
            transfer=choice.sending()?new MacInboxTransfer(choice.mode==FULL,choice.photoGrant):null;
        }
    }
    private static final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private static WeakReference<Activity> foreground=new WeakReference<>(null);
    private static WeakReference<Button> toggle=new WeakReference<>(null),stopRecent=new WeakReference<>(null);
    private static WeakReference<Switch> backfill=new WeakReference<>(null),largerClips=new WeakReference<>(null);
    private static final EnumMap<Access,WeakReference<Switch>> access=new EnumMap<>(Access.class);
    private static final ScheduledExecutorService replyWorker=Executors.newSingleThreadScheduledExecutor();
    private static final ScheduledExecutorService photoWorker=Executors.newSingleThreadScheduledExecutor();
    private static ScheduledFuture<?> replyTimer,photoTimer;
    // A directory refresh can reschedule transport timers, but does not end
    // the foreground session that owns a pending permission check.
    private static volatile long consentEpoch;
    private static volatile long replyEpoch;
    private static WeakReference<TextView> detail=new WeakReference<>(null);
    private static WeakReference<AlertDialog> dialog=new WeakReference<>(null);
    private static ScheduledFuture<?> timer;
    private static volatile long epoch;
    private static long idleEpoch=-1,retryEpoch=-1;
    // Main thread only. One approved, bounded handoff may sleep between events.
    private static Runnable wakeBackground;
    private static long eventRun=-1;
    private static volatile Grant approved;
    private static volatile Grant enabling;
    // A cold camera launch may precede the very first WhatsApp state.
    private static Grant cold;
    private static MacInboxConsent.FirstAccount firstAccount;

    private static AtomicFile file(Context app){
        return new AtomicFile(new java.io.File(app.getNoBackupFilesDir(),"mac-inbox-v1"));
    }
    static synchronized void clear(Context app){
        replyEpoch++;
        if(replyTimer!=null)replyTimer.cancel(false);
        if(photoTimer!=null)photoTimer.cancel(false);
        approved=null;cold=null;enabling=null;
        file(app).delete();
        app.getSharedPreferences("mac.requests",Context.MODE_PRIVATE).edit().clear().apply();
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
        // Fail closed on opt-out even if saving the replacement fails.
        boolean revoke=expected!=null&&!expected.choice.replyGrant.isEmpty()&&!expected.choice.replyGrant.equals(choice.replyGrant);
        boolean hadPreview=expected!=null&&!expected.choice.photoGrant.isEmpty();
        boolean revokePhotos=hadPreview&&(!expected.choice.photoGrant.equals(choice.photoGrant)||expected.choice.media&&!choice.media);
        boolean declineDefault=expected!=null&&expected.choice.needsMediaNotice()&&choice.mode==FULL
            &&!choice.needsMediaNotice()&&choice.photoGrant.isEmpty();
        boolean upgradePhotos=hadPreview&&!expected.choice.media&&choice.media;
        boolean revokeWifi=expected!=null&&!expected.choice.wifiGrant.isEmpty()&&!expected.choice.wifiGrant.equals(choice.wifiGrant);
        if(choice.mode==STOP||choice.mode==OFF||revoke||revokePhotos||declineDefault||revokeWifi||expected!=null&&expected.choice.background&&!choice.background){
            approved=next;
            store.delete();
            if(revoke)replyWorker.execute(()->stopReplies(target));
            if(revokePhotos)photoWorker.execute(()->stopPreview(expected));
        }
        try{
            byte[] bytes=MacPhotos.seal(choice.encode(target.snapshotScope).getBytes(StandardCharsets.UTF_8));
            FileOutputStream out=store.startWrite();
            try{out.write(bytes);store.finishWrite(out);}
            catch(Exception e){store.failWrite(out);throw e;}
            if(upgradePhotos)photoWorker.execute(()->stopPreview(expected));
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
        return l("Copy all available WhatsApp text history, including groups, names, unread counts and latest activity markers, to this personal Mac for offline use. By default, sync runs only while Genie is open. Primary phone only. No media or login sessions are copied with history.",
            "כל היסטוריית הטקסט הזמינה ב־WhatsApp, כולל קבוצות, שמות, חיווי פעילות אחרונה ומספר הודעות שלא נקראו, תישמר במק האישי לקריאה ללא חיבור. כברירת מחדל הסנכרון פועל רק כשג׳יני פתוחה. מהטלפון הראשי בלבד. הסנכרון לא כולל מדיה והרשאות כניסה.");
    }
    static String replyScope(){
        return l("Let this Mac send WhatsApp texts in synced chats through this phone while Genie is open and the phone is unlocked. Turn off anytime in My connections.",
            "לאפשר למק הזה לשלוח הודעות WhatsApp בשיחות שסונכרנו דרך הטלפון, רק כשג׳יני פתוחה והטלפון לא נעול. אפשר לכבות בכל עת ב״חיבורים שלי״.");
    }
    static String mediaScope(){
        return mediaScope(true);
    }
    private static String mediaScope(boolean large){
        String limit=large?l("16 MiB on supported Macs, otherwise 2 MiB","16 MiB במק תומך, אחרת 2 MiB"):"2 MiB";
        return l("WhatsApp media previews · Show recent photos and play voice notes, audio and video on demand up to "+limit+". Only while Genie is open and the phone unlocked. Excludes archived, hidden, disappearing and view-once content.",
            "תצוגת מדיה מ־WhatsApp · הצגת תמונות אחרונות והפעלת הודעות קוליות, שמע וסרטונים לפי דרישה עד "+limit+". רק כשג׳יני פתוחה בטלפון לא נעול. ללא תוכן בארכיון, מוסתר, נעלם או חד־פעמי.");
    }
    private static String photoScope(){
        return l("Photos only · Preview recent WhatsApp photos while Genie is open on the unlocked phone. The same exclusions apply.",
            "תמונות בלבד · תצוגת תמונות אחרונות מ־WhatsApp כשג׳יני פתוחה בטלפון לא נעול. אותן הגבלות חלות גם כאן.");
    }
    private static String wifiScope(){
        return l("Keep new WhatsApp texts synced in the background on unmetered Wi-Fi, even after 90 seconds. Requires an unlocked phone and active Genie message notifications. No media or sending.",
            "עדכון הודעות WhatsApp חדשות ברקע ברשת Wi-Fi ללא הגבלת נתונים, גם אחרי 90 שניות. נדרשים טלפון לא נעול והתראות פעילות של ג׳יני. ללא מדיה או שליחה מהמק.");
    }
    // Called once after confirmation, never on launch or restore.
    static void paired(Context app,MacWire target,boolean include,String expectedOwner,boolean replies,boolean media){
        Grant off=replace(app,null,target,new MacInboxConsent(OFF,""));
        if(off==null||!include||!unlocked(app))return;
        String current=owner(app);
        if(!expectedOwner.isEmpty()&&!current.equals(expectedOwner))return;
        if(!current.isEmpty()){enable(app,off,current,replies&&current.equals(expectedOwner),expectedOwner.isEmpty()?null:Boolean.valueOf(media));return;}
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
                    MacPhotos.main.post(()->enable(app,g,account,false,null));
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
        enable(app,before,account,false,null);
    }
    // Null is a cold pairing: the account was still unknown at confirmation.
    // Require the same visible notice as an existing unmarked full link.
    private static void enable(Context app,Grant before,String account,boolean allowReplies,Boolean allowMedia){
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
            MacInboxConsent full=new MacInboxConsent(FULL,account);
            if(ok&&allowReplies)full=full.withReplies(gesture.grant);
            if(ok&&allowMedia!=null)full=full.with(Access.MEDIA,allowMedia?gesture.grant:"");
            if(ok&&replace(app,pending,target,full)!=null){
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
        Switch background=new Switch(a);
        background.setText(l("Continue an active sync in the background for up to 90 seconds, including new messages. Only while unlocked on unmetered Wi-Fi. Up to 12 MiB.",
            "המשך סנכרון פעיל ברקע עד 90 שניות, כולל הודעות חדשות. רק כשהטלפון פתוח ברשת Wi-Fi ללא הגבלת נתונים. עד 12 MiB."));
        background.setTextSize(14);
        background.setTextColor(0xffd3d8ed);
        background.setFilterTouchesWhenObscured(true);
        background.setMinHeight(Math.round(56*a.getResources().getDisplayMetrics().density));
        panel.addView(background,-1,-2);
        backfill=new WeakReference<>(background);
        background.setOnClickListener(v->{
            Grant g=approved;
            if(g==null||g.target!=target||g.choice.mode!=FULL||foreground.get()!=a||!MacPhotos.current(target)){
                render("");return;
            }
            Context app=a.getApplicationContext();
            boolean on=background.isChecked();
            if(on&&(!available(app,target)||!MacDirectory.primaryPhone(target)||!g.choice.owner.equals(owner(app)))){
                render(l("Unlock, leave incognito and connect the primary phone.","פתחו את הנעילה, צאו ממצב גלישה בסתר וחברו את הטלפון הראשי."));return;
            }
            Grant next=replace(app,g,target,g.choice.withBackground(on));
            refresh(next==null?l("Couldn’t save this choice.","שמירת הבחירה נכשלה."):
                on?l("Background history enabled for this Mac.","המשך העברת היסטוריה ברקע הופעל למק הזה."):
                l("Background history transfer off.","העברת ההיסטוריה ברקע כבויה."));
        });
        access.put(Access.WIFI,accessControl(a,panel,target,Access.WIFI,wifiScope()));
        access.put(Access.REPLIES,accessControl(a,panel,target,Access.REPLIES,replyScope()));
        access.put(Access.MEDIA,accessControl(a,panel,target,Access.MEDIA,mediaScope()));
        largerClips=accessControl(a,panel,target,Access.MEDIA,
            l("Also allow clips up to 16 MiB on supported Macs","אישור קטעים עד 16 MiB במק תומך"));
        access.put(Access.PHOTOS,accessControl(a,panel,target,Access.PHOTOS,photoScope()));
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
    private static WeakReference<Switch> accessControl(Activity a,LinearLayout panel,MacWire target,Access kind,String title){
        Switch option=new Switch(a);
        option.setText(title);option.setTextSize(14);option.setTextColor(0xffd3d8ed);
        option.setFilterTouchesWhenObscured(true);option.setSaveEnabled(false);
        option.setMinHeight(Math.round(56*a.getResources().getDisplayMetrics().density));
        panel.addView(option,-1,-2);
        option.setOnClickListener(v->changeAccess(a,target,option,kind));
        return new WeakReference<>(option);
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
        boolean limited=mode==FULL&&g.choice.media&&!g.choice.largeMedia;
        Switch upgrade=largerClips.get();
        if(upgrade!=null){
            upgrade.setVisibility(limited?View.VISIBLE:View.GONE);
            upgrade.setChecked(false);
        }
        for(Access kind:access.keySet()){
            Switch option=access.get(kind).get();
            if(option==null)continue;
            option.setVisibility(mode==FULL&&g!=enabling&&!(kind==Access.PHOTOS&&g.choice.media)?View.VISIBLE:View.GONE);
            option.setChecked(g!=null&&!g.choice.grant(kind).isEmpty());
            if(kind==Access.MEDIA)option.setText(mediaScope(!limited));
        }
        Switch background=backfill.get();
        if(background!=null){
            background.setVisibility(mode==FULL&&g!=enabling?View.VISIBLE:View.GONE);
            background.setChecked(g!=null&&g.choice.background);
        }
        String stopLabel=l("Stop syncing WhatsApp texts","הפסקת סנכרון הודעות WhatsApp");
        button.setText(mode==STOP?l("Retry removal","ניסיון הסרה נוסף"):
            mode==FULL||g!=null&&g==enabling?stopLabel:mode==RETRY?l("Retry sync with my Mac","ניסיון סנכרון נוסף עם המק שלי"):title());
        stop.setText(stopLabel);
        stop.setVisibility(g!=null&&g.choice.sending()&&mode!=FULL&&g!=enabling?View.VISIBLE:View.GONE);
        if(mode==FULL&&!g.choice.photoGrant.isEmpty())status+="\n"+previewLabel(g);
        state.setText(status);
    }
    private static String previewLabel(Grant g){
        if(g.previewStatus==MacPhotoQuery.Status.STOPPED)
            return l("Media paused · Checking Mac access","תצוגת המדיה מושהית · בודקים גישה למק");
        if(!g.transfer.previewsReady()||g.previewStatus==null)
            return l("Media · Checking synced history","מדיה · בודקים את ההיסטוריה שסונכרנה");
        if(g.previewStatus==MacPhotoQuery.Status.PAUSED)
            return l("Media · Unlock and connect WhatsApp","מדיה · פתחו את הנעילה וחברו את WhatsApp");
        if(g.previewStatus==MacPhotoQuery.Status.FAILED)
            return l("Media unavailable · Retrying connection","מדיה לא זמינה · מנסים להתחבר שוב");
        return l("Media · Last Mac check passed","מדיה · בדיקת החיבור האחרונה למק הצליחה");
    }
    private static boolean canAccess(Context app,Grant g){
        return approved==g&&g!=enabling&&g.choice.mode==FULL&&MacPhotos.current(g.target)
            &&MacDirectory.primaryPhone(g.target)&&unlocked(app)&&g.choice.owner.equals(owner(app));
    }
    // This path only observes an existing archive. It never calls an
    // enable endpoint or derives approval from an unrelated capability.
    private static String archiveGrant(MacWire target){
        try{
            MacWire.Reply check=target.send("archive",MacPhotos.EMPTY,null);
            if(check.status==200&&check.text().matches("[a-f0-9]{32}"))return check.text();
        }catch(Exception ignored){}
        return "";
    }
    private static void changeAccess(Activity activity,MacWire target,Switch send,Access kind){
        Grant g=approved;
        if(g==null||g.target!=target||g.choice.mode!=FULL||foreground.get()!=activity||!MacPhotos.current(target)){
            render("");return;
        }
        Context app=activity.getApplicationContext();
        if(!send.isChecked()){
            if(kind==Access.REPLIES)app.getSharedPreferences("mac.requests",Context.MODE_PRIVATE).edit()
                .putBoolean(g.target.snapshotScope,true).apply();
            replace(app,g,target,g.choice.with(kind,""));
            refresh(kind==Access.WIFI?l("Wi-Fi updates off","עדכונים ברקע ב־Wi-Fi כבויים"):
                kind==Access.MEDIA?l("Mac media previews off","תצוגת המדיה במק כבויה"):
                kind==Access.PHOTOS?l("Mac photo access off","הגישה לתמונות מהמק כבויה"):l("Mac replies off","שליחה מהמק כבויה"));return;
        }
        if(!canAccess(app,g)){render(l("Unlock and connect your primary phone first.","פתחו את הנעילה וחברו את הטלפון הראשי."));return;}
        if(kind==Access.WIFI&&(!ChatNotifications.enabled(app)||!ChatNotifications.allowed(app))){
            render(l("Enable WhatsApp notifications in Genie first.","יש להפעיל קודם התראות WhatsApp בג׳יני."));return;
        }
        java.util.ArrayList<Switch> disabled=new java.util.ArrayList<>();
        // Only one fresh permission at a time. An existing grant can always be revoked.
        for(WeakReference<Switch> ref:access.values()){
            Switch sibling=ref.get();
            if(sibling!=null&&!sibling.isChecked()){sibling.setEnabled(false);disabled.add(sibling);}
        }
        Switch larger=largerClips.get();
        if(larger!=null&&larger!=send&&larger.isEnabled()){larger.setEnabled(false);disabled.add(larger);}
        send.setChecked(false);send.setEnabled(false);
        render(l("Checking the Mac…","בדיקת המק…"));
        long run=consentEpoch;
        replyWorker.execute(()->{
            String accepted=run==consentEpoch&&canAccess(app,g)?archiveGrant(target):"";
            MacPhotos.main.post(()->{
                send.setEnabled(true);
                for(Switch sibling:disabled)sibling.setEnabled(true);
                if(run!=consentEpoch||foreground.get()!=activity||approved!=g)return;
                MacInboxConsent next=null;
                if(!accepted.isEmpty())try{next=g.choice.with(kind,accepted);}catch(IllegalArgumentException stale){}
                if(next==null||!canAccess(app,g)||replace(app,g,target,next)==null)
                    render(l("Check Mac sync and try again.","בדקו את הסנכרון עם המק ונסו שוב."));
                else refresh(kind==Access.WIFI?l("Wi-Fi updates allowed","עדכוני Wi-Fi ברקע הופעלו"):
                    kind==Access.MEDIA?l("Mac media previews allowed","תצוגת המדיה במק מותרת"):
                    kind==Access.PHOTOS?l("Mac photo access allowed","הגישה לתמונות מהמק מותרת"):l("Mac replies allowed","שליחה מהמק מותרת"));
            });
        });
    }
    private static void stopPreview(Grant g){
        try{if(MacPhotos.current(g.target))g.preview.stop(g.target);}
        catch(Exception ignored){} // The remote heartbeat also expires on its own.
    }
    private static void stopReplies(MacWire target){
        try{if(MacPhotos.current(target))target.send("relay-stop",MacPhotos.EMPTY,null);}
        catch(Exception ignored){} // The remote heartbeat also expires on its own.
    }
    private static void pollReplies(Context app,Grant g,long run){
        try{
            MacReplies.Status state=MacReplies.poll(g.target,g.choice,
                ()->run==replyEpoch&&canAccess(app,g),SystemClock::elapsedRealtime,
                input->WhatsApp.macReply(app,input));
            if(state==MacReplies.Status.SENT)changed(-1);
            if(state==MacReplies.Status.STOPPED&&run==replyEpoch&&approved==g){
                replace(app,g,g.target,g.choice.withReplies(""));
                refresh(l("Mac replies stopped. Check the connection.","השליחה מהמק נעצרה. בדקו את החיבור."));
            }
        }catch(Exception ignored){} // A lost response is never a reason to send twice.
    }
    private static void pollPhotos(Context app,Grant g,long run,boolean followUp){
        if(run!=consentEpoch||approved!=g||!g.transfer.previewsReady())return;
        try{
            MacPhotoQuery.Status state=g.preview.poll(g.target,g.choice,
                ()->run==consentEpoch&&g.transfer.previewsReady()&&canAccess(app,g),SystemClock::elapsedRealtime,
                input->WhatsApp.macPhoto(app,input),input->WhatsApp.macMedia(app,input));
            if(run!=consentEpoch||approved!=g)return;
            g.previewStatus=state;
            if(state==MacPhotoQuery.Status.STOPPED){
                // A rejected heartbeat stops access immediately. It is not
                // a settings change. Recheck the original grant and archive
                // before renegotiating, without creating a new grant.
                g.transfer.suspendPreviews();
                g.preview=new MacPhotoQuery.Preview();
            }else if(state==MacPhotoQuery.Status.SENT&&!followUp){
                // The Mac often selects the first visible item just after
                // reading the index. Keep the normal idle polling interval.
                photoWorker.schedule(()->pollPhotos(app,g,run,true),420,TimeUnit.MILLISECONDS);
            }
        }catch(Exception ignored){
            if(run==consentEpoch&&approved==g)g.previewStatus=MacPhotoQuery.Status.FAILED;
        }
    }
    static void directoryReady(MacWire target){
        Activity a=foreground.get();
        if(MacPhotos.current(target)&&a!=null)resume(a);
    }
    private static boolean noticeAllowed(Activity a,Grant g){
        return g.choice.needsMediaNotice() && inboxReady(a,g);
    }
    private static boolean inboxReady(Activity a,Grant g){
        if(a==null||foreground.get()!=a||a.isFinishing()||a.isDestroyed()
            ||!canAccess(a,g)
            ||WhatsApp.Sound.talking()||!CallRecCapture.playbackAllowed())return false;
        if(!(a instanceof GenieChat))return false;
        GenieChat chat=(GenieChat)a;
        return chat.surface!=null&&chat.surface.idleInbox();
    }
    // Handle setup only on the unlocked primary inbox. Older Macs that
    // lack the route are probed infrequently. Declining silences requests
    // for this pairing until re-enabled from the phone's own settings.
    private static boolean replySetupAllowed(Activity a,Grant g){
        return g.choice.canOfferReplies()&&inboxReady(a,g)&&
            !a.getSharedPreferences("mac.requests",Context.MODE_PRIVATE).getBoolean(g.target.snapshotScope,false);
    }
    private static void checkReplyRequest(Activity a,Grant g){
        if(g.checkingRequest||SystemClock.elapsedRealtime()<g.requestAfter||dialog.get()!=null||
           !replySetupAllowed(a,g)||!a.hasWindowFocus())return;
        g.requestAfter=SystemClock.elapsedRealtime()+12000;
        g.checkingRequest=true;
        long run=consentEpoch;
        Context app=a.getApplicationContext();
        replyWorker.execute(()->{
            MacWire.Reply answer=null;
            try{
                if(run==consentEpoch&&canAccess(app,g))
                    answer=g.target.send("reply-setup",MacPhotos.EMPTY,null,()->run==consentEpoch&&canAccess(app,g));
            }catch(Exception ignored){}
            MacWire.Reply packet=answer;
            MacPhotos.main.post(()->{
                g.checkingRequest=false;
                if(run!=consentEpoch||!replySetupAllowed(a,g)||dialog.get()!=null||!a.hasWindowFocus())return;
                if(packet==null||packet.status!=200){
                    if(packet==null||packet.status!=204)g.requestAfter=SystemClock.elapsedRealtime()+60000;
                    return;
                }
                String grant=g.choice.replyRequest(packet.text(),owner(app));
                if(!grant.isEmpty())showReplyRequest(a,g,run,grant);
            });
        });
    }
    private static void showReplyRequest(Activity a,Grant g,long run,String grant){
        long expiry=SystemClock.elapsedRealtime()+60000;
        Runnable decline=()->{
            if(approved==g)a.getSharedPreferences("mac.requests",Context.MODE_PRIVATE).edit()
                .putBoolean(g.target.snapshotScope,true).apply();
        };
        AlertDialog prompt=GenieDialogs.builder(a)
            .setTitle(l("Allow replies from your Mac?","לאפשר שליחה מהמק?"))
            .setMessage(MacDirectory.primaryTitle(g.target)+"\n\n"+replyScope()+"\n\n"+
                l("This sends no message. No additional WhatsApp device is linked.",
                "האישור לא שולח הודעה ולא מוסיף מכשיר ל־WhatsApp."))
            .setNegativeButton(l("Keep read-only","להשאיר לקריאה בלבד"),(d,b)->decline.run())
            .setOnCancelListener(d->decline.run())
            .setPositiveButton(l("Allow replies","לאפשר שליחה"),(d,b)->{
                if(SystemClock.elapsedRealtime()>=expiry||run!=consentEpoch||!replySetupAllowed(a,g))return;
                replyWorker.execute(()->{
                    String actual=run==consentEpoch&&canAccess(a,g)?archiveGrant(g.target):"";
                    MacPhotos.main.post(()->{
                        if(run!=consentEpoch||!replySetupAllowed(a,g)||SystemClock.elapsedRealtime()>=expiry)return;
                        if(grant.equals(actual)&&replace(a,g,g.target,g.choice.withReplies(grant))!=null)
                            refresh(l("Mac replies on","שליחה מהמק פעילה"));
                        else refresh(l("Check Mac sync and try again.","בדקו את הסנכרון עם המק ונסו שוב."));
                    });
                });
            }).create();
        prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prompt.setCanceledOnTouchOutside(false);
        Runnable expire=prompt::dismiss;
        prompt.setOnDismissListener(d->{
            MacPhotos.main.removeCallbacks(expire);
            if(dialog.get()==prompt)dialog.clear();
        });
        dialog=new WeakReference<>(prompt);
        prompt.show();
        prompt.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
        prompt.getButton(AlertDialog.BUTTON_NEGATIVE).setFilterTouchesWhenObscured(true);
        MacPhotos.main.postDelayed(expire,60000);
    }
    private static void checkPreviewDefault(Activity a,Grant g,String disclosed){
        if(a==null||g.previewCheck)return;
        if(disclosed==null&&(dialog.get()!=null||!a.hasWindowFocus()))return;
        if(!noticeAllowed(a,g))return;
        Context app=a.getApplicationContext();
        long run=consentEpoch;
        g.previewCheck=true;
        replyWorker.execute(()->{
            String grant=run==consentEpoch&&canAccess(app,g)?archiveGrant(g.target):"";
            MacPhotos.main.post(()->{
                g.previewCheck=false;
                if(run!=consentEpoch||!noticeAllowed(a,g))return;
                MacInboxConsent next=g.choice.afterNotice(owner(app),grant);
                if(next==null)return;
                if(disclosed==null){
                    if(dialog.get()==null&&a.hasWindowFocus()){
                        previewNotice(a,g,grant);
                    }
                }else if(disclosed.equals(grant)&&replace(app,g,g.target,next)!=null){
                    refresh(l("Mac media previews on","תצוגת המדיה במק פעילה"));
                }
            });
        });
    }
    private static void previewNotice(Activity a,Grant g,String disclosed){
        int timeout=15000;
        if(android.os.Build.VERSION.SDK_INT>=29){
            AccessibilityManager manager=a.getSystemService(AccessibilityManager.class);
            if(manager!=null)timeout=manager.getRecommendedTimeoutMillis(timeout,
                AccessibilityManager.FLAG_CONTENT_CONTROLS|AccessibilityManager.FLAG_CONTENT_TEXT);
        }
        MacInboxConsent.Notice notice=new MacInboxConsent.Notice(timeout);
        Runnable decline=()->{
            if(approved!=g)return;
            replace(a,g,g.target,g.choice.with(Access.MEDIA,""));
            refresh(l("Mac media previews off","תצוגת המדיה במק כבויה"));
        };
        String body=MacDirectory.primaryTitle(g.target)+"\n\n"+mediaScope()+"\n\n"+
            l("Older versions did not record an off choice. You can turn previews off anytime in My connections.",
              "גרסאות קודמות לא שמרו בחירה בכיבוי. אפשר לכבות בכל עת דרך החיבורים שלי.");
        AlertDialog prompt=GenieDialogs.builder(a)
            .setTitle(l("Mac previews will turn on","תצוגת המדיה במק תופעל"))
            .setMessage(body)
            .setNegativeButton(l("Keep off","להשאיר כבוי"),(d,b)->decline.run())
            .setPositiveButton(l("Allow now","הפעלה כעת"),(d,b)->checkPreviewDefault(a,g,disclosed))
            .setOnCancelListener(d->decline.run()).create();
        prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prompt.setCanceledOnTouchOutside(false);
        TextView title=new TextView(a);
        title.setTextColor(0xffecfaff);title.setTextSize(18);
        int pad=Math.round(16*a.getResources().getDisplayMetrics().density);
        title.setPadding(pad,pad,pad,0);
        prompt.setCustomTitle(title);
        Runnable count=new Runnable(){
            @Override public void run(){
                if(!prompt.isShowing()||dialog.get()!=prompt)return;
                if(!noticeAllowed(a,g)){prompt.dismiss();return;}
                boolean focused=title.isShown()&&title.hasWindowFocus()&&title.getWindowVisibility()==View.VISIBLE;
                if(!focused&&!title.getText().toString().isEmpty()){prompt.dismiss();return;}
                int seconds=notice.seconds(SystemClock.elapsedRealtime(),focused);
                if(seconds==0){
                    prompt.dismiss();
                    checkPreviewDefault(a,g,disclosed);
                    return;
                }
                if(focused)title.setText(l("Mac previews turn on in "+seconds+"s","תצוגת המדיה במק תופעל בעוד "+seconds+" שניות"));
                MacPhotos.main.postDelayed(this,1000);
            }
        };
        prompt.setOnDismissListener(d->{
            MacPhotos.main.removeCallbacks(count);
            if(dialog.get()==prompt)dialog.clear();
        });
        dialog=new WeakReference<>(prompt);
        prompt.show();
        prompt.getButton(AlertDialog.BUTTON_NEGATIVE).setFilterTouchesWhenObscured(true);
        prompt.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
        count.run();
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
        AlertDialog prompt=GenieDialogs.builder(a).setTitle(title())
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
    // The saved full-history grant can resume independently of slow
    // photo pulls. Cold startup and new permissions wait for restoration.
    static void resumeKnown(Activity a){
        Grant g=approved;
        if(g!=null&&g.choice.mode==FULL&&MacPhotos.current(g.target)&&MacDirectory.primaryPhone(g.target))resume(a);
    }
    static void restored(Activity a){
        if(foreground.get()!=a)resume(a);
    }
    static void resume(Activity a){
        wakeBackground=null;
        if(foreground.get()!=a)consentEpoch++;
        foreground=new WeakReference<>(a);
        long relayRun=++replyEpoch;
        if(replyTimer!=null)replyTimer.cancel(false);
        if(photoTimer!=null){photoTimer.cancel(false);photoTimer=null;}
        if(timer!=null)timer.cancel(false);
        long run=++epoch;
        Grant g=approved;
        if(g==null||!MacPhotos.current(g.target)||g==enabling)return;
        if(g.choice.offer()&&a instanceof GenieChat&&primary(g.target))
            MacPhotos.main.postDelayed(()->offer((GenieChat)a,g,run,4),650);
        if(!g.choice.sending()&&g.choice.mode!=STOP)return;
        Context app=a.getApplicationContext();
        if(!g.choice.replyGrant.isEmpty())
            replyTimer=replyWorker.scheduleWithFixedDelay(()->pollReplies(app,g,relayRun),0,1500,TimeUnit.MILLISECONDS);
        if(g.choice.mode==FULL)render(l("Checking sync progress…","בודקים את התקדמות הסנכרון…"));
        timer=worker.schedule(()->{
            if(!current(g,run))return;
            if(g.transfer!=null)g.transfer.reconnect();
            tick(app,g,run,0);
        },0,TimeUnit.SECONDS);
    }
    static void pause(Activity a){
        if(foreground.get()!=a)return;
        wakeBackground=null;foreground.clear();epoch++;replyEpoch++;consentEpoch++;
        if(replyTimer!=null)replyTimer.cancel(false);
        if(photoTimer!=null)photoTimer.cancel(false);
        Grant previous=approved;
        if(previous!=null&&!previous.choice.replyGrant.isEmpty())replyWorker.execute(()->stopReplies(previous.target));
        if(previous!=null&&!previous.choice.photoGrant.isEmpty())photoWorker.execute(()->stopPreview(previous));
        if(a instanceof GenieChat)synchronized(MacInbox.class){cold=null;}
        if(timer!=null)timer.cancel(false);
        AlertDialog current=dialog.get();
        if(current!=null)current.dismiss();
        Grant g=approved;
        if(g==null||!g.choice.background||g==enabling||a.isFinishing()||a.isChangingConfigurations())return;
        long run=epoch;
        Context app=a.getApplicationContext();
        MacInboxConsent.Backfill window=new MacInboxConsent.Backfill(SystemClock.elapsedRealtime(),MacPhotos.backgroundDeadline());
        timer=worker.schedule(()->continueHistory(app,g,run,window,0),350,TimeUnit.MILLISECONDS);
    }
    private static boolean allowed(Context app,Grant g,long run,MacInboxConsent.Backfill window,int sent){
        if(!current(g,run)||!g.choice.background||MacPhotos.backgroundDeadline()!=window.deadline
            ||!available(app,g.target)||!MacDirectory.primaryPhone(g.target))return false;
        return powerAndWifi(app,window,sent);
    }
    private static boolean powerAndWifi(Context app,MacInboxConsent.Backfill window,int sent){
        ConnectivityManager net=app.getSystemService(ConnectivityManager.class);
        BatteryManager battery=app.getSystemService(BatteryManager.class);
        PowerManager power=app.getSystemService(PowerManager.class);
        if(net==null||battery==null||power==null)return false;
        NetworkCapabilities caps=net.getNetworkCapabilities(net.getActiveNetwork());
        boolean wifi=caps!=null&&caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            &&caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)&&!net.isActiveNetworkMetered();
        boolean saver=power.isDeviceIdleMode()||power.isPowerSaveMode()
            ||net.getRestrictBackgroundStatus()==ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED;
        return window.allows(SystemClock.elapsedRealtime(),sent,wifi,saver,battery.isCharging(),
            battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
    }
    // A running notification service owns this event. Do not start a service,
    // restore a link or change the network to create one.
    static void notification(Context app,BooleanSupplier running){
        changed(-1);
        Grant g=approved;
        if(g==null||g.choice.wifiGrant.isEmpty())return;
        MacPhotos.main.post(()->{
            long run=epoch,now=SystemClock.elapsedRealtime();
            if(foreground.get()!=null||eventRun==run||!current(g,run)||!g.historyReady)return;
            eventRun=run;
            MacInboxConsent.Backfill window=new MacInboxConsent.Backfill(now,Long.MAX_VALUE);
            worker.execute(()->wifiUpdate(app,g,run,window,running,0));
        });
    }
    private static void wifiUpdate(Context app,Grant g,long run,MacInboxConsent.Backfill window,BooleanSupplier running,int sent){
        long changes=g.changes;
        boolean more=false,done=false;
        try{
            BooleanSupplier active=()->current(g,run)&&g.historyReady&&running.getAsBoolean()
                &&ChatNotifications.enabled(app)&&ChatNotifications.allowed(app)&&canAccess(app,g)
                &&powerAndWifi(app,window,sent);
            MacInboxTransfer.Status result=g.transfer.wifiUpdate(g.target,g.choice,
                input->WhatsApp.macSnapshot(app,input),active,SystemClock.elapsedRealtime(),sent==0);
            more=result==MacInboxTransfer.Status.PROGRESS||result==MacInboxTransfer.Status.VERIFY;
            // A newer committed revision can cancel the in-flight read. Only a
            // distinct notification event may request its replacement.
            done=result==MacInboxTransfer.Status.READY||result==MacInboxTransfer.Status.IDLE
                ||result==MacInboxTransfer.Status.CANCELLED;
        }catch(Exception ignored){} // No background retry or polling.
        boolean pending=more,finished=done;
        MacPhotos.main.post(()->{
            if(eventRun!=run)return;
            if(current(g,run)&&(pending||finished&&changes!=g.changes)
                &&sent+1<MacInboxConsent.Backfill.MAX_PAGES&&SystemClock.elapsedRealtime()<window.deadline){
                worker.execute(()->wifiUpdate(app,g,run,window,running,sent+1));
            }else eventRun=-1;
        });
    }
    // Idle after catch-up means no pending pages, not the end of the opt-in
    // window. Reuse the notification signal and the existing link heartbeat.
    // No new service, wake lock, background timer or permission is needed.
    private static void continueHistory(Context app,Grant g,long run,MacInboxConsent.Backfill window,int sent){
        try{
            long changes=g.changes;
            MacInboxTransfer.Status result=g.transfer.continueHistory(g.target,g.choice,
                input->WhatsApp.macSnapshot(app,input),()->allowed(app,g,run,window,sent),SystemClock.elapsedRealtime());
            boolean more=result==MacInboxTransfer.Status.PROGRESS;
            boolean idle=result==MacInboxTransfer.Status.IDLE;
            boolean verify=result==MacInboxTransfer.Status.VERIFY;
            if(!more&&!idle&&!verify&&result!=MacInboxTransfer.Status.READY)return;
            if(!more&&current(g,run))g.historyReady=true;
            int count=idle?sent:sent+1;
            if(!allowed(app,g,run,window,count))return;
            MacPhotos.main.post(()->{
                if(!current(g,run))return;
                Runnable next=()->{
                    if(current(g,run)&&SystemClock.elapsedRealtime()<window.deadline)
                        timer=worker.schedule(()->continueHistory(app,g,run,window,count),more?250:50,TimeUnit.MILLISECONDS);
                };
                if(more||verify||changes!=g.changes)next.run();
                else wakeBackground=next;
            });
        }catch(Exception ignored){} // Foreground sync resumes from the receiver.
    }
    // Invoked on main only. Take the work item before scheduling so a burst
    // cannot start a second transfer or reset either budget.
    static void pulse(){
        Runnable next=wakeBackground;
        wakeBackground=null;
        if(next!=null)next.run();
    }
    // A restored default network can interrupt a sleeping retry. Message or
    // typing bursts alone must never bypass a failed connection's backoff.
    static void reachable(){
        Grant g=approved;
        if(g==null||g.choice.mode!=FULL)return;
        MacPhotos.main.post(()->{
            Activity a=foreground.get();
            if(a==null||!current(g,retryEpoch)||timer==null||timer.getDelay(TimeUnit.MILLISECONDS)<=100)return;
            timer.cancel(false);
            Context app=a.getApplicationContext();
            long run=++epoch;
            timer=worker.schedule(()->{
                if(!current(g,run))return;
                g.transfer.reconnect();
                tick(app,g,run,0);
            },50,TimeUnit.MILLISECONDS);
        });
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
    // Both the UI and the native notification service can signal a committed
    // change. No message data or account identity crosses this boundary.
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
            if(a==null){pulse();return;}
            if(!current(g,idleEpoch)||timer==null||timer.getDelay(TimeUnit.MILLISECONDS)<=40)return;
            timer.cancel(false);
            long run=++epoch;
            Context app=a.getApplicationContext();
            timer=worker.schedule(()->tick(app,g,run,0),35,TimeUnit.MILLISECONDS);
        });
    }
    private static String retryLabel(MacInboxTransfer transfer){
        switch(transfer.stage){
            case ACCOUNT:return l("Waiting for WhatsApp","ממתינים ל־WhatsApp");
            case GRANT:return l("Checking Mac approval","בודקים אישור מהמק");
            case POSITION:return l("Checking last page on Mac","בודקים את העמוד האחרון במק");
            case PREPARE:return l("Preparing next page","מכינים את העמוד הבא");
            default:return l("Waiting for Mac confirmation","ממתינים לאישור העברה מהמק");
        }
    }
    private static void tick(Context app,Grant g,long run,int failures){
        if(!current(g,run))return;
        long changes=g.changes;
        boolean ready=false;
        String message=l("Waiting for the Mac · Retrying automatically","ממתינים למק · ננסה שוב אוטומטית");
        int delay=Math.min(60,(g.choice.mode==FULL?1:5)<<Math.min(6,failures))*1000;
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
                message=primary(g.target)?l("Sync paused · Unlock or leave incognito mode","הסנכרון מושהה · פתחו את הנעילה או צאו מגלישה בסתר"):
                    l("Waiting for primary phone approval","ממתינים לאישור הטלפון הראשי");
                retry=false;
            }else{
                MacInboxTransfer.Status result=g.transfer.sync(g.target,g.choice.owner,
                    input->WhatsApp.macSnapshot(app,input),()->current(g,run)&&available(app,g.target),
                    SystemClock.elapsedRealtime());
                retry=result==MacInboxTransfer.Status.RETRY;
                switch(result){
                    case VERIFY: ready=true;delay=35;message=l("Checking for new messages…","בודקים אם יש הודעות חדשות…");break;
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
        if(g.choice.mode==FULL){
            MacInboxTransfer t=g.transfer;
            if(retry){
                message=retryLabel(t)+(t.reply>=400?" ("+t.reply+")":"")
                    +l(" · Attempt "," · ניסיון ")+(failures+1)+l(" · Next in "," · שוב בעוד ")+(delay/1000)+l("s"," שניות");
            }
            if(t.confirmed==1)message+=l(" · 1 page confirmed"," · עמוד אחד אושר");
            else if(t.confirmed>1)message+=" · "+t.confirmed+l(" pages confirmed"," עמודים אושרו");
        }
        String status=message;
        boolean sleep=ready&&g.choice.mode==FULL;
        int next=retry?failures+1:0,millis=retry||delay<=100?delay:4000;
        MacPhotos.main.post(()->{
            if(!current(g,run))return;
            if(detail.get()!=null)render(g.choice.mode==FULL&&!unlocked(app)
                ?l("Sync paused · Unlock or leave incognito mode","הסנכרון מושהה · פתחו את הנעילה או צאו מגלישה בסתר"):status);
            g.historyReady=sleep;
            if(photoTimer==null&&g.transfer!=null&&g.transfer.previewsReady()){
                // Start immediately on the first verified baseline. A new
                // text and a directory refresh do not end this foreground.
                long session=consentEpoch;
                photoTimer=photoWorker.scheduleWithFixedDelay(()->pollPhotos(app,g,session,false),0,2000,TimeUnit.MILLISECONDS);
            }
            if(sleep&&g.choice.needsMediaNotice())checkPreviewDefault(foreground.get(),g,null);
            else if(sleep&&g.choice.canOfferReplies())checkReplyRequest(foreground.get(),g);
            idleEpoch=sleep?run:-1;
            retryEpoch=next>0?run:-1;
            int wait=sleep&&changes!=g.changes?35:millis;
            timer=worker.schedule(()->tick(app,g,run,next),wait,TimeUnit.MILLISECONDS);
        });
    }
}
