package io.akeyo.genie.qa;

import android.app.Activity;
import android.graphics.drawable.GradientDrawable;
import android.graphics.*;
import android.os.Bundle;
import android.text.InputFilter;
import android.view.*;
import android.widget.*;
import java.nio.charset.StandardCharsets;
import static io.akeyo.genie.qa.MacPhotos.l;

/** A public QR can show this page. It cannot grant access or replace a saved pair. */
public class MacPairActivity extends Activity {
    // Only Genie's non-exported entry can manage a saved link or local identity.
    public static final class Settings extends MacPairActivity {}
    private String address,token;
    private MacWire candidate;
    private TextView info,code,action;
    private EditText name;
    private boolean requested,extra;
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
        name=new EditText(this);name.setSingleLine();name.setHint(l("Your display name","שם לתצוגה"));
        name.setHintTextColor(0xffb7bad0);name.setTextColor(Color.WHITE);name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(40)});
        name.setVisibility(View.GONE);panel.addView(name,-1,dp(64));
        action=label(panel,"",17,0xff141a2b);style(action);
        label(panel,l("Close","סגירה"),16,Color.WHITE).setOnClickListener(v->finish());
        address=getIntent().getDataString();
        if(this instanceof Settings){
            address=null;
            identityControls(panel);
            directoryControls(panel);
        }else{
            if(!android.content.Intent.ACTION_VIEW.equals(getIntent().getAction())||address==null||address.length()>160){
                finish();return;
            }
            try{token=MacWire.newKey();candidate=MacPhotos.wire(address,token);}
            catch(Exception e){
                action.setVisibility(View.GONE);
                info.setText(l("Invalid link. Scan a new code in Genie on your Mac.","קישור לא תקין. סרקו קוד חדש מג׳יני במק."));
                return;
            }
            extra=MacPhotos.saved(this);
        }
        if(address==null&&MacPhotos.saved(this)){
            MacWire target=MacPhotos.connection();
            if(MacDirectory.secondaryPhone(target)){
                info.setText(l("Linked for My connections only. Profile and photo sharing are reserved for the first phone.","מקושר להצגת החיבורים שלי בלבד. סנכרון פרופיל ותמונות זמין בטלפון הראשון."));
                unlink(target);return;
            }
            info.setText(l("This phone already has a Mac link. Unlinking stops transfers here. Remove this phone on the Mac as well if it is offline.","הטלפון כבר מקושר. ניתוק עוצר את ההעברה כאן. אם המק לא זמין, הסירו את הטלפון גם שם."));
            label(panel,l("Genie account","חשבון Genie"),20,Color.WHITE);
            label(panel,l("To sync your name, channel order, Main and unread dots, enable sync on the Mac too. Existing Mac choices win simultaneous changes. No messages or passwords are copied.","הפעילו סנכרון גם במק כדי לסנכרן שם, סדר ערוצים, תצוגה בראשי ונקודות חיווי. בהתנגשות עדיפה הבחירה במק. הודעות וסיסמאות לא מועתקות."),15,0xffd3d8ed);
            boolean enabled=MacAccount.enabled();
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
            toggle.setOnClickListener(v->{if(enabled){MacAccount.clear(this);finish();}else saveAccount(target,null);});
            unlink(target);return;
        }
        if(address==null){
            info.setText(l("Scan the code shown by Genie on your Mac. If the camera shows text, paste it here.","סרקו את הקוד בג׳יני במק. אם המצלמה מציגה טקסט, אפשר להדביק אותו כאן."));
            name.setHint(l("Paste the scanned text","הדבקת הטקסט מהסריקה"));
            name.setVisibility(View.VISIBLE);
            name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(160)});
            name.setTextDirection(View.TEXT_DIRECTION_LTR);
            action.setText(l("Continue","המשך"));
            action.setOnClickListener(v->{
                String text=name.getText().toString().trim();
                try{
                    new MacWire(text,MacWire.newKey());
                    startActivity(new android.content.Intent(this,MacPairActivity.class).setAction(android.content.Intent.ACTION_VIEW).setData(android.net.Uri.parse(text)));
                    finish();
                }catch(Exception e){name.setError(l("Scan the code from Genie","סרקו את הקוד מג׳יני"));}
            });return;
        }
        info.setText(candidate.remote()?l("Link your own Mac across networks. Your device connects directly or through a relay that can see network addresses. Compare both screens before linking.","צימוד למק שלכם דרך האינטרנט. החיבור ישיר או דרך שרת ממסר שעשוי לראות כתובות רשת. השוו את הקוד בשני המסכים לפני האישור."):l("Only continue if you opened this code on your own Mac. Link your name and chosen photos over Wi-Fi.","המשיכו רק אם פתחתם את הקוד במק שלכם. החיבור מיועד לשם ולתמונות שתבחרו ברשת המקומית."));
        if(extra)label(panel,l("This adds another Mac for connection status. Your current Mac stays linked.","המק הנוסף יציג את מצב החיבורים. המק הנוכחי יישאר מקושר."),15,0xffd3d8ed);
        action.setText(l("Compare codes","השוואת קודים"));action.setOnClickListener(v->step());
    }
    private void unlink(MacWire target){
        action.setText(l("Unlink ","ניתוק ")+MacDirectory.primaryTitle(target));
        action.setOnClickListener(v->{
            if(target==MacPhotos.connection()){MacPhotos.forget(this);finish();}
        });
    }
    private void directoryControls(LinearLayout parent){
        for(java.util.Map.Entry<String,String> entry:MacDirectory.extras().entrySet()){
            TextView remove=label(parent,l("Unlink ","ניתוק ")+entry.getValue()+" · "+entry.getKey().substring(0,4),16,0xfff4b9ce);
            remove.setFilterTouchesWhenObscured(true);
            remove.setOnClickListener(v->{MacDirectory.forgetExtra(this,entry.getKey());finish();});
        }
        if(!MacPhotos.saved(this))return;
        label(parent,l("Scan another Mac’s QR to add it. The first Mac handles photos and profile preferences.","כדי להוסיף מק סרקו את הקוד שלו. תמונות והעדפות פרופיל נשארות מול המק הראשון."),14,0xffd3d8ed);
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
    @Override protected void onDestroy(){
        MacWire pending=candidate;
        if(pending!=null)MacPhotos.network.execute(()->{if(!MacPhotos.current(pending)&&!MacDirectory.owns(pending))pending.close();});
        super.onDestroy();
    }
    private void step(){
        final String profile=name.getText().toString().trim();
        if(requested&&(profile.isEmpty()||profile.matches("(?s).*[\\p{Cc}\\p{Cf}@].*"))){
            name.requestFocus();name.setError(l("Enter a short name without an email address","יש להזין שם קצר ללא כתובת דוא״ל"));return;
        }
        action.setEnabled(false);
        final boolean accept=requested;
        MacPhotos.network.execute(()->{
            try{
                if(extra!=MacPhotos.saved(this))throw new Exception();
                if(extra&&MacPhotos.connection()==null)MacPhotos.restore(this);
                MacDirectory.checkNew(this,candidate);
                MacWire.Reply reply=candidate.send(accept?"confirm":"request",accept?profile.getBytes(StandardCharsets.UTF_8):MacPhotos.EMPTY,null);
                if(reply.status!=200)throw new Exception();
                if(accept){
                    if(!reply.text().equals("linked"))throw new Exception();
                    if(!extra)MacPhotos.remember(this,address,token,candidate);
                    MacDirectory.allow(this,candidate,profile,extra?address:"",extra?token:"");
                    runOnUiThread(()->{
                        if(isFinishing()||isDestroyed())return;
                        if(hasWindowFocus()){
                            Toast.makeText(this,l("Mac linked","המק מקושר"),Toast.LENGTH_SHORT).show();
                            startActivity(new android.content.Intent(this,GenieChat.class));
                        }
                        finish();
                    });
                }else{
                    if(!reply.text().matches("[0-9]{6}"))throw new Exception();
                    runOnUiThread(()->{
                        code.setText(reply.text());code.setTextSize(36);
                        info.setText(l("Match the digits and approve on your Mac. Linked devices can see this label and which services are available. No messages, passwords or Wi-Fi details are shared.","השוו את הספרות ואשרו במק. המכשירים המקושרים יראו את השם שבחרתם ואת זמינות השירותים. הודעות, סיסמאות ופרטי רשת לא ישותפו."));
                        name.setHint(l("Device label, e.g. Personal","כינוי למכשיר, למשל אישי"));
                        action.setText(l("Link and share status","צימוד ושיתוף מצב"));requested=true;
                        name.setVisibility(View.VISIBLE);action.setEnabled(true);
                    });
                }
            }catch(Exception e){runOnUiThread(()->{
                info.setText(l("Check your connection and approval on the Mac. If the code expired, scan again.","בדקו את הרשת ואת האישור במק. אם הקוד פג, סרקו מחדש."));
                action.setEnabled(true);
            });}
        });
    }
}
