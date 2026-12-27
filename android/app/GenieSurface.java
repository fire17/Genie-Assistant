package io.akeyo.genie.qa;

import android.app.*;
import android.app.role.RoleManager;
import android.content.*;
import android.content.pm.*;
import android.provider.Settings;
import android.service.voice.VoiceInteractionService;
import android.os.*;
import android.net.Uri;
import android.provider.MediaStore;
import android.speech.*;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.*;
import org.json.*;
import java.io.*;
import java.util.*;

/** Shared renderer and voice transport. Chat owns onboarding and assistant setup. */
final class GenieSurface extends ContextWrapper {
    interface Overlay {
        void dismiss();
        void region(float top,float bottom,boolean panel);
        void rendered();
        default void displayLine(boolean visible){}
        default NativeLine strip(){return null;}
        default boolean warm(){return false;}
        default Realtime attach(GenieSurface host,float gain){return null;}
    }
    final WebView web;
    final NativePanels panels;
    private static final int CHAT_CANVAS=0xff111629;
    private View launchCover;
    private boolean firstChatReady;
    private final Runnable revealChat=this::revealChatFrame;
    private final WhatsApp whatsapp;
    final ChatSourceAlerts sourceAlerts=new ChatSourceAlerts();
    private final PhoneProviders providers;
    DeviceDevLive devLive;
    DevLiveReturn liveReturn;
    void resumeUpdatedLive(){DeviceDevLive.resumeUpdated(this,providers);}
    private final ChatSms sms;
    private final CallRec recordings;
    private final ChatScreenshots screenshots;
    private final LabCapture feedback;
    private final ChatGallery gallery;
    private final LinkedVideo videoLinks;
    private final ChatSaveCopy copies;
    private final ChatGmail gmail;
    private final ChatMeta meta;
    final DeviceViewport viewport;
    private final Overlay overlay;
    private static final Handler main = new Handler(Looper.getMainLooper());
    private void runOnUiThread(Runnable action){
        if(Looper.myLooper()==Looper.getMainLooper())action.run();else main.post(action);
    }
    private void launch(Intent intent){
        if(overlay!=null)intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
    }
    private boolean selected(){
        RoleManager r=getSystemService(RoleManager.class);
        return (r.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && r.isRoleHeld(RoleManager.ROLE_ASSISTANT))
            || VoiceInteractionService.isActiveService(this,new ComponentName(this,Assistant.class));
    }
    private void defaults(boolean picker) {
        if(!foreground)return;
        // Some system images immediately dismiss a role request without a chooser.
        // Use the assistant settings screen and leave final selection to the owner.
        String direct=Settings.ACTION_VOICE_INPUT_SETTINGS,apps=Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS;
        for(String action:new String[]{picker?direct:apps,picker?apps:direct,Settings.ACTION_SETTINGS}) {
            try{launch(new Intent(action));return;}catch(ActivityNotFoundException|SecurityException ignored){}
        }
        dispatch("defaultsUnavailable","");
    }
    private SpeechRecognizer recognizer;
    // One emulator-only port follows the surface actually in front of the user.
    private static LabPort lab;
    private static GenieSurface front,chatVisible;
    private static void inboxReady(){
        GenieSurface chat=chatVisible;
        if(chat!=null&&chat.foreground&&chat.chatOrigin()){
            chat.web.evaluateJavascript("window.agentPeer?.resume?.()",null);
        }
    }
    // Main thread. Interrupt any pending lease as well as audible playback.
    static void interruptCallPlayback(){
        GenieSurface chat=chatVisible;
        if(chat!=null&&chat.foreground&&!chat.destroyed&&chat.chatOrigin())
            chat.web.evaluateJavascript("window.dispatchEvent(new Event('genieCallPlaybackInterrupted'))",null);
    }
    static void phoneChanged(){
        GenieSurface chat=chatVisible;
        if(chat!=null&&chat.foreground&&!chat.destroyed&&chat.chatOrigin())
            chat.web.evaluateJavascript("window.geniePhoneChanged?.("+GeniePhone.summary()+")",null);
    }
    private static void friendsChanged(){
        GenieSurface chat=chatVisible;
        if(chat!=null&&chat.foreground&&chat.chatOrigin()){
            chat.web.evaluateJavascript("window.friendChanged?.()",null);
        }
    }
    private ToolWindow tools;
    static void deviceServices(android.webkit.ValueCallback<String> done){
        GenieSurface chat=chatVisible;
        if(chat==null||!chat.foreground||chat.destroyed||!chat.chatOrigin()||!(chat.getBaseContext() instanceof GenieChat)){
            done.onReceiveValue(null);return;
        }
        chat.web.evaluateJavascript("window.genieLocalServices?.()",v->done.onReceiveValue(
            chat==chatVisible&&chat.foreground&&!chat.destroyed&&chat.chatOrigin()?v:null));
    }
    static void macSettings(String op,String argument,android.webkit.ValueCallback<String> done){
        GenieSurface chat=chatVisible;
        if(chat==null||!chat.foreground||chat.destroyed||!chat.chatOrigin()||!(chat.getBaseContext() instanceof GenieChat)
           ||!MacAccount.enabled()||!("request".equals(op)||"apply".equals(op))){done.onReceiveValue(null);return;}
        chat.web.evaluateJavascript("window.genieMacSettings?."+op+"("+argument+")",v->done.onReceiveValue(
           chat==chatVisible&&chat.foreground&&!chat.destroyed&&chat.chatOrigin()&&MacAccount.enabled()?v:null));
    }
    static void chatCovered(boolean covered){
        if(chatVisible!=null){
            chatVisible.panels.lineCovered=covered;
            chatVisible.dispatch("chatCover",covered?"1":"0");
        }
    }
    void toolsClosed(ToolWindow window){
        if(tools!=window)return;
        tools=null;
        if(foreground){
            if(front==null)front=this;
            dispatch("clockResume","");
        }
    }
    void toolResult(int id,String result){
        if(foreground)dispatch("toolResult",id+"\n"+(result==null?"null":result));
    }
    static boolean clockTick(){
        if(front==null||!front.foreground||!front.loaded)return false;
        front.dispatch("clockTick","");return true;
    }
    static boolean synthetic(){return linked&&lab!=null;}
    private static boolean linked;
    private static void labEvent(String type,String data){
        // Disposable lab only. Compare both painters without changing the
        // current layout, application state, focus or keyboard.
        if("N".equals(type)||"R".equals(type)){
            if(front!=null&&linked&&front.overlay!=null&&!front.phone.paired()&&front.live==null)
                front.panels.reference("R".equals(type));
            return;
        }
        if("V".equals(type)){
            if(front!=null&&linked&&front.overlay==null&&front.live==null&&!front.phone.paired())
                lab.probeAudio(front.getApplicationContext());
            return;
        }
        if("L".equals(type))linked=true;
        if("D".equals(type))linked=false;
        if(front!=null)front.dispatch(type,data);
    }
    private PhoneLink phone;
    private Realtime live;
    private int epoch;
    private boolean retryMic;
    private String pendingMagicMic;
    private long magicMicUntil;
    private boolean loaded, foreground, requesting, destroyed;
    private final int storyHost=System.identityHashCode(this);
    private volatile String storyScreen;
    private volatile boolean updatesHeld=true;
    private volatile int pageVersion;
    // The loaded page can differ from both the APK and a newer staged download.
    private int healthyPage=-1,loadEpoch;
    final DeviceDevPage devPage=new DeviceDevPage(this);
    void reloadDevPage(){
        if(destroyed)return;
        DevLiveReturn.cancel(this,null);
        DeviceDevLive.end(this,null);
        viewport.stop();
        web.stopLoading();
        if(videoLinks!=null)videoLinks.reset();
        if(whatsapp!=null)ChatSourceAlerts.clear(this);
        loadEpoch++;loaded=false;healthyPage=-1;updatesHeld=true;storyGesture=0;
        ((GenieChat)getBaseContext()).consumeSmsGesture();
        web.reload();
    }
    boolean inSettings(){return foreground&&loaded&&"preferences".equals(storyScreen);}
    private boolean providerBusy(){
        return providers!=null&&providers.blocksUpdate(devLive!=null&&AppUpdates.development(this));
    }
    boolean idleInbox(){return loaded&&!destroyed&&!updatesHeld&&live==null&&"inbox".equals(storyScreen)&&chooser==null&&!requesting&&
        noteMic==null&&!providerBusy()&&(sms==null||!sms.pickingContact());}
    int currentPage(){return pageVersion;}
    boolean releaseReady(){
        return foreground&&healthyPage==pageVersion&&chatOrigin()&&getBaseContext() instanceof GenieChat;
    }
    void releaseState(int installed,int current,int available,String phase,int notes,String check,int previous){
        if(!releaseReady())return;
        web.evaluateJavascript("window.genieReleases?.update({installed:"+installed+",current:"+current+
            ",available:"+available+",phase:"+JSONObject.quote(phase)+",whatsNew:"+notes+
            ",previous:"+previous+",check:"+JSONObject.quote(check)+",development:"+AppUpdates.development(this)+"})",null);
    }
    JSONObject magicCommand(long lease,String op)throws Exception{
        return providers==null?null:providers.magicCommand(lease,op);
    }
    void magicDetached(long lease){if(providers!=null)providers.magicDetached(lease);}
    boolean reviewSafe(){
        return foreground&&loaded&&live==null&&chooser==null&&!requesting&&noteMic==null&&
            !providerBusy()&&(sms==null||!sms.pickingContact());
    }
    boolean updateSafe(){
        // The browser covers the provider panel during sign-in. A staged page
        // must not destroy its pending connection or replace the return screen.
        return reviewSafe()&&
            ("inbox".equals(storyScreen)||"settings".equals(storyScreen)||"preferences".equals(storyScreen));
    }
    private volatile long storyGesture;
    private final String asset = "https://appassets.androidplatform.net/index.html";

