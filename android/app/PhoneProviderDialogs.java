package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.net.Uri;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.Toast;
import static io.akeyo.genie.qa.PhoneProviders.*;

final class PhoneProviderDialogs {
    private final Activity activity;
    private final PhoneProviders api;
    private AlertDialog dialog;
    private static final String SETUP="(set -eu; t=$(mktemp); trap 'rm -f -- \"$t\"' EXIT; "+
        "curl -qfsSL --proto '=https' --proto-redir '=https' --max-time 45 --max-filesize 16384 "+
        "https://raw.githubusercontent.com/fire17/Genie-Assistant/main/scripts/phone-google.sh -o \"$t\"; "+
        "echo \"f1d2473a332c38744c146126a964728353856bc1615dc01c780cf781e75434cf  $t\" | sha256sum -c - && bash \"$t\")";
    PhoneProviderDialogs(Activity a,PhoneProviders p){activity=a;api=p;}
    private String t(String en,String he){return activity.getResources().getConfiguration().getLayoutDirection()==View.LAYOUT_DIRECTION_RTL?he:en;}
    private String name(String k){return GPT.equals(k)?"ChatGPT":CODEX.equals(k)?"Codex":"Antigravity";}
    private boolean open(String url){
        try{activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));return true;}
        catch(RuntimeException e){Toast.makeText(activity,t("Open a web browser to continue","נדרש דפדפן להמשך"),Toast.LENGTH_LONG).show();return false;}
    }
    boolean usage(){return open("https://chatgpt.com/settings/usage");}
    void close(){if(dialog!=null)dialog.dismiss();dialog=null;}
    private void present(AlertDialog.Builder builder){
        close();
        dialog=builder.create();
        dialog.setOnDismissListener(d->{if(dialog==d)dialog=null;});
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        for(int button:new int[]{-1,-2,-3})dialog.getButton(button).setFilterTouchesWhenObscured(true);
    }
    private void disconnect(String k,String who){
        AlertDialog.Builder b=new AlertDialog.Builder(activity).setTitle(t("Disconnect ","ניתוק ")+name(k))
            .setMessage(t("Genie will keep your chat history on this phone. You may need a new chat when you reconnect.",
            "ההיסטוריה תישאר בטלפון. ייתכן שיהיה צורך לפתוח שיחה חדשה בחיבור הבא.")+
            (GOOGLE.equals(k)?t(" Stop the helper with Ctrl+C in Termux to invalidate the local code."," יש לעצור את החיבור ב־Termux עם Ctrl+C כדי לבטל את הקוד."):""))
            .setNegativeButton(android.R.string.cancel,null)
            .setPositiveButton(t("Disconnect","ניתוק"),(d,w)->api.action(k,who,"disconnect",""));
        present(b);
    }
    void show(String k,String phase,String who,boolean visited,boolean update,boolean canStop){
        AlertDialog.Builder b=new AlertDialog.Builder(activity).setTitle(name(k))
            .setNegativeButton(android.R.string.cancel,null);
        if("busy".equals(phase)){
            b.setMessage(t("An operation is in progress on this phone.","יש פעולה בתהליך בטלפון."));
            if(canStop)b.setPositiveButton(t("Stop","עצירה"),(d,w)->api.action(k,who,"stop",""));
        }else if("recovery".equals(phase)){
            b.setMessage(t("Android could not unlock your saved ChatGPT connection. Reset this phone’s login, then remove the previous connection in ChatGPT settings. Chats stay on this phone.",
                "לא ניתן לפתוח את החיבור השמור. יש לאפס את הכניסה בטלפון ולהסיר את החיבור הישן בהגדרות ChatGPT. השיחות יישארו בטלפון."))
             .setPositiveButton(t("Reset login","איפוס כניסה"),(d,w)->api.action(k,who,"disconnect",""));
        }else if("update".equals(phase)){
            b.setMessage(t("Install the newer verified runtime to continue. Your conversations stay on this phone.",
                "כדי להמשיך יש להתקין את הגרסה המאומתת החדשה. השיחות יישארו בטלפון."))
             .setPositiveButton(t("Update","עדכון"),(d,w)->download());
            if(!who.isEmpty())b.setNeutralButton(t("Disconnect","ניתוק"),(d,w)->disconnect(k,who));
        }else if(CODEX.equals(k)&&("missing".equals(phase)||"blocked".equals(phase))){
            if(!CodexPackage.supported())b.setMessage(t("This runtime requires an ARM64 phone.","נדרש טלפון ARM64."));
            else b.setMessage(t("Install the separate signed Genie runtime for Codex. It contains OpenAI’s unchanged App Server. Return here to check compatibility and sign in with your personal ChatGPT plan.",
                "יש להתקין את חבילת Codex החתומה של ג׳יני. היא מכילה את השרת המקורי של OpenAI. לאחר ההתקנה חוזרים לכאן לבדיקת תאימות וכניסה עם מינוי ChatGPT אישי."))
                .setPositiveButton(t("Download","הורדה"),(d,w)->download());
            if(!who.isEmpty())b.setNeutralButton(t("Disconnect","ניתוק"),(d,w)->disconnect(k,who));
        }else if("signin".equals(phase)){
            if(GOOGLE.equals(k)){google();return;}
            boolean direct=GPT.equals(k);
            b.setMessage(t("Use only your personal Plus or Pro plan. Sign in through OpenAI in your browser. Genie keeps this connection on this phone. The messages you send and any context you choose go to OpenAI. ",
                "החיבור מיועד למינוי אישי Plus או Pro בלבד. הכניסה מתבצעת בדפדפן דרך OpenAI. החיבור נשמר בטלפון הזה. ההודעות וההקשר שנבחר ישותפו עם OpenAI. ")+
                (direct?t("Allow ChatGPT plan sharing, then set Genie’s limit below 100% before your first message.",
                    "יש לאשר שימוש במינוי ולהגדיר לג׳יני מגבלה נמוכה מ־100% לפני שליחת הודעה."):
                    t("Turn off automatic credit purchases. Codex requires no available extra credits and device code login enabled.",
                    "יש לכבות רכישה אוטומטית של קרדיטים ולאפשר כניסה עם קוד מכשיר. נדרשת יתרה של אפס קרדיטים נוספים.")))
                .setPositiveButton(t("Continue","המשך"),(d,w)->api.action(k,who,"signin",""));
        }else if(GPT.equals(k)&&"consent".equals(phase)){
            b.setTitle(t("Use included ChatGPT usage","שימוש במכסת ChatGPT"))
                .setMessage(t("In ChatGPT usage settings, set Genie below 100% and disable extra credits and automatic purchases. Return here and confirm. Genie can’t read these settings. Keep them in place while connected.",
                "בהגדרות השימוש של ChatGPT יש להגביל את ג׳יני לפחות מ־100% ולכבות קרדיטים נוספים ורכישה אוטומטית. יש לחזור לכאן ולאשר. ג׳יני לא יכולה לקרוא את ההגדרות האלה. יש להשאירן כך בזמן החיבור."))
                .setNeutralButton(t("Disconnect","ניתוק"),(d,w)->disconnect(k,who))
                .setPositiveButton(t("Usage settings","הגדרות שימוש"),(d,w)->api.action(k,who,"usage",""));
            if(visited)b.setNegativeButton(t("I set it below 100%","הגדרתי פחות מ־100%"),(d,w)->api.action(k,who,"consent",""));
        }else{
            b.setMessage(GOOGLE.equals(k)?t("Connected to Termux on this phone. Keep its session running.","מחובר ל־Termux במכשיר זה. יש להשאיר אותו פעיל."):
                t("Using ChatGPT plan. Review your usage and keep additional spending off.","שימוש במינוי ChatGPT. יש לוודא שחיוב נוסף כבוי."))
                .setNeutralButton(t("Disconnect","ניתוק"),(d,w)->disconnect(k,who));
            if(!GOOGLE.equals(k))b.setPositiveButton(t("Manage usage","ניהול שימוש"),(d,w)->api.action(k,who,"usage",""));
        }
        if(update&&!"busy".equals(phase)){
            b.setTitle(t("Codex update available","עדכון זמין ל־Codex"));
        }
        present(b);
    }
    private void download(){open(CodexPackage.RELEASE+"Genie-Codex-arm64.apk");}
    private void google(){
        final EditText input=new EditText(activity);
        input.setSingleLine();input.setSaveEnabled(false);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setHint("GGA1-…");input.setTextDirection(View.TEXT_DIRECTION_LTR);
        input.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(90)});
        AlertDialog.Builder b=new AlertDialog.Builder(activity).setTitle(t("Antigravity on this phone","Antigravity בטלפון הזה"))
            .setMessage(t("1. Install Termux on this phone.\n2. Copy setup and paste it into Termux. Review the instructions, disable credit fallback and sign in with Google AI Pro or Ultra.\n3. Paste the private Genie code here and keep Termux running.",
                "1. התקינו Termux בטלפון הזה.\n2. העתיקו את פקודת ההתקנה והדביקו ב־Termux. קראו את ההוראות, כבו שימוש בקרדיטים והתחברו עם Google AI Pro או Ultra.\n3. הדביקו כאן את קוד ג׳יני הפרטי והשאירו את Termux פעיל."))
            .setView(input)
            .setNeutralButton("Termux",(d,w)->open("https://f-droid.org/packages/com.termux/"))
            .setNegativeButton(t("Copy setup","העתקת פקודה"),(d,w)->{
                ClipboardManager clipboard=activity.getSystemService(ClipboardManager.class);
                clipboard.setPrimaryClip(ClipData.newPlainText("Genie · Termux",SETUP));
                Toast.makeText(activity,t("Paste into Termux","יש להדביק ב־Termux"),Toast.LENGTH_SHORT).show();
            }).setPositiveButton(t("Connect","חיבור"),(d,w)->{
                String code=input.getText().toString().trim();input.setText("");
                api.action(GOOGLE,"","signin",code);
            });
        present(b);
        dialog.setOnDismissListener(d->{input.setText("");if(dialog==d)dialog=null;});
    }
    void problem(String k,String error){
        String detail;
        switch(error){
            case "tier":case "subscription":detail=t("No eligible plan was verified. Check your account and permissions.","לא זוהה מינוי מתאים. יש לבדוק את החשבון וההרשאות.");break;
            case "limit":case "credits":detail=t("Check usage and turn off extra spending before trying again.","יש לבדוק את המכסה ולכבות חיוב נוסף.");break;
            case "uncertain":detail=t("We couldn’t confirm completion. Check your provider account before retrying.","לא ניתן לאמת השלמה. יש לבדוק בחשבון לפני ניסיון נוסף.");break;
            default:detail=GOOGLE.equals(k)?t("Check the code and that Termux is still running.","יש לבדוק את הקוד ולוודא ש־Termux פעיל."):
                t("Couldn’t verify this connection. Check your provider settings and try again.","לא ניתן לאמת את החיבור. יש לבדוק את הגדרות הספק ולנסות שוב.");
        }
        present(new AlertDialog.Builder(activity).setTitle(name(k)).setMessage(detail).setPositiveButton(android.R.string.ok,null));
    }
}
