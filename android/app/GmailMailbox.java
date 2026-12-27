package io.akeyo.genie.qa;

import android.text.Html;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.*;

/** Only Inbox conversations cross the bridge, as plain text. No remote HTML,
 * attachment bodies, drafts, spam or trash. Scope every ID to the current grant. */
final class GmailMailbox {
    private static final int PAGE=30;
    private final List<JSONObject> messages=new ArrayList<>();
    private final String thread,sender,reference,subject;
    private JSONObject source;
    private int unread;

    GmailMailbox(String key,JSONObject result)throws JSONException{
        thread=result.getString("id");
        if(!thread.equals(key)||!GmailRules.key(key))throw new IllegalArgumentException();
        boolean inbox=false;
        JSONArray rows=result.getJSONArray("messages");
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            if(row.optJSONArray("labelIds")==null||has(row,"DRAFT")||has(row,"TRASH")||has(row,"SPAM"))continue;
            if(!GmailRules.key(row.getString("id"))||row.getLong("internalDate")<=0)throw new IllegalArgumentException();
            inbox|=has(row,"INBOX");
            if(has(row,"UNREAD"))unread++;
            messages.add(row);
        }
        if(!inbox)messages.clear();
        messages.sort(Comparator.comparingLong(m->m.optLong("internalDate")));
        for(JSONObject m:messages)if(!has(m,"SENT"))source=m;
        sender=GmailRules.sender(header(source,"From"));
        reference=header(source,"Message-ID");
        subject=header(source,"Subject");
    }
    private static boolean has(JSONObject m,String label)throws JSONException{
        JSONArray labels=m.getJSONArray("labelIds");
        for(int i=0;i<labels.length();i++)if(label.equals(labels.getString(i)))return true;
        return false;
    }
    private static String header(JSONObject m,String name)throws JSONException{
        if(m==null)return null;
        JSONArray headers=m.getJSONObject("payload").optJSONArray("headers");
        String value=null;
        for(int i=0;headers!=null&&i<headers.length();i++){
            JSONObject h=headers.getJSONObject(i);
            if(!name.equalsIgnoreCase(h.getString("name")))continue;
            if(value!=null||!GmailRules.clean(value=h.getString("value")))return null;
        }
        return value==null?"":value;
    }
    private static String limit(String s,int max){return s.length()<=max?s:s.substring(0,max-1)+"…";}
    private static String snippet(JSONObject row,String fallback){
        String s=row.optString("snippet").trim();
        return s.isEmpty()?fallback:Html.fromHtml(limit(s,1024),Html.FROM_HTML_MODE_COMPACT).toString();
    }
    private static String plain(JSONObject part,int depth){
        if(depth>10||!part.optString("filename").isEmpty())return "";
        String mime=part.optString("mimeType");
        if("text/plain".equals(mime)&&part.optJSONObject("body")!=null){
            String text=part.optJSONObject("body").optString("data");
            if(!text.isEmpty()&&text.length()<524288)try{
                return new String(Base64.getUrlDecoder().decode(text),StandardCharsets.UTF_8).trim();
            }catch(IllegalArgumentException malformed){return "";}
        }
        JSONArray parts=part.optJSONArray("parts");
        if(mime.startsWith("multipart/")&&parts!=null)for(int i=0;i<parts.length();i++){
            JSONObject child=parts.optJSONObject(i);
            if(child==null)continue;
            String s=plain(child,depth+1);
            if(!s.isEmpty())return s;
        }
        return "";
    }
    // Include bounded display labels only. Never copy an attachment ID or its
    // bytes into the message, including in a nested MIME part.
    private static void attachments(JSONObject part,int depth,List<String> names){
        if(depth>10||names.size()>8)return;
        String filename=part.optString("filename","");
        if(!filename.isEmpty()){
            filename=limit(filename,120).replaceAll("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}/\\\\]"," ").trim();
            JSONObject body=part.optJSONObject("body");
            long size=body==null?-1:body.optLong("size",-1);
            if(!filename.isEmpty())names.add("📎 \u2068"+filename+"\u2069"+(size<0?"":" · "+size+" B"));
            return;
        }
        JSONArray parts=part.optJSONArray("parts");
        if(!part.optString("mimeType").startsWith("multipart/")||parts==null)return;
        for(int i=0;i<parts.length()&&names.size()<=8;i++){
            JSONObject child=parts.optJSONObject(i);
            if(child!=null)attachments(child,depth+1,names);
        }
    }
    JSONObject preview(String grant,boolean send)throws JSONException{
        if(messages.isEmpty())return null;
        JSONObject last=messages.get(messages.size()-1);
        String title=header(last,"Subject");
        if(title==null||title.isEmpty())title=sender.isEmpty()?"Gmail":sender;
        return new JSONObject().put("jid",GmailRules.jid(grant,thread)).put("address",sender).put("name",limit(title,250))
            .put("text",limit(snippet(last,sender),250)).put("at",last.getLong("internalDate")).put("mine",has(last,"SENT"))
            .put("alertAllowed",has(last,"INBOX")&&has(last,"UNREAD")&&!has(last,"MUTED")&&!has(last,"SENT"))
            .put("unread",unread).put("lastInbound",source==null?0:source.getLong("internalDate"))
            .put("canSend",send&&GmailRules.replyable(sender,reference,subject));
    }
    JSONObject page(String before)throws JSONException{
        if(messages.isEmpty())throw new IllegalArgumentException();
        int end=messages.size();
        if(!before.isEmpty()){
            while(end>0&&!before.equals(messages.get(end-1).getString("id")))end--;
            if(end==0)throw new IllegalArgumentException();
            end--;
        }
        Set<String> people=new HashSet<>();
        for(JSONObject m:messages)if(!has(m,"SENT"))people.add(GmailRules.sender(header(m,"From")));
        JSONArray rows=new JSONArray();
        for(int i=Math.max(0,end-PAGE);i<end;i++){
            JSONObject m=messages.get(i);
            JSONObject payload=m.getJSONObject("payload");
            List<String> names=new ArrayList<>();
            attachments(payload,0,names);
            String text=plain(payload,0);
            if(text.isEmpty())text=snippet(m,"[…]");
            boolean mine=has(m,"SENT");
            if(!mine&&people.size()>1){
                String from=GmailRules.sender(header(m,"From"));
                text=(from.isEmpty()?"[?]":from)+"\n"+text;
            }
            if(!names.isEmpty()){
                String files="\n\n"+String.join("\n",names.subList(0,Math.min(names.size(),8)))+(names.size()>8?"\n…":"");
                text=limit(text,8192-files.length())+files;
            }
            rows.put(new JSONObject().put("id",m.getString("id")).put("mine",mine)
                .put("at",m.getLong("internalDate")).put("text",limit(text,8192)));
        }
        JSONObject response=new JSONObject().put("messages",rows);
        if(end>PAGE)response.put("before",rows.getJSONObject(0).getString("id"));
        return response;
    }
    JSONObject reply(String account,String requested,String text)throws JSONException{
        return new JSONObject().put("threadId",thread).put("raw",GmailRules.raw(account,requested,sender,reference,subject,text));
    }
}
