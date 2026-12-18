package io.akeyo.genie.qa;

import android.content.Context;
import android.graphics.*;
import android.text.*;
import android.util.TypedValue;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.EditText;
import org.json.*;

/** Stable IME owner. Outbound selection and text changes are versioned
 * together so an older scene cannot undo composing spans or a newer edit. */
final class PanelEdit extends EditText {
    private boolean applying=true;
    private final NativePanels owner;
    private int version;
    private final boolean search;
    final int key;
    private final Runnable changed=()->publish(false);
    PanelEdit(Context ctx,NativePanels owner,JSONObject o,float scale)throws JSONException{
        super(ctx);this.owner=owner;key=o.getInt("id");
        setBackground(null);setMinimumHeight(0);setMinimumWidth(0);
        setIncludeFontPadding(false);setSaveEnabled(false);
        setHint(o.optString("hint"));setContentDescription(o.optString("name"));
        boolean lines=o.optBoolean("lines");
        search=o.optBoolean("search");
        setSingleLine(!lines);
        setInputType(o.optBoolean("number")?InputType.TYPE_CLASS_NUMBER:InputType.TYPE_CLASS_TEXT|
            InputType.TYPE_TEXT_FLAG_CAP_SENTENCES|(lines?InputType.TYPE_TEXT_FLAG_MULTI_LINE:0));
        setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI|(lines?EditorInfo.IME_ACTION_NONE:EditorInfo.IME_ACTION_DONE));
        setOnEditorActionListener((v,action,e)->{
            if(lines)return false;
            publish(true);hide();return true;
        });
        int max=o.optInt("max",-1);
        if(max>0)setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        setTypeface(owner.art.font(o.optInt("weight",400)));
        setTextSize(TypedValue.COMPLEX_UNIT_PX,(float)o.getDouble("size")*scale);
        setLetterSpacing((float)(o.optDouble("spacing",0)/o.getDouble("size")));
        JSONArray pad=o.getJSONArray("pad");
        setPadding(Math.round((float)pad.getDouble(0)*scale),Math.round((float)pad.getDouble(1)*scale),
            Math.round((float)pad.getDouble(2)*scale),Math.round((float)pad.getDouble(3)*scale));
        setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
        setTextAlignment(search?TEXT_ALIGNMENT_VIEW_START:TEXT_ALIGNMENT_TEXT_START);
        if(search){
            setHorizontallyScrolling(false);
            setMaxLines(1);
        }
        setOnFocusChangeListener((v,focused)->{if(!focused)owner.event(key,"blur",0);});
        applying=false;
    }
    private void hide(){getContext().getSystemService(InputMethodManager.class).hideSoftInputFromWindow(getWindowToken(),0);}
    void sync(JSONObject o){
        if(o.optInt("v")<version)return;
        // The hint remains available to accessibility and the IME. Its ink
        // stays on the shared surface through release and reattachment.
        setTextColor(o.optInt("color"));setHintTextColor(o.optInt("hintColor"));
        if(!TextUtils.equals(getContentDescription(),o.optString("name")))setContentDescription(o.optString("name"));
        if(!TextUtils.equals(getHint(),o.optString("hint")))setHint(o.optString("hint"));
        boolean rtl=o.optBoolean("rtl");
        setLayoutDirection(rtl?LAYOUT_DIRECTION_RTL:LAYOUT_DIRECTION_LTR);
        // Empty bilingual hints must align to the same edge as the
        // search icon. A single-line EditText otherwise scrolls a short
        // RTL hint off its own enormous internal text canvas on focus.
        if(search&&o.optString("value").isEmpty()){
            setTextDirection(rtl?TEXT_DIRECTION_RTL:TEXT_DIRECTION_LTR);
            if(getScrollX()!=0)scrollTo(0,0);
        }else setTextDirection(rtl?TEXT_DIRECTION_FIRST_STRONG_RTL:TEXT_DIRECTION_FIRST_STRONG_LTR);
        applying=true;
        version=o.optInt("v");
        String text=o.optString("value");
        if(!TextUtils.equals(getText(),text)){
            // Clear a submitted draft in the existing editable. Replacing
            // the input buffer mid-composition can disconnect a live IME.
            if(text.isEmpty()&&isFocused()){
                BaseInputConnection.removeComposingSpans(getText());
                getText().clear();
            }else setText(text);
            setSelection(Math.min(length(),Math.max(0,o.optInt("start",length()))),
                Math.min(length(),Math.max(0,o.optInt("end",length()))));
        }
        if(o.optBoolean("focus")&&!isFocused())post(()->{if(isAttachedToWindow()&&requestFocus())
            getContext().getSystemService(InputMethodManager.class).showSoftInput(this,InputMethodManager.SHOW_IMPLICIT);});
        applying=false;
    }
    @Override protected void onTextChanged(CharSequence text,int start,int before,int after){
        super.onTextChanged(text,start,before,after);
        if(search&&(length()==0||(length()==after&&before==0))){
            setHorizontallyScrolling(length()>0);
            if(length()==0)scrollTo(0,0);
        }
        if(owner!=null&&!applying){version++;removeCallbacks(changed);post(changed);}
    }
    @Override protected void onSelectionChanged(int start,int end){
        super.onSelectionChanged(start,end);
        if(owner!=null&&!applying&&isFocused()){removeCallbacks(changed);post(changed);}
    }
    void publish(boolean commit){
        removeCallbacks(changed);
        owner.input(key,getText().toString(),version,getSelectionStart(),getSelectionEnd(),commit);
    }
}
