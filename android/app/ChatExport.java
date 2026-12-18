package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.Executor;
import org.json.JSONObject;

// The host verifies and stages the file privately. Only the user's chosen
// destination gets plaintext. At most one bounded block crosses JNI at a time.
final class ChatExport {
    private int sequence=643;
    interface Request { String invoke(String json); }
    interface Bytes { byte[] fetch(byte[] json); }
    interface Reply { void send(int id,String json); }
    interface Active { boolean visible(); }
    private final GenieChat host;
    private final WebView web;
    private final Executor worker;
    private final Request request;
    private final Bytes bytes;
    private final Reply reply;
    private final Active active;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private Transfer pending;
    private DirectExport direct;
    private static final class DirectExport {
        final int id;
        final Reply reply;
        FriendMedia media;
        DirectExport(int id,Reply reply){this.id=id;this.reply=reply;}
    }
    private String tapped;
    // Authorize opening on the original user tap, before a potentially slow
    // download. Bind it to the handle returned by the native media engine.
    void prepare(int id,JSONObject data,boolean open){
        tapped=null;
        worker.execute(()->{
            ChatDocument.release(host,this.request);
            String result=request.invoke(data.toString());
            ui.post(()->{
                if(open&&active.visible()){
                    try{tapped=new JSONObject(result).optString("token");}catch(Exception ignored){}
                }
                reply.send(id,result);
            });
        });
    }