    private static final int CHOOSE_MEDIA=641,NOTE_MIC=642;
    private ValueCallback<Uri[]> chooser;
    private Uri capture;
    private boolean multipleMedia;
    private static final int PHOTO_CAMERA=643;
    private boolean pendingPhoto;

    // Declaring CAMERA for calls also changes the Android image-capture
    // contract. Keep the existing external photo chooser working separately.
    private void launchPhoto(){
        pendingPhoto=false;
        if(chooser==null)return;
        try{
            if(!foreground||!chatOrigin()||checkSelfPermission(android.Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){
                chosen(CHOOSE_MEDIA,Activity.RESULT_CANCELED,null);return;
            }
            capture=ChatCapture.create(this);
            Intent intent=new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,capture)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri("photo",capture));
            ((Activity)getBaseContext()).startActivityForResult(intent,CHOOSE_MEDIA);
        }catch(IOException|RuntimeException e){chosen(CHOOSE_MEDIA,Activity.RESULT_CANCELED,null);}
    }
    private PermissionRequest noteMic;
    void chatFocused(){
        if(sms!=null)sms.focused();
        if(recordings!=null)recordings.focused();
        if(videoLinks!=null)videoLinks.foreground();
    }
    void smsContact(int result,android.content.Intent data){if(sms!=null)sms.contactResult(result,data);}
    private boolean chatOrigin(){
        return whatsapp!=null&&!destroyed&&loaded&&asset.equals(web.getUrl());
    }
    private void discardCapture(){
        if(capture==null)return;
        revokeUriPermission(capture,Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ChatCapture.file(this,capture).delete();capture=null;
    }
    // Retain the provider's selection order. Never convert an arbitrary path,
    // nested intent or a URI into our own camera provider into a user pick.
    private static Uri[] pickedMedia(Intent data,boolean multiple){
        if(data==null)return null;
        ClipData clip=data.getClipData();
        LinkedHashSet<Uri> picks=new LinkedHashSet<>();
        if(clip!=null&&multiple){
            for(int i=0;i<clip.getItemCount();i++)picks.add(clip.getItemAt(i).getUri());
        }else picks.add(data.getData());
        for(Uri uri:picks){
            if(uri==null||!"content".equals(uri.getScheme()))return null;
            String auth=uri.getAuthority();
            if(auth==null||auth.isEmpty()||ChatCapture.AUTH.equals(auth.substring(auth.lastIndexOf('@')+1)))return null;
        }
        return picks.isEmpty()?null:picks.toArray(new Uri[0]);
    }
    void chosen(int code,int result,Intent data){
        if(getBaseContext() instanceof GenieChat&&DeviceDevCapture.chosen((GenieChat)getBaseContext(),code,result,data))return;
        if(PhoneOpenAILoopback.browserRequest(code)){
            if(providers!=null)providers.browserClosed(code);
            return;
        }
        if(code==PhoneAgentExport.REQUEST&&providers!=null){providers.chosen(result,data);return;}
        if(code==CallRec.PICK&&recordings!=null){recordings.chosen(result,data);return;}
        if(code==ChatSaveCopy.REQUEST&&copies!=null){copies.chosen(result,data);return;}
        if(meta!=null&&meta.chosen(code,result))return;
        if(gmail!=null&&gmail.chosen(code,result,data))return;
        if(code>643&&whatsapp!=null){whatsapp.files.chosen(code,result,data);return;}
        if(code!=CHOOSE_MEDIA||chooser==null)return;
        ValueCallback<Uri[]> pending=chooser;chooser=null;
        Uri[] resultUris=null;
        if(result==Activity.RESULT_OK&&chatOrigin()){
            if(capture!=null){
                revokeUriPermission(capture,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                if(ChatCapture.file(this,capture).length()>0)resultUris=new Uri[]{capture};
            }else resultUris=pickedMedia(data,multipleMedia);
        }
        multipleMedia=false;
        if(resultUris==null)discardCapture();
        pending.onReceiveValue(resultUris);
    }
    GenieSurface(Context context,Overlay overlay){
        super(context);
        this.overlay=overlay;
        storyScreen=overlay!=null?"assistant":context instanceof GenieChat?"wa_loading":"app_start";
        phone=new PhoneLink(context);
        web=new WebView(context){
            // Keep the page and surrounding messages visible on landscape
            // keyboards, including editors rendered entirely in WebView.
            @Override public InputConnection onCreateInputConnection(EditorInfo info){
                InputConnection connection=super.onCreateInputConnection(info);
                if(connection!=null)info.imeOptions|=EditorInfo.IME_FLAG_NO_FULLSCREEN|EditorInfo.IME_FLAG_NO_EXTRACT_UI;
                return connection;
            }
            // WebView requests focus on touch before the page can cancel
            // the button default. Route the real gesture, keeping the live
            // EditText and input connection attached for the next message.
            private boolean sendingFromEditor;
            @Override public boolean requestFocus(int direction,android.graphics.Rect rect){
                return !sendingFromEditor&&super.requestFocus(direction,rect);
            }
            @Override public boolean dispatchTouchEvent(MotionEvent input){
                int action=input.getActionMasked();
                if(action==MotionEvent.ACTION_DOWN)sendingFromEditor=panels.editingAtSend(input);
                if(action==MotionEvent.ACTION_UP)storyGesture=SystemClock.uptimeMillis();
                try{return super.dispatchTouchEvent(input);}
                finally{
                    if(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_CANCEL)sendingFromEditor=false;
                }
            }
            @Override public boolean dispatchKeyEvent(KeyEvent input){
                if(input.getAction()==KeyEvent.ACTION_UP)storyGesture=SystemClock.uptimeMillis();
                return super.dispatchKeyEvent(input);
            }
        };
        panels=new NativePanels(context,web);
        if(overlay==null&&context instanceof GenieChat){
            // Keep Chromium attached and drawing behind one opaque surface.
            // An invisible WebView would suspend the very frames we wait for.
            web.setBackgroundColor(CHAT_CANVAS);
            launchCover=new View(context);
            launchCover.setBackgroundColor(CHAT_CANVAS);
            launchCover.setClickable(true);
            launchCover.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            launchCover.setTranslationZ(1);
            panels.addView(launchCover,-1,-1);
            panels.art.warmChat();
            GenieAppKt.onAgentInbound(GenieSurface::inboxReady);
            FriendLink.init(((GenieChat)context).getApplication(),()->main.post(GenieSurface::friendsChanged));
        }else web.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        whatsapp=context instanceof GenieChat?new WhatsApp((GenieChat)context,web):null;
        providers=overlay==null&&context instanceof GenieChat?new PhoneProviders((GenieChat)context,web,
            ()->foreground&&chatOrigin(),((GenieChat)context)::consumeSmsGesture):null;
        screenshots=overlay==null&&context instanceof GenieChat?new ChatScreenshots((GenieChat)context,web,
            ()->foreground&&chatOrigin()&&"thread".equals(storyScreen)):null;
        feedback=screenshots==null?null:new LabCapture((GenieChat)context,web,
            ()->foreground&&chatOrigin()&&loaded&&!destroyed&&chooser==null&&!requesting&&noteMic==null&&live==null
                &&(providers==null||!providers.signingIn())&&("inbox".equals(storyScreen)||"thread".equals(storyScreen)
                ||"projects".equals(storyScreen)||"wishes".equals(storyScreen)||"calls".equals(storyScreen)));
        gallery=screenshots==null?null:new ChatGallery((GenieChat)context,web,
            ()->foreground&&chatOrigin()&&"thread".equals(storyScreen));
        videoLinks=screenshots==null?null:new LinkedVideo(context);
        copies=screenshots==null?null:new ChatSaveCopy((GenieChat)context,web,
            ()->foreground&&chatOrigin()&&"thread".equals(storyScreen));
        recordings=screenshots==null?null:new CallRec((GenieChat)context,web,
            ()->foreground&&chatOrigin()&&live==null);
        sms=context instanceof GenieChat?new ChatSms((GenieChat)context,web,
            ()->foreground&&chatOrigin(),((GenieChat)context)::consumeSmsGesture):null;
        gmail=context instanceof GenieChat?new ChatGmail((GenieChat)context,web,
            ()->foreground&&chatOrigin(),((GenieChat)context)::consumeSmsGesture):null;
        meta=context instanceof GenieChat?new ChatMeta((GenieChat)context,web,
            ()->foreground&&chatOrigin(),((GenieChat)context)::consumeSmsGesture):null;
        if(whatsapp!=null)new TelegramVault((GenieChat)context,web);
        if(Build.HARDWARE.contains("ranchu"))web.setLayerType(View.LAYER_TYPE_SOFTWARE,null);
        viewport=new DeviceViewport(web,panels);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(overlay==null&&whatsapp!=null?new ChatHost():new Host(), "GenieHost");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if(videoLinks!=null&&!req.isForMainFrame()&&url.startsWith(VideoStream.PREFIX))
                    return videoLinks.streams.intercept(req);
                if(recordings!=null&&!req.isForMainFrame()&&url.startsWith(CallRecMedia.PREFIX))
                    return recordings.media.open(req);
                if(gallery!=null&&!req.isForMainFrame()&&url.startsWith(ChatGallery.PREFIX))
                    return gallery.thumbnail(req);
                if (whatsapp!=null && !req.isForMainFrame() && url.startsWith(FriendFiles.PREFIX))
                    return FriendFiles.open(req);
                if (whatsapp!=null && !req.isForMainFrame() && url.startsWith(ChatPlayback.PREFIX))
                    return ChatPlayback.open(whatsapp,req);
                if (url.equals(asset) && req.isForMainFrame()) {
                    try{
                        UiUpdates.Page page=devPage.open();
                        pageVersion=page.version;
                        return new WebResourceResponse("text/html","utf-8",page.body);
                    }
                    catch(IOException err){android.util.Log.e("Genie","Missing device UI");}
                }
                if(!req.isForMainFrame() && url.startsWith(ChatArtwork.PREFIX))
                    return ChatArtwork.open(getAssets(),req);
                // The signed APK carries the same emoji face for every compatible
                // UI. Allow exactly this local subresource, never a network fallback.
                if(!req.isForMainFrame() && "GET".equals(req.getMethod()) &&
                        url.equals("https://appassets.androidplatform.net/fonts/emoji.woff2")){
                    try{return new WebResourceResponse("font/woff2",null,getAssets().open("fonts/emoji.woff2"));}
                    catch(IOException ignored){}
                }
                if(!req.isForMainFrame() && (url.equals("https://appassets.androidplatform.net/irohman_web.js")
                    ||whatsapp!=null&&url.equals("https://appassets.androidplatform.net/telegram.js")
                    ||url.equals("https://appassets.androidplatform.net/irohman_web_bg.wasm"))){
                    try{return new WebResourceResponse(url.endsWith(".js")?"application/javascript":"application/wasm",null,
                            getAssets().open(req.getUrl().getLastPathSegment()));}
                    catch(IOException ignored){}
                }
                String host=req.getUrl().getHost();
                if(!req.isForMainFrame()&&"https".equals(req.getUrl().getScheme())&&host!=null&&
                   (host.endsWith(".iroh.link")||host.endsWith(".iroh.link.")||host.endsWith(".iroh.computer")||host.endsWith(".n0.computer")))return null;
                // The release player may read only fixed catalogs and digest-named video assets.
                if (whatsapp!=null && overlay==null && !req.isForMainFrame() && "GET".equals(req.getMethod())
                        && url.matches("https://raw[.]githubusercontent[.]com/fire17/Genie-Assistant/genie-release-media/v1/"+
                            "(?:(?:android|web)/(?:beta|public|review)[.]json|[a-f0-9]{64}[.]mp4)")) return null;
                // GitHub is a read-only, opt-in public profile directory for this chat task.
                if (whatsapp!=null && overlay==null && !req.isForMainFrame() && "GET".equals(req.getMethod())
                        && url.matches("https://api[.]github[.]com/users/[a-z0-9][a-z0-9-]{0,38}")) return null;
                if (url.startsWith("https://api.open-meteo.com/") ||
                    url.startsWith("https://geocoding-api.open-meteo.com/")) return null;
                return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view,String url) {
                if (destroyed || !asset.equals(url) || loaded || devPage.pending()) return;
                android.util.Log.i("Genie","Loaded, hardware="+Build.HARDWARE);
                int revision=pageVersion,epoch=loadEpoch;
                view.evaluateJavascript("window.genieReady===true && typeof window.deviceEvent==='function'", r -> {
                    if(destroyed||epoch!=loadEpoch||revision!=pageVersion)return;
                    boolean healthy="true".equals(r);
                    boolean preview=devPage.finished(healthy);
                    if(epoch!=loadEpoch)return;
                    healthyPage=healthy?revision:-1;
                    if(healthy&&foreground)ready();
                    if(healthy){
                        DeviceDev.refresh(GenieSurface.this);
                        DeviceDev.resume(GenieSurface.this);
                    }
                    if(healthy&&chatVisible==GenieSurface.this)phoneChanged();
                    if(foreground&&chatVisible==GenieSurface.this)DebugStory.chatPage(storyHost,healthyPage);
                    if(healthy&&getBaseContext() instanceof GenieChat)AppUpdates.publish();
                    if(preview||revision==0)return;
                    UiUpdates.finished(GenieSurface.this,revision,healthy);
                    if(!healthy){
                        loaded=false;
                        view.reload();
                    }
                });
                if(overlay==null&&whatsapp==null)view.setBackgroundColor(0xff0b1122);
                loaded = true;
                if(meta!=null)meta.resume();
                if(providers!=null)providers.resume();
                if(screenshots!=null)screenshots.update();
                if(sms!=null)sms.focused();
                if (Build.HARDWARE.contains("ranchu") || Build.HARDWARE.contains("goldfish") || Build.PRODUCT.startsWith("sdk_gphone")) {
                    if(lab==null){
                        lab=new LabPort((type,value)->main.post(()->labEvent(type,value)));
                        lab.start();
                    }
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(!foreground||!chatOrigin()||chooser!=null)return false;
                String[] types=params.getAcceptTypes();
                for(String type:types)if(type.startsWith(ChatGallery.MIME)){
                    if(gallery==null||types.length!=1||params.isCaptureEnabled()||params.getMode()!=FileChooserParams.MODE_OPEN_MULTIPLE){
                        cb.onReceiveValue(null);return true;
                    }
                    chooser=cb;
                    gallery.pick(type,uris->{
                        if(chooser!=cb)return;
                        chooser=null;cb.onReceiveValue(uris);
                    });
                    return true;
                }
                for(String type:types)if(type.startsWith(ChatScreenshots.MIME)){
                    if(screenshots==null||types.length!=1||params.isCaptureEnabled()||params.getMode()!=FileChooserParams.MODE_OPEN){
                        cb.onReceiveValue(null);return true;
                    }
                    chooser=cb;
                    screenshots.pick(type.substring(ChatScreenshots.MIME.length()),uri->{
                        if(chooser!=cb)return;
                        chooser=null;cb.onReceiveValue(uri==null?null:new Uri[]{uri});
                    });
                    return true;
                }
                discardCapture();chooser=cb;
                multipleMedia=!params.isCaptureEnabled()&&params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE;
                // A capture notification without library access can suggest
                // a photo, but Android must let the person select it.
                if(Build.VERSION.SDK_INT>=33&&!params.isCaptureEnabled()&&params.getMode()==FileChooserParams.MODE_OPEN
                        &&types.length==1&&"image/*".equals(types[0])){
                    try{
                        ((Activity)getBaseContext()).startActivityForResult(
                            new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*"),CHOOSE_MEDIA);
                        return true;
                    }catch(ActivityNotFoundException|SecurityException unavailable){/* Open Document below. */}
                }
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
                if(multipleMedia)intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
                if(types.length>0&&!(types.length==1&&("*/*".equals(types[0])||types[0].isEmpty())))
                    intent.putExtra(Intent.EXTRA_MIME_TYPES,types);
                try{
                    if(params.isCaptureEnabled()){
                        if(checkSelfPermission(android.Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)
                            ((Activity)getBaseContext()).requestPermissions(new String[]{android.Manifest.permission.CAMERA},PHOTO_CAMERA);
                        else launchPhoto();
                        return true;
                    }
                    ((Activity)getBaseContext()).startActivityForResult(intent,CHOOSE_MEDIA);
                }catch(RuntimeException e){chosen(CHOOSE_MEDIA,Activity.RESULT_CANCELED,null);}
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request){
                Uri origin=request.getOrigin();
                if(!foreground||!chatOrigin()||live!=null||noteMic!=null||requesting||
                    !"https".equals(origin.getScheme())||!"appassets.androidplatform.net".equals(origin.getAuthority())){
                    request.deny();return;
                }
                String[] resources=request.getResources();
                java.util.ArrayList<String> missing=new java.util.ArrayList<>();
                for(String resource:resources){
                    String permission;
                    if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)){
                        DeviceDevCapture.relinquish();permission=android.Manifest.permission.RECORD_AUDIO;
                    }
                    else if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)&&"thread".equals(storyScreen))permission=android.Manifest.permission.CAMERA;
                    else{request.deny();return;}
                    if(checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED)missing.add(permission);
                }
                if(missing.isEmpty()){request.grant(resources);return;}
                noteMic=request;requesting=true;
                try{((Activity)getBaseContext()).requestPermissions(missing.toArray(new String[0]),NOTE_MIC);}
                catch(RuntimeException e){noteMic=null;requesting=false;request.deny();}
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request){
                if(noteMic==request){noteMic=null;requesting=false;}
            }
            @Override public boolean onConsoleMessage(ConsoleMessage msg) {
                if (msg.messageLevel()==ConsoleMessage.MessageLevel.ERROR){
                    DebugStory.event("script_error");
                    DeviceDev.scriptError(GenieSurface.this,msg.lineNumber(),msg.message());
                    android.util.Log.w("Genie","script error at line "+msg.lineNumber());
                }
                return true;
            }
        });
        web.loadUrl(asset);
    }

    void forward(Realtime origin,String kind,String value){
        if(foreground&&live==origin)dispatch(kind,value);
    }
    void dispatch(String type, String data) {
        runOnUiThread(() -> {
            if (loaded && (foreground||type.equals("pause"))) web.evaluateJavascript("window.deviceEvent("+JSONObject.quote(type)+","+JSONObject.quote(data)+")",null);
        });
    }
    private void revealChatFrame(){
        if(launchCover==null||!loaded||!foreground||destroyed)return;
        web.removeCallbacks(revealChat);
        if(!web.isLaidOut()||web.getWidth()==0||web.getHeight()==0){
            web.postOnAnimation(revealChat);
            return;
        }
        // onPageFinished alone can precede the first frame with real insets.
        // Wait for the renderer to commit the queued layout before unveiling it.
        web.postVisualStateCallback(-1,new WebView.VisualStateCallback(){
            @Override public void onComplete(long id){
                if(launchCover==null||!foreground||destroyed)return;
                panels.removeView(launchCover);
                launchCover=null;
            }
        });
    }
    private void ready(){
        viewport.ready();
        dispatch("clockResume","");
        if(lab!=null)dispatch(linked?"L":"D","");
        if(overlay instanceof ToolWindow){((ToolWindow)overlay).ready();return;}
        if(overlay==null){
            if(this==chatVisible)chatCovered(Assistant.overlayActive());
            dispatch("resume","");
            if(retryMic){retryMic=false;dispatch("permission","yes");}
            if(launchCover!=null){
                if(firstChatReady)web.postOnAnimation(revealChat);
                // Give slow inbox restores their own loading indicator.
                // Never block first use on a network response.
                else web.postDelayed(revealChat,700);
            }
        }else{
            float anchor=getSharedPreferences("magic.line",0).getFloat("height",.83f);
            dispatch("assist",Float.toString(anchor));
        }
    }
    static void activityHome(){
        if(front!=null&&front.overlay==null)front.home();
    }
    void home(){dispatch("home","");}
    // End capture immediately. Keep the existing layout still until the
    // native clip has finished, including the pre-dismissal IME geometry.
    void prepareHome(){
        if(!foreground)return;
        if(providers!=null)providers.pause();
        viewport.stop();
        panels.flushEdit();
        if(loaded)web.evaluateJavascript("window.prepareOverlayHome?.()",null);
        DebugStory.leave(storyHost);
        CompanionLink.visible(storyHost,false);
        if(chatVisible==this)ProjectOrbit.hide();
        foreground=false;
        endLive();
        if(front==this)front=chatVisible==this?null:chatVisible;
        if(recognizer!=null){recognizer.destroy();recognizer=null;}
    }
    void finishHome(){
        if(loaded)dispatch("pause","");
        web.onPause();
    }
    void back(Runnable close){
        if(!loaded){close.run();return;}
        web.evaluateJavascript("window.deviceBack()",r->{if(foreground&&!"true".equals(r))close.run();});
    }
    void resume(){
        if(foreground||destroyed)return;
        front=this;
        DebugStory.resume(storyHost,storyScreen);
        CompanionLink.visible(storyHost,true);
        if(getBaseContext() instanceof GenieChat){
            chatVisible=this;
            DebugStory.chatPage(storyHost,healthyPage);
        }
        foreground=true;if(whatsapp!=null)whatsapp.resume();web.onResume();
        if(chatVisible==this)phoneChanged();
        if(overlay==null)GenieLinkService.sync(this);
        if(feedback!=null)feedback.resume();
        if(sms!=null)sms.resume();
        if(recordings!=null)recordings.focused();
        if(screenshots!=null)screenshots.update();
        if(gallery!=null)gallery.resume();
        if(copies!=null)copies.resume();
        if(gmail!=null)gmail.resume();
        if(meta!=null)meta.resume();
        if(providers!=null)providers.resume();
        if(pendingPhoto)launchPhoto();
        if(loaded)ready();
    }
    void pause(){
        DeviceDev.suspend(this);
        if(!foreground)return;
        if(providers!=null)providers.pause();
        if(launchCover!=null)web.removeCallbacks(revealChat);
        if(sms!=null)sms.pause();
        if(feedback!=null)feedback.pause();
        if(screenshots!=null)screenshots.pause();
        if(gallery!=null)gallery.pause();
        if(copies!=null)copies.pause();
        if(gmail!=null)gmail.pause();
        if(meta!=null)meta.pause();
        if(whatsapp!=null){FriendLink.endPlayback();whatsapp.pause();}
        viewport.stop();
        DebugStory.leave(storyHost);
        CompanionLink.visible(storyHost,false);
        if(chatVisible==this)ProjectOrbit.hide();
        foreground=false;endLive();
        if(chatVisible==this){chatVisible=null;Assistant.chatAnchor(-1);}
        if(tools!=null)tools.dismiss();
        if(front==this)front=chatVisible==this?null:chatVisible;
        if(loaded&&!requesting)dispatch("pause","");
        if(recognizer!=null){recognizer.destroy();recognizer=null;}
        web.onPause();
    }
    void trimImages(){
        if(destroyed||!loaded)return;
        web.evaluateJavascript("window.waChat?.trimImages?.();window.panelClient?.trimImages?.()",null);
    }
    void destroy(){
        if(getBaseContext() instanceof GenieChat)DeviceDevCapture.stop((GenieChat)getBaseContext());
        pause();destroyed=true;loaded=false;
        if(feedback!=null)feedback.destroy();
        if(providers!=null)providers.destroy();
        if(whatsapp!=null)FriendLink.endPlayback();
        if(chooser!=null)chosen(CHOOSE_MEDIA,Activity.RESULT_CANCELED,null);
        discardCapture();
        if(noteMic!=null){noteMic.deny();noteMic=null;}
        phone.cancel();
        if(recognizer!=null)recognizer.destroy();
        if(sms!=null)sms.destroy();
        if(recordings!=null)recordings.destroy();
        if(screenshots!=null)screenshots.destroy();
        if(gallery!=null)gallery.destroy();
        if(videoLinks!=null)videoLinks.close();
        if(copies!=null)copies.destroy();
        if(gmail!=null)gmail.destroy();
        if(meta!=null)meta.destroy();
        if(whatsapp!=null){ChatSourceAlerts.clear(this);whatsapp.destroy();}
        devPage.destroy();panels.destroy();web.destroy();
    }
    private boolean canListen(){
        if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)return true;
        if(overlay!=null){dispatch("permission","no");return false;}
        requesting=true;
        DebugStory.event("mic_request");
        ((Activity)getBaseContext()).requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},7);
        return false;
    }
    private void speech() {
        if(!foreground)return;
        if(!canListen())return;
        ComponentName speechProvider=Recognition.provider(this);
        if(speechProvider==null){dispatch("unavailable","");return;}
        if(recognizer!=null)recognizer.destroy();
        recognizer=SpeechRecognizer.createSpeechRecognizer(this,speechProvider);
        recognizer.setRecognitionListener(new RecognitionListener(){
            public void onReadyForSpeech(Bundle b){}
            public void onBeginningOfSpeech(){}
            public void onRmsChanged(float rms){dispatch("level",Float.toString(rms));}
            public void onBufferReceived(byte[] b){}
            public void onEndOfSpeech(){}
            public void onError(int e){dispatch("unavailable","");}
            public void onResults(Bundle b){
                ArrayList<String> a=b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if(a!=null && !a.isEmpty())dispatch("words",a.get(0));else onError(0);
            }
            public void onPartialResults(Bundle b){}
            public void onEvent(int e,Bundle b){}
        });
        Intent i=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        recognizer.startListening(i);
    }
    private void backgroundMode(boolean enable){
        if(overlay!=null||destroyed||!foreground||!loaded||!asset.equals(web.getUrl()))return;
        GenieLinkService.choose(this,enable);
    }
    void permission(int code,int[] grants){
        if(getBaseContext() instanceof GenieChat&&DeviceDevCapture.permission((GenieChat)getBaseContext(),code,grants))return;
        if(providers!=null&&providers.permission(code))return;
        if(code==ChatGallery.PERMISSION&&gallery!=null){
            if(chatOrigin()){gallery.permissionChanged();screenshots.permissionChanged();screenshots.update();}
            return;
        }
        if(code==ChatScreenshots.PERMISSION&&screenshots!=null){
            if(chatOrigin())screenshots.permissionChanged();
            return;
        }
        if(code==PHOTO_CAMERA){
            if(grants.length==0||grants[0]!=PackageManager.PERMISSION_GRANTED)chosen(CHOOSE_MEDIA,Activity.RESULT_CANCELED,null);
            else if(foreground)launchPhoto();else pendingPhoto=true;
            return;
        }
        if(code==NOTE_MIC){
            requesting=false;
            if(noteMic==null)return;
            PermissionRequest req=noteMic;noteMic=null;
            boolean allowed=grants.length>0&&chatOrigin()&&live==null&&!destroyed;
            for(int grant:grants)allowed&=grant==PackageManager.PERMISSION_GRANTED;
            for(String resource:req.getResources()){
                boolean video=PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource);
                if(video&&!"thread".equals(storyScreen))allowed=false;
                if(checkSelfPermission(video?android.Manifest.permission.CAMERA:android.Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)allowed=false;
            }
            if(allowed)req.grant(req.getResources());else req.deny();
            return;
        }
        if(recordings!=null&&code==CallRec.PERMISSION){recordings.permissions();return;}
        if(sms!=null&&sms.permissions(code))return;
        if(whatsapp!=null&&whatsapp.permission(code))return;
        requesting=false;
        if(code==7){
            boolean granted=grants.length>0&&grants[0]==0;
            if(!granted)pendingMagicMic=null;
            DebugStory.event(granted?"mic_allowed":"mic_denied");
            if(granted&&!foreground)retryMic=true;else dispatch("permission",granted?"yes":"no");
        }
    }
    private void endLive(){
        epoch++;
        if(live!=null){live.stop();live=null;}
    }
    private void beginLive(float gain,boolean layout){
        if(layout&&(!foreground||!chatOrigin()||overlay!=null))return;
        endLive();
        if(!foreground||!phone.paired())return;
        if(!canListen())return;
        if(overlay!=null){
            live=overlay.attach(this,gain);
            if(live!=null)return;
        }
        int id=epoch;
        live=new Realtime(this,gain,(kind,value)->runOnUiThread(()->{
            if(foreground&&id==epoch&&(!layout||chatOrigin()))dispatch(kind,value);
        }),layout);
        if(overlay!=null)live.setVisual(overlay.strip());
        live.start(phone,overlay!=null&&!layout);
    }

    // A floating WebView is destroyed with its window. Keep only unsent
    // draft text in this process, never in the phone link or diagnostics.
    private static volatile String pendingDrafts="[]";
    // Only the bundled Chat document has this interface, including during initial
    // script evaluation before onPageFinished. Never send a late reply to another URL.
    public final class ChatHost extends Host {
        @JavascriptInterface public int sourceAlertStyle(){
            if(destroyed||!ChatAlertOptions.live(GenieSurface.this)||!ChatNotifications.allowed(GenieSurface.this))return -1;
            return ChatAlertOptions.style(GenieSurface.this);
        }
        @JavascriptInterface public void sourceAlert(String key,String value){
            if(key==null||!key.matches("[a-f0-9]{32}")||value==null||value.length()>4096)return;
            int epoch=loadEpoch;
            runOnUiThread(()->{
                if(epoch==loadEpoch&&chatOrigin())sourceAlerts.update(GenieSurface.this,key,value);
            });
        }
        @JavascriptInterface public String takeSourceAlert(){return sourceAlerts.take();}
        @JavascriptInterface public void linkedVideo(String id,String action,String value){
            if(videoLinks==null||id==null||!id.matches("[a-f0-9]{32}")||action==null||action.length()>12||
                    value==null||value.length()>2048)return;
            runOnUiThread(()->{
                if(destroyed)return;
                if("cancel".equals(action)){videoLinks.request(id,action,"",ignored->{});return;}
                if(!chatOrigin())return;
                int epoch=loadEpoch;
                if(!foreground&&!"status".equals(action)){
                    web.evaluateJavascript("window.genieVideoResult?.('"+id+"',{state:'error',error:'cancelled'})",null);
                    return;
                }
                videoLinks.request(id,action,value,data->runOnUiThread(()->{
                    if(epoch==loadEpoch&&chatOrigin())
                        web.evaluateJavascript("window.genieVideoResult?.('"+id+"',"+data+")",null);
                }));
            });
        }
        // A layout conversation must be scoped before audio or captions
        // arrive, including when the first words precede a WebView callback.
        @JavascriptInterface public void magicLive(String key,int token,String value){
            if(providers==null||key==null||!key.matches("[0-9a-f]{32}")||value==null||value.length()>131072)return;
            runOnUiThread(()->{
                if(token!=0){
                    if(token<0&&key.equals(pendingMagicMic))pendingMagicMic=null;
                    providers.magicReply(key,token,value);
                    return;
                }
                boolean retry=key.equals(pendingMagicMic)&&SystemClock.elapsedRealtime()<magicMicUntil;
                pendingMagicMic=null;
                if(!foreground||!loaded||!chatOrigin()||overlay!=null||destroyed||requesting||live!=null||
                    noteMic!=null||devLive!=null||chooser!=null||!(getBaseContext() instanceof GenieChat)||
                    (!retry&&!((GenieChat)getBaseContext()).consumeSmsGesture())){
                    dispatch("magicBlocked",key);return;
                }
                if(!canListen()){pendingMagicMic=key;magicMicUntil=SystemClock.elapsedRealtime()+60000;return;}
                providers.magicStart(key);
            });
        }
        @JavascriptInterface public void realtimeLayout(float gain){
            runOnUiThread(()->beginLive(gain,true));
        }
        @JavascriptInterface public void orbitDesk(int serial, String request) {
            if(serial<=0 || request==null || request.length()>32768)return;
            runOnUiThread(()->{
                if(!foreground || destroyed || !chatOrigin() || chatVisible!=GenieSurface.this)return;
                ProjectOrbit.issue(request, ()->((GenieChat)getBaseContext()).consumeSmsGesture(), result->
                    runOnUiThread(()->{
                        if(!foreground || destroyed || !chatOrigin() || chatVisible!=GenieSurface.this)return;
                        web.evaluateJavascript("window.genieOrbitReply?.("+serial+","+JSONObject.quote(result)+")",null);
                    }));
            });
        }
        @JavascriptInterface public void projectOrbit(int ticket, boolean open, int known) {
            runOnUiThread(()->{
                if(!foreground || !chatOrigin() || chatVisible!=GenieSurface.this) return;
                if(ticket<=0) { ProjectOrbit.hide(); return; }
                String json=ProjectOrbit.view(open,known);
                web.evaluateJavascript("window.genieOrbitReceive?.("+ticket+","+JSONObject.quote(json)+")",null);
            });
        }
        @JavascriptInterface public String deviceDirectory(){
            return foreground&&!destroyed&&getBaseContext() instanceof GenieChat ? MacDirectory.view() : "{}";
        }
        @JavascriptInterface public boolean hasMacViewer(){return MacPhotos.paired()&&!MacDirectory.secondaryPhone(MacPhotos.connection());}
        @JavascriptInterface public void openMacPhoto(String jpeg){
            if(jpeg==null||jpeg.length()>5600000)return;
            runOnUiThread(()->{
                if(foreground&&!destroyed&&chatOrigin()&&getBaseContext() instanceof GenieChat&&
                    ((GenieChat)getBaseContext()).consumeSmsGesture())MacPhotos.send(getBaseContext(),jpeg);
            });
        }
        @JavascriptInterface public void manageMac(){
            runOnUiThread(()->{
                if(foreground&&!destroyed&&chatOrigin()&&getBaseContext() instanceof GenieChat&&
                    ((GenieChat)getBaseContext()).consumeSmsGesture())startActivity(new Intent(getBaseContext(),MacPairActivity.Settings.class));
            });
        }
        // Older APKs understand only the single-call option, even with a newer UI.
        @JavascriptInterface public boolean callRecAutoAvailable(){return recordings!=null;}
        @JavascriptInterface public boolean callRecRepeatAvailable(){return recordings!=null;}
        @JavascriptInterface public void callRec(String json){
            if(recordings!=null&&json!=null&&json.length()<=12288)
                runOnUiThread(()->recordings.request(json));
        }
        // No phone URI, recipient, role change or in-call action is accepted here.
        @JavascriptInterface public void openCalls(){
            runOnUiThread(()->{
                if(foreground&&chatOrigin()&&!destroyed&&((GenieChat)getBaseContext()).consumeSmsGesture())
                    launch(GeniePhone.screen(GenieSurface.this));
            });
        }
        @JavascriptInterface public void galleryPage(int ticket,String filter,String cursor){
            runOnUiThread(()->gallery.page(ticket,filter,cursor));
        }
        @JavascriptInterface public String galleryPick(String json){return gallery.prepare(json);}
        @JavascriptInterface public void requestGalleryAccess(){runOnUiThread(gallery::request);}
        @JavascriptInterface public void closeGallery(){runOnUiThread(gallery::close);}
        @JavascriptInterface public void prepareCopy(int ticket){runOnUiThread(()->copies.prepare(ticket));}
        @JavascriptInterface public void saveCopy(int ticket,String mime){runOnUiThread(()->copies.choose(ticket,mime));}
        @JavascriptInterface public void saveTelegramCopy(int ticket,String name){runOnUiThread(()->copies.chooseTelegram(ticket,name));}
        @JavascriptInterface public void copyChunk(int ticket,String data,boolean last){
            runOnUiThread(()->copies.chunk(ticket,data,last));
        }
        @JavascriptInterface public void cancelCopy(int ticket){runOnUiThread(()->copies.cancel(ticket));}
        @JavascriptInterface public void watchScreenshots(String room){
            runOnUiThread(()->{
                if(!destroyed&&asset.equals(web.getUrl()))screenshots.watch(room);
            });
        }
        @JavascriptInterface public void dismissScreenshot(String id){
            runOnUiThread(()->{if(chatOrigin())screenshots.dismiss(id);});
        }
        @JavascriptInterface public boolean screenshotAccess(){return screenshots.access();}
        @JavascriptInterface public boolean screenshotDetection(){return Build.VERSION.SDK_INT>=34;}
        @JavascriptInterface public void requestScreenshotAccess(){
            runOnUiThread(()->{if(chatOrigin()&&inSettings())screenshots.request();});
        }
        @JavascriptInterface public void checkUpdates(){
            runOnUiThread(()->{
                if(releaseReady())AppUpdates.checkNow((GenieChat)getBaseContext());
            });
        }
        @JavascriptInterface public void installRelease(int revision){
            runOnUiThread(()->{
                if(releaseReady())AppUpdates.install((GenieChat)getBaseContext(),revision);
            });
        }
        @JavascriptInterface public void readRelease(int revision){
            runOnUiThread(()->{
                if(releaseReady())AppUpdates.read((GenieChat)getBaseContext(),revision);
            });
        }
        @JavascriptInterface public boolean autoUpdates(){return AppUpdates.enabled(GenieSurface.this);}
        // A renderer veto can only narrow the native foreground/idle checks.
        @JavascriptInterface public void holdUpdates(boolean held){updatesHeld=held;}
        @JavascriptInterface public void deviceDevLiveMute(String key,String source,boolean muted){
            runOnUiThread(()->{if(devLive!=null)devLive.mute(key,source,muted);});
        }
        @JavascriptInterface public void deviceDevLiveVolume(String key){
            runOnUiThread(()->{if(devLive!=null)devLive.volume(key);});
        }
        @JavascriptInterface public void deviceDevObservation(String kind,String target){
            long lease=DeviceDev.lease();
            if(lease!=0&&DevObservation.valid(kind,target))
                runOnUiThread(()->DeviceDev.observe(GenieSurface.this,lease,kind,target));
        }
        @JavascriptInterface public void deviceDevLiveTap(String label){
            if(label!=null&&label.length()<=8)runOnUiThread(()->DeviceDev.liveTap(GenieSurface.this,label));
        }
        @JavascriptInterface public int deviceDevLiveReady(){
            return DeviceDevLive.ready(GenieSurface.this,providers);
        }
        @JavascriptInterface public void deviceDevLiveStart(String session,boolean video,boolean lab){
            runOnUiThread(()->DeviceDevLive.start(GenieSurface.this,providers,session,video,lab,false));
        }
        @JavascriptInterface public void deviceDevLiveStartAuto(String session,boolean video,boolean lab){
            if(lab)runOnUiThread(()->DeviceDevLive.start(GenieSurface.this,providers,session,video,true,true,true));
        }
        @JavascriptInterface public void deviceDevLiveStartWithCaptions(String session,boolean video,boolean lab){
            runOnUiThread(()->DeviceDevLive.start(GenieSurface.this,providers,session,video,lab,true));
        }
        @JavascriptInterface public int deviceDevLiveUpdateChoice(){
            return DevLiveReturn.choice(GenieSurface.this);
        }
        @JavascriptInterface public void deviceDevLiveStartWithUpdates(String session,boolean auto,boolean updates){
            runOnUiThread(()->DeviceDevLive.start(GenieSurface.this,providers,session,false,true,true,auto,updates));
        }
        @JavascriptInterface public void deviceDevLiveStop(String session){
            if(session!=null)runOnUiThread(()->DeviceDevLive.end(GenieSurface.this,session));
        }
        @JavascriptInterface public boolean deviceDevTalkEnabled(){return DeviceDev.talkEnabled(GenieSurface.this);}
        @JavascriptInterface public void deviceDevSetTalk(boolean enabled){
            runOnUiThread(()->DeviceDev.setTalk(GenieSurface.this,enabled));
        }
        @JavascriptInterface public void deviceDevStopTalk(){
            runOnUiThread(()->DeviceDev.stopTalk(GenieSurface.this));
        }
        @JavascriptInterface public boolean deviceDevReady(){return DeviceDev.ready(GenieSurface.this);}
        @JavascriptInterface public boolean deviceDevPreviews(){return DeviceDevReturn.previews(GenieSurface.this);}
        @JavascriptInterface public void deviceDevSetPreviews(boolean on){
            runOnUiThread(()->DeviceDevReturn.select(GenieSurface.this,on));
        }
        @JavascriptInterface public void deviceDevStart(boolean previews,boolean voice,boolean mic,boolean media){
            runOnUiThread(()->DeviceDev.start(GenieSurface.this,previews,voice,mic,media));
        }
        @JavascriptInterface public boolean deviceDevWindowSupported(){return true;}
        @JavascriptInterface public int deviceDevSettings(){return DeviceDevChoice.settings(GenieSurface.this);}
        @JavascriptInterface public void deviceDevContinue(boolean previews,int options){
            runOnUiThread(()->DeviceDev.begin(GenieSurface.this,previews,options));
        }
        @JavascriptInterface public void deviceDevRestoreMedia(){
            runOnUiThread(()->DeviceDev.restoreMedia(GenieSurface.this));
        }
        @JavascriptInterface public void deviceDevStop(){
            runOnUiThread(()->DeviceDev.stop(GenieSurface.this));
        }
        @JavascriptInterface public void deviceDevDisable(String source){
            runOnUiThread(()->DeviceDev.disable(GenieSurface.this,source));
        }
        @JavascriptInterface public boolean developmentUpdates(){return AppUpdates.development(GenieSurface.this);}
        @JavascriptInterface public void setDevelopmentUpdates(boolean enabled){
            runOnUiThread(()->{
                if(!releaseReady())return;
                GenieChat chat=(GenieChat)getBaseContext();
                if(!chat.hasWindowFocus()||!chat.consumeSmsGesture())return;
                if(!enabled)DeviceDev.stop(GenieSurface.this);
                AppUpdates.setDevelopment(chat,enabled);
                web.evaluateJavascript("window.dispatchEvent(new Event('genieUpdatePreference'))",null);
            });
        }
        @JavascriptInterface public boolean directUpdates(){return DirectUpdates.enabled(GenieSurface.this);}
        @JavascriptInterface public void copyUpdateCode(){changeDirect(true);}
        @JavascriptInterface public void disableDirectUpdates(){changeDirect(false);}
        private void changeDirect(boolean copy){
            runOnUiThread(()->{
                if(!releaseReady())return;
                GenieChat chat=(GenieChat)getBaseContext();
                boolean ok=chat.hasWindowFocus()&&chat.consumeSmsGesture()&&
                    (copy?DirectUpdates.copy(chat):DirectUpdates.disable(chat));
                if(releaseReady())web.evaluateJavascript("window.genieDirectResult?.("+ok+")",null);
            });
        }
        @JavascriptInterface public int appRevision(){return UiUpdates.installed(GenieSurface.this);}
        @JavascriptInterface public int uiRevision(){return pageVersion;}
        @JavascriptInterface public void setAutoUpdates(boolean enabled){
            runOnUiThread(()->{
                if(!foreground||!chatOrigin())return;
                GenieChat chat=(GenieChat)getBaseContext();
                if(chat.consumeSmsGesture())AppUpdates.setEnabled(chat,enabled);
                web.evaluateJavascript("window.dispatchEvent(new Event('genieUpdatePreference'))",null);
            });
        }
        private void friendReply(int ticket,String reply){
            String script="window.friendReply?.("+ticket+","+JSONObject.quote(reply)+")";
            main.post(()->{
                if(!destroyed&&asset.equals(web.getUrl()))web.evaluateJavascript(script,null);
            });
        }
        @JavascriptInterface public void friendSave(int ticket,String token){friendFile(ticket,token,false);}
        @JavascriptInterface public void friendOpen(int ticket,String token){friendFile(ticket,token,true);}
        private void friendFile(int ticket,String token,boolean open){
            runOnUiThread(()->{
                if(ticket<1||!foreground||!chatOrigin()||token==null||!token.matches("[0-9a-f]{64}")||
                        !((GenieChat)getBaseContext()).consumeSmsGesture()){
                    friendReply(ticket,"{\"error\":\"cancelled\"}");return;
                }
                whatsapp.files.direct(ticket,token,open,this::friendReply);
            });
        }
        @JavascriptInterface public boolean labMotion(){return feedback!=null&&feedback.available();}
        @JavascriptInterface public void labArm(boolean enabled){
            runOnUiThread(()->{if(feedback!=null&&!destroyed&&chatOrigin())feedback.arm(enabled);});
        }
        @JavascriptInterface public void labFrame(int ticket){
            runOnUiThread(()->{if(feedback!=null&&ticket>0)feedback.frame(ticket);});
        }
        // Fixed destination only. The signed-in browser owns the edit and save.
        @JavascriptInterface public void openGitHubProfile(){
            runOnUiThread(()->{
                if(destroyed||!chatTask()||!foreground||!chatOrigin())return;
                try{
                    startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/settings/profile")));
                }catch(ActivityNotFoundException|SecurityException ignored){}
            });
        }
        @JavascriptInterface public void friendRequest(int ticket,String json){
            if(ticket<1||json==null)return;
            runOnUiThread(()->{
                if(destroyed||!asset.equals(web.getUrl()))return;
                FriendLink.request(json,reply->friendReply(ticket,reply));
            });
        }
    }
    public class Host {
        @JavascriptInterface public String clockData(){return DeviceClocks.load(GenieSurface.this);}
        @JavascriptInterface public boolean exactClocks(){return DeviceClocks.exact(GenieSurface.this);}
        @JavascriptInterface public String saveClocks(String json){
            return DeviceClocks.save(GenieSurface.this,json);
        }
        @JavascriptInterface public void alarmAccess(){
            runOnUiThread(()->{
                if(!foreground||Build.VERSION.SDK_INT<31||DeviceClocks.exact(GenieSurface.this))return;
                try{
                    startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        android.net.Uri.parse("package:"+getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    if(overlay!=null)overlay.dismiss();
                }catch(ActivityNotFoundException|SecurityException blocked){dispatch("defaultsUnavailable","");}
            });
        }
        @JavascriptInterface public String drafts(){return overlay!=null?pendingDrafts:"[]";}
        @JavascriptInterface public void keepDrafts(String json){
            if(overlay!=null&&json!=null&&json.length()<=262144)pendingDrafts=json;
        }
        // The shared inbox needs one continuous pointer stream from the
        // initial hold through drop, including the native scroll threshold.
        @JavascriptInterface public boolean rawInboxGestures(){return true;}
        @JavascriptInterface public boolean panelTray(){return true;}
        @JavascriptInterface public boolean panelBounds(){return true;}
        @JavascriptInterface public boolean panels(String scene){return panels.offer(scene);}
        // A compound emoji is one glyph only if the installed fallback font
        // can shape the whole sequence. The shared renderer has a newer font.
        @JavascriptInterface public String panelGlyphs(String json){
            if(json==null||json.length()>16384)return "";
            try{
                JSONArray glyphs=new JSONArray(json);
                if(glyphs.length()>128)return "";
                android.graphics.Paint probe=new android.graphics.Paint();
                StringBuilder bits=new StringBuilder(glyphs.length());
                for(int i=0;i<glyphs.length();i++){
                    String glyph=glyphs.getString(i);
                    bits.append(glyph.length()<=64&&probe.hasGlyph(glyph)?'1':'0');
                }
                return bits.toString();
            }catch(JSONException|IllegalArgumentException badInput){return "";}
        }
        @JavascriptInterface public String panelStats(){return panels.stats();}
        @JavascriptInterface public void panelArt(String key,String data){panels.asset(key,data);}
        @JavascriptInterface public void clearPanels(){runOnUiThread(panels::abandon);}
        @JavascriptInterface public boolean warm(){return overlay!=null&&overlay.warm();}
        @JavascriptInterface public void preset(String values,float gain){
            if(values==null||values.length()>512||!Float.isFinite(gain)||gain<0||gain>1)return;
            getSharedPreferences("magic.line",0).edit().putString("preset",values).putFloat("gain",gain).apply();
        }
        @JavascriptInterface public void chatAnchor(float center){
            if(chatTask())runOnUiThread(()->{if(foreground&&center>=0)panels.chatAnchor(center);});
        }
        @JavascriptInterface public void chatReady(){
            if(chatTask())runOnUiThread(()->{
                firstChatReady=true;
                revealChatFrame();
            });
        }
        @JavascriptInterface public void openChat(){
            runOnUiThread(()->{
                if(!foreground||chatTask())return;
                try{
                    launch(ChatShortcut.intent(GenieSurface.this));
                    if(overlay instanceof ToolWindow)overlay.dismiss();
                }catch(RuntimeException blocked){dispatch("chatUnavailable","");}
            });
        }
        @JavascriptInterface public void showTool(int id,String input){
            if(!chatTask()||input==null||input.length()>16384||id<1)return;
            runOnUiThread(()->{
                if(!foreground)return;
                try{
                    if(tools==null){
                        tools=new ToolWindow((GenieChat)getBaseContext(),GenieSurface.this);
                        dispatch("clockHold","");
                    }
                    tools.showTool(id,input);
                }catch(RuntimeException unavailable){
                    if(tools!=null)tools.dismiss();
                    toolResult(id,null);
                }
            });
        }
        @JavascriptInterface public void toolResult(int id,String result){
            if(overlay instanceof ToolWindow&&result!=null&&result.length()<16384)
                runOnUiThread(()->((ToolWindow)overlay).result(id,result));
        }
        @JavascriptInterface public boolean cameraCapture(){return chatTask();}
        @JavascriptInterface public boolean chatTask(){return getBaseContext() instanceof GenieChat;}
        @JavascriptInterface public boolean restoringChat(){
            return chatTask()&&((GenieChat)getBaseContext()).restoring;
        }
        @JavascriptInterface public void rememberSetupPage(int page){
            if(!destroyed&&chatTask())((GenieChat)getBaseContext()).rememberSetupPage(page);
        }
        @JavascriptInterface public int takeSetupPage(){
            return !destroyed&&chatTask()?((GenieChat)getBaseContext()).takeSetupPage():0;
        }
        @JavascriptInterface public boolean takeLinkSettings(){
            return chatTask()&&((GenieChat)getBaseContext()).takeLinkSettings()&&phone.paired();
        }
        @JavascriptInterface public boolean takeChatLaunch(){
            return chatTask()&&((GenieChat)getBaseContext()).takeChatLaunch();
        }
        // Only the isolated chat task owns peer authorization. No control link,
        // private transport key or provider account is exposed to this bridge.
        @JavascriptInterface public String agentAllow(String peer){
            return chatTask()&&!destroyed?AgentInbox.allow(peer):"";
        }
        @JavascriptInterface public boolean agentRevoke(String peer){
            return chatTask()&&!destroyed&&AgentInbox.revoke(peer);
        }
        @JavascriptInterface public void agentKeep(String peers){
            if(chatTask()&&!destroyed)AgentInbox.keep(peers);
        }
        @JavascriptInterface public String agentNext(String peer){
            return chatTask()&&!destroyed?AgentInbox.next(peer):"";
        }
        @JavascriptInterface public boolean agentConfirm(String peer,String token){
            return chatTask()&&!destroyed&&AgentInbox.confirm(peer,token);
        }
        @JavascriptInterface public void leaveChatTask(){
            if(chatTask())runOnUiThread(()->{
                if(foreground)((GenieChat)getBaseContext()).moveTaskToBack(true);
            });
        }
        @JavascriptInterface public void displayLine(boolean visible){
            if(overlay!=null)runOnUiThread(()->{if(foreground)overlay.displayLine(visible);});
        }
        @JavascriptInterface public void lineCover(float x,float y,float right,float bottom,float radius){
            if(separateLine())overlay.strip().cover(x,y,right,bottom,radius);
        }
        @JavascriptInterface public boolean separateLine(){return overlay!=null&&overlay.strip()!=null;}
        @JavascriptInterface public long drawnFrames(){return separateLine()?overlay.strip().frameCount():0;}
        @JavascriptInterface public void labMeter(float user,float reply){
            if(synthetic()&&separateLine()&&Float.isFinite(user)&&Float.isFinite(reply))
                overlay.strip().meter(user,reply);
        }
        @JavascriptInterface public boolean overlay(){return overlay!=null;}
        @JavascriptInterface public void overlayPainted(){
            if(overlay!=null)runOnUiThread(()->{
                if(foreground)web.postVisualStateCallback(0,new WebView.VisualStateCallback(){
                    public void onComplete(long requestId){if(foreground)overlay.rendered();}
                });
            });
        }
        @JavascriptInterface public void dismissOverlay(){
            if(overlay!=null)runOnUiThread(()->{if(foreground)overlay.dismiss();});
        }
        @JavascriptInterface public void overlayBounds(float top,float bottom,boolean panel){
            if(overlay!=null)runOnUiThread(()->{if(foreground)overlay.region(top,bottom,panel);});
        }
        @JavascriptInterface public boolean exportInvite(String line,boolean share){
            if(line==null)return false;
            String guide="Connect via https://assistant\\.akeyo\\.io/agent\\.txt ";
            String code="GC1-[A-Za-z0-9_-]{64}";
            String contact="\\nBrowser chat: https://assistant\\.akeyo\\.io/agent/index\\.html#chat=[a-f0-9]{64}\\.[0-9]{13}";
            boolean chat=whatsapp!=null && (line.matches(code) || line.matches(guide+code+"(?:"+contact+")?"));
            if(!chat&&!line.matches("GENIE-ASSISTANT [a-f0-9]{64}:[2-9A-HJ-NP-Z]{20}"))return false;
            try{
                ClipData clip=ClipData.newPlainText(chat?"Genie Chat":"Genie Link",line);
                PersistableBundle extras=new PersistableBundle();
                extras.putBoolean("android.content.extra.IS_SENSITIVE",true);
                clip.getDescription().setExtras(extras);
                if(!share){
                    getSystemService(ClipboardManager.class).setPrimaryClip(clip);
                    return true;
                }
                Intent send=new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT,line).putExtra(Intent.EXTRA_TITLE,"Genie Link");
                send.setClipData(clip);
                runOnUiThread(()->{
                    if(!foreground)return;
                    try{launch(Intent.createChooser(send,"Share Genie Link"));}
                    catch(ActivityNotFoundException|SecurityException e){dispatch("shareUnavailable","");}
                });
                return true;
            }catch(RuntimeException e){return false;}
        }
        @JavascriptInterface public boolean paired(){return phone.paired();}
        @JavascriptInterface public String requestKey(){return phone.request();}
        @JavascriptInterface public void cancelKey(){phone.cancel();}
        @JavascriptInterface public String challenge(String box){return phone.challenge(box);}
        @JavascriptInterface public boolean install(String sealed){
            boolean replacing=phone.paired();
            if(!phone.install(sealed))return false;
            runOnUiThread(()->DeviceDev.stop(GenieSurface.this));
            DebugStory.paired(replacing);
            runOnUiThread(()->{if(foreground&&!destroyed)GenieLinkService.sync(GenieSurface.this);});
            DebugStory.pause(false);
            CompanionLink.share(false);
            CompanionLink.reconnect();
            return true;
        }
        @JavascriptInterface public void story(String kind,String name){
            if("screen".equals(kind)&&StoryClock.SCREENS.contains(name)&&!name.equals(storyScreen)){
                storyScreen=name;
                if(screenshots!=null)runOnUiThread(()->{
                    screenshots.update();
                    if(!"thread".equals(name)){gallery.close();copies.abort();}
                });
            }
            // The native handoff completes even if Android suspends the JS callback.
            if(whatsapp!=null && ("wa_copy".equals(name)||"wa_open".equals(name)))return;
            DebugStory.report(storyHost,kind,name);
        }
        @JavascriptInterface public boolean storyEnabled(){return DebugStory.enabled();}
        @JavascriptInterface public void shareStory(boolean value){
            if(overlay!=null)return;
            long gesture=storyGesture;
            storyGesture=0;
            if(!value || (gesture>0 && SystemClock.uptimeMillis()-gesture<1300)){
                DebugStory.choose(value);
                if(!value)runOnUiThread(()->DeviceDev.stop(GenieSurface.this));
            }else runOnUiThread(()->{
                // Accessibility actions can activate a switch without a touch event.
                if(!foreground||destroyed||DebugStory.enabled())return;
                GenieDialogs.builder(getBaseContext()).setTitle("Enable screen timing?")
                    .setMessage("Save screen names, time and actions for your paired computer. No screen content, messages or audio.")
                    .setNegativeButton(android.R.string.cancel,null)
                    .setPositiveButton("Enable",(d,w)->{
                        DebugStory.choose(true);
                        web.evaluateJavascript("document.getElementById('storySwitch')?.setAttribute('aria-checked','true');window.deviceStoryOptions?.(document.getElementById('storyOptions').parentElement)",null);
                    }).show();
            });
        }
        @JavascriptInterface public String linkState(){return CompanionLink.status();}
        @JavascriptInterface public String backgroundLinkState(){return GenieLinkService.state(GenieSurface.this);}
        @JavascriptInterface public void setBackgroundLink(boolean on){runOnUiThread(()->backgroundMode(on));}
        @JavascriptInterface public void pauseLink(boolean pause){
            if(pause)runOnUiThread(()->DeviceDev.stop(GenieSurface.this));
            CompanionLink.pause(pause);
            runOnUiThread(()->{if(pause||foreground)GenieLinkService.sync(GenieSurface.this);});
        }
        @JavascriptInterface public void shareHealth(boolean share){CompanionLink.share(share);}
        @JavascriptInterface public boolean sharingHealth(){return CompanionLink.sharing();}
        @JavascriptInterface public void linkHealth(String state,String fault){CompanionLink.update(state,fault);}
        @JavascriptInterface public void forget(){runOnUiThread(()->DeviceDev.stop(GenieSurface.this));runOnUiThread(GenieSurface.this::endLive);DebugStory.choose(false);phone.forget();GenieLinkService.sync(GenieSurface.this);CompanionLink.reconnect();}
        @JavascriptInterface public void realtime(boolean start,float gain){
            runOnUiThread(()->{if(start)beginLive(gain,false);else endLive();});
        }
        @JavascriptInterface public void volume(float gain){
            runOnUiThread(()->{if(live!=null)live.volume(gain);});
        }
        @JavascriptInterface public void control(String data){
            runOnUiThread(()->{if(live!=null)live.control(data);});
        }
        @JavascriptInterface public boolean directTap(){return Assistant.directTap(GenieSurface.this);}
        @JavascriptInterface public void setDirectTap(boolean direct){
            getSharedPreferences("magic.line",0).edit().putBoolean("directTap",direct).apply();
        }
        @JavascriptInterface public String lineMode(){return Assistant.mode(GenieSurface.this);}
        @JavascriptInterface public boolean overlayAllowed(){return Settings.canDrawOverlays(GenieSurface.this);}
        @JavascriptInterface public boolean homeAccess(){return Assistant.usage(GenieSurface.this);}
        @JavascriptInterface public void setLineMode(String mode){
            runOnUiThread(()->{Assistant.choose(GenieSurface.this,mode);dispatch("lineChanged","");});
        }
        @JavascriptInterface public void linePermission(boolean overlay){
            runOnUiThread(()->{
                if(!foreground)return;
                String action=overlay?Settings.ACTION_MANAGE_OVERLAY_PERMISSION:Settings.ACTION_USAGE_ACCESS_SETTINGS;
                for(boolean specific:new boolean[]{true,false}){
                    Intent intent=new Intent(action);
                    if(specific)intent.setData(android.net.Uri.parse("package:"+getPackageName()));
                    try{launch(intent);return;}
                    catch(ActivityNotFoundException|SecurityException ignored){}
                }
                dispatch("defaultsUnavailable","");
            });
        }
        @JavascriptInterface public boolean selected(){return GenieSurface.this.selected();}
        @JavascriptInterface public void select(boolean picker){runOnUiThread(()->defaults(picker));}
        @JavascriptInterface public void listen(boolean enabled){
            runOnUiThread(()->{if(enabled)speech();else if(recognizer!=null)recognizer.cancel();});
        }
        @JavascriptInterface public void send(String type,String data){
            if(lab!=null)lab.offer(type,data);
        }
    }
}
