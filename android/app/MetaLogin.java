package io.akeyo.genie.qa;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.*;
import java.util.Map;

/** Non-exported and isolated from both the chat browser and its JavaScript
 * interfaces. Sign-in, account approval and 2FA stay on the provider page. */
public final class MetaLogin extends Activity {
    static final int FAILED=RESULT_FIRST_USER;
    private static boolean initialized;
    private WebView page;
    private TextView title;
    private ProgressBar progress;
    private Button retry;
    private String provider,id;
    private boolean he,saving,blocked,closed;
    private String l(String en,String hebrew){return he?hebrew:en;}
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        provider=getIntent().getStringExtra("provider");
        id=getIntent().getStringExtra("scope");
        he=getResources().getConfiguration().getLayoutDirection()==View.LAYOUT_DIRECTION_RTL;
        if(!MetaPolicy.known(provider)||!MetaPolicy.scope(id)){finish();return;}
        try{
            if(!initialized){WebView.setDataDirectorySuffix("meta_signin");initialized=true;}
            layout();
            configure();
            // Only this temporary provider profile is cleared, never the app WebView.
            WebStorage.getInstance().deleteAllData();
            CookieManager.getInstance().removeAllCookies(done->{if(!closed&&page!=null)start();});
        }catch(RuntimeException e){setResult(FAILED);finish();}
    }
    private void layout(){
        LinearLayout column=new LinearLayout(this);column.setOrientation(LinearLayout.VERTICAL);
        column.setBackgroundColor(0xff17233b);
        // In edge-to-edge mode keep both the domain and the currently
        // focused form above system controls and the software keyboard.
        if(android.os.Build.VERSION.SDK_INT>=35){
            column.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets safe=insets.getInsets(android.view.WindowInsets.Type.systemBars()|
                    android.view.WindowInsets.Type.displayCutout()|android.view.WindowInsets.Type.ime());
                v.setPadding(safe.left,safe.top,safe.right,safe.bottom);
                return android.view.WindowInsets.CONSUMED;
            });
        }
        LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);
        Button back=new Button(this);back.setText("×");back.setTextSize(26);back.setTextColor(Color.WHITE);
        back.setContentDescription(l("Cancel","ביטול"));back.setBackgroundColor(Color.TRANSPARENT);
        back.setOnClickListener(v->cancel());
        bar.addView(back,dp(54),dp(54));
        title=new TextView(this);title.setTextColor(Color.WHITE);title.setTextSize(16);
        title.setText(MetaPolicy.domain(provider));title.setSingleLine(true);
        bar.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        retry=new Button(this);retry.setText(l("Retry","ניסיון נוסף"));retry.setVisibility(View.GONE);
        retry.setOnClickListener(v->start());bar.addView(retry);
        column.addView(bar,-1,-2);
        progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);column.addView(progress,-1,dp(3));
        page=new WebView(this);
        column.addView(page,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(column);
    }
    @SuppressWarnings("deprecation")
    private void configure(){
        WebSettings settings=page.getSettings();
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
        settings.setSavePassword(false);settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        page.setSaveEnabled(false);page.setFilterTouchesWhenObscured(true);
        page.setImportantForContentCapture(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS);
        CookieManager.getInstance().setAcceptThirdPartyCookies(page,false);
        page.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){
                if(!req.isForMainFrame())return false;
                return !MetaPolicy.safe(provider,req.getUrl().toString());
            }
            @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){
                if(closed||saving)return;
                if(!MetaPolicy.safe(provider,url)){v.stopLoading();failed();return;}
                blocked=false;
                title.setText(android.net.Uri.parse(url).getHost());
                progress.setVisibility(View.VISIBLE);retry.setVisibility(View.GONE);
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
                if(r.isForMainFrame())failed();
            }
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse e){
                if(r.isForMainFrame()&&e.getStatusCode()>=500)failed();
            }
            @Override public void onPageFinished(WebView v,String url){
                if(closed||saving||blocked)return;
                progress.setVisibility(View.INVISIBLE);
                if(MetaPolicy.safe(provider,url))title.setText(android.net.Uri.parse(url).getHost());
                check();
            }
            @Override public void doUpdateVisitedHistory(WebView v,String url,boolean reload){
                if(!closed&&!saving&&MetaPolicy.safe(provider,url))title.setText(android.net.Uri.parse(url).getHost());
            }
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                if(!closed){closed=true;setResult(FAILED);finish();}return true;
            }
        });
        page.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onConsoleMessage(ConsoleMessage msg){return true;}
            @Override public void onPermissionRequest(PermissionRequest r){r.deny();}
        });
    }
    private void failed(){
        if(closed||saving)return;
        blocked=true;progress.setVisibility(View.INVISIBLE);retry.setVisibility(View.VISIBLE);
        title.setText(l("Couldn’t open sign-in","לא ניתן לפתוח את דף הכניסה"));
        page.setVisibility(View.INVISIBLE);
    }
    private void start(){
        page.setVisibility(View.VISIBLE);retry.setVisibility(View.GONE);
        page.loadUrl(MetaPolicy.home(provider));
    }
    private final Runnable checkAgain=this::check;
    private void check(){
        if(page==null||closed||saving||blocked||isFinishing())return;
        page.removeCallbacks(checkAgain);
        // Never inspect forms, passwords, web storage or verification messages.
        // Only the allowlisted, user-authorized session for this first-party site.
        if(hasWindowFocus()&&MetaPolicy.landed(provider,page.getUrl())){
            Map<String,String> signed=MetaPolicy.session(provider,CookieManager.getInstance().getCookie(MetaPolicy.home(provider)));
            if(signed!=null){
                saving=true;page.stopLoading();page.setVisibility(View.INVISIBLE);
                progress.setVisibility(View.VISIBLE);title.setText(l("Connecting…","מתחבר…"));
                new Thread(()->{
                    int result=RESULT_OK;
                    try{MetaVault.save(this,provider,id,signed);}catch(Exception e){result=FAILED;}
                    signed.clear();
                    final int code=result;
                    runOnUiThread(()->{
                        if(closed||isFinishing())return;
                        close(code);
                    });
                },"MetaSave").start();
                return;
            }
        }
        page.postDelayed(checkAgain,700);
    }
    @Override protected void onResume(){super.onResume();if(page!=null){page.onResume();check();}}
    @Override protected void onPause(){if(page!=null){page.removeCallbacks(checkAgain);page.onPause();}super.onPause();}
    private void cancel(){if(!saving)close(RESULT_CANCELED);}
    @Override public void onBackPressed(){cancel();}
    private void close(int code){
        if(closed)return;
        closed=true;setResult(code);page.stopLoading();page.setVisibility(View.INVISIBLE);
        WebStorage.getInstance().deleteAllData();
        CookieManager.getInstance().removeAllCookies(done->finish());
        page.postDelayed(()->{if(!isFinishing())finish();},1200);
    }
    @Override protected void onDestroy(){
        if(page!=null){
            page.removeCallbacks(checkAgain);
            if(!closed){CookieManager.getInstance().removeAllCookies(null);WebStorage.getInstance().deleteAllData();}
            closed=true;
            ((android.view.ViewGroup)page.getParent()).removeView(page);
            page.clearHistory();page.clearCache(true);page.destroy();page=null;
        }
        super.onDestroy();
    }
}
