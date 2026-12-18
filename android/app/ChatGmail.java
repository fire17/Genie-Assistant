package io.akeyo.genie.qa;

import android.accounts.*;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.*;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Button;
import java.io.IOException;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import okhttp3.*;
import org.json.*;

/** Direct phone Gmail. Android's Google authenticator owns the credentials.
 * Neither tokens nor the signed-in address cross the WebView interface. */
final class ChatGmail {
    private static final int CHOOSE=174;
    private static final String GOOGLE="com.google";
    private static final String READ="oauth2:https://www.googleapis.com/auth/gmail.readonly";
    private static final String SEND=" https://www.googleapis.com/auth/gmail.send";
    private final Activity host;
    private final WebView web;
    private final BooleanSupplier active,gesture;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final AccountManager manager;
    private final SharedPreferences prefs;
    private final ExecutorService worker=Executors.newFixedThreadPool(2);
    private final OkHttpClient client=new OkHttpClient.Builder().followRedirects(false)
        .followSslRedirects(false).retryOnConnectionFailure(false).callTimeout(15,TimeUnit.SECONDS).build();
    private boolean visible,closed;
    private int connecting,sending;
    private volatile int generation;
    private AlertDialog prompt;
    private Runnable afterResume;

    ChatGmail(Activity host,WebView web,BooleanSupplier active,BooleanSupplier gesture){
        this.host=host;this.web=web;this.active=active;this.gesture=gesture;
        manager=AccountManager.get(host);
        prefs=host.getSharedPreferences("chat.gmail",Context.MODE_PRIVATE);
        web.addJavascriptInterface(this,"GenieGmail");
    }
    private boolean ready(){
        if(!visible||closed||!active.getAsBoolean()||host.isFinishing()||host.isDestroyed())return false;
        KeyguardManager lock=host.getSystemService(KeyguardManager.class);
        PowerManager screen=host.getSystemService(PowerManager.class);
        return lock!=null&&!lock.isDeviceLocked()&&!lock.isKeyguardLocked()&&screen!=null&&screen.isInteractive();
    }
    private void invalidate(){
        generation++;
        client.dispatcher().cancelAll();
    }
    void pause(){
        visible=false;invalidate();
        if(prompt!=null)prompt.cancel();
    }
    void resume(){
        visible=true;
        if(afterResume!=null){
            Runnable action=afterResume;afterResume=null;action.run();
        }else if(connecting==0&&linked())main.post(()->{
            if(ready())web.evaluateJavascript("window.gmailChanged?.()",null);
        });
    }
    private void resumed(Runnable action){
        if(closed)return;
        if(visible)action.run();else afterResume=action;
    }
    void destroy(){closed=true;pause();afterResume=null;worker.shutdownNow();}
    private boolean linked(){return prefs.contains("grant");}
    private void reply(int id,String data){
        if(id==connecting)connecting=0;
        if(id==sending)sending=0;
        if(!closed)web.evaluateJavascript("window.gmailReply?.("+id+","+JSONObject.quote(data)+")",null);
    }
    private void error(int id,String code){reply(id,"{\"error\":"+JSONObject.quote(code)+"}");}
    private void state(int id){
        reply(id,"{\"enabled\":"+linked()+",\"canSend\":"+(linked()&&prefs.getBoolean("send",false))+"}");
    }
    private void disconnect(){
        invalidate();
        prefs.edit().clear().apply();
        if(ready())web.evaluateJavascript("window.gmailChanged?.(false)",null);
    }
    @JavascriptInterface public void request(int id,String data){
        if(id<=0)return;
        host.runOnUiThread(()->{
            if(!ready()){error(id,"cancelled");return;}
            if(data==null||data.length()>32768){error(id,"invalid");return;}
            try{
                JSONObject r=new JSONObject(data);
                String op=r.getString("op");
                if("state".equals(op)){state(id);return;}
                if("open".equals(op)||"send".equals(op)||"search".equals(op)){
                    if(!gesture.getAsBoolean()){error(id,"cancelled");return;}
                    if(prompt!=null||connecting!=0||sending!=0){error(id,"busy");return;}
                    if("open".equals(op)){open(id);return;}
                    if("search".equals(op)&&(!(r.opt("query") instanceof String)||!GmailRules.query(r.getString("query")))){
                        error(id,"invalid");return;
                    }
                }else if(!"list".equals(op)&&!"thread".equals(op)){error(id,"invalid");return;}
                if(!linked()){error(id,"permission");return;}
                String grant=prefs.getString("grant",""),name=prefs.getString("account","");
                boolean send=prefs.getBoolean("send",false);
                String key=GmailRules.destination(grant,r.optString("jid")),before=r.optString("before");
                if(!"list".equals(op)&&!"search".equals(op)&&key.isEmpty()||before.length()>2048){error(id,"invalid");return;}
                Runnable get=()->authorize(id,name,send,grant,op,key,before,r);
                if(!"send".equals(op)){get.run();return;}
                String to=r.optString("address"),text=r.optString("text");
                if(!(r.opt("text") instanceof String)||!GmailRules.allowed(send,Boolean.TRUE.equals(r.opt("confirmed")),to,text)){
                    error(id,"invalid");return;
                }
                dialog(id,new AlertDialog.Builder(host).setTitle(label("Send Gmail reply?","לשלוח תשובה ב־Gmail?"))
                    .setMessage(label("From ","מאת ")+"\u2066"+name+"\u2069\n"+label("To ","אל ")+"\u2066"+to+"\u2069\n\n"+text),
                    label("Send","שליחה"),()->{sending=id;get.run();});
            }catch(Exception invalid){error(id,"invalid");}
        });
    }
    private static String label(String en,String he){
        String locale=Locale.getDefault().getLanguage();
        return "he".equals(locale)||"iw".equals(locale)?he:en;
    }
    private void dialog(int id,AlertDialog.Builder builder,String button,Runnable approve){
        prompt=builder.setNegativeButton(android.R.string.cancel,(d,w)->{prompt=null;error(id,"cancelled");})
            .setOnCancelListener(d->{prompt=null;error(id,"cancelled");})
            .setPositiveButton(button,(d,w)->{
                if(prompt!=d||!ready()){prompt=null;error(id,"cancelled");return;}
                prompt=null;
                try{approve.run();}catch(RuntimeException failure){error(id,"auth");}
            }).create();
        prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prompt.show();
        prompt.getButton(AlertDialog.BUTTON_POSITIVE).setOnTouchListener((v,e)->
            (e.getFlags()&(MotionEvent.FLAG_WINDOW_IS_OBSCURED|MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED))!=0);
    }
    private void open(int id){
        if(!linked()){
            // The first tap goes straight to Android. No send scope is requested.
            connecting=id;
            Intent choose=AccountManager.newChooseAccountIntent(null,null,new String[]{GOOGLE},null,null,null,null);
            try{host.startActivityForResult(choose,CHOOSE);}
            catch(RuntimeException unsupported){error(id,"auth");}
            return;
        }
        String name=prefs.getString("account","");
        boolean send=prefs.getBoolean("send",false);
        String access=send?label("Reviewed replies","תשובות באישור"):label("Read only","קריאה בלבד");
        Button change=new Button(host);
        change.setText(send?label("Switch to read only","מעבר לקריאה בלבד"):
            label("Allow sending replies after review","לאפשר שליחת תשובות לאחר בדיקה"));
        change.setOnTouchListener((v,e)->
            (e.getFlags()&(MotionEvent.FLAG_WINDOW_IS_OBSCURED|MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED))!=0);
        change.setOnClickListener(v->{
            if(prompt==null||!prompt.isShowing()||!ready())return;
            prompt.dismiss();prompt=null;
            connecting=id;
            authorize(id,name,!send,UUID.randomUUID().toString(),"connect","","",null);
        });
        dialog(id,new AlertDialog.Builder(host).setTitle("Gmail · "+access).setView(change)
            .setMessage(name+"\n\n"+label(
                "Disconnect removes this mailbox from Genie Chat. You can also revoke access in your Google Account.",
                "ניתוק יסיר את התיבה מג׳יני צ׳אט. אפשר גם לבטל את ההרשאה בחשבון Google."))
            .setNeutralButton(label("Refresh","רענון"),(d,w)->{prompt=null;state(id);}),
            label("Disconnect","ניתוק"),()->{disconnect();state(id);});
    }
    boolean chosen(int code,int result,Intent data){
        if(code!=CHOOSE)return false;
        int id=connecting;
        if(id==0)return true;
        if(result!=Activity.RESULT_OK||data==null){error(id,"cancelled");return true;}
        String name=data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
        if(!GOOGLE.equals(data.getStringExtra(AccountManager.KEY_ACCOUNT_TYPE))||!GmailRules.address(name)){
            error(id,"auth");return true;
        }
        resumed(()->authorize(id,name,false,UUID.randomUUID().toString(),"connect","","",null));
        return true;
    }

