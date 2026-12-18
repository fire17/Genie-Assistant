package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.WebView;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.concurrent.Executor;
import org.json.JSONObject;

// No temporary files, library permission, stored grants, or external viewer
// launch. A save always goes through the Android system destination picker.
final class ChatExport {
    private int sequence=643;
    interface Request { String invoke(String json); }
    interface Reply { void send(int id,String json); }
    interface Active { boolean visible(); }
    private final GenieChat host;
    private final WebView web;
    private final Executor worker;
    private final Request request;
    private final Reply reply;
    private final Active active;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private Transfer pending;

    private static final class Transfer {
        final int id;
        final String token,check;
        byte[] bytes;
        Transfer(int id,JSONObject data)throws Exception{
            this.id=id;token=data.getString("transfer");
            if(!token.matches("[0-9a-f-]{36}"))throw new IllegalArgumentException();
            check=new JSONObject().put("op","documentValid").put("jid",data.getString("jid"))
                .put("id",data.getString("id")).put("before",data.getString("before")).toString();
        }
        void clear(){if(bytes!=null)Arrays.fill(bytes,(byte)0);bytes=null;}
    }
    ChatExport(GenieChat host,WebView web,Executor worker,Request request,Reply reply,Active active){
        this.host=host;this.web=web;this.worker=worker;this.request=request;this.reply=reply;this.active=active;
    }
    void start(int id,JSONObject data)throws Exception{
        if(pending!=null){reply.send(id,"{\"error\":\"busy\"}");return;}
        Transfer t=new Transfer(id,data);
        pending=t;
        String query=data.toString();
        worker.execute(()->{
            try{
                JSONObject result=new JSONObject(request.invoke(query));
                if("expired".equals(result.optString("status"))){ui.post(()->finish(t,"{\"status\":\"expired\"}"));return;}
                String name=result.getString("filename"),mime=result.getString("mime");
                int size=result.getInt("size");
                if(size<=0||size>8*1024*1024)throw new IllegalArgumentException();
                byte[] bytes=Base64.decode(result.getString("bytes"),Base64.DEFAULT);
                if(bytes.length!=size){Arrays.fill(bytes,(byte)0);throw new IllegalArgumentException();}
                ui.post(()->offer(t,name,mime,bytes));
            }catch(Exception unavailable){ui.post(()->finish(t,"{\"error\":\"download\"}"));}
        });
    }
    private void offer(Transfer t,String name,String mime,byte[] data){
        if(pending!=t||!active.visible()){
            Arrays.fill(data,(byte)0);finish(t,"{\"error\":\"cancelled\"}");return;
        }
        t.bytes=data;
        // Do not interrupt a different conversation if a download was slow.
        web.evaluateJavascript("window.waDocument?.current('"+t.token+"')",ok->{
            if(pending!=t||!active.visible()||!"true".equals(ok)){finish(t,"{\"error\":\"cancelled\"}");return;}
            try{
                Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE,name);
                if(++sequence>64000)sequence=644;
                host.startActivityForResult(picker,sequence);
            }catch(Exception noPicker){finish(t,"{\"error\":\"picker\"}");}
        });
        ui.postDelayed(()->finish(t,"{\"error\":\"cancelled\"}"),60000);
    }
    void chosen(int code,int result,Intent intent){
        if(code!=sequence)return;
        Transfer t=pending;
        if(t==null)return;
        Uri uri=intent==null?null:intent.getData();
        if(result!=Activity.RESULT_OK||uri==null||!"content".equals(uri.getScheme())||
            ChatCapture.AUTH.equals(uri.getAuthority())||t.bytes==null){finish(t,"{\"error\":\"cancelled\"}");return;}
        pending=null;
        worker.execute(()->{
            boolean saved=false;
            try{
                if(new JSONObject(request.invoke(t.check)).optBoolean("valid")){
                    try(OutputStream out=host.getContentResolver().openOutputStream(uri,"w")){
                        out.write(t.bytes);
                    }
                    saved=true;
                }
            }catch(Exception unavailable){saved=false;}
            finally{t.clear();}
            String resultJSON=saved?"{\"saved\":true}":"{\"error\":\"write\"}";
            ui.post(()->reply.send(t.id,resultJSON));
        });
    }
    void discard(){if(pending!=null){pending.clear();pending=null;}}
    private void finish(Transfer t,String result){
        if(t!=pending)return;
        discard();reply.send(t.id,result);
    }
}
