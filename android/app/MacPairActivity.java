package io.akeyo.genie.qa;

import android.app.Activity;
import android.graphics.drawable.GradientDrawable;
import android.graphics.*;
import android.os.Bundle;
import android.text.InputFilter;
import android.os.SystemClock;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import static io.akeyo.genie.qa.MacPhotos.l;

/** A public QR can show this page. It cannot grant access or replace a saved pair. */
public class MacPairActivity extends Activity {
    // Only Genie's non-exported entry can manage a saved link or local identity.
    public static final class Settings extends MacPairActivity {
        @Override protected void onResume(){
            super.onResume();
            if(getIntent().getDataString()==null)resumeSettings();
        }
        @Override protected void onPause(){MacInbox.pause(this);super.onPause();}
    }
    private String address,token;
    private MacWire candidate;
    private TextView info,code,action;
    private EditText name;
    private boolean extra,hadPrimary;
    private ProgressBar progress;
    private TextView phoneLabel;
    private CheckBox copy,profile,replies,media;
    private TextView scope,profileScope;
    private boolean include,choiceOffered,profileOffered,includeProfile,includeReplies,includeMedia;
    private MacPersonal personal;
    private String phoneOwner="";
    private final MacInboxConsent.PairChoice replyChoice=new MacInboxConsent.PairChoice();
    private final MacInboxConsent.PairChoice mediaChoice=new MacInboxConsent.PairChoice();
    private MacPairApproval approval;
    private MacPairApproval.Invitation invitation;
    private boolean waiting,automatic,resumed;
    private MacPairApproval.Probe probe;
    private final Runnable expire=()->{
        if(probe!=null||approval==null&&code.getVisibility()==View.VISIBLE)expired();
    };
    private final Runnable retry=()->{
        waiting=false;
        if(approval!=null)exchange(approval);
    };
    private void saveAccount(MacWire target,String value){
        MacPhotos.network.execute(()->{
            try{
                if(!MacPhotos.current(target))throw new IllegalStateException();
                if(value==null)MacAccount.enable(this,target);else MacAccount.rename(this,value);
                runOnUiThread(this::finish);
            }catch(Exception e){runOnUiThread(()->info.setText(l("Enable sync on the Mac and check both Genie IDs.","הפעילו סנכרון במק ובדקו את המזהה בשני המכשירים.")));}
        });
    }
    private int dp(int d){return Math.round(d*getResources().getDisplayMetrics().density);}
    private TextView label(LinearLayout parent,String text,int sp,int color){
        TextView v=new TextView(this);v.setText(text);v.setTextColor(color);v.setTextSize(sp);
        v.setGravity(Gravity.CENTER);v.setPadding(0,dp(10),0,dp(10));parent.addView(v,-1,-2);return v;
    }
    private void style(TextView view){
        GradientDrawable bg=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{0xff91f7ec,0xffc6c8ff,0xffffd7e5});
        bg.setCornerRadius(dp(28));view.setBackground(bg);view.setMinHeight(dp(54));view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setFilterTouchesWhenObscured(true);
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);
        scroll.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff184650,0xff141831,0xff332547}));
        LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(32),dp(26),dp(32),dp(26));panel.setGravity(Gravity.CENTER);
        scroll.addView(panel,-1,-2);setContentView(scroll);
        label(panel,"Genie   ✦   Mac",26,Color.WHITE).setTypeface(Typeface.DEFAULT_BOLD);
        info=label(panel,"",16,0xffd3d8ed);
        code=label(panel,"",37,0xff95f5e4);code.setTypeface(Typeface.MONOSPACE);code.setTextDirection(View.TEXT_DIRECTION_LTR);
        phoneLabel=label(panel,l("This Android phone · Optional name","טלפון ה־Android הזה · שם לבחירה"),14,0xffd3d8ed);
        phoneLabel.setVisibility(View.GONE);
        name=new EditText(this);name.setSingleLine();name.setHint(l("Your display name","שם לתצוגה"));
        name.setHintTextColor(0xffb7bad0);name.setTextColor(Color.WHITE);name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(40)});
        name.setVisibility(View.GONE);panel.addView(name,-1,dp(64));
        action=label(panel,"",17,0xff141a2b);style(action);
        label(panel,l("Close","סגירה"),16,Color.WHITE).setOnClickListener(v->finish());
        address=getIntent().getDataString();
        if(this instanceof Settings&&address==null){
            if(MacPhotos.saved(this)){
                settingsPanel=panel;
                action.setVisibility(View.GONE);
                return;
            }
            identityControls(panel);
            directoryControls(panel);
        }else{
            if(!android.content.Intent.ACTION_VIEW.equals(getIntent().getAction())||address==null||address.length()>192){
                finish();return;
            }
            try{
                invitation=MacPairApproval.Invitation.parse(address);
                if(invitation!=null){
                    // The one-use QR never enters connection storage or a restored view.
                    address=invitation.address;
                    getIntent().setData(android.net.Uri.EMPTY);
                    if(state!=null||fromHistory())throw new java.io.IOException();
                }
                token=MacWire.newKey();candidate=MacPhotos.wire(address,token);
            }catch(Exception e){
                if(invitation!=null)invitation.discard();
                action.setVisibility(View.GONE);
                info.setText(l("Invalid link. Scan a new code in Genie on your Mac.","קישור לא תקין. סרקו קוד חדש מג׳יני במק."));
                return;
            }
            hadPrimary=MacPhotos.saved(this);
            extra=hadPrimary||invitation!=null&&invitation.extra;
        }
        if(address==null){
            info.setText(l("Scan the QR on your own Mac. If your camera shows text, paste it below. A relay may see network addresses.","סרקו את הקוד במק שלכם. אם המצלמה מציגה טקסט, הדביקו אותו כאן. שרת ממסר עשוי לראות כתובות רשת."));
            name.setHint(l("Paste the scanned text","הדבקת הטקסט מהסריקה"));
            name.setVisibility(View.VISIBLE);
            name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(192)});
            name.setTextDirection(View.TEXT_DIRECTION_LTR);
            name.setSaveEnabled(false);
            name.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            name.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
            action.setText(l("Compare codes","השוואת קודים"));
            action.setOnClickListener(v->{
                String text=name.getText().toString().trim();
                try{
                    MacPairApproval.Invitation pasted=MacPairApproval.Invitation.parse(text);
                    if(pasted!=null)pasted.discard();
                    new MacWire(pasted==null?text:pasted.address,MacWire.newKey());
                    name.setText("");
                    startActivity(new android.content.Intent(this,Settings.class).setAction(android.content.Intent.ACTION_VIEW)
                        .addFlags(android.content.Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS).setData(android.net.Uri.parse(text)));
                    finish();
                }catch(Exception e){name.setError(l("Scan the code from Genie","סרקו את הקוד מג׳יני"));}
            });return;
        }
        info.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        code.setVisibility(View.GONE);
        code.setLetterSpacing(.12f);
        progress=new ProgressBar(this);
        progress.setVisibility(View.GONE);
        panel.addView(progress,panel.indexOfChild(code),new LinearLayout.LayoutParams(dp(32),dp(32)));
        if(!extra){
            profile=option(panel,l("Sync Genie profile & layout","סנכרון פרופיל Genie וסידור התיבה"));
            profileScope=explanation(panel);
            copy=option(panel,l("Sync WhatsApp with my Mac","סנכרון WhatsApp עם המק שלי"));
            scope=explanation(panel);
            replies=option(panel,MacInbox.replyScope());
            replies.setOnClickListener(v->replyChoice.choose(phoneOwner,replies.isChecked()));
            media=option(panel,MacInbox.mediaScope());
            media.setOnClickListener(v->mediaChoice.choose(phoneOwner,media.isChecked()));
        }
        name.setHint("Android");
        name.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        name.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        name.setGravity(Gravity.CENTER);
        name.setContentDescription(phoneLabel.getText());
        label(panel,candidate.remote()?l("Only link your own Mac. A relay may see network addresses.","קשרו רק מק ששייך לכם. שרת ממסר עשוי לראות כתובות רשת."):l("Only link your own Mac on this network.","קשרו רק מק שלכם ברשת הזו."),14,0xffd3d8ed);
        if(extra)label(panel,l("Device status only. No messages, media or profile sync. Other links stay unchanged.","מצב המכשירים בלבד. ללא הודעות, מדיה או סנכרון פרופיל. חיבורים אחרים יישמרו."),15,0xffd3d8ed);
        action.setOnClickListener(v->step());
        // Exported LAN URLs always need a tap. Internet links have no host or port.
        automatic=MacPairApproval.Probe.automatic(candidate,this instanceof Settings,state==null,fromHistory())
            &&MacInbox.unlocked(this);
        if(automatic)connecting();
        else{
            info.setText(l("Open Genie on your own Mac to compare the six digits.","פתחו את ג׳יני במק שלכם להשוואת שש הספרות."));
            action.setText(l("Compare codes","השוואת קודים"));
        }
    }
    private CheckBox option(LinearLayout panel,String title){
        CheckBox option=new CheckBox(this);
        option.setText(title);
        option.setTextSize(16);option.setTextColor(0xff95f5e4);option.setMinHeight(dp(48));
        option.setFilterTouchesWhenObscured(true);option.setSaveEnabled(false);
        option.setOnCheckedChangeListener((button,checked)->updateAction());
        option.setVisibility(View.GONE);
        panel.addView(option,panel.indexOfChild(action),new LinearLayout.LayoutParams(-1,-2));
        return option;
    }
    private TextView explanation(LinearLayout panel){
        TextView text=new TextView(this);text.setTextSize(14);text.setTextColor(0xffd3d8ed);
        text.setPadding(0,0,0,dp(10));text.setVisibility(View.GONE);
        panel.addView(text,panel.indexOfChild(action),new LinearLayout.LayoutParams(-1,-2));
        return text;
    }
    // Settings can be the first activity restored after process death. A
    // saved file alone is not a usable peer. Join the normal serial restore
    // queue, then render only for the exact connection that was restored.
    private LinearLayout settingsPanel;
    private MacWire settingsPeer;
    private int restoreAttempt;
    private final Runnable slowRestore=()->{
        if(resumed&&settingsPanel!=null&&!isFinishing()&&!isDestroyed())
            retryRestore(l("Restoring the link is taking longer than usual.","שחזור החיבור למק נמשך יותר מהרגיל."));
    };
    private void retryRestore(String message){
        info.setText(message);
        action.setVisibility(View.VISIBLE);
        action.setText(l("Try again","ניסיון נוסף"));
        action.setOnClickListener(v->resumeSettings());
    }
    final void resumeSettings(){
        if(!resumed||isFinishing()||isDestroyed())return;
        if(settingsPanel==null){
            if(settingsPeer!=null&&!MacPhotos.current(settingsPeer)){recreate();return;}
            MacInbox.resume(this);
            return;
        }
        if(!MacPhotos.saved(this)){recreate();return;}
        int attempt=++restoreAttempt;
        MacPhotos.main.removeCallbacks(slowRestore);
        MacWire active=MacPhotos.connection();
        if(MacPhotos.current(active)&&MacDirectory.active(active)){showSettings(active);return;}
        action.setVisibility(View.GONE);
        info.setText(l("Restoring your Mac link…","משחזרים את החיבור למק…"));
        MacPhotos.main.postDelayed(slowRestore,8000);
        android.content.Context app=getApplicationContext();
        MacPhotos.network.execute(()->{
            MacWire loaded=null;
            try{
                MacPhotos.restore(app);
                MacWire peer=MacPhotos.connection();
                if(MacPhotos.current(peer)){
                    MacDirectory.restore(app);
                    loaded=peer;
                }
            }catch(Exception ignored){} // Keep the saved link for retry.
            MacWire target=loaded;
            MacPhotos.main.post(()->{
                if(attempt!=restoreAttempt||!resumed||isFinishing()||isDestroyed())return;
                MacPhotos.main.removeCallbacks(slowRestore);
                showSettings(target);
            });
        });
    }
    private void pauseSettings(){
        restoreAttempt++;
        MacPhotos.main.removeCallbacks(slowRestore);
    }
    private void showSettings(MacWire target){
        if(settingsPanel==null)return;
        if(!MacPhotos.current(target)){
            if(!MacPhotos.saved(this)){recreate();return;}
            retryRestore(l("Couldn’t restore your Mac link. Unlock the phone and retry.","לא ניתן לשחזר את החיבור למק. פתחו את נעילת הטלפון ונסו שוב."));
            return;
        }
        LinearLayout panel=settingsPanel;
        settingsPanel=null;
        settingsPeer=target;
        identityControls(panel);
        directoryControls(panel);
        linkedControls(panel,target);
        MacInbox.resume(this);
    }
    private void linkedControls(LinearLayout panel,MacWire target){
        if(MacDirectory.secondaryPhone(target)){
            info.setText(l("Linked for My connections only. Profile and photo sharing are reserved for the first phone.","מקושר להצגת החיבורים שלי בלבד. סנכרון פרופיל ותמונות זמין בטלפון הראשון."));
            unlink(target);return;
        }
        info.setText(l("This phone already has a Mac link. Unlinking stops transfers here. Remove this phone on the Mac as well if it is offline.","הטלפון כבר מקושר. ניתוק עוצר את ההעברה כאן. אם המק לא זמין, הסירו את הטלפון גם שם."));
        label(panel,l("Genie account","חשבון Genie"),20,Color.WHITE);
        boolean enabled=MacAccount.enabled();
        label(panel,enabled?l("Profile and layout sync is on. If edits overlap, Mac choices win. No passwords or chat content are shared by this setting.","סנכרון הפרופיל וסידור התיבה פעיל. בהתנגשות עדיפה הבחירה במק. הגדרה זו אינה מעבירה סיסמאות או תוכן שיחות."):
            l("To sync your name, channel order, Main and unread dots, enable sync on the Mac too.","הפעילו סנכרון גם במק כדי לסנכרן שם, סדר ערוצים, תצוגה בראשי ונקודות חיווי."),15,0xffd3d8ed);
        if(enabled&&!MacAccount.identifier().isEmpty()){
            label(panel,"Genie · "+MacAccount.identifier().substring(0,8),15,0xff95f5e4);
            name.setVisibility(View.VISIBLE);name.setText(MacAccount.name());
            boolean organize=MacAccount.organizing();
            label(panel,l("Optional · Sync local archive and Main choices, including chat IDs, for connected WhatsApp and Telegram accounts. Enable on both devices.","אפשר לסנכרן החלטות ארכיון וראשי בג׳יני, כולל מזהי שיחות בוואטסאפ ובטלגרם המחוברים. נדרש אישור בשני המכשירים."),14,0xffd3d8ed);
            TextView layout=label(panel,organize?l("Stop syncing chat choices","הפסקת סנכרון בחירות לשיחות"):l("Sync chat choices","סנכרון בחירות לשיחות"),16,0xff95f5e4);
            layout.setFilterTouchesWhenObscured(true);
            layout.setOnClickListener(v->MacPhotos.network.execute(()->{
                try{MacAccount.organize(this,target,!organize);runOnUiThread(this::finish);}
                catch(Exception e){runOnUiThread(()->info.setText(l("Reopen after pairing.","פתחו שוב לאחר הצימוד.")));}
            }));
            label(panel,l("Save name","שמירת שם"),16,0xff95f5e4).setOnClickListener(v->saveAccount(target,name.getText().toString().trim()));
        }else if(enabled)label(panel,l("Waiting for Mac approval","ממתין לאישור במק"),15,0xff95f5e4);
        TextView toggle=label(panel,enabled?l("Stop account sync","הפסקת סנכרון החשבון"):l("Sync account","סנכרון החשבון"),17,0xff95f5e4);
        toggle.setFilterTouchesWhenObscured(true);
        toggle.setOnClickListener(v->{if(enabled){MacAccount.rememberOptOut(this);MacAccount.clear(this);finish();}else saveAccount(target,null);});
        MacInbox.controls(this,panel,target);
        unlink(target);
    }
    private void unlink(MacWire target){
        if(!MacPhotos.current(target)){action.setVisibility(View.GONE);return;}
        action.setVisibility(View.VISIBLE);
        action.setText(l("Unlink ","ניתוק ")+MacDirectory.primaryTitle(target));
        action.setOnClickListener(v->{
            if(MacPhotos.current(target)){MacPhotos.forget(this,target);finish();}
        });
    }
    private void directoryControls(LinearLayout parent){
        for(java.util.Map.Entry<String,String> entry:MacDirectory.extras().entrySet()){
            TextView remove=label(parent,l("Unlink ","ניתוק ")+entry.getValue()+" · "+entry.getKey().substring(0,4),16,0xfff4b9ce);
            remove.setFilterTouchesWhenObscured(true);
            remove.setOnClickListener(v->{MacDirectory.forgetExtra(this,entry.getKey());finish();});
        }
        if(!MacPhotos.saved(this))return;
        label(parent,l("Scan another Mac’s QR to add it. The first Mac handles media and profile preferences.","כדי להוסיף מק סרקו את הקוד שלו. מדיה והעדפות פרופיל נשארות מול המק הראשון."),14,0xffd3d8ed);
        MacWire target=MacPhotos.connection();
        if(target==null||MacDirectory.active(target))return;
        label(parent,l("Share this device label and service availability with your linked devices. Messages and sign-in details stay private.","שיתוף שם המכשיר וזמינות השירותים עם המכשירים המקושרים. פרטי כניסה והודעות נשארים פרטיים."),14,0xffd3d8ed);
        TextView add=label(parent,l("Enable My connections","הפעלת החיבורים שלי"),16,0xff95f5e4);
        add.setFilterTouchesWhenObscured(true);
        add.setOnClickListener(v->MacPhotos.network.execute(()->{
            try{MacDirectory.allow(this,target,"Android","","");runOnUiThread(this::finish);}
            catch(Exception e){runOnUiThread(()->info.setText(l("Check your Mac link.","בדקו את החיבור למק.")));}
        }));
    }
    private void identityControls(LinearLayout parent){
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        parent.addView(box,-1,-2);
        MacPhotos.network.execute(()->{
            try{
                GenieIdentity own=GenieIdentity.read(this);
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    label(box,l("On this phone","בטלפון הזה"),18,Color.WHITE).setTypeface(Typeface.DEFAULT_BOLD);
                    if(own==null){
                        if(MacAccount.enabled()){
                            String id=MacAccount.identifier(),display=MacAccount.name();
                            if(!id.isEmpty()){
                                identityButton(box,l("Keep my ID and name after unlinking","שמירת המזהה והשם גם אחרי ניתוק"),()->{
                                    if(!id.equals(MacAccount.identifier()))throw new java.io.IOException();
                                    GenieIdentity.keep(this,id,display);return "";
                                });
                            }
                            return;
                        }
                        label(box,l("If you already have a Mac profile, use account sync. Otherwise you can create a local Genie ID here. It stays here after unlinking.","אם כבר יש פרופיל במק, השתמשו בסנכרון החשבון. אחרת אפשר ליצור מזהה Genie מקומי כאן. הוא יישמר גם אחרי ניתוק."),14,0xffd3d8ed);
                        EditText display=new EditText(this);
                        display.setSingleLine();display.setHint(l("Display name","שם לתצוגה"));
                        display.setTextColor(Color.WHITE);display.setHintTextColor(0xffb7bad0);
                        display.setFilters(new InputFilter[]{new InputFilter.LengthFilter(40)});
                        display.setSaveEnabled(false);
                        box.addView(display,-1,dp(56));
                        TextView create=label(box,l("Create local Genie ID","יצירת מזהה Genie מקומי"),16,0xff95f5e4);
                        create.setFilterTouchesWhenObscured(true);
                        create.setOnClickListener(v->{
                            String text=display.getText().toString().trim();
                            if(text.isEmpty()){display.setError(l("Enter a name","יש להזין שם"));return;}
                            runIdentity(create,()->{GenieIdentity.create(this,text);return "";});
                        });
                    }else{
                        label(box,own.name+"  ·  "+own.id.substring(0,8),18,0xff95f5e4);
                        if(!MacAccount.enabled()){
                            MacWire target=MacPhotos.connection();
                            if(target!=null){
                                label(box,l("Send just this name and ID to your paired Mac. Accept there in Genie account within two minutes. Enable sync separately.","שלחו רק את השם והמזהה למק המצומד. אשרו שם בחשבון Genie תוך שתי דקות. הפעלת הסנכרון נפרדת."),14,0xffd3d8ed);
                                identityButton(box,l("Use on an empty Mac","העברה למק ללא פרופיל"),()->{
                                    if(!MacPhotos.current(target)||!own.id.equals(GenieIdentity.read(this).id))throw new java.io.IOException();
                                    int status=target.send("offer",own.data(),null).status;
                                    return status==204?l("Open Genie account on your Mac to accept.","פתחו חשבון Genie במק ואשרו את ההעברה."):l("Check the Mac. You can only import into an empty profile.","בדקו את המק. ייבוא אפשרי רק כשאין בו פרופיל.");
                                });
                            }
                            TextView forget=label(box,l("Remove local ID…","הסרת מזהה מקומי…"),14,0xfff4b9ce);
                            forget.setFilterTouchesWhenObscured(true);
                            forget.setOnClickListener(v->{
                                forget.setVisibility(View.GONE);
                                label(box,l("This removes your saved ID and name here. If you have no other copy, you cannot restore this identity.","השם והמזהה יוסרו מהטלפון. בלי עותק נוסף לא יהיה ניתן לשחזר אותם."),14,0xffd3d8ed);
                                identityButton(box,l("Remove from this phone","הסרה מהטלפון הזה"),()->{GenieIdentity.forget(this,own.id);return "";});
                            });
                        }
                    }
                });
            }catch(Exception e){runOnUiThread(()->info.setText(l("Could not unlock this phone’s ID.","המזהה בטלפון נעול.")));}
        });
    }
    private interface Operation{String run()throws Exception;}
    private void identityButton(LinearLayout parent,String text,Operation task){
        TextView view=label(parent,text,16,0xff95f5e4);
        view.setFilterTouchesWhenObscured(true);
        view.setOnClickListener(v->runIdentity(view,task));
    }
    private void runIdentity(TextView button,Operation task){
        button.setEnabled(false);
        MacPhotos.network.execute(()->{
            try{
                if(isFinishing()||isDestroyed())return;
                String message=task.run();
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    if(message.isEmpty())recreate();
                    else {button.setEnabled(true);info.setText(message);Toast.makeText(this,message,Toast.LENGTH_LONG).show();}
                });
            }catch(Exception e){runOnUiThread(()->{button.setEnabled(true);info.setText(l("Check the name and paired Mac. No other ID can replace this one.","בדקו את השם ואת המק המצומד. אי אפשר להחליף מזהה קיים."));});}
        });
    }
    @Override protected void onResume(){
        super.onResume();
        resumed=true;
        startIfVisible();
    }
    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(focused)startIfVisible();
    }
    private boolean fromHistory(){
        return (getIntent().getFlags()&android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)!=0;
    }
    private void startIfVisible(){
        if(!automatic||!resumed||!hasWindowFocus()||isFinishing()||isDestroyed())return;
        automatic=false;
        if(!MacInbox.unlocked(this)){interrupted();return;}
        requestDigits();
    }
    @Override protected void onPause(){
        resumed=false;
        if(settingsPanel!=null)pauseSettings();
        if(approval!=null)approval.stop();
        MacPhotos.main.removeCallbacks(retry);
        MacPhotos.main.removeCallbacks(expire);
        if(automatic||probe!=null||waiting||progress!=null&&approval==null&&code.getVisibility()==View.VISIBLE)
            interrupted();
        super.onPause();
    }
    @Override protected void onDestroy(){
        if(invitation!=null)invitation.discard();
        MacWire pending=candidate;
        if(pending!=null)MacPhotos.network.execute(()->{if(!MacPhotos.current(pending)&&!MacDirectory.owns(pending))pending.close();});
        super.onDestroy();
    }
    private void busy(boolean active){
        progress.setVisibility(active?View.VISIBLE:View.GONE);
        action.setEnabled(!active);
        name.setEnabled(!active);
        if(copy!=null){
            boolean open=!active&&MacInbox.unlocked(this);
            copy.setEnabled(open);profile.setEnabled(open&&personal!=null);
            replies.setEnabled(open&&copy.isChecked()&&!phoneOwner.isEmpty());
            media.setEnabled(replies.isEnabled());
        }
        action.setAlpha(active?.78f:1f);
    }
    private void connecting(){
        busy(true);
        info.setText(l("Waiting for Mac…","ממתינים למק…"));
        action.setText(l("Getting the six digits…","מקבלים את שש הספרות…"));
    }
    private void requestDigits(){
        if(probe!=null||approval!=null||code.getVisibility()==View.VISIBLE)return;
        connecting();
        MacPairApproval.Probe current=new MacPairApproval.Probe(candidate,SystemClock::elapsedRealtime);
        probe=current;
        MacPhotos.main.postDelayed(expire,MacPairApproval.Probe.LIMIT_MS);
        MacPhotos.network.execute(()->{
            try{
                if(!current.active()||isFinishing()||isDestroyed())return;
                String digits=current.read();
                if(digits==null)return;
                MacPersonal prepared=extra?null:MacPersonal.prepare(getApplicationContext(),candidate);
                runOnUiThread(()->{
                    if(probe!=current||!resumed||!current.active())return;
                    probe=null;
                    MacPhotos.main.removeCallbacks(expire);
                    showDigits(digits,prepared);
                    MacPhotos.main.postDelayed(expire,MacPairApproval.WAIT_MS);
                });
            }catch(Exception e){runOnUiThread(()->{if(probe==current)expired();});}
        });
    }
    private void step(){
        if(!resumed||!hasWindowFocus()||!action.isEnabled()||isFinishing())return;
        if(code.getVisibility()!=View.VISIBLE){requestDigits();return;}
        boolean unlocked=MacInbox.unlocked(this);
        include=unlocked&&selected(copy);
        includeReplies=replyChoice.confirmed(!extra,include,selected(replies),phoneOwner);
        includeMedia=mediaChoice.confirmed(!extra,include,selected(media),phoneOwner);
        includeProfile=unlocked&&personal!=null&&selected(profile);
        try{approval=new MacPairApproval(candidate,code.getText().toString(),name.getText().toString(),SystemClock::elapsedRealtime,invitation,includeProfile,extra);}
        catch(IllegalArgumentException e){
            name.requestFocus();name.setError(l("Enter a short name without an email address","יש להזין שם קצר ללא כתובת דוא״ל"));return;
        }
        MacPhotos.main.removeCallbacks(expire);
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(name.getWindowToken(),0);
        name.clearFocus();
        busy(true);
        if(invitation==null){
            info.setText(l("If the six digits match, click “Codes match” on your Mac. This phone will finish linking automatically.","אם שש הספרות זהות, לחצו על ״הקודים זהים״ במק. הצימוד בטלפון יושלם אוטומטית."));
            action.setText(l("Waiting for Mac…","ממתינים למק…"));
        }else{
            info.setText(l("Keep Genie open on both devices.","השאירו את ג׳יני פתוחה בשני המכשירים."));
            action.setText(l("Linking your Mac…","מקשרים את המק…"));
        }
        exchange(approval);
    }
    private void expired(){
        interrupted();
        if(invitation==null&&!isFinishing()&&!isDestroyed())info.setText(l("No current code. Keep Genie open on both devices and try again. If the code expired, show a new QR on your Mac and scan it.","אין קוד בתוקף. השאירו את ג׳יני פתוחה בשני המכשירים ונסו שוב. אם הקוד פג, הציגו קוד QR חדש במק וסרקו אותו."));
    }
    private void interrupted(){
        automatic=false;
        if(probe!=null)probe.stop();
        probe=null;
        MacPhotos.main.removeCallbacks(expire);
        waiting=false;approval=null;
        if(isFinishing()||isDestroyed())return;
        busy(false);
        phoneLabel.setVisibility(View.GONE);name.setVisibility(View.GONE);code.setVisibility(View.GONE);
        if(copy!=null){
            personal=null;
            copy.setVisibility(View.GONE);scope.setVisibility(View.GONE);
            replies.setVisibility(View.GONE);
            media.setVisibility(View.GONE);
            profile.setVisibility(View.GONE);profileScope.setVisibility(View.GONE);
        }
        if(invitation!=null){
            invitation.discard();
            action.setVisibility(View.GONE);
            info.setText(l("Linking stopped. Open a fresh QR in Genie on your Mac and scan it again.","הצימוד נעצר. הציגו קוד QR חדש בג׳יני במק וסרקו אותו שוב."));
            return;
        }
        info.setText(l("Linking stopped. Compare again or scan a new code if it expired.","הצימוד נעצר. השוו שוב או סרקו קוד חדש אם פג תוקפו."));
        action.setText(l("Compare again","השוואה חוזרת"));
    }
    private boolean selected(CheckBox option){
        return option!=null&&option.isChecked()&&option.isEnabled()&&option.getVisibility()==View.VISIBLE;
    }
    private void updateAction(){
        if(replies!=null){
            boolean available=selected(copy)&&!phoneOwner.isEmpty();
            replies.setEnabled(available);
            replies.setVisibility(available?View.VISIBLE:View.GONE);
            media.setEnabled(available);
            media.setVisibility(replies.getVisibility());
        }
        action.setText(selected(copy)&&selected(media)&&selected(replies)?
            l("Digits match · Allow sync, replies and media previews","הספרות תואמות · אישור סנכרון, שליחה ותצוגת מדיה"):
            selected(copy)&&selected(media)?l("Digits match · Sync and preview media","הספרות תואמות · סנכרון ותצוגת מדיה"):
            selected(copy)&&selected(replies)?l("Digits match · Sync and allow replies","הספרות תואמות · סנכרון ואישור שליחה"):
            selected(copy)||selected(profile)?l("Digits match · Link and sync","הספרות תואמות · צימוד וסנכרון"):
            l("Digits match · Link","הספרות תואמות · צימוד"));
    }
    private void showDigits(String digits,MacPersonal prepared){
        if(isFinishing()||isDestroyed())return;
        code.setText(digits);code.setVisibility(View.VISIBLE);
        info.setText(invitation!=null?
            l("If these six digits match your Mac, confirm here on your phone. Linked devices see your phone label and service status.","אם שש הספרות זהות לספרות במק, אשרו כאן בטלפון. מכשירים מקושרים יראו את שם הטלפון וזמינות השירותים."):
            l("If all six digits match, tap below and click “Codes match” on your Mac, in either order. Linked devices see your phone label and service status.","אם שש הספרות זהות, אשרו למטה ולחצו על ״הקודים זהים״ במק, בכל סדר. מכשירים מקושרים יראו את שם הטלפון וזמינות השירותים."));
        if(copy!=null){
            phoneOwner=MacInbox.owner(this);
            boolean open=MacInbox.unlocked(this);
            personal=open?prepared:null;
            if(personal!=null){
                if(!profileOffered)profile.setChecked(personal.defaultOn);
                profileOffered=true;
                profile.setVisibility(View.VISIBLE);
                String account=personal.creating()?
                    l("If your Mac has no profile, create a Genie ID on both devices using this phone’s label.","אם במק אין פרופיל, ייווצר מזהה Genie בשני המכשירים עם שם הטלפון הזה."):
                    l("Copy this phone’s Genie ID and name only to a Mac with no profile.","השם ומזהה Genie מהטלפון יועברו רק למק ללא פרופיל.");
                profileScope.setText(account+" "+l("Sync channel order, Main, unified view and unread dots. No passwords or chat IDs.","סנכרון סדר הערוצים, התצוגה בראשי, איחוד שיחות ונקודות חיווי. ללא סיסמאות או מזהי שיחות."));
                profileScope.setVisibility(View.VISIBLE);
            }
            if(!open||!choiceOffered)copy.setChecked(open);
            choiceOffered=true;
            copy.setVisibility(View.VISIBLE);
            replies.setChecked(replyChoice.offer(!extra&&open,phoneOwner));
            media.setChecked(mediaChoice.offer(!extra&&open,phoneOwner));
            String detail=MacInbox.scope();
            if(phoneOwner.isEmpty())detail+=" "+l("Once WhatsApp loads, Genie will show a notice before enabling media previews. You can keep them off. Replies stay off.",
                "לאחר טעינת WhatsApp תופיע הודעה לפני הפעלת תצוגת המדיה, ואפשר להשאיר אותה כבויה. שליחה מהמק תישאר כבויה.");
            scope.setText(open?detail:l("Leave incognito mode and unlock to enable sync later.","לסנכרון בהמשך, צאו ממצב גלישה בסתר ופתחו את הנעילה."));
            scope.setVisibility(View.VISIBLE);
        }
        phoneLabel.setVisibility(View.VISIBLE);name.setVisibility(View.VISIBLE);
        busy(false);
        updateAction();
    }
    private void exchange(MacPairApproval tap){
        MacPhotos.network.execute(()->{
            try{
                if(isFinishing()||isDestroyed())return;
                if(hadPrimary!=MacPhotos.saved(this)||!hadPrimary&&MacPhotos.paired())throw new Exception();
                if(hadPrimary&&MacPhotos.connection()==null)MacPhotos.restore(this);
                MacDirectory.checkNew(this,candidate);
                MacPairApproval.Result result=tap.attempt();
                if(result!=MacPairApproval.Result.LINKED){
                    runOnUiThread(()->{
                        if(isFinishing()||isDestroyed())return;
                        if(result==MacPairApproval.Result.WAIT&&tap.active()){
                            waiting=true;
                            MacPhotos.main.postDelayed(retry,MacPairApproval.RETRY_MS);
                        }else expired();
                    });
                    return;
                }
                if(!extra)MacPhotos.remember(this,address,token,candidate);
                MacDirectory.allow(this,candidate,tap.label,extra?address:"",extra?token:"");
                if(!extra){
                    android.content.Context app=getApplicationContext();
                    MacInbox.paired(app,candidate,include,phoneOwner,includeReplies,includeMedia);
                    MacPersonal consent=personal;
                    if(consent!=null&&includeProfile&&tap.active()){
                        MacWire target=candidate;
                        long generation=MacAccount.generation(),expires=SystemClock.elapsedRealtime()+110000;
                        MacPhotos.network.execute(()->{
                            if(!consent.send(app,tap.label,generation,expires))
                                MacPhotos.main.post(()->{
                                    if(MacPhotos.current(target)&&MacInbox.unlocked(app)&&!MacAccount.enabled())
                                        Toast.makeText(app,l("Mac linked. Check profile sync in My connections.","המק קושר. בדקו את סנכרון הפרופיל בחיבורים שלי."),Toast.LENGTH_LONG).show();
                                });
                        });
                    }else if(consent!=null&&!includeProfile)MacAccount.rememberOptOut(app);
                }
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    if(hasWindowFocus()){
                        Toast.makeText(this,l("Mac linked","המק קושר"),Toast.LENGTH_SHORT).show();
                        startActivity(new android.content.Intent(this,GenieChat.class));
                    }
                    finish();
                });
            }catch(Exception e){runOnUiThread(()->{
                interrupted();
                if(!isFinishing()&&!isDestroyed())info.setText(l("Could not verify the link. Check My connections and the network on both devices before trying again.","לא ניתן לאמת את הצימוד. בדקו את ״החיבורים שלי״ ואת הרשת בשני המכשירים לפני ניסיון נוסף."));
            });}
        });
    }
}