    // Only choosing an account or changing access can start Google's UI. Passive
    // reads and replies fail closed when Android requires renewed consent.
    private void authorize(int id,String name,boolean send,String grant,String op,String key,String before,JSONObject r){
        if(!ready()){error(id,"cancelled");return;}
        boolean connect="connect".equals(op);
        int version=generation;
        AccountManagerCallback<Bundle> callback=future->{
            if(closed)return;
            if(!connect&&(version!=generation||!ready())){error(id,"cancelled");return;}
            try{
                String token=verifiedToken(future.getResult(),name);
                resumed(()->{
                    if(!ready()||connect&&id!=connecting){error(id,"cancelled");return;}
                    int current=generation;
                    worker.execute(()->new Operation(current,token,name,grant,send).run(id,op,key,before,r));
                });
            }catch(android.accounts.OperationCanceledException cancelled){error(id,"cancelled");}
            catch(SecurityException denied){if(!connect)disconnect();error(id,"auth");}
            catch(IOException network){error(id,"connection");}
            catch(Exception failure){error(id,"auth");}
        };
        try{
            Account account=new Account(name,GOOGLE);
            String scopes=READ+(send?SEND:"");
            if(connect)manager.getAuthToken(account,scopes,null,host,callback,main);
            else manager.getAuthToken(account,scopes,null,false,callback,main);
        }catch(RuntimeException failure){error(id,"auth");}
    }

