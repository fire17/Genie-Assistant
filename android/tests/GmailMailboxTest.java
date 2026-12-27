package io.akeyo.genie.qa;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.json.*;

/** Synthetic Gmail API responses. Runs with Android's org.json implementation. */
public final class GmailMailboxTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static JSONObject header(String name,String value)throws JSONException{
        return new JSONObject().put("name",name).put("value",value);
    }
    private static JSONObject message(int id,String label,String from)throws JSONException{
        String text=Base64.getUrlEncoder().encodeToString(("Test "+id).getBytes(StandardCharsets.UTF_8));
        JSONArray headers=new JSONArray().put(header("From",from)).put(header("Subject","Example"))
            .put(header("Reply-To","other@example.invalid")).put(header("Message-ID","<m"+id+"@example.invalid>"));
        JSONObject content=new JSONObject().put("mimeType","text/plain").put("body",new JSONObject().put("data",text));
        JSONObject attachment=new JSONObject().put("filename","skip.txt").put("mimeType","text/plain")
            .put("body",new JSONObject().put("data","bm90IGJvZHk=").put("size",8).put("attachmentId","private-id"));
        JSONObject payload=new JSONObject().put("mimeType","multipart/mixed").put("headers",headers)
            .put("parts",new JSONArray().put(attachment).put(content));
        return new JSONObject().put("id",Integer.toHexString(id)).put("internalDate",id).put("payload",payload)
            .put("labelIds",new JSONArray().put(label));
    }
    public static void main(String[] args)throws Exception{
        String address="alex@example.invalid",owner="owner@example.invalid";
        JSONArray rows=new JSONArray().put(message(34,"TRASH",owner)).put(message(33,"SPAM",owner))
            .put(message(32,"DRAFT",owner)).put(message(31,"SENT",owner));
        for(int i=30;i>0;i--)rows.put(message(i,"INBOX",address));
        JSONObject result=new JSONObject().put("id","abc").put("messages",rows);
        GmailMailbox box=new GmailMailbox("abc",result);
        check(!box.preview("one",false).getBoolean("canSend"));
        JSONObject preview=box.preview("one",true);
        check(preview.getBoolean("canSend")&&preview.getBoolean("mine")&&!preview.getBoolean("alertAllowed"));
        JSONObject inbound=message(1,"INBOX",address);
        JSONObject mail=new JSONObject().put("id","abc").put("messages",new JSONArray().put(inbound));
        check(!new GmailMailbox("abc",mail).preview("one",false).getBoolean("alertAllowed"));
        inbound.getJSONArray("labelIds").put("UNREAD");
        check(new GmailMailbox("abc",mail).preview("one",false).getBoolean("alertAllowed"));
        inbound.getJSONArray("labelIds").put("MUTED");
        check(!new GmailMailbox("abc",mail).preview("one",false).getBoolean("alertAllowed"));
        check(preview.getString("address").equals(address)&&preview.getLong("lastInbound")==30);
        check(preview.getLong("at")==31&&preview.getString("name").equals("Example"));
        check(box.reply(owner,address,"Hello").getString("threadId").equals("abc"));
        JSONObject page=box.page("");
        check(page.getJSONArray("messages").length()==30);
        String first=page.getJSONArray("messages").getJSONObject(0).getString("text");
        check(first.equals("Test 2\n\n📎 \u2068skip.txt\u2069 · 8 B"));
        check(!page.toString().contains("private-id")&&!page.toString().contains("not body")&&!page.toString().contains("bm90IGJvZHk="));
        JSONObject hostile=message(8,"INBOX",address);
        JSONArray parts=hostile.getJSONObject("payload").getJSONArray("parts");
        parts.getJSONObject(0).put("filename","doc\u202e\nname.pdf");
        for(int i=0;i<10;i++)parts.put(new JSONObject().put("filename","file"+i));
        String bounded=new GmailMailbox("abc",new JSONObject().put("id","abc").put("messages",new JSONArray().put(hostile)))
            .page("").getJSONArray("messages").getJSONObject(0).getString("text");
        check(bounded.contains("doc  name.pdf")&&!bounded.contains("\u202e")&&bounded.endsWith("…")&&!bounded.contains("file7"));
        check(box.page(page.getString("before")).getJSONArray("messages").length()==1);
        rows.put(message(35,"INBOX","second@example.invalid"));
        box=new GmailMailbox("abc",result);
        try{box.reply(owner,address,"Hello");throw new AssertionError();}catch(IllegalArgumentException expected){}
        JSONObject ambiguous=message(36,"INBOX",address);
        ambiguous.getJSONObject("payload").getJSONArray("headers").put(header("FROM",owner));
        rows.put(ambiguous);
        check(!new GmailMailbox("abc",result).preview("one",true).getBoolean("canSend"));
        result.put("messages",new JSONArray().put(message(1,"SENT",owner)));
        check(new GmailMailbox("abc",result).preview("one",true)==null);
        System.out.println("Gmail Inbox filtering, sender selection, bounded attachment labels and paging passed");
    }
}
