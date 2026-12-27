package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.provider.Settings;

/** Android owns channel sound, vibration, badge, heads-up and lock-screen policy. */
final class ChatAlertOptions {
    private static SharedPreferences prefs(Context c){
        return c.getSharedPreferences("chat.notifications",Context.MODE_PRIVATE);
    }
    static void choose(Context c,int style){
        if(prefs(c).contains("style")&&style==style(c))return;
        prefs(c).edit().putInt("style",ChatAlertDelivery.style(style)).apply();
        if(ChatNotifications.enabled(c))ChatNotificationService.styleChanged(c);
    }
    static int style(Context c){
        return ChatAlertDelivery.preference(prefs(c).getAll().get("style"));
    }
    static void show(Activity c,boolean en){
        ChatNotifications.channels(c);
        String[] styles=en?new String[]{"Private · count only","Compact · sender and message","Conversation · sender and message","Expanded · sender and message"}:
            new String[]{"פרטי · מספר בלבד","קומפקטי · שם והודעה","שיחה · שם והודעה","מורחב · שם והודעה"};
        String[] items=en?new String[]{"Preview and reply · "+styles[style(c)],"Message sound and vibration","Call ringtone and vibration","All Android notification settings"}:
            new String[]{"תצוגה ומענה · "+styles[style(c)],"צליל ורטט להודעות","צלצול ורטט לשיחות","כל הגדרות ההתראות של Android"};
        GenieDialogs.builder(c).setTitle(en?"Notifications":"התראות").setItems(items,(dialog,i)->{
            if(i==0){
                GenieDialogs.builder(c).setTitle(en?"Message previews · all chats":"תצוגת הודעות · כל השיחות")
                    .setSingleChoiceItems(styles,style(c),(d,choice)->{
                        d.dismiss();
                        choose(c,choice);
                    }).setNegativeButton(android.R.string.cancel,null).show();
                return;
            }
            Intent settings=new Intent(i==3?Settings.ACTION_APP_NOTIFICATION_SETTINGS:Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE,c.getPackageName());
            if(i!=3)settings.putExtra(Settings.EXTRA_CHANNEL_ID,i==1?ChatNotifications.CHANNEL:ChatNotifications.CALLS);
            try{c.startActivity(settings);}catch(ActivityNotFoundException ignored){
                android.widget.Toast.makeText(c,en?"Open Android Settings → Notifications":"פתחו הגדרות Android ← התראות",android.widget.Toast.LENGTH_SHORT).show();
            }
        }).setNegativeButton(android.R.string.cancel,null).show();
    }
}
