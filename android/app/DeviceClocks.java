package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.media.*;
import android.os.*;
import android.util.Log;
import java.time.*;
import org.json.*;

/** Only the next deadline is armed. The persisted local model, never data
 * from a broadcast, determines what can ring or recur. */
public final class DeviceClocks extends BroadcastReceiver {
    private static final String TICK="io.akeyo.genie.qa.DEADLINE";
    private static SharedPreferences prefs(Context ctx){return ctx.getSharedPreferences("device.clocks",0);}
    static synchronized String load(Context ctx){return prefs(ctx).getString("model","");}
    static boolean exact(Context ctx){
        return Build.VERSION.SDK_INT<31||ctx.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }
    private static PendingIntent pending(Context ctx){
        return PendingIntent.getBroadcast(ctx,0,new Intent(ctx,DeviceClocks.class).setAction(TICK),PendingIntent.FLAG_IMMUTABLE);
    }
    private static long when(JSONObject item){
        if(item.optBoolean("paused")||!item.optBoolean("enabled",true)||item.optBoolean("ringing"))return Long.MAX_VALUE;
        long at=item.optLong("at");
        return at>0?at:Long.MAX_VALUE;
    }
    private static String arm(Context ctx,JSONArray items)throws JSONException{
        long first=Long.MAX_VALUE;
        for(int i=0;i<items.length();i++)first=Math.min(first,when(items.getJSONObject(i)));
        AlarmManager manager=ctx.getSystemService(AlarmManager.class);
        PendingIntent op=pending(ctx);
        if(first==Long.MAX_VALUE){manager.cancel(op);return "idle";}
        if(exact(ctx)){
            try{
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,first,op);
                return "exact";
            }catch(SecurityException revoked){/* Access changed during save. */}
        }
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,first,op);
        return "approximate";
    }
    static synchronized String save(Context ctx,String raw){
        if(raw==null||raw.length()>1048576)return "error";
        try{
            JSONObject data=new JSONObject(raw);
            JSONArray items=data.getJSONArray("clocks");
            data.getJSONArray("events");
            String result=arm(ctx,items);
            prefs(ctx).edit().putString("model",raw).apply();
            return result;
        }catch(Exception invalid){
            Log.w("Genie","Could not schedule local alert");return "error";
        }
    }
    // While the shared editor is interactive it owns snooze, custom audio
    // and follow-up actions. Give it a tick, then re-read the saved state.
    @Override public void onReceive(Context context,Intent intent){
        Context app=context.getApplicationContext();
        PendingResult result=goAsync();
        boolean active=TICK.equals(intent.getAction())&&GenieSurface.clockTick();
        new Handler(Looper.getMainLooper()).postDelayed(()->{
            try{
                float volume=consume(app,System.currentTimeMillis());
                if(volume>0){
                    Ringtone tone=RingtoneManager.getRingtone(app,RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM));
                    if(tone!=null){
                        tone.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
                        tone.setVolume(Math.min(1f,volume));tone.setLooping(true);tone.play();
                        new Handler(Looper.getMainLooper()).postDelayed(()->{
                            try{tone.stop();}finally{result.finish();}
                        },7000);
                        return;
                    }
                }
            }catch(Exception unavailable){Log.w("Genie","Device alert unavailable");}
            result.finish();
        },active?850:0);
    }
    static synchronized float consume(Context app,long now)throws JSONException{
        String raw=load(app);
        if(raw.isEmpty())return 0;
        JSONObject data=new JSONObject(raw);
        JSONArray items=data.getJSONArray("clocks");
        float volume=0;
        boolean changed=false;
        for(int i=items.length()-1;i>=0;i--){
            JSONObject item=items.getJSONObject(i);
            long at=when(item);
            if(at>now)continue;
            changed=true;
            JSONObject prefs=item.optJSONObject("prefs");
            if(now-at<15*60000L&&(prefs==null||!"quiet".equals(prefs.optString("tone"))))
                volume=Math.max(volume,prefs==null?.7f:prefs.optInt("volume",70)/100f);
            JSONArray days=item.optJSONArray("days");
            int mask=0;
            if(days!=null)for(int d=0;d<days.length();d++)mask|=1<<days.getInt(d);
            long next=nextTime(now,item.optString("time"),mask,ZoneId.systemDefault());
            if(next>now)item.put("at",next).put("span",next-now);
            else if("alarm".equals(item.optString("kind")))item.put("enabled",false);
            else items.remove(i);
        }
        if(changed)prefs(app).edit().putString("model",data.toString()).apply();
        arm(app,items);
        return volume;
    }
    static long nextTime(long now,String time,int mask,ZoneId zone){
        if(mask==0||!time.matches("(?:[01]\\d|2[0-3]):[0-5]\\d"))return 0;
        LocalDate today=Instant.ofEpochMilli(now).atZone(zone).toLocalDate();
        LocalTime clock=LocalTime.parse(time);
        for(int i=0;i<=14;i++){
            LocalDate day=today.plusDays(i);
            if((mask&(1<<(day.getDayOfWeek().getValue()%7)))==0)continue;
            ZonedDateTime due=day.atTime(clock).atZone(zone);
            long at=due.toInstant().toEpochMilli();
            if(at>now&&due.toLocalTime().equals(clock))return at;
        }
        return 0;
    }
}
