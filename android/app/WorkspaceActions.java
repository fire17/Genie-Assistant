package io.akeyo.genie.qa;

import android.app.*;
import android.content.Intent;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Events;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.time.*;
import java.time.format.*;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.function.Supplier;

/** Native, foreground-only handoffs. Only the user can send or save in the destination app. */
final class WorkspaceActions {
    private static final String GMAIL="com.google.android.gm",CALENDAR="com.google.android.calendar";
    private final Activity host;
    private final LinearLayout fields;
    private final AlertDialog dialog;
    private Dialog picker;

    private static String label(String en,String he){
        String lang=Locale.getDefault().getLanguage();
        return "he".equals(lang)||"iw".equals(lang)?he:en;
    }

    private WorkspaceActions(Activity activity,String title,String note,String action){
        host=activity;
        ScrollView scroll=new ScrollView(host);
        int pad=Math.round(20*host.getResources().getDisplayMetrics().density);
        scroll.setPadding(pad,pad/2,pad,0);
        fields=new LinearLayout(host);
        fields.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(fields);
        TextView explanation=new TextView(host);
        explanation.setText(note);
        fields.addView(explanation);
        dialog=GenieDialogs.builder(host).setTitle(title).setView(scroll)
            .setNegativeButton(android.R.string.cancel,null).setPositiveButton(action,null).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnCancelListener(d->{if(picker!=null)picker.dismiss();});
    }

    private EditText field(String hint,int type){
        EditText input=new EditText(host);
        input.setHint(hint);
        input.setSingleLine((type&InputType.TYPE_TEXT_FLAG_MULTI_LINE)==0);
        input.setInputType(InputType.TYPE_CLASS_TEXT|type);
        input.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        fields.addView(input);
        return input;
    }

    private static boolean ready(Activity host){
        KeyguardManager lock=host.getSystemService(KeyguardManager.class);
        PowerManager screen=host.getSystemService(PowerManager.class);
        return !host.isDestroyed()&&!host.isFinishing()&&screen!=null&&screen.isInteractive()
            &&lock!=null&&!lock.isDeviceLocked()&&!lock.isKeyguardLocked();
    }

    private static boolean launch(Activity host,Intent intent){
        try{host.startActivity(intent);return true;}
        catch(RuntimeException unavailable){return false;}
    }

    private AlertDialog show(Supplier<Intent> prepare,String failure){
        dialog.show();
        Button review=dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        review.setOnTouchListener((v,e)->
            (e.getFlags()&(MotionEvent.FLAG_WINDOW_IS_OBSCURED|MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED))!=0);
        review.setOnClickListener(v->{
            if(!dialog.isShowing()||!review.hasWindowFocus()||!ready(host))return;
            Intent intent=prepare.get();
            if(intent==null)return;
            if(launch(host,intent))dialog.dismiss();
            else Toast.makeText(host,failure,Toast.LENGTH_LONG).show();
        });
        return dialog;
    }

    private static Intent invalid(EditText input,String error){
        input.requestFocus();
        input.setError(error);
        return null;
    }

