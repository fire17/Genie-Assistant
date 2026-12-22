package io.akeyo.genie.qa;

import android.content.Context;
import android.database.ContentObserver;
import android.graphics.*;
import android.provider.Settings;
import android.text.*;
import android.util.TypedValue;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.EditText;
import java.util.Locale;
import org.json.*;

/** Stable IME owner. Outbound selection and text changes are versioned
 * together so an older scene cannot undo composing spans or a newer edit. */
final class PanelEdit extends EditText {
    private boolean applying=true;
    private final NativePanels owner;
    private int version;
    private final boolean search,composer;
    private int lineHeight;
    private float scale;
    private boolean uiRtl;
    private ContentObserver keyboardObserver;
    final int key;
    private final Runnable changed=()->publish(false);
    PanelEdit(Context ctx,NativePanels owner,JSONObject o,float scale)throws JSONException{
        super(ctx);this.owner=owner;this.scale=scale;key=o.getInt("id");
        setBackground(null);setMinimumHeight(0);setMinimumWidth(0);
        setIncludeFontPadding(false);setSaveEnabled(false);
        setHint(o.optString("hint"));setContentDescription(o.optString("name"));
        boolean lines=o.optBoolean("lines");
        search=o.optBoolean("search");composer=o.optBoolean("composer");
        setSingleLine(!lines);
        setInputType(o.optBoolean("number")?InputType.TYPE_CLASS_NUMBER:InputType.TYPE_CLASS_TEXT|
            InputType.TYPE_TEXT_FLAG_CAP_SENTENCES|(lines?InputType.TYPE_TEXT_FLAG_MULTI_LINE:0));
        setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI|EditorInfo.IME_FLAG_NO_FULLSCREEN|
            (lines?EditorInfo.IME_ACTION_NONE:EditorInfo.IME_ACTION_DONE));
        setOnEditorActionListener((v,action,e)->{
            if(lines)return false;
            publish(true);hide();return true;
        });
        int max=o.optInt("max",-1);
        if(max>0)setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        setTypeface(owner.art.textFace(o));
        setTextSize(TypedValue.COMPLEX_UNIT_PX,(float)o.getDouble("size")*scale);
        setLetterSpacing((float)(o.optDouble("spacing",0)/o.getDouble("size")));
        updatePadding(o.getJSONArray("pad"));
        setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
        setTextAlignment(search?TEXT_ALIGNMENT_GRAVITY:TEXT_ALIGNMENT_TEXT_START);
        if(search||composer){
            uiRtl=o.optBoolean("uiRtl",o.optBoolean("rtl"));
            if(search){setHorizontallyScrolling(false);setMaxLines(1);}
            alignCaret();
        }
        setOnFocusChangeListener((v,focused)->{
            if(search||composer)watchKeyboard(focused);
            if(!focused)owner.event(key,"blur",0);
        });
        applying=false;
    }
    private void updatePadding(JSONArray pad){
        int left=Math.round((float)pad.optDouble(0)*scale),top=Math.round((float)pad.optDouble(1)*scale);
        int right=Math.round((float)pad.optDouble(2)*scale),bottom=Math.round((float)pad.optDouble(3)*scale);
        if(getPaddingLeft()!=left||getPaddingTop()!=top||getPaddingRight()!=right||getPaddingBottom()!=bottom)
            setPadding(left,top,right,bottom);
    }
    @SuppressWarnings("deprecation") // Some keyboards only expose the older locale field.
    private boolean keyboardRtl(){
        if(!isFocused())return uiRtl;
        try{
            InputMethodManager ime=getContext().getSystemService(InputMethodManager.class);
            InputMethodSubtype subtype=ime==null?null:ime.getCurrentInputMethodSubtype();
            if(subtype==null)return uiRtl;
            Locale locale=Locale.forLanguageTag(subtype.getLanguageTag());
            if(locale.getLanguage().isEmpty()&&locale.getScript().isEmpty())
                locale=Locale.forLanguageTag(subtype.getLocale().replace('_','-'));
            if(locale.getLanguage().isEmpty()&&locale.getScript().isEmpty())return uiRtl;
            return TextUtils.getLayoutDirectionFromLocale(locale)==LAYOUT_DIRECTION_RTL;
        }catch(SecurityException unavailable){return uiRtl;}
    }
    private void alignCaret(){
        // Android lays out even a transparent hint. Pin the empty cursor
        // independently of it, then let each paragraph's first strong letter lead.
        if(composer)setTextAlignment(length()==0?TEXT_ALIGNMENT_GRAVITY:TEXT_ALIGNMENT_TEXT_START);
        if(length()==0){
            boolean rtl=keyboardRtl();
            setGravity(Gravity.CENTER_VERTICAL|(rtl?Gravity.RIGHT:Gravity.LEFT));
            setTextDirection(rtl?TEXT_DIRECTION_RTL:TEXT_DIRECTION_LTR);
            if(getScrollX()!=0||getScrollY()!=0)scrollTo(0,0);
        }else{
            setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
            setTextDirection(uiRtl?TEXT_DIRECTION_FIRST_STRONG_RTL:TEXT_DIRECTION_FIRST_STRONG_LTR);
        }
    }
    private void watchKeyboard(boolean focused){
        if(keyboardObserver!=null){
            getContext().getContentResolver().unregisterContentObserver(keyboardObserver);
            keyboardObserver=null;
        }
        if(!focused)return;
        keyboardObserver=new ContentObserver(getHandler()){
            @Override public void onChange(boolean self){
                if(isFocused()&&length()==0)alignCaret();
            }
        };
        try{
            for(String name:new String[]{Settings.Secure.DEFAULT_INPUT_METHOD,Settings.Secure.SELECTED_INPUT_METHOD_SUBTYPE})
                getContext().getContentResolver().registerContentObserver(Settings.Secure.getUriFor(name),false,keyboardObserver);
        }catch(SecurityException unavailable){watchKeyboard(false);}
        alignCaret();
    }
    @Override protected void onDetachedFromWindow(){
        removeCallbacks(changed);
        if(search||composer)watchKeyboard(false);
        super.onDetachedFromWindow();
    }
    private void hide(){getContext().getSystemService(InputMethodManager.class).hideSoftInputFromWindow(getWindowToken(),0);}
    void sync(JSONObject o,float ratio)throws JSONException{
        // Geometry belongs to the current window, even if newer text is
        // still travelling from this EditText to the shared renderer.
        float size=(float)o.getDouble("size")*ratio;
        if(getTextSize()!=size){setTextSize(TypedValue.COMPLEX_UNIT_PX,size);lineHeight=0;}
        if(composer){
            int height=Math.round((float)o.optDouble("lineHeight",0)*ratio);
            if(height>0&&lineHeight!=height){setLineHeight(height);lineHeight=height;}
        }
        scale=ratio;
        updatePadding(o.getJSONArray("pad"));
        if(o.optInt("v")<version)return;
        // The hint remains available to accessibility and the IME. Its ink
        // stays on the shared surface through release and reattachment.
        setTextColor(o.optInt("color"));setHintTextColor(o.optInt("hintColor"));
        if(!TextUtils.equals(getContentDescription(),o.optString("name")))setContentDescription(o.optString("name"));
        if(!TextUtils.equals(getHint(),o.optString("hint")))setHint(o.optString("hint"));
        boolean rtl=o.optBoolean("uiRtl",o.optBoolean("rtl"));
        setLayoutDirection(rtl?LAYOUT_DIRECTION_RTL:LAYOUT_DIRECTION_LTR);
        if(search||composer){
            if(uiRtl!=rtl){
                uiRtl=rtl;
                alignCaret();
            }
        }else setTextDirection(rtl?TEXT_DIRECTION_FIRST_STRONG_RTL:TEXT_DIRECTION_FIRST_STRONG_LTR);
        applying=true;
        version=o.optInt("v");
        String text=o.optString("value");
        if(!TextUtils.equals(getText(),text)){
            // Clear a submitted draft in the existing editable. Replacing
            // the input buffer mid-composition can disconnect a live IME.
            if(text.isEmpty()&&isFocused()){
                beginBatchEdit();
                try{
                    BaseInputConnection.removeComposingSpans(getText());
                    getText().clear();
                    setSelection(0);
                }finally{endBatchEdit();}
            }else{
                setText(text);
                setSelection(Math.min(length(),Math.max(0,o.optInt("start",length()))),
                    Math.min(length(),Math.max(0,o.optInt("end",length()))));
            }
        }
        if(o.optBoolean("focus")&&!isFocused())post(()->{if(isAttachedToWindow()&&requestFocus())
            getContext().getSystemService(InputMethodManager.class).showSoftInput(this,InputMethodManager.SHOW_IMPLICIT);});
        applying=false;
    }
    @Override protected void onTextChanged(CharSequence text,int start,int before,int after){
        super.onTextChanged(text,start,before,after);
        if((search||composer)&&(length()==0||(length()==after&&before==0))){
            if(search)setHorizontallyScrolling(length()>0);
            alignCaret();
        }
        if(owner!=null&&!applying){version++;removeCallbacks(changed);post(changed);}
    }
    @Override protected void onSelectionChanged(int start,int end){
        super.onSelectionChanged(start,end);
        if(owner!=null&&!applying&&isFocused()){removeCallbacks(changed);post(changed);}
    }
    void flushComposer(){
        if(composer&&isAttachedToWindow()&&getHandler().hasCallbacks(changed))publish(false);
    }
    void publish(boolean commit){
        removeCallbacks(changed);
        owner.input(key,getText().toString(),version,getSelectionStart(),getSelectionEnd(),commit);
    }
}
