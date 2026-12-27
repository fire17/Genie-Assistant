package io.akeyo.genie.qa;

import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.SystemClock;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** Private QA observations. No identifiers, user strings, exception messages or screen content. */
final class DebugStory {
    private static final String POLICY="screenTiming", CACHE="screenHistory";
    private static final ScheduledExecutorService writer=Executors.newSingleThreadScheduledExecutor();
    private static final StoryClock clock=new StoryClock();
    private static SharedPreferences settings;
    private static Application application;
    private static String session="", policy="off";
    private static long build, installed;
    private static ActivityManager activity;
    private static int voiceStage;
    private static int chatHost, chatPage=-1;
    private static boolean qa, paused, upgraded, scheduled;
    private static long wall(){return System.currentTimeMillis();}
    private static long now(){return SystemClock.elapsedRealtime();}

    static synchronized void init(Application app){
        if(!StoryClock.testBuild(app.getPackageName()))return;
        try{
            PackageInfo pkg=app.getPackageManager().getPackageInfo(app.getPackageName(),0);
            build=pkg.getLongVersionCode();
            installed=pkg.lastUpdateTime;
            if(build<44)return;
            settings=app.getSharedPreferences("phone.link",Context.MODE_PRIVATE);
            application=app;
            paused=settings.getBoolean("paused",false);
            // Older versions persisted "off" even before a choice. storySince
            // distinguishes an explicit opt-out from this legacy default.
            policy=StoryClock.pairedDefault(settings.contains("box"),settings.contains("storySince"),
                settings.getString(POLICY,"off"))?"on":"off";
            if("on".equals(policy)&&!settings.contains("storySince"))
                settings.edit().putLong("storySince",wall()).apply();
            long previous=settings.getLong("lastBuild",0);
            upgraded=previous!=build && installed>pkg.firstInstallTime;
            settings.edit().putString(POLICY,policy).putLong("lastBuild",build).apply();
            qa=true;
            if(Build.VERSION.SDK_INT>=30)activity=app.getSystemService(ActivityManager.class);
            if(enabled()&&!paused){
                restore();
                begin();
                previousCrash(app);
            }
        }catch(Exception ignored){qa=false;}
    }
    private static void previousCrash(Application app){
        if(Build.VERSION.SDK_INT<30)return;
        try{
            long after=Math.max(installed, Math.max(settings.getLong("storySince",Long.MAX_VALUE),
                settings.getLong("reportedCrash",0)));
            long at=wall();
            // A provider child can exit between the foreground crash and restart.
            List<ApplicationExitInfo> exits=activity.getHistoricalProcessExitReasons(null,0,8);
            for(ApplicationExitInfo exit:exits){
                if(!app.getPackageName().equals(exit.getProcessName()))continue;
                long when=exit.getTimestamp();
                if(when<=after||when>at||when<at-StoryClock.DAY)return;
                int why=exit.getReason();
                boolean fatal=why==ApplicationExitInfo.REASON_CRASH || why==ApplicationExitInfo.REASON_CRASH_NATIVE
                    || why==ApplicationExitInfo.REASON_ANR || (why==ApplicationExitInfo.REASON_SIGNALED
                    && (exit.getStatus()==6||exit.getStatus()==11));
                if(!fatal)return;
                clock.crash(exit.getProcessStateSummary(),at);
                settings.edit().putLong("reportedCrash",when).apply();
                saveSoon();
                return;
            }
        }catch(RuntimeException ignored){}
    }
    // On a native abort no Java handler runs. Android retains just a versioned
    // phase byte for the exit record, even when a pending timeline write is lost.
    static synchronized void voice(int phase){
        if(activity==null||Build.VERSION.SDK_INT<30)return;
        if(!enabled()||paused||phase<1||phase>3)phase=0;
        if(phase==voiceStage)return;
        try{
            activity.setProcessStateSummary(phase==0?null:new byte[]{'G','V',1,(byte)phase});
            voiceStage=phase;
        }catch(RuntimeException ignored){}
    }
    private static void begin(){
        if(session.isEmpty())session=UUID.randomUUID().toString().replace("-","").substring(0,16);
        clock.active(true,wall(),now());
        clock.event("launch",wall());
        if(upgraded)clock.event("upgrade",wall());
        upgraded=false;
        saveSoon();
    }
    static synchronized boolean enabled(){return qa && policy.equals("on");}
    static synchronized void paired(boolean replacing){
        if(!qa||!settings.contains("box"))return;
        boolean on=StoryClock.pairedDefault(true,settings.contains("storySince"),policy);
        // Reset the previous peer's history before opening a replacement link.
        if(replacing||enabled()!=on)choose(on);
    }
    static synchronized void choose(boolean value){
        if(!qa)return;
        voice(0);
        policy=value?"on":"off";
        clock.clear();
        session="";
        settings.edit().putString(POLICY,policy).remove(CACHE).putLong("storySince",wall()).apply();
        if(value&&!paused)begin();
    }
    static synchronized void pause(boolean value){
        paused=value;
        if(value)voice(0);
        if(!enabled())return;
        clock.active(!value,wall(),now());
        if(!value)settings.edit().putLong("storySince",wall()).apply();
        saveSoon();
    }
    static synchronized void resume(int host,String screen){
        clock.resume(host,screen,wall(),now());saveSoon();
    }
    static synchronized void chatPage(int host,int revision){
        chatHost=host;
        chatPage=revision;
    }
    static synchronized void leave(int host){
        if(host==chatHost)chatPage=-1;
        clock.pause(host,wall(),now());saveSoon();
    }
    static synchronized void report(int host,String kind,String name){
        if("screen".equals(kind))clock.screen(host,name,wall(),now());
        else if("event".equals(kind))clock.action(host,name,wall());
        else return;
        saveSoon();
    }
    static synchronized void event(String name){
        clock.event(name,wall());saveSoon();
    }
    // Persist a short bounded offline buffer without writing from a render callback.
    private static void saveSoon(){
        if(!enabled()||scheduled)return;
        scheduled=true;
        writer.schedule(()->{
            synchronized(DebugStory.class){
                scheduled=false;
                if(!enabled()||session.isEmpty())return;
                try{
                    JSONObject value=timeline().put("build",build);
                    settings.edit().putString(CACHE,value.toString()).apply();
                }catch(Exception ignored){}
            }
        },250,TimeUnit.MILLISECONDS);
    }
    private static void restore(){
        try{
            String text=settings.getString(CACHE,"");
            if(text.isEmpty()||text.length()>16384)return;
            JSONObject data=new JSONObject(text);
            if(data.getLong("build")!=build)return;
            String id=data.getString("session");
            JSONArray rows=data.getJSONArray("rows");
            if(!id.matches("[0-9a-f]{16}")||rows.length()==0||rows.length()>StoryClock.LIMIT)return;
            long cutoff=wall()-StoryClock.DAY;
            if(rows.getJSONArray(rows.length()-1).getLong(1)<wall()-1800000L)return;
            for(int i=0;i<rows.length();i++){
                JSONArray row=rows.getJSONArray(i);
                if(row.getLong(1)>=cutoff)clock.restore(new StoryClock.Row(row.getLong(0),row.getLong(1),
                    row.getString(2),row.getString(3),row.getString(4),row.getLong(5)));
            }
            session=id;
        }catch(Exception ignored){clock.clear();session="";}
    }
    private static JSONObject timeline() throws JSONException{
        JSONArray rows=new JSONArray();
        long cutoff=wall()-StoryClock.DAY;
        for(StoryClock.Row row:clock.rows){
            if(row.at<cutoff)continue;
            rows.put(new JSONArray().put(row.seq).put(row.at).put(row.kind)
                .put(row.screen).put(row.name).put(row.duration));
        }
        return new JSONObject().put("session",session).put("rows",rows)
            .put("current",clock.current).put("elapsed",clock.elapsed(now()));
    }