    private static final class Transfer {
        final int id;
        final String token,handle,check,close;
        final boolean open;
        final JSONObject query;
        long size;
        Transfer(int id,JSONObject data)throws Exception{
            this.id=id;token=data.getString("transfer");
            handle=data.getString("id");open="documentOpen".equals(data.getString("op"));
            if(!token.matches("[0-9a-f-]{36}")||!handle.matches("[A-Z2-7]{26,64}"))throw new IllegalArgumentException();
            check=new JSONObject().put("op","pollDocument").put("id",handle).toString();
            close=new JSONObject().put("op","closeDocument").put("id",handle).toString();
            query=new JSONObject().put("token",handle).put("document",true);
        }
    }
    ChatExport(GenieChat host,WebView web,Executor worker,Request request,Bytes bytes,Reply reply,Active active){
        this.host=host;this.web=web;this.worker=worker;this.request=request;this.bytes=bytes;this.reply=reply;this.active=active;
    }
    void start(int id,JSONObject data)throws Exception{
        if(pending!=null||direct!=null){reply.send(id,"{\"error\":\"busy\"}");return;}
        Transfer t=new Transfer(id,data);
        if(t.open&&!t.handle.equals(tapped)){reply.send(id,"{\"error\":\"cancelled\"}");return;}
        tapped=null;pending=t;
        worker.execute(()->{
            try{
                JSONObject result=new JSONObject(request.invoke(t.check));
                t.size=result.getLong("size");
                if(t.size<=0||!"ready".equals(result.getString("status")))throw new IllegalArgumentException();
                String name=result.getString("filename"),mime=result.getString("mime");
                ui.post(()->offer(t,name,mime));
            }catch(Exception unavailable){ui.post(()->finish(t,"{\"error\":\"download\"}"));}
        });
    }
    private void offer(Transfer t,String name,String mime){
        if(pending!=t||!active.visible()){finish(t,"{\"error\":\"cancelled\"}");return;}
        web.evaluateJavascript("window.waDocument?.current('"+t.token+"')",ok->{
            if(pending!=t||!active.visible()||!"true".equals(ok)){finish(t,"{\"error\":\"cancelled\"}");return;}
            try{
                if(t.open){
                    ChatDocument.Grant grant=ChatDocument.grant(t.handle,name,mime,t.size);
                    Intent view=new Intent(Intent.ACTION_VIEW).setDataAndType(grant.uri,mime)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    view.setClipData(android.content.ClipData.newRawUri("Attachment",grant.uri));
                    try{
                        host.startActivity(view);
                        pending=null; // The viewer now owns the short-lived read lease.
                        reply.send(t.id,"{\"opened\":true}");
                    }catch(RuntimeException unavailable){
                        worker.execute(()->ChatDocument.release(host,request));
                        finish(t,"{\"error\":\"noViewer\"}");
                    }
                    return;
                }
                Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE,name);
                if(++sequence>64000)sequence=644;
                host.startActivityForResult(picker,sequence);
                renew(t);
            }catch(Exception noPicker){finish(t,"{\"error\":\"picker\"}");}
        });
    }
    private void renew(Transfer t){
        ui.postDelayed(()->{
            if(t!=pending)return;
            worker.execute(()->{
                try{
                    if("ready".equals(new JSONObject(request.invoke(t.check)).optString("status"))){
                        ui.post(()->{if(t==pending)renew(t);});return;
                    }
                }catch(Exception ignored){}
                ui.post(()->finish(t,"{\"error\":\"download\"}"));
            });
        },30000);
    }
    // The same system viewer and picker handle Direct files. Their read
    // authority comes from the pairing lease, never from the WhatsApp host.
    void direct(int id,String token,boolean open,Reply callback){
        if(pending!=null||direct!=null){callback.send(id,"{\"error\":\"busy\"}");return;}
        DirectExport job=direct=new DirectExport(id,callback);
        worker.execute(()->{
            FriendMedia media=FriendLink.media(token);
            if(open&&media!=null)ChatDocument.release(host,request);
            ui.post(()->{
                if(direct!=job)return;
                if(media==null||media.getOnce()||!active.visible()||!media.valid()){cancelDirect();return;}
                job.media=media;
                try{
                    if(open){
                        ChatDocument.Grant grant=ChatDocument.grant(media);
                        Intent view=new Intent(Intent.ACTION_VIEW).setDataAndType(grant.uri,grant.mime)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        view.setClipData(android.content.ClipData.newRawUri("Attachment",grant.uri));
                        host.startActivity(view);
                        direct=null;callback.send(id,"{\"opened\":true}");
                    }else{
                        Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(media.getMime()).putExtra(Intent.EXTRA_TITLE,media.getFilename());
                        if(++sequence>64000)sequence=644;
                        host.startActivityForResult(picker,sequence);
                    }
                }catch(RuntimeException failed){
                    if(open)worker.execute(()->ChatDocument.release(host,request));
                    direct=null;callback.send(id,"{\"error\":\"noViewer\"}");
                }
            });
        });
    }
    private void cancelDirect(){
        DirectExport job=direct;direct=null;
        if(job!=null)job.reply.send(job.id,"{\"error\":\"cancelled\"}");
    }
    private void saveDirect(Uri uri){
        DirectExport job=direct;
        FriendMedia media=job.media;
        if(media==null||!media.valid()){cancelDirect();return;}
        direct=null;
        worker.execute(()->{
            boolean saved=false;
            try(java.io.InputStream in=new java.io.FileInputStream(media.getFile());
                OutputStream out=host.getContentResolver().openOutputStream(uri,"wt")){
                byte[] buffer=new byte[64*1024];
                long left=media.getSize();
                while(left>0&&media.valid()){
                    int n=in.read(buffer,0,(int)Math.min(left,buffer.length));
                    if(n<0||!media.valid())break;
                    out.write(buffer,0,n);left-=n;
                }
                saved=left==0;
            }catch(Exception failed){saved=false;}
            job.reply.send(job.id,saved?"{\"ok\":true}":"{\"error\":\"write\"}");
        });
    }
    void chosen(int code,int result,Intent intent){
        if(code!=sequence)return;
        Transfer t=pending;
        if(t==null&&direct==null)return;
        Uri uri=intent==null?null:intent.getData();
        String authority=uri==null?null:uri.getAuthority();
        if(authority!=null)authority=authority.substring(authority.lastIndexOf('@')+1);
        if(result!=Activity.RESULT_OK||authority==null||authority.isEmpty()||!"content".equals(uri.getScheme())||
            ChatCapture.AUTH.equals(authority)||ChatDocument.AUTH.equals(authority)||UpdateProvider.AUTH.equals(authority)){
            if(direct!=null)cancelDirect();else finish(t,"{\"error\":\"cancelled\"}");
            return;
        }
        if(direct!=null){saveDirect(uri);return;}
        pending=null;
        worker.execute(()->{
            boolean saved=false;
            try{
                if("ready".equals(new JSONObject(request.invoke(t.check)).optString("status"))){
                    try(OutputStream out=host.getContentResolver().openOutputStream(uri,"wt")){
                        for(long offset=0;offset<t.size;){
                            int count=(int)Math.min(128*1024,t.size-offset);
                            String raw=t.query.put("offset",offset).put("count",count).toString();
                            byte[] chunk=bytes.fetch(raw.getBytes(StandardCharsets.UTF_8));
                            if(chunk==null||chunk.length!=count)throw new java.io.IOException();
                            try{out.write(chunk);}finally{Arrays.fill(chunk,(byte)0);}
                            offset+=count;
                        }
                    }
                    saved=true;
                }
            }catch(Exception unavailable){saved=false;}
            finally{request.invoke(t.close);}
            String resultJSON=saved?"{\"saved\":true}":"{\"error\":\"write\"}";
            ui.post(()->reply.send(t.id,resultJSON));
        });
    }
    void discard(){
        cancelDirect();
        Transfer t=pending;pending=null;
        if(t!=null)worker.execute(()->request.invoke(t.close));
    }
    private void finish(Transfer t,String result){
        if(t!=pending)return;
        discard();reply.send(t.id,result);
    }
}
