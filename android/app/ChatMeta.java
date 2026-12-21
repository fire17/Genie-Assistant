package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.*;
import android.os.*;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.json.*;

/** The bundled chat can ask for a scoped inbox and send text with a user
 * gesture. It never supplies an origin, session, executable or file path. */
final class ChatMeta {
    private static final int LOGIN=637;
    private final Activity host;
    private final WebView web;
    private final BooleanSupplier active,gesture;
    private final SharedPreferences prefs;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Map<String,Channel> channels=new HashMap<>();
    private boolean destroyed;
    private final Map<Integer,Runnable> watchdogs=new HashMap<>();
    private Channel login;
    private String attempt;
    ChatMeta(Activity host,WebView web,BooleanSupplier active,BooleanSupplier gesture){
        this.host=host;this.web=web;this.active=active;this.gesture=gesture;
        prefs=host.getSharedPreferences("genieMeta",Context.MODE_PRIVATE);
        for(String id:new String[]{"messenger","instagram"})channels.put(id,new Channel(id));
        web.addJavascriptInterface(this,"GenieMeta");
    }
    private boolean visible(){return !destroyed&&!host.isFinishing()&&active.getAsBoolean();}
    private boolean user(){
        KeyguardManager lock=host.getSystemService(KeyguardManager.class);
        return visible()&&lock!=null&&!lock.isDeviceLocked()&&!lock.isKeyguardLocked()&&gesture.getAsBoolean();
    }
    private void reply(int ticket,String data){
        if(!destroyed)web.evaluateJavascript("window.metaReply?.("+ticket+","+JSONObject.quote(data)+")",null);
    }
    private void fail(int ticket,String error){reply(ticket,"{\"error\":"+JSONObject.quote(error)+"}");}
    private void erase(String provider,String id){
        if(MetaPolicy.scope(id))new Thread(()->MetaVault.remove(host.getApplicationContext(),provider,id),"MetaErase").start();
    }
    private final class Channel implements MetaProcess.Receiver {
        final String provider;
        String account,phase;
        MetaProcess process;
        int failures;
        final Map<Integer,Boolean> tickets=new HashMap<>();
        final Runnable timeout=()->stop("offline");
        final Runnable retry=()->{if(visible()&&"offline".equals(phase))start();};
        Channel(String name){
            provider=name;account=prefs.getString(name,"");
            if(!MetaPolicy.scope(account))account="";
            phase=account.isEmpty()?"off":"connecting";
        }
        void changed(){
            if(visible())web.evaluateJavascript("window.metaChanged?.("+JSONObject.quote(provider)+")",null);
        }
        void start(){
            if(process!=null||account.isEmpty()||destroyed||login==this)return;
            phase="connecting";
            main.removeCallbacks(retry);
            process=new MetaProcess(host,provider,account,this);
            main.postDelayed(timeout,55000);
            process.start();
            changed();
        }
        void stop(String next){
            main.removeCallbacks(timeout);main.removeCallbacks(retry);
            if(process!=null){process.close();process=null;}
            for(Map.Entry<Integer,Boolean> entry:tickets.entrySet()){
                main.removeCallbacks(watchdogs.remove(entry.getKey()));
                fail(entry.getKey(),entry.getValue()?"uncertain":"cancelled");
            }
            tickets.clear();phase=next;
            if("offline".equals(next)&&visible()&&failures++<3)main.postDelayed(retry,5000L<<failures);
            changed();
        }
        void forget(){
            String old=account;account="";
            prefs.edit().remove(provider).apply();
            stop("off");erase(provider,old);
        }
        String state() throws JSONException {
            JSONObject data=new JSONObject().put("phase",phase).put("enabled","ready".equals(phase)).put("saved",!account.isEmpty());
            if(!account.isEmpty())data.put("account",account);
            return data.toString();
        }
        @Override public void received(MetaProcess from,JSONObject packet){
            if(destroyed||process!=from)return;
            if(packet==null){stop("offline");return;}
            int ticket=packet.optInt("ticket",-1);
            String error=packet.optString("error");
            if(ticket==0){
                if(packet.optBoolean("ready")){
                    main.removeCallbacks(timeout);
                    phase="ready";failures=0;changed();
                }else if(packet.optBoolean("changed"))changed();
                else stop("auth".equals(error)||"challenge".equals(error)?error:"offline");
                return;
            }
            Boolean send=tickets.remove(ticket);
            if(send==null)return;
            main.removeCallbacks(watchdogs.remove(ticket));
            packet.remove("ticket");
            if(visible())reply(ticket,packet.toString());
            else fail(ticket,send?"uncertain":"cancelled");
            if("auth".equals(error)||"challenge".equals(error))stop(error);
        }
        void submit(int ticket,String op,JSONObject data)throws JSONException{
            if(!"ready".equals(phase)||process==null||watchdogs.containsKey(ticket)||tickets.size()>=8){
                fail(ticket,"connection");return;
            }
            boolean sending="send".equals(op);
            JSONObject req=new JSONObject().put("op",op).put("ticket",ticket);
            if(!"list".equals(op)){
                String jid=data.getString("jid");
                if(jid.isEmpty()||jid.length()>255)throw new JSONException("jid");
                req.put("jid",jid);
            }
            if(sending){
                String text=data.getString("text");
                if(text.trim().isEmpty()||text.length()>4096)throw new JSONException("text");
                req.put("text",text);
            }else req.put("before",data.optLong("before",0));
            MetaProcess current=process;
            tickets.put(ticket,sending);
            Runnable watchdog=()->{if(process==current&&tickets.containsKey(ticket))stop("offline");};
            watchdogs.put(ticket,watchdog);
            main.postDelayed(watchdog,48000);
            current.submit(req.toString());
        }
    }
    @JavascriptInterface public void request(int ticket,String raw){
        if(ticket<=0||raw==null||raw.length()>32000)return;
        main.post(()->{
            if(destroyed)return;
            try{
                JSONObject r=new JSONObject(raw);
                Channel channel=channels.get(r.getString("provider"));
                String op=r.getString("op");
                if(channel==null||!MetaPolicy.operation(op)){fail(ticket,"invalid");return;}
                if("state".equals(op)){
                    if(visible()&&"connecting".equals(channel.phase))channel.start();
                    reply(ticket,channel.state());return;
                }
                if(!visible()||!channel.account.equals(r.optString("account",""))||channel==login||
                   MetaPolicy.gesture(op)&&!user()){fail(ticket,"cancelled");return;}
                switch(op){
                    case "connect":
                        if(login!=null||"ready".equals(channel.phase)){fail(ticket,"cancelled");return;}
                        attempt=UUID.randomUUID().toString().replace("-","");
                        login=channel;
                        channel.stop("login");
                        Intent intent=new Intent(host,MetaLogin.class).putExtra("provider",channel.provider).putExtra("scope",attempt);
                        try{
                            reply(ticket,channel.state());
                            host.startActivityForResult(intent,LOGIN);
                        }catch(RuntimeException e){chosen(LOGIN,MetaLogin.FAILED);}
                        break;
                    case "disconnect":
                        channel.forget();reply(ticket,"{\"ok\":true}");break;
                    case "retry":
                        if(channel.account.isEmpty()){fail(ticket,"auth");return;}
                        channel.failures=0;channel.stop("connecting");channel.start();reply(ticket,channel.state());break;
                    default:channel.submit(ticket,op,r);
                }
            }catch(Exception e){fail(ticket,"invalid");}
        });
    }
    boolean chosen(int code,int result){
        if(code!=LOGIN)return false;
        if(login==null||destroyed)return true;
        Channel c=login;login=null;
        String fresh=attempt;attempt=null;
        if(result==Activity.RESULT_OK){
            String old=c.account;
            c.account=fresh;c.failures=0;
            prefs.edit().putString(c.provider,fresh).apply();
            erase(c.provider,old);
            c.phase="connecting";c.start();
        }else{
            erase(c.provider,fresh);
            c.phase=!c.account.isEmpty()?"auth":result==Activity.RESULT_CANCELED?"off":"failed";
            c.changed();
        }
        return true;
    }
    private final Runnable idle=()->{
        for(Channel c:channels.values())if(c.process!=null)c.stop("connecting");
    };
    void pause(){
        main.removeCallbacks(idle);
        for(Channel c:channels.values())main.removeCallbacks(c.retry);
        main.postDelayed(idle,60000);
    }
    void resume(){
        main.removeCallbacks(idle);
        if(!visible())return;
        for(Channel c:channels.values()){
            if(c!=login&&c.process==null&&("offline".equals(c.phase)||"connecting".equals(c.phase)))c.start();
            else c.changed();
        }
    }
    void destroy(){
        destroyed=true;main.removeCallbacksAndMessages(null);
        for(Channel c:channels.values())c.stop("off");
        if(login!=null)erase(login.provider,attempt);
    }
}