    static AlertDialog compose(Activity host){
        WorkspaceActions form=new WorkspaceActions(host,label("New email","הודעה חדשה"),
            label("Check the sender account and edit your draft in Gmail before sending.",
                "לפני השליחה אפשר לבדוק ב־Gmail מאיזה חשבון שולחים ולערוך את הטיוטה."),
            label("Review in Gmail","בדיקה ב־Gmail"));
        EditText recipient=form.field(label("To · one email address","אל · כתובת דוא״ל אחת"),InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        recipient.setTextDirection(View.TEXT_DIRECTION_LTR);
        EditText subject=form.field(label("Subject","נושא"),InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        EditText body=form.field(label("Message","תוכן ההודעה"),InputType.TYPE_TEXT_FLAG_CAP_SENTENCES|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        body.setMinLines(3);
        body.setGravity(Gravity.TOP|Gravity.START);
        return form.show(()->{
            String to=recipient.getText().toString().trim(),title=subject.getText().toString(),text=body.getText().toString();
            if(!WorkspaceActionRules.recipient(to))return invalid(recipient,label("Enter one valid address","יש להזין כתובת תקינה אחת"));
            if(!WorkspaceActionRules.line(title))return invalid(subject,label("Use one line up to 512 characters","עד 512 תווים בשורה אחת"));
            if(!WorkspaceActionRules.body(text))return invalid(body,label("Use up to 16,384 characters","עד 16,384 תווים"));
            // Explicit Gmail package. Keep the draft out of URLs, browser history and generic share targets.
            return new Intent(Intent.ACTION_SEND).setPackage(GMAIL).setType("text/plain")
                .putExtra(Intent.EXTRA_EMAIL,new String[]{to}).putExtra(Intent.EXTRA_SUBJECT,title)
                .putExtra(Intent.EXTRA_TEXT,text);
        },label("Couldn’t open Gmail. Check that the app is installed.","לא ניתן לפתוח את Gmail. כדאי לבדוק שהאפליקציה מותקנת."));
    }

    private void pick(AlertDialog next){
        GenieDialogs.style(next);
        picker=next;
        picker.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        picker.setOnDismissListener(d->{if(picker==d)picker=null;});
        picker.show();
    }

    static AlertDialog createEvent(Activity host){
        ZoneId zone=ZoneId.systemDefault();
        WorkspaceActions form=new WorkspaceActions(host,label("New event","אירוע חדש"),
            label("Check the calendar and adjust the one-hour duration before saving. Time zone · ",
                  "לפני השמירה אפשר לבחור יומן ולשנות את משך האירוע משעה לכל משך אחר. אזור זמן · ")+zone,
            label("Review in Calendar","בדיקה ביומן"));
        EditText title=form.field(label("Event title","שם האירוע"),InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        EditText place=form.field(label("Location (optional)","מיקום (אופציונלי)"),0);
        LocalDateTime[] start={ZonedDateTime.now(zone).plusHours(1).truncatedTo(ChronoUnit.HOURS).toLocalDateTime()};
        Button date=new Button(host),time=new Button(host);
        form.fields.addView(date);
        form.fields.addView(time);
        Runnable update=()->{
            date.setText(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).format(start[0]));
            time.setText(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).format(start[0]));
        };
        update.run();
        date.setOnClickListener(v->form.pick(new DatePickerDialog(host,(p,y,m,d)->{
            start[0]=LocalDate.of(y,m+1,d).atTime(start[0].toLocalTime());
            update.run();
        },start[0].getYear(),start[0].getMonthValue()-1,start[0].getDayOfMonth())));
        time.setOnClickListener(v->form.pick(new TimePickerDialog(host,(p,h,m)->{
            start[0]=start[0].toLocalDate().atTime(h,m);
            update.run();
        },start[0].getHour(),start[0].getMinute(),android.text.format.DateFormat.is24HourFormat(host))));
        return form.show(()->{
            String name=title.getText().toString().trim(),where=place.getText().toString();
            if(name.isEmpty()||!WorkspaceActionRules.line(name))
                return invalid(title,label("Enter a title up to 512 characters","יש להזין שם באורך עד 512 תווים"));
            if(!WorkspaceActionRules.line(where))return invalid(place,label("Use one line up to 512 characters","עד 512 תווים בשורה אחת"));
            long begin;
            try{begin=WorkspaceActionRules.start(start[0],zone);}
            catch(DateTimeException invalid){
                Toast.makeText(host,label("Choose a time outside the clock change.","יש לבחור שעה אחרת בגלל המעבר לשעון קיץ או חורף."),Toast.LENGTH_LONG).show();
                return null;
            }
            return new Intent(Intent.ACTION_INSERT,Events.CONTENT_URI).setPackage(CALENDAR)
                .putExtra(Events.TITLE,name).putExtra(Events.EVENT_LOCATION,where)
                .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME,begin)
                .putExtra(CalendarContract.EXTRA_EVENT_END_TIME,begin+Duration.ofHours(1).toMillis());
        },label("Couldn’t open Google Calendar. Check that the app is installed.","לא ניתן לפתוח את יומן Google. כדאי לבדוק שהאפליקציה מותקנת."));
    }

    static void openEvent(Activity host,String htmlLink){
        if(!ready(host))return;
        if(WorkspaceActionRules.eventLink(htmlLink)){
            Intent view=new Intent(Intent.ACTION_VIEW,Uri.parse(htmlLink));
            if(launch(host,view.setPackage(CALENDAR))||launch(host,view.setPackage("com.android.chrome")))return;
        }
        Toast.makeText(host,label("Couldn’t open this event in Google Calendar or Chrome.",
            "לא ניתן לפתוח את האירוע ביומן Google או ב־Chrome."),Toast.LENGTH_LONG).show();
    }
}
