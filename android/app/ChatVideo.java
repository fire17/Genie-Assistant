package io.akeyo.genie.qa;

import android.Manifest;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.pm.PackageManager;
import android.graphics.SurfaceTexture;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executor;
import org.json.JSONObject;

/** Explicit, foreground-only one-to-one upgrades. The microphone service
 * cannot access this controller. Calls continue as audio after dismissal. */
final class ChatVideo {
    interface Transport { byte[] exchange(int channel,byte[] data); }
    private static final int CAMERA=149;
    private final GenieChat host;
    private final Transport bridge;
    private final Executor tasks;
    private boolean visible;
    private volatile Boolean supported;
    private String permissionCall,review;
    private AlertDialog prompt;
    private Session session;

    ChatVideo(GenieChat host,Executor tasks,Transport bridge){
        this.host=host;this.tasks=tasks;this.bridge=bridge;
    }
    boolean supported(){
        if(supported!=null)return supported;
        try{
            if(host.getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_FRONT)){
                boolean encode=false,decode=false;
                for(MediaCodecInfo codec:new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()){
                    for(String type:codec.getSupportedTypes())if(type.equalsIgnoreCase("video/avc")){
                        if(codec.isEncoder()){
                            for(int color:codec.getCapabilitiesForType(type).colorFormats)
                                if(color==MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)encode=true;
                        }else decode=true;
                    }
                }
                return supported=encode&&decode;
            }
        }catch(RuntimeException ignored){}
        return supported=false;
    }

    private JSONObject control(String id,String op,String ticket,String grant,int turn){
        try{
            JSONObject data=new JSONObject().put("id",id).put("op",op).put("grant",grant).put("ticket",ticket).put("turn",turn);
            if("approve".equals(op))data.put("phase","confirmed");
            byte[] result=bridge.exchange(11,data.toString().getBytes(StandardCharsets.UTF_8));
            if(result!=null&&result.length>0)return new JSONObject(new String(result,StandardCharsets.UTF_8));
        }catch(Exception|LinkageError ignored){}
        return new JSONObject();
    }

    private boolean cameraAllowed(){return host.checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED;}
    private void notice(String message){if(visible)Toast.makeText(host,message,Toast.LENGTH_LONG).show();}

    void request(String id){
        if(!visible||id==null||id.isEmpty()||session!=null||review!=null||permissionCall!=null||!supported())return;
        if(!cameraAllowed()){
            permissionCall=id;
            try{host.requestPermissions(new String[]{Manifest.permission.CAMERA},CAMERA);}
            catch(RuntimeException e){permissionCall=null;notice("Camera unavailable. You can stay on audio.");}
            return;
        }
        // The permission dialog is never consent to send video. Re-read the
        // specific peer and request before asking the owner to share.
        review=id;
        tasks.execute(()->{
            boolean ready=CallCamera.ready(host);
            JSONObject data=ready?control(id,"review","","",0):new JSONObject();
            host.runOnUiThread(()->{
                if(!visible||review!=id)return;
                if(!ready){review=null;notice("Camera unavailable. You can stay on audio.");return;}
                if(!data.optBoolean("ok")||data.optString("ticket").isEmpty()){review=null;notice("This call is no longer available for video.");return;}
                String ticket=data.optString("ticket");
                boolean incoming=data.optBoolean("incoming");
                String phone=data.optString("phone");
                String name=data.optString("name").replaceAll("[\\p{Cc}\\p{Cf}]"," ").trim();
                if(name.isEmpty())name="WhatsApp contact";
                if(name.length()>65)name=name.substring(0,65)+"…";
                if(phone.matches("[+][0-9]+")&&!phone.equals(name))name+=" ("+phone+")";
                prompt=new AlertDialog.Builder(host)
                    .setTitle(incoming?"Accept video request?":"Request video?")
                    .setMessage("Share your front camera with \u2068"+name+"\u2069 on this call? Both sides must agree. Video stops if you leave Genie Chat.\n\nExperimental video")
                    .setNegativeButton("Keep audio",null)
                    .setPositiveButton(incoming?"Share camera":"Request video",(d,i)->{
                        if(!visible||review!=id||!cameraAllowed()||session!=null)return;
                        try{
                            session=new Session(id,ticket,incoming);
                            session.open();
                        }catch(RuntimeException ex){
                            if(session!=null)session.fail();else notice("Video unavailable. You can stay on audio.");
                        }
                    }).create();
                prompt.setOnDismissListener(d->{if(prompt==d){prompt=null;review=null;}});
                prompt.show();
                prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                prompt.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
            });
        });
    }
    boolean awaitingPermission(String id){return id!=null&&id.equals(permissionCall);}
    boolean permission(int code){
        if(code!=CAMERA)return false;
        if(!cameraAllowed()){
            permissionCall=null;
            notice("Camera permission was declined. You can stay on audio.");
        }else if(visible)resume();
        return true;
    }
    void resume(){
        visible=true;
        if(permissionCall!=null&&cameraAllowed()){
            String id=permissionCall;permissionCall=null;
            request(id);
        }
    }
    void pause(){
        visible=false;review=null;
        if(prompt!=null)prompt.dismiss();
        if(session!=null)session.finish(null);
    }
    private int dp(int x){return Math.round(host.getResources().getDisplayMetrics().density*x);}
    private static FrameLayout.LayoutParams bounds(int w,int h,int where){return new FrameLayout.LayoutParams(w,h,where);}

    private final class Session implements CallCamera.Link {
        final String id,ticket;
        final boolean incoming;
        final Dialog panel=new Dialog(host,android.R.style.Theme_Material_NoActionBar);
        final FrameLayout root=new FrameLayout(host);
        final TextureView local=new TextureView(host),remote=new TextureView(host);
        final TextView hint=new TextView(host),badge=new TextView(host);
        final HandlerThread thread=new HandlerThread("Genie video");
        volatile boolean ended;
        Handler worker;
        String grant="";
        byte[] token;
        long deadline,checkAt;
        boolean accepted,receiving;
        volatile CallCamera camera;
        int turn,width=640,height=480;
        String label="";
        int rotation;
        Session(String id,String ticket,boolean incoming){this.id=id;this.ticket=ticket;this.incoming=incoming;}
        void open(){
            rotation=host.getWindowManager().getDefaultDisplay().getRotation();
            root.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff153546,0xff0c1121,0xff242039}));
            root.addView(remote,bounds(-1,-1,Gravity.CENTER));
            remote.setAlpha(0);
            root.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{if(r-l!=or-ol||b-t!=ob-ot)fit();});
            FrameLayout.LayoutParams small=bounds(dp(94),dp(126),Gravity.TOP|Gravity.END);
            small.setMargins(dp(16),dp(20),dp(16),0);
            root.addView(local,small);
            local.setScaleX(-1);local.setAlpha(0);
            hint.setTextSize(18);hint.setTextColor(0xffeffbff);hint.setGravity(Gravity.CENTER);
            hint.setPadding(dp(20),dp(8),dp(20),dp(8));
            hint.setText(incoming?"Connecting video…":"Waiting for the other person…");
            root.addView(hint,bounds(-1,-2,Gravity.CENTER));
            badge.setText("●  Sharing camera");badge.setTextSize(14);badge.setTextColor(0xffacfff3);
            badge.setVisibility(View.INVISIBLE);
            badge.setBackgroundColor(0xb3192434);badge.setPadding(dp(12),dp(6),dp(12),dp(6));
            FrameLayout.LayoutParams status=bounds(-2,-2,Gravity.TOP|Gravity.START);
            status.setMargins(dp(12),dp(20),dp(12),0);
            root.addView(badge,status);
            Button stop=new Button(host);
            stop.setAllCaps(false);stop.setTextSize(16);stop.setTextColor(0xff15243a);stop.setText("Return to audio");
            stop.setFilterTouchesWhenObscured(true);
            GradientDrawable pill=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{0xff90f3e7,0xffdbd1ff});
            pill.setCornerRadius(dp(30));stop.setBackground(pill);
            stop.setOnClickListener(v->finish(null));
            FrameLayout.LayoutParams bar=bounds(dp(194),dp(54),Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
            bar.bottomMargin=dp(30);
            root.addView(stop,bar);
            panel.setContentView(root);
            panel.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON|WindowManager.LayoutParams.FLAG_SECURE);
            panel.setOnDismissListener(d->finish(null));
            thread.start();
            worker=new Handler(thread.getLooper());
            try{
                panel.show();
                panel.getWindow().setLayout(-1,-1);
            }catch(RuntimeException e){fail();return;}
            deadline=SystemClock.elapsedRealtime()+45000;
            worker.post(()->{
                if(ended)return;
                grant=control(id,"approve",ticket,"",0).optString("grant");
                if(ended)return;
                if(grant.isEmpty()){fail();return;}
                token=(grant+"\0").getBytes(StandardCharsets.US_ASCII);
                step();
            });
        }
        void fit(){
            if(ended||width<=0||height<=0||root.getWidth()==0)return;
            boolean swap=turn%2!=0;
            float scale=Math.min((float)root.getWidth()/(swap?height:width),(float)root.getHeight()/(swap?width:height));
            remote.setLayoutParams(bounds(Math.round(width*scale),Math.round(height*scale),Gravity.CENTER));
            remote.setRotation(90*turn);
        }
        public void size(boolean self,int w,int h){
            host.runOnUiThread(()->{
                if(ended||w<=0||h<=0)return;
                if(self){
                    FrameLayout.LayoutParams p=(FrameLayout.LayoutParams)local.getLayoutParams();
                    p.height=Math.round((float)p.width*h/w);local.setLayoutParams(p);local.setAlpha(1);badge.setVisibility(View.VISIBLE);
                }else{width=w;height=h;fit();}
            });
        }
        private void status(String text){
            if(text.equals(label))return;
            label=text;
            host.runOnUiThread(()->{
                if(ended)return;
                hint.setText(text);
                remote.setAlpha(text.isEmpty()?1:0);
            });
        }
        private void startCamera(){
            if(ended||!visible||session!=this||!cameraAllowed()){fail();return;}
            SurfaceTexture preview=local.getSurfaceTexture(),screen=remote.getSurfaceTexture();
            if(preview==null||screen==null){
                if(SystemClock.elapsedRealtime()>=deadline)fail();
                else root.postDelayed(this::startCamera,30);
                return;
            }
            worker.post(()->{
                if(!live())return;
                camera=new CallCamera(worker,this);
                try{camera.open(host,preview,screen,rotation);}catch(Exception e){fail();}
            });
        }
        private void step(){
            if(ended)return;
            try{
                long now=SystemClock.elapsedRealtime();
                if(now>=checkAt){
                    checkAt=now+140;
                    JSONObject info=control(id,"state","",grant,0);
                    if(!info.optBoolean("ok")){finish("Video ended.");return;}
                    if(!accepted&&now>deadline){finish("Video request timed out.");return;}
                    if(!accepted&&info.optBoolean("accepted")){
                        accepted=true;status("Connecting video…");
                        host.runOnUiThread(this::startCamera);
                    }
                    if(camera!=null&&info.optBoolean("key"))camera.keyframe();
                    if(receiving&&!info.optBoolean("remote")&&camera!=null)camera.hideRemote();
                    receiving=info.optBoolean("remote");
                    int angle=info.optInt("turn");
                    host.runOnUiThread(()->{if(!ended&&turn!=angle){turn=angle;fit();}});
                }
                if(camera!=null){
                    boolean picture=receiving&&camera.decode();
                    status(!receiving?"Their camera is off":picture?"":"Connecting video…");
                }
                worker.postDelayed(this::step,receiving?14:140);
            }catch(RuntimeException|LinkageError e){fail();}
        }
        public boolean live(){return !ended&&accepted;}
        public boolean orientation(int turns){return live()&&control(id,"orientation","",grant,turns).optBoolean("ok");}
        public byte[] poll(){return live()?bridge.exchange(12,token):null;}
        public boolean send(byte[] frame){
            if(!live())return false;
            byte[] packet=new byte[token.length+frame.length];
            System.arraycopy(token,0,packet,0,token.length);
            System.arraycopy(frame,0,packet,token.length,frame.length);
            byte[] result=live()?bridge.exchange(12,packet):null;
            return result!=null&&result.length==1&&result[0]==1;
        }
        public void fail(){finish("Video unavailable. You can stay on audio.");}
        synchronized void finish(String message){
            if(ended)return;
            ended=true;
            host.runOnUiThread(()->{
                if(camera!=null)camera.stopCapture();
                if(session!=this)return;
                session=null;
                panel.dismiss();
                if(message!=null)notice(message);
            });
            if(worker==null){if(thread.isAlive())thread.quitSafely();return;}
            worker.postAtFrontOfQueue(()->{
                try{if(camera!=null)camera.close();}
                finally{
                    thread.quitSafely();
                    if(!grant.isEmpty())tasks.execute(()->control(id,"stop","",grant,0));
                }
            });
        }
    }
}
