package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.os.SystemClock;
import org.json.JSONObject;
import static io.akeyo.genie.qa.ChatNotifications.english;

/** Local arrivals from an active connector. The account, thread and message
 * IDs stay in the signed chat page. A tap only carries a random session key. */
final class ChatSourceAlerts {
    private static final int ID=48108;
    private static final String PREFIX="genie.source.";
    private final ChatAlertDelivery.Burst sounds=new ChatAlertDelivery.Burst();
    private boolean channels;
    private String tap="";

    synchronized void accept(Intent intent){
        String key=intent.getIdentifier();
        tap=key!=null&&key.startsWith(PREFIX)&&key.substring(PREFIX.length()).matches("[a-f0-9]{32}")?
            key.substring(PREFIX.length()):"";
    }
    synchronized String take(){String key=tap;tap="";return key;}
    static void clear(Context c){
        try{
            NotificationManager manager=c.getSystemService(NotificationManager.class);
            for(android.service.notification.StatusBarNotification n:manager.getActiveNotifications())
                if(n.getId()==ID&&n.getTag()!=null)manager.cancel(n.getTag(),ID);
        }catch(RuntimeException unavailable){}
    }
    // Main thread, serialized with privacy changes. No disk queue or worker.
    void update(Context c,String key,String value){
        try{
            NotificationManager manager=c.getSystemService(NotificationManager.class);
            if(value.isEmpty()){manager.cancel(key,ID);return;}
            if(!ChatAlertOptions.live(c)||!ChatNotifications.allowed(c))return;
            JSONObject event=new JSONObject(value);
            String source=event.getString("source");
            if(!source.matches("[a-zA-Z0-9 .-]{1,32}"))return;
            long now=System.currentTimeMillis(),at=event.getLong("at");
            if(at<now-90000||at>now+30000)return;
            if(!channels){ChatNotifications.channels(c);channels=true;}
            String summary=ChatAlertDelivery.counts(source,1,1,english());
            Intent open=new Intent(c,GenieChat.class).setIdentifier(PREFIX+key)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent action=PendingIntent.getActivity(c,0,open,PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder card=base(c,source,summary,action,at).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAllowSystemGeneratedContextualActions(false)
                .setPublicVersion(base(c,"Genie Chat",summary,action,at).setVisibility(Notification.VISIBILITY_PUBLIC).build());
            int style=ChatAlertOptions.style(c);
            JSONObject detail=event.optJSONObject("detail");
            if(style!=0&&detail!=null){
                detail.remove("portrait"); // Live feeds never supply media or remote URLs.
                detail.put("time",at);
                new ChatAlertCard(source,detail,summary).render(card,style,summary);
                card.setSubText(source);
            }
            if(!sounds.alert(true,at,now,SystemClock.elapsedRealtime()))
                card.setGroup("genie.live.quiet").setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY).setOnlyAlertOnce(true);
            manager.notify(key,ID,card.build());
        }catch(Exception ignored){} // Notification delivery must not interrupt feed updates.
    }
    private static Notification.Builder base(Context c,String title,String text,PendingIntent tap,long at){
        return new Notification.Builder(c,ChatNotifications.CHANNEL).setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title).setContentText(text).setContentIntent(tap).setWhen(at)
            .setAutoCancel(true).setLocalOnly(true).setCategory(Notification.CATEGORY_MESSAGE)
            .setTimeoutAfter(30*60*1000L).setColor(0xff007c74);
    }
}
