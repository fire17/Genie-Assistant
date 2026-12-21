package io.akeyo.genie.qa;

import android.app.*;
import android.app.role.RoleManager;
import android.content.*;
import android.os.Build;
import android.telecom.*;
import java.util.*;

/** Main-thread Telecom state. No phone numbers, IDs or controls cross into the WebView. */
public final class GeniePhone extends InCallService {
    static GeniePhone current;
    private static volatile boolean busy,audio;
    static boolean inCall(){return busy;}
    static boolean controlsAudio(){return audio;}
    static final String CHANNEL="device-calls-v1",ACTIVE="device-connected-v1";
    static final int NOTICE=61409;
    final Map<Call,Entry> calls=new LinkedHashMap<>();
    static String l(String en,String he){
        String lang=Locale.getDefault().getLanguage();
        return lang.equals("he")||lang.equals("iw")?he:en;
    }
    static boolean held(Context c){
        RoleManager r=c.getSystemService(RoleManager.class);
        return r!=null&&r.isRoleAvailable(RoleManager.ROLE_DIALER)&&r.isRoleHeld(RoleManager.ROLE_DIALER);
    }
    static boolean offered(Context c){
        return c.getSharedPreferences("phone-offer",MODE_PRIVATE).getBoolean("enabled",true);
    }
    static void offer(Context c,boolean on){
        c.getSharedPreferences("phone-offer",MODE_PRIVATE).edit().putBoolean("enabled",on).apply();
    }
    static boolean ringing(Call call){
        int s=call.getState();
        return s==Call.STATE_RINGING||s==Call.STATE_SIMULATED_RINGING;
    }
    static String state(Call call){
        if(ringing(call))return l("Incoming","שיחה נכנסת");
        switch(call.getState()){
            case Call.STATE_ACTIVE:return l("Connected","בשיחה");
            case Call.STATE_DIALING:return l("Dialing…","מחייג…");
            case Call.STATE_HOLDING:return l("On hold","בהמתנה");
            case Call.STATE_DISCONNECTING:return l("Ending…","השיחה מסתיימת…");
            case Call.STATE_SELECT_PHONE_ACCOUNT:return l("Choose SIM","בחירת קו");
            default:return l("Connecting…","מתחבר…");
        }
    }
    static String name(Call call){
        Call.Details d=call.getDetails();
        if(d==null||d.getHandlePresentation()!=TelecomManager.PRESENTATION_ALLOWED)
            return l("Private number","מספר חסוי");
        if(d.getCallerDisplayNamePresentation()==TelecomManager.PRESENTATION_ALLOWED&&
                d.getCallerDisplayName()!=null&&d.getCallerDisplayName().length()>0)return d.getCallerDisplayName().toString();
        return d.getHandle()!=null?d.getHandle().getSchemeSpecificPart():l("Unknown number","מספר לא ידוע");
    }
    static String summary(){
        GeniePhone s=current;
        int total=0,ring=0;
        if(s!=null)for(Call c:s.calls.keySet()){
            if(c.getParent()!=null)continue;
            total++;if(ringing(c))ring++;
        }
        return "{\"count\":"+total+",\"ringing\":"+ring+"}";
    }
    static void changed(){
        busy=current!=null&&!current.calls.isEmpty();
        boolean speaking=false;
        if(busy)for(Call c:current.calls.keySet()){
            if(!ringing(c)&&c.getState()!=Call.STATE_SELECT_PHONE_ACCOUNT){speaking=true;break;}
        }
        audio=speaking;
        GenieSurface.phoneChanged();
        GenieDial.changed();
    }
    static Intent screen(Context c){
        return new Intent(c,GenieDial.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }
    @Override public void onCreate(){
        super.onCreate();current=this;
        NotificationManager n=getSystemService(NotificationManager.class);
        NotificationChannel channel=new NotificationChannel(CHANNEL,l("Phone calls","שיחות טלפון"),NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(null,null); // Telecom owns the ringtone.
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        n.createNotificationChannel(channel);
        NotificationChannel active=new NotificationChannel(ACTIVE,l("Connected phone calls","שיחות טלפון פעילות"),NotificationManager.IMPORTANCE_DEFAULT);
        active.setSound(null,null);
        active.setShowBadge(false);
        n.createNotificationChannel(active);
        // Restore from Telecom's fresh callbacks if the dialer process was killed.
        for(android.service.notification.StatusBarNotification row:n.getActiveNotifications())
            if(row.getId()==NOTICE&&(CHANNEL.equals(row.getNotification().getChannelId())||ACTIVE.equals(row.getNotification().getChannelId())))n.cancel(row.getTag(),NOTICE);
    }
    @Override public void onCallAdded(Call c){
        if(calls.containsKey(c))return;
        Entry e=new Entry(c);calls.put(c,e);c.registerCallback(e);e.update();
    }
    @Override public void onCallRemoved(Call c){
        Entry e=calls.remove(c);if(e==null)return;
        c.unregisterCallback(e);e.cancel();changed();
    }
    private void clear(){
        for(Call c:new ArrayList<>(calls.keySet()))onCallRemoved(c);
    }
    @Override public boolean onUnbind(Intent i){clear();return super.onUnbind(i);}
    @Override public void onDestroy(){
        clear();if(current==this)current=null;super.onDestroy();
    }
    @Override public void onBringToForeground(boolean pad){
        if(!calls.isEmpty())try{startActivity(screen(this).putExtra("pad",pad));}
        catch(SecurityException unavailable){/* The ongoing notification can still bring the owner back. */}
    }
    @Override public void onCallAudioStateChanged(CallAudioState a){GenieDial.changed();}
    final class Entry extends Call.Callback {
        final Call call;
        final String id=UUID.randomUUID().toString();
        int posted=-1;
        Entry(Call c){call=c;}
        boolean valid(){return current==GeniePhone.this&&calls.get(call)==this&&call.getState()!=Call.STATE_DISCONNECTED;}
        @Override public void onStateChanged(Call c,int state){update();}
        @Override public void onDetailsChanged(Call c,Call.Details d){update();}
        @Override public void onParentChanged(Call c,Call parent){update();}
        @Override public void onCallDestroyed(Call c){onCallRemoved(c);}
        void act(String op){
            if(!valid())return;
            boolean ring=ringing(call);
            if(ring&&"answer".equals(op))call.answer(VideoProfile.STATE_AUDIO_ONLY);
            else if(ring&&"reject".equals(op))call.reject(false,null);
            else if(!ring&&"end".equals(op))call.disconnect();
            else if(call.getDetails().can(Call.Details.CAPABILITY_HOLD)){
                if(call.getState()==Call.STATE_ACTIVE&&"hold".equals(op))call.hold();
                else if(call.getState()==Call.STATE_HOLDING&&"resume".equals(op))call.unhold();
            }
        }
        void update(){
            if(call.getState()==Call.STATE_DISCONNECTED){onCallRemoved(call);return;}
            if(!valid())return;
            if(call.getParent()!=null)cancel();
            else if(posted!=call.getState())notifyCall();
            changed();
        }
        void cancel(){
            getSystemService(NotificationManager.class).cancel(id,NOTICE);posted=-1;
        }
        PendingIntent ticket(String action){
            Intent i=new Intent(GeniePhone.this,Control.class).setAction(action).setIdentifier(id);
            return PendingIntent.getBroadcast(GeniePhone.this,0,i,PendingIntent.FLAG_IMMUTABLE);
        }
        void notifyCall(){
            boolean ring=ringing(call);
            String channel=ring?CHANNEL:ACTIVE;
            // Retire the heads-up card as soon as the call is answered.
            if(!ring&&(posted==Call.STATE_RINGING||posted==Call.STATE_SIMULATED_RINGING))cancel();
            PendingIntent open=PendingIntent.getActivity(GeniePhone.this,0,screen(GeniePhone.this),PendingIntent.FLAG_IMMUTABLE);
            String title=l("Phone","טלפון")+" · "+state(call);
            String caller=name(call);
            if(caller!=null&&!caller.isEmpty())title=title+" · "+caller;
            Notification.Builder b=new Notification.Builder(GeniePhone.this,channel)
                .setSmallIcon(android.R.drawable.sym_action_call).setCategory(Notification.CATEGORY_CALL)
                .setContentIntent(open).setContentTitle(title).setOngoing(true).setLocalOnly(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setOnlyAlertOnce(true)
                .setPublicVersion(new Notification.Builder(GeniePhone.this,channel)
                    .setSmallIcon(android.R.drawable.sym_action_call).setContentTitle(l("Phone call","שיחת טלפון")).build());
            NotificationManager manager=getSystemService(NotificationManager.class);
            boolean full=ring&&(Build.VERSION.SDK_INT<34||manager.canUseFullScreenIntent());
            if(full)b.setFullScreenIntent(open,true);
            PendingIntent end=ticket(ring?"reject":"end");
            // Telecom binds this service. Ongoing CallStyle requires an FGS
            // or full-screen intent, neither belongs on a connected call.
            if(Build.VERSION.SDK_INT>=31&&full){
                Person person=new Person.Builder().setName(title).build();
                b.setStyle(Notification.CallStyle.forIncomingCall(person,end,ticket("answer")));
            }else{
                b.addAction(android.R.drawable.ic_delete,ring?l("Decline","דחייה"):l("End","סיום"),end);
                if(ring)b.addAction(android.R.drawable.sym_action_call,l("Answer","מענה"),ticket("answer"));
            }
            try{
                if(!manager.areNotificationsEnabled()||manager.getNotificationChannel(channel).getImportance()==NotificationManager.IMPORTANCE_NONE){
                    if(ring)onBringToForeground(false);
                }else manager.notify(id,NOTICE,b.build());
                posted=call.getState();
            }catch(IllegalArgumentException|SecurityException denied){if(ring)onBringToForeground(false);}
        }
    }
    public static final class Control extends BroadcastReceiver {
        @Override public void onReceive(Context c,Intent i){
            GeniePhone s=current;
            if(s!=null)for(Entry e:s.calls.values())if(e.id.equals(i.getIdentifier())){e.act(i.getAction());return;}
        }
    }
}
