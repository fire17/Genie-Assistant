package io.akeyo.genie.qa;

import android.Manifest;
import android.app.*;
import android.app.role.RoleManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.telecom.*;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import java.lang.ref.WeakReference;
import java.util.*;
import static io.akeyo.genie.qa.GeniePhone.l;

/** Device calls live entirely on the native side, including when the chat page reloads. */
public final class GenieDial extends Activity {
    private static GenieDial visible;
    private static WeakReference<GenieDial> minimized=new WeakReference<>(null);
    private ScrollView scroll;
    private LinearLayout body;
    private EditText number;
    private String draft="";
    private boolean hadCalls,showPad,placing;
    private Call tone;
    private final Runnable silence=()->{if(tone!=null)tone.stopDtmfTone();tone=null;};
    private final Handler handler=new Handler(Looper.getMainLooper());
    private static final int WHITE=0xfff5f9ff,MINT=0xffa1f4e2,PALE=0xffc8d4e9,
        GLASS=0xff2d415d,RED=0xffb92145,INK=0xff102037;
    static void changed(){
        if(visible!=null)visible.render();
        // A notification or the remote party can end the last call after
        // Minimize. Retire that task before the next explicit keypad launch.
        GenieDial old=minimized.get();
        if(old!=null&&old.hadCalls&&!GeniePhone.inCall()&&!old.isDestroyed()&&!old.isFinishing()){
            minimized.clear();
            old.finishAndRemoveTask();
        }
    }
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private void message(String s){Toast.makeText(this,s,Toast.LENGTH_SHORT).show();}
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        scroll=new ScrollView(this);scroll.setFillViewport(true);
        scroll.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff21445a,0xff19253d,0xff27213a}));
        scroll.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i;
        });
        body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);body.setGravity(Gravity.CENTER_HORIZONTAL);
        body.setPadding(dp(14),dp(12),dp(14),dp(20));scroll.addView(body);setContentView(scroll);
        read(getIntent());
        if(b!=null){hadCalls=b.getBoolean("call");showPad=b.getBoolean("pad");}
    }
    private void read(Intent i){
        // Only seed the editable field. VIEW/DIAL can never initiate a call.
        Uri u=i.getData();
        if((Intent.ACTION_DIAL.equals(i.getAction())||Intent.ACTION_VIEW.equals(i.getAction()))&&u!=null&&"tel".equals(u.getScheme())){
            String n=u.getSchemeSpecificPart();
            if(n!=null&&n.length()<=96&&n.matches("[+0-9 ()*#.-]+"))draft=n;
        }
        if(i.getComponent()!=null&&GenieDial.class.getName().equals(i.getComponent().getClassName()))showPad=i.getBooleanExtra("pad",false);
    }
    @Override protected void onNewIntent(Intent i){
        super.onNewIntent(i);
        if(Intent.ACTION_DIAL.equals(i.getAction())||Intent.ACTION_VIEW.equals(i.getAction())){
            draft="";number=null;
            if(!GeniePhone.inCall())hadCalls=false;
        }
        read(i);render();
    }
    @Override protected void onSaveInstanceState(Bundle b){
        super.onSaveInstanceState(b);b.putBoolean("call",hadCalls);b.putBoolean("pad",showPad);
    }
    @Override protected void onStart(){
        super.onStart();minimized.clear();visible=this;render();
    }
    @Override protected void onResume(){super.onResume();CallRecCapture.restore(this);placing=false;render();}
    @Override protected void onStop(){
        if(visible==this){
            visible=null;
            if(hadCalls&&!isFinishing()&&!isChangingConfigurations())minimized=new WeakReference<>(this);
        }
        handler.removeCallbacksAndMessages(null);silence.run();super.onStop();
    }
    private LinearLayout row(LinearLayout parent){
        LinearLayout r=new LinearLayout(this);r.setGravity(Gravity.CENTER);parent.addView(r,-1,-2);return r;
    }
    private TextView text(LinearLayout p,String value,int size,int color){
        TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(color);
        t.setGravity(Gravity.CENTER);t.setPadding(dp(6),dp(5),dp(6),dp(5));p.addView(t,-1,-2);return t;
    }
    private GradientDrawable bg(int color){
        GradientDrawable b=new GradientDrawable();b.setColor(color);b.setCornerRadius(dp(23));return b;
    }
    private Button key(LinearLayout p,String title,int color,Runnable run){
        Button b=new Button(this);b.setAllCaps(false);b.setText(title);b.setTextColor(color==MINT?INK:WHITE);
        b.setTextSize(16);b.setBackground(bg(color));b.setMinWidth(0);b.setMinHeight(dp(48));b.setPadding(dp(5),dp(4),dp(5),dp(4));
        LinearLayout.LayoutParams ps=new LinearLayout.LayoutParams(0,-2,1);ps.setMargins(dp(4),dp(4),dp(4),dp(4));p.addView(b,ps);
        b.setFilterTouchesWhenObscured(true);
        b.setOnClickListener(v->{if(visible==this&&v.isAttachedToWindow())run.run();});return b;
    }
    private void render(){
        if(body==null||isFinishing())return;
        if(number!=null){draft=number.getText().toString();number=null;}
        body.removeAllViews();
        GeniePhone service=GeniePhone.current;
        ArrayList<GeniePhone.Entry> entries=new ArrayList<>();
        if(service!=null)for(GeniePhone.Entry e:service.calls.values())if(e.valid()&&e.call.getParent()==null)entries.add(e);
        boolean busy=!entries.isEmpty();
        setShowWhenLocked(busy);setTurnScreenOn(busy);
        if(!busy&&hadCalls){finishAndRemoveTask();return;}
        hadCalls=busy;
        if(!busy){dialer();return;}
        entries.sort(Comparator.comparingInt(e->GeniePhone.ringing(e.call)?0:e.call.getState()==Call.STATE_HOLDING?2:1));
        text(body,l("Phone","טלפון")+"  ·  "+entries.size(),18,MINT);
        if(ChatCallService.inCall()&&GeniePhone.controlsAudio())
            text(body,l("WhatsApp audio paused","השמע ב־WhatsApp מושהה"),15,PALE);
        for(GeniePhone.Entry e:entries)card(e);
        if(ChatCallService.inCall()&&!getSystemService(KeyguardManager.class).isKeyguardLocked())
            key(row(body),l("Return to WhatsApp in Genie","חזרה ל־WhatsApp בג׳יני"),GLASS,()->
                startActivity(new Intent(this,GenieChat.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP)));
        for(GeniePhone.Entry e:entries)if(e.call.getState()==Call.STATE_ACTIVE){
            audio(service,e);break;
        }
        key(row(body),l("Minimize","מזעור"),GLASS,()->moveTaskToBack(true));
    }
    private void card(GeniePhone.Entry e){
        Call c=e.call;
        LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);panel.setBackground(bg(0x80263751));
        panel.setPadding(dp(8),dp(8),dp(8),dp(8));
        LinearLayout.LayoutParams ps=new LinearLayout.LayoutParams(-1,-2);ps.bottomMargin=dp(9);body.addView(panel,ps);
        boolean locked=getSystemService(KeyguardManager.class).isKeyguardLocked();
        String caller=locked?l("Phone call","שיחת טלפון"):GeniePhone.name(c);
        text(panel,caller,24,WHITE).setMaxLines(2);
        text(panel,GeniePhone.state(c),16,MINT);
        if(c.getState()==Call.STATE_SELECT_PHONE_ACCOUNT){
            TelecomManager system=getSystemService(TelecomManager.class);
            try{
                for(PhoneAccountHandle a:system.getCallCapablePhoneAccounts()){
                    PhoneAccount account=system.getPhoneAccount(a);
                    if(account!=null)key(row(panel),account.getLabel().toString(),GLASS,()->{
                        if(e.valid()&&c.getState()==Call.STATE_SELECT_PHONE_ACCOUNT)c.phoneAccountSelected(a,false);
                    });
                }
            }catch(SecurityException denied){
                key(row(panel),l("Allow SIM selection","אישור בחירת קו"),GLASS,()->
                    requestPermissions(new String[]{Manifest.permission.READ_PHONE_STATE},8));
            }
        }
        LinearLayout line=row(panel);
        if(GeniePhone.ringing(c)){
            key(line,l("Decline","דחייה"),RED,()->e.act("reject"));
            key(line,l("Answer","מענה"),MINT,()->e.act("answer"));
        }else{
            if(c.getDetails().can(Call.Details.CAPABILITY_HOLD)){
                if(c.getState()==Call.STATE_HOLDING)key(line,l("Resume","חידוש"),MINT,()->e.act("resume"));
                if(c.getState()==Call.STATE_ACTIVE)key(line,l("Hold","המתנה"),GLASS,()->e.act("hold"));
            }
            key(line,l("End","סיום"),RED,()->e.act("end"));
        }
    }
    private void audio(GeniePhone service,GeniePhone.Entry e){
        LinearLayout line=row(body);CallAudioState a=service.getCallAudioState();
        if(a!=null){
            key(line,a.isMuted()?l("Unmute","ביטול השתקה"):l("Mute","השתקה"),a.isMuted()?MINT:GLASS,
                ()->{if(e.valid())service.setMuted(!a.isMuted());});
            if((a.getSupportedRouteMask()&CallAudioState.ROUTE_SPEAKER)!=0){
                boolean speaker=a.getRoute()==CallAudioState.ROUTE_SPEAKER;
                key(line,l("Speaker","רמקול"),speaker?MINT:GLASS,()->{if(e.valid())service.setAudioRoute(
                    speaker?CallAudioState.ROUTE_WIRED_OR_EARPIECE:CallAudioState.ROUTE_SPEAKER);});
            }
        }
        key(line,l("Keypad","מקשים"),showPad?MINT:GLASS,()->{showPad=!showPad;render();});
        if(showPad)pad(e);
    }
    private void pad(GeniePhone.Entry entry){
        for(String group:new String[]{"123","456","789","*0#"}){
            LinearLayout r=row(body);r.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
            for(char digit:group.toCharArray()){
                Button b=key(r,String.valueOf(digit),GLASS,()->{
                    if(entry==null)number.getText().replace(Math.max(0,number.getSelectionStart()),Math.max(0,number.getSelectionEnd()),String.valueOf(digit));
                    else if(entry.valid()&&entry.call.getState()==Call.STATE_ACTIVE){
                        handler.removeCallbacks(silence);silence.run();tone=entry.call;tone.playDtmfTone(digit);handler.postDelayed(silence,160);
                    }
                });
                if(entry==null&&digit=='0')b.setOnLongClickListener(v->{number.append("+");return true;});
            }
        }
    }
    private void dialer(){
        boolean role=GeniePhone.held(this),offer=GeniePhone.offered(this);
        text(body,l("Genie Phone","טלפון ג׳יני"),24,WHITE);
        if(role||offer){
            text(body,role?l("Default phone · Manage SIM calls here","טלפון ברירת מחדל · ניהול שיחות סלולריות"):
                l("Choose Genie in Android to handle cellular calls.","בחרו בג׳יני באנדרואיד לניהול שיחות סלולריות."),15,PALE);
            LinearLayout r=row(body);
            if(role)key(r,l("Change default phone","שינוי טלפון ברירת מחדל"),GLASS,()->{
                GeniePhone.offer(this,false);startActivity(new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS));
            });
            else{
                key(r,l("Set as default","הגדרה כברירת מחדל"),MINT,this::requestRole);
                key(r,l("Opt out","ביטול ההצעה"),GLASS,()->{GeniePhone.offer(this,false);render();});
            }
        }else key(row(body),l("Enable phone setup","הפעלת הגדרת טלפון"),GLASS,()->{GeniePhone.offer(this,true);render();});
        if(role&&Build.VERSION.SDK_INT>=33&&!getSystemService(NotificationManager.class).areNotificationsEnabled())
            key(row(body),l("Allow call alerts","הפעלת התראות שיחה"),GLASS,()->requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},7));
        number=new EditText(this);number.setTextSize(27);number.setTextColor(WHITE);number.setHintTextColor(PALE);
        number.setHint(l("Phone number","מספר טלפון"));number.setInputType(InputType.TYPE_CLASS_PHONE);
        number.setTextDirection(View.TEXT_DIRECTION_LTR);number.setGravity(Gravity.CENTER);number.setShowSoftInputOnFocus(false);
        number.setSingleLine();number.setText(draft);number.setSelection(number.length());body.addView(number,-1,-2);
        pad(null);
        LinearLayout controls=row(body);
        key(controls,l("Delete","מחיקה"),GLASS,()->number.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN,KeyEvent.KEYCODE_DEL)))
            .setOnLongClickListener(v->{number.setText("");return true;});
        key(controls,l("Call","חיוג"),MINT,this::place);
    }
    private void requestRole(){
        RoleManager roles=getSystemService(RoleManager.class);
        if(roles!=null&&roles.isRoleAvailable(RoleManager.ROLE_DIALER))
            startActivityForResult(roles.createRequestRoleIntent(RoleManager.ROLE_DIALER),5);
        else message(l("Phone role unavailable","לא ניתן להגדיר טלפון במכשיר זה"));
    }
    private void place(){
        if(placing||number==null)return;
        String n=number.getText().toString().replaceAll("[ ().-]","");
        if(!n.matches("[+]?[0-9*#]{1,80}")){message(l("Check the number","בדקו את המספר"));return;}
        if(checkSelfPermission(Manifest.permission.CALL_PHONE)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.CALL_PHONE},6);return;
        }
        try{
            placing=true;getSystemService(TelecomManager.class).placeCall(Uri.fromParts("tel",n,null),new Bundle());
            handler.postDelayed(()->placing=false,2000);
        }catch(RuntimeException failed){placing=false;message(l("Call unavailable","לא ניתן לחייג"));}
    }
}
