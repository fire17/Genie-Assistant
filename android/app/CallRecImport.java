package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.Locale;

/** CallRec's existing recordings are private. Accept one deliberately shared
 * audio document, and only copy it after a visible import gesture. */
public final class CallRecImport extends Activity {
    private Thread worker;
    private boolean done;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private String text(String en,String he){String lang=Locale.getDefault().getLanguage();return "he".equals(lang)||"iw".equals(lang)?he:en;}
    private TextView label(LinearLayout panel,String text,int size,int color){
        TextView t=new TextView(this);t.setText(text);t.setTextSize(size);t.setTextColor(color);
        t.setGravity(Gravity.CENTER);t.setPadding(dp(12),dp(9),dp(12),dp(9));
        panel.addView(t,-1,-2);return t;
    }
    @Override protected void onCreate(Bundle previous){
        super.onCreate(previous);
        Intent in=getIntent();
        Uri uri;
        try{
            ClipData data=in.getClipData();
            if(previous!=null||!Intent.ACTION_SEND.equals(in.getAction())||!"audio/mp4".equals(in.getType())||
                data==null||data.getItemCount()!=1){finish();return;}
            uri=data.getItemAt(0).getUri();
            if(uri==null||!"content".equals(uri.getScheme())||uri.getAuthority()==null||
                uri.getAuthority().startsWith(getPackageName()+".")||uri.getAuthority().contains("@")||
                checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION)!=PackageManager.PERMISSION_GRANTED){finish();return;}
        }catch(RuntimeException invalid){finish();return;}
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setFitsSystemWindows(true);
        scroll.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff123945,0xff1a2239,0xff312944}));
        LinearLayout group=new LinearLayout(this);
        group.setOrientation(LinearLayout.VERTICAL);group.setGravity(Gravity.CENTER);group.setPadding(dp(26),dp(36),dp(26),dp(36));
        scroll.addView(group,-1,-2);
        label(group,"Genie  ·  CallRec",16,0xffa0f4ec);
        label(group,text("Save to Recordings","שמירה בהקלטות"),25,0xffffffff);
        TextView hint=label(group,text("Save a private copy in Calls on this phone. The original stays in its app.",
            "עותק פרטי יישמר בלשונית שיחות בטלפון הזה. המקור יישאר באפליקציה שממנה שיתפת."),16,0xffd4dff1);
        Button save=new Button(this);save.setAllCaps(false);save.setTextSize(17);save.setTextColor(0xff142338);
        save.setText(text("Import recording","ייבוא הקלטה"));save.setFilterTouchesWhenObscured(true);
        GradientDrawable bg=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{0xff91f2eb,0xffdad0ff});
        bg.setCornerRadius(dp(26));save.setBackground(bg);
        group.addView(save,dp(224),dp(52));
        TextView cancel=label(group,text("Cancel","ביטול"),16,0xffe7edff);
        cancel.setMinHeight(dp(48));cancel.setOnClickListener(v->finish());
        save.setOnClickListener(v->{
            if(done||worker!=null||!hasWindowFocus()||getSystemService(KeyguardManager.class).isDeviceLocked())return;
            save.setEnabled(false);save.setText(text("Importing…","מייבא…"));
            worker=new Thread(()->{
                boolean copied;
                try{
                    CallRecMedia.importOne(getApplicationContext(),new CallRecLibrary(getNoBackupFilesDir()),uri,"");
                    copied=true;
                }catch(Exception unavailable){copied=false;}
                final boolean ok=copied;
                runOnUiThread(()->{
                    if(isDestroyed()||isFinishing())return;
                    worker=null;done=true;save.setVisibility(View.GONE);
                    cancel.setText(text("Done","סיום"));
                    hint.setText(ok?text("Saved in Genie → Calls → CallRec","נשמר בג׳יני בלשונית שיחות, תחת CallRec"):
                        text("Couldn’t import this recording. The original is unchanged.","לא ניתן לייבא את ההקלטה. הקובץ המקורי נשמר ללא שינוי."));
                });
            },"Import selected audio");
            worker.start();
        });
        setContentView(scroll);
    }
    @Override protected void onDestroy(){if(worker!=null)worker.interrupt();super.onDestroy();}
}