    /** Only at the authenticated heartbeat's main-thread handoff. The update
     * controller rechecks both local update switches and all delivery gates. */
    static String updateWake(){
        synchronized(DebugStory.class){
            if(!qa||paused||!settings.contains("box")||settings.getBoolean("paused",false))return "disabled";
        }
        return AppUpdates.wakeFromLink(application);
    }

    /** Called only for the pinned peer after an authenticated presence handshake. */
    static synchronized void append(JSONObject reply,boolean requested) throws JSONException{
        if(!qa||paused||!settings.contains("box"))return;
        if(requested && "eligible".equals(policy))choose(true);
        reply.put("build",build).put("installed",installed).put("story",policy);
        // Protocol support only, independent of the owner's settings and timing consent.
        reply.put("updateWake",true);
        reply.put("projectOrbit",true);
        reply.put("orbitDesk",true);
        if(enabled()){
            // Zero identifies a healthy bundled page. Omit paused or unverified pages.
            if(chatPage>=0){
                reply.put("chatUi",chatPage==0?build:chatPage);
                // Report the phone's switch independently of a temporary sharing session.
                try{reply.put("development",AppUpdates.development(application));}
                catch(RuntimeException ignored){} // A failed read must stay unknown.
            }
            // Older companions reject unknown row names. Keep their heartbeat
            // readable while sending newer handoff events as an optional extension.
            JSONObject value=timeline();
            JSONArray all=value.getJSONArray("rows"),base=new JSONArray(),extra=new JSONArray(),voice=new JSONArray();
            for(int i=0;i<all.length();i++){
                JSONArray row=all.getJSONArray(i);
                switch(row.getString(4)){
                    case "wa_hold":case "wa_hold_failed":case "wa_approved":case "wa_finish":
                        extra.put(row);break;
                    case "line_prepare":case "line_resumed":case "line_deferred":case "line_recover":
                    case "line_chatgpt":case "line_codex":case "line_paired":case "line_commit":case "line_play":
                    case "voice_runtime":case "voice_plan":case "voice_storage":case "voice_session":case "voice_login":
                    case "voice_account":case "voice_setup":case "voice_limit":case "voice_region":case "voice_reply":
                        voice.put(row);break;
                    default:base.put(row);
                }
            }
            if(extra.length()>0)value.put("rows",base).put("pairingRows",extra);
            if(voice.length()>0)value.put("rows",base).put("voiceRows",voice);
            reply.put("timeline",value);
        }
    }
}