    private static String verifiedToken(Bundle bundle,String name){
        String token=bundle.getString(AccountManager.KEY_AUTHTOKEN);
        if(token==null||token.isEmpty()||!name.equals(bundle.getString(AccountManager.KEY_ACCOUNT_NAME))
            ||!GOOGLE.equals(bundle.getString(AccountManager.KEY_ACCOUNT_TYPE)))throw new SecurityException();
        return token;
    }
    private final class Operation {
        final int version;
        String token;
        final String name,grant;
        final boolean send;
        boolean attempted;
        Operation(int version,String token,String name,String grant,boolean send){
            this.version=version;this.token=token;this.name=name;this.grant=grant;this.send=send;
        }
        HttpUrl.Builder url(String path){
            return new HttpUrl.Builder().scheme("https").host("gmail.googleapis.com").addPathSegments("gmail/v1/users/me/"+path);
        }
        JSONObject fetch(HttpUrl.Builder url,JSONObject post)throws Exception{
            Request.Builder request=new Request.Builder().url(url.build()).header("Authorization","Bearer "+token);
            if(post!=null)request.post(new RequestBody(){
                @Override public MediaType contentType(){return MediaType.parse("application/json");}
                @Override public boolean isOneShot(){return true;}
                @Override public void writeTo(okio.BufferedSink sink)throws IOException{sink.writeUtf8(post.toString());}
            });
            Call call=client.newCall(request.build());
            if(version!=generation)throw new CancellationException();
            attempted=post!=null;
            try(Response response=call.execute()){
                if(response.code()==401)throw new SecurityException();
                if(response.code()==403)throw new IllegalAccessException();
                if(!response.isSuccessful())throw new IOException();
                ResponseBody body=response.body();
                if(body==null||body.source().request(6*1024*1024+1))throw new IOException();
                return new JSONObject(body.string());
            }
        }
        JSONObject profile()throws Exception{return fetch(url("profile").addQueryParameter("fields","emailAddress"),null);}
        GmailMailbox mailbox(String key,boolean full)throws Exception{
            HttpUrl.Builder request=url("threads/"+key).addQueryParameter("format",full?"full":"metadata");
            if(!full)for(String header:new String[]{"From","Message-ID","Subject"})request.addQueryParameter("metadataHeaders",header);
            return new GmailMailbox(key,fetch(request,null));
        }
        JSONObject list(String before,String query)throws Exception{
            HttpUrl.Builder request=url("threads").addQueryParameter("labelIds","INBOX").addQueryParameter("maxResults","10");
            if(!query.isEmpty())request.addQueryParameter("q",query);
            if(!before.isEmpty())request.addQueryParameter("pageToken",before);
            JSONObject result=fetch(request,null);
            JSONArray threads=result.optJSONArray("threads"),chats=new JSONArray();
            for(int i=0;threads!=null&&i<Math.min(10,threads.length());i++){
                String key=threads.getJSONObject(i).getString("id");
                if(!GmailRules.key(key))throw new IllegalArgumentException();
                JSONObject preview=mailbox(key,false).preview(grant,send);
                if(preview!=null)chats.put(preview);
            }
            return new JSONObject().put("chats",chats).put("before",result.optString("nextPageToken"));
        }
        void run(int id,String op,String key,String before,JSONObject r){
            try{
                // AccountManager can cache expired tokens. Retry only the profile
                // check, silently, before any message data or submission.
                JSONObject profile;
                try{profile=profile();}
                catch(SecurityException expired){
                    manager.invalidateAuthToken(GOOGLE,token);
                    if(version!=generation)throw new CancellationException();
                    Account account=new Account(name,GOOGLE);
                    Bundle bundle=manager.getAuthToken(account,READ+(send?SEND:""),null,false,null,null)
                        .getResult(12,TimeUnit.SECONDS);
                    token=verifiedToken(bundle,name);
                    profile=profile();
                }
                if(!name.equalsIgnoreCase(profile.getString("emailAddress")))throw new SecurityException();
                if("connect".equals(op)){
                    main.post(()->{
                        if(version!=generation||!ready()||id!=connecting){error(id,"cancelled");return;}
                        if(linked())disconnect();
                        prefs.edit().putString("account",name).putString("grant",grant).putBoolean("send",send).apply();
                        state(id);
                    });
                    return;
                }
                JSONObject result;
                if("list".equals(op))result=list(before,"");
                else if("search".equals(op))result=list(before,r.getString("query").trim());
                else if("thread".equals(op))result=mailbox(key,true).page(before);
                else if("send".equals(op)&&send){
                    JSONObject reply=mailbox(key,false).reply(name,r.getString("address"),r.getString("text"));
                    FutureTask<Boolean> approved=new FutureTask<>(()->ready()&&version==generation&&sending==id
                        &&grant.equals(prefs.getString("grant",""))&&prefs.getBoolean("send",false));
                    main.post(approved);
                    if(!approved.get(2,TimeUnit.SECONDS))throw new CancellationException();
                    JSONObject sent=fetch(url("messages/send"),reply);
                    if(!GmailRules.key(sent.optString("id")))throw new IOException();
                    result=new JSONObject().put("sent",true);
                }else throw new IllegalArgumentException();
                String json=result.toString();
                main.post(()->{
                    if(!attempted&&(version!=generation||!ready()))error(id,"cancelled");
                    else reply(id,json);
                });
            }catch(Exception failure){
                if(failure instanceof SecurityException)try{manager.invalidateAuthToken(GOOGLE,token);}catch(RuntimeException ignored){}
                main.post(()->{
                    boolean expired=version!=generation||!ready();
                    if(!expired&&failure instanceof SecurityException&&grant.equals(prefs.getString("grant","")))disconnect();
                    error(id,attempted?"unknown":expired?"cancelled":failure instanceof SecurityException?"auth":
                        failure instanceof IllegalAccessException?"permission":failure instanceof IllegalArgumentException?"invalid":"unavailable");
                });
            }
        }
    }
}
