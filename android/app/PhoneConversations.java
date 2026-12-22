package io.akeyo.genie.qa;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

// Single serial owner. One row per user turn, with its eventual outcome.
// Provider account fingerprints, resume handles and consent never cross into JS.
final class PhoneConversations implements AutoCloseable {
    private static final java.util.regex.Pattern WORK_SOURCE=java.util.regex.Pattern.compile("[a-f0-9]{64}");
    private static final java.util.regex.Pattern LOCAL_ID=java.util.regex.Pattern.compile("[a-f0-9]{32}");
    private final SQLiteDatabase db;
    // Keep only IDs from the live tail and the bounded visible history window.
    private final HashSet<String> offered=new HashSet<>();
    private final HashSet<String> history=new HashSet<>();
    private String offeredRoom="";
    private boolean suspended;
    PhoneConversations(File directory) {
        db=SQLiteDatabase.openOrCreateDatabase(new File(directory,"provider-rooms.db"),null);
        try {
            db.setMaximumSize(48L*1024*1024);
            db.execSQL("CREATE TABLE IF NOT EXISTS turns(seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, room TEXT NOT NULL, provider TEXT NOT NULL, owner TEXT NOT NULL, body TEXT NOT NULL, sent INTEGER NOT NULL, reply TEXT, received INTEGER, status TEXT NOT NULL, error TEXT, handle TEXT)");
            db.execSQL("CREATE INDEX IF NOT EXISTS by_room ON turns(room,seq)");
            db.execSQL("CREATE TABLE IF NOT EXISTS policy(name TEXT PRIMARY KEY,value TEXT NOT NULL)");
            // Keep only local display metadata. Neither upload handles nor file
            // contents belong in the transcript or another provider's history.
            if(db.getVersion()==0){
                db.beginTransaction();
                try{
                    db.execSQL("ALTER TABLE turns ADD COLUMN extras TEXT");
                    db.setVersion(1);
                    db.setTransactionSuccessful();
                }finally{db.endTransaction();}
            }
            // Persist links with their accepted turn. Never include them in
            // display extras, provider context or cross-provider handoffs.
            if(db.getVersion()==1){
                db.beginTransaction();
                try{
                    db.execSQL("ALTER TABLE turns ADD COLUMN work_sources TEXT");
                    db.execSQL("CREATE UNIQUE INDEX work_room ON turns(room) WHERE work_sources IS NOT NULL");
                    db.setVersion(2);
                    db.setTransactionSuccessful();
                }finally{db.endTransaction();}
            }
            // Old transcripts and pending turns are already caught up. Only a
            // newly completed answer can create a badge, in the same commit.
            if(db.getVersion()==2){
                db.beginTransaction();
                try{
                    db.execSQL("ALTER TABLE turns ADD COLUMN unread INTEGER NOT NULL DEFAULT 0");
                    db.execSQL("CREATE INDEX unread_replies ON turns(room,provider,owner,seq) WHERE unread=1");
                    db.setVersion(3);
                    db.setTransactionSuccessful();
                }finally{db.endTransaction();}
            }
            // Room identity is independent of visible messages and provider history.
            // A downgraded client can still append ordinary turns, but cannot
            // silently replace a coordinator with an ordinary or agent turn.
            if(db.getVersion()==3){
                db.beginTransaction();
                try{
                    db.execSQL("ALTER TABLE turns ADD COLUMN super_genie INTEGER NOT NULL DEFAULT 0 "+
                        "CHECK(super_genie=0 OR (super_genie=1 AND provider='chatgpt' AND work_sources IS NULL))");
                    db.execSQL("CREATE TRIGGER room_mode BEFORE INSERT ON turns WHEN EXISTS ("+
                        "SELECT 1 FROM turns WHERE seq=(SELECT min(seq) FROM turns WHERE room=NEW.room) AND "+
                        "(super_genie<>NEW.super_genie OR (super_genie=1 AND owner<>NEW.owner))) "+
                        "BEGIN SELECT RAISE(ABORT,'room mode'); END");
                    db.setVersion(4);
                    db.setTransactionSuccessful();
                }finally{db.endTransaction();}
            }
            db.execSQL("UPDATE turns SET status='uncertain',error='uncertain' WHERE status='pending'");
        } catch(RuntimeException e){db.close();throw e;}
    }
    private String one(String query,String... args){
        try(Cursor c=db.rawQuery(query,args)){return c.moveToFirst()&&!c.isNull(0)?c.getString(0):"";}
    }
    String setting(String key){return one("SELECT value FROM policy WHERE name=?",key);}
    void setting(String key,String value){db.execSQL("INSERT OR REPLACE INTO policy VALUES (?,?)",new Object[]{key,value});}
    boolean pending(String room){return !one("SELECT id FROM turns WHERE room=? AND status='pending'",room).isEmpty();}
    JSONArray rooms() throws Exception {return rooms(java.util.Collections.emptyMap());}
    JSONArray rooms(Map<String,String> accounts) throws Exception {
        JSONArray result=new JSONArray();
        String sql="SELECT t.room,coalesce(nullif(substr(first.body,1,65),''),'📎'),t.provider,coalesce(t.received,t.sent),t.status,t.owner,"+
            "CASE WHEN t.reply IS NULL AND t.status!='pending' AND t.body='' THEN t.extras END,first.super_genie "+
            "FROM (SELECT min(seq) AS lo,max(seq) AS hi FROM turns GROUP BY room) r "+
            "JOIN turns first ON first.seq=r.lo JOIN turns t ON t.seq=r.hi ORDER BY 4 DESC,t.seq DESC LIMIT 256";
        try(Cursor c=db.rawQuery(sql,null)){
            while(c.moveToNext()){
                boolean coordinator=c.getInt(7)==1;
                if(coordinator&&!c.getString(5).equals(accounts.get("chatgpt")))continue;
                JSONObject row=new JSONObject().put("id",c.getString(0)).put("title",c.getString(1).replaceAll("\\s+"," "))
                    .put("provider",c.getString(2)).put("at",c.getLong(3)).put("pending",c.getString(4).equals("pending"));
                if(coordinator)row.put("superGenie",true);
                // Only an unanswered, voice-only turn can be the current note.
                // Do not export names, paths, or other local transcript extras.
                if(!c.isNull(6)&&c.getString(5).equals(accounts.get(c.getString(2)))){
                    JSONArray media=new JSONObject(c.getString(6)).optJSONArray("media");
                    JSONObject note=media!=null&&media.length()==1?media.optJSONObject(0):null;
                    if(note!=null&&note.optLong("recordingSeconds")>0)row.put("recordingSeconds",note.optLong("recordingSeconds"));
                }
                result.put(row);
            }
        }
        return result;
    }
    // The latest turn of the original provider owns the badge. Switching to
    // a different provider in the same room must not move the return target.
    JSONArray workLinks(String chatOwner,String codexOwner,JSONArray known) throws Exception {
        java.util.HashSet<String> seen=new java.util.HashSet<>();
        if(known!=null)for(int i=0;i<Math.min(known.length(),256);i++)seen.add(known.optString(i));
        JSONArray links=new JSONArray();
        String sql="SELECT t.room,t.provider,t.status,coalesce(t.received,t.sent),w.work_sources FROM turns w "+
            "JOIN turns t ON t.seq=(SELECT max(s.seq) FROM turns s WHERE s.room=w.room AND s.provider=w.provider) "+
            "WHERE w.work_sources IS NOT NULL AND ((w.provider='chatgpt' AND w.owner=?) OR (w.provider='codex' AND w.owner=?)) "+
            "ORDER BY t.seq DESC LIMIT 256";
        try(Cursor c=db.rawQuery(sql,new String[]{chatOwner,codexOwner})){
            while(c.moveToNext()){
                String room=c.getString(0);
                JSONObject entry=new JSONObject().put("room",room).put("provider",c.getString(1))
                    .put("status",c.getString(2)).put("at",c.getLong(3));
                if(!seen.contains(room))entry.put("sources",new JSONArray(c.getString(4)));
                links.put(entry);
            }
        }
        return links;
    }
    // One high-water ID per provider. A room may contain different providers
    // and the signed-in accounts may change while the inbox menu is open.
    JSONObject badges(Map<String,String> accounts) throws Exception {
        JSONObject result=new JSONObject();
        String sql="SELECT t.room,t.provider,t.owner,t.id,r.n FROM (SELECT max(seq) AS hi,count(*) AS n FROM turns WHERE unread=1 GROUP BY room,provider,owner) r JOIN turns t ON t.seq=r.hi";
        try(Cursor c=db.rawQuery(sql,null)){
            while(c.moveToNext()){
                if(!c.getString(2).equals(accounts.get(c.getString(1))))continue;
                String room=c.getString(0);
                JSONObject badge=result.optJSONObject(room);
                if(badge==null){
                    badge=new JSONObject().put("through",new JSONArray());
                    result.put(room,badge);
                }
                badge.put("count",badge.optInt("count")+c.getInt(4));
                badge.getJSONArray("through").put(c.getString(3));
            }
        }
        return result;
    }
    void forgetWindow(){offered.clear();history.clear();offeredRoom="";}
    void suspendWindow(){suspended=true;}
    // Scrolling clears only the exact answers displayed. An explicit bulk
    // action can also clear older answers, up to the ID in that inbox row.
    boolean readReplies(JSONArray entries,Map<String,String> accounts,boolean bulk) throws Exception {
        if(entries.length()<1||entries.length()>(bulk?256*3:80))throw new IOException("invalid");
        boolean matched=true;
        db.beginTransaction();
        try{
            String first=entries.getJSONObject(0).getString("room");
            for(int i=0;i<entries.length();i++){
                JSONObject entry=entries.getJSONObject(i);
                String room=entry.getString("room"),id=entry.getString("id");
                if((!bulk&&!first.equals(room))||!LOCAL_ID.matcher(room).matches()||!LOCAL_ID.matcher(id).matches())throw new IOException("invalid");
                if(!bulk&&(suspended||!room.equals(offeredRoom)||!offered.contains(id)&&!history.contains(id))){matched=false;continue;}
                try(Cursor c=db.rawQuery("SELECT provider,owner,seq FROM turns WHERE room=? AND id=? AND status='done' AND reply IS NOT NULL",new String[]{room,id})){
                    if(!c.moveToFirst()||!c.getString(1).equals(accounts.get(c.getString(0)))){matched=false;continue;}
                    if(bulk)db.execSQL("UPDATE turns SET unread=0 WHERE room=? AND provider=? AND owner=? AND unread=1 AND seq<=?",
                        new Object[]{room,c.getString(0),c.getString(1),c.getLong(2)});
                    else db.execSQL("UPDATE turns SET unread=0 WHERE room=? AND id=? AND unread=1",new Object[]{room,id});
                }
            }
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
        return matched;
    }
    JSONObject thread(String room) throws Exception {return thread(room,java.util.Collections.emptyMap());}
    JSONObject thread(String room,Map<String,String> accounts) throws Exception {
        return thread(room,accounts,null,false,null);
    }
    JSONObject thread(String room,Map<String,String> accounts,String cursor,boolean older,JSONArray retained) throws Exception {
        if(!room.equals(offeredRoom))forgetWindow();
        boolean coordinator=superGenie(room);
        if(coordinator)checkOwner(room,"chatgpt",accounts.getOrDefault("chatgpt",""));
        boolean page=cursor!=null,descending=!page||older;
        String range="";
        String[] args={room};
        if(page){
            String pivot=one("SELECT seq FROM turns WHERE room=? AND id=?",room,cursor);
            if(pivot.isEmpty())throw new IOException("invalid");
            range=older?" AND seq<?":" AND seq>?";
            args=new String[]{room,pivot};
        }
        // Retention cannot authorize an ID that was never offered. A live
        // refresh during backscroll must not invalidate the displayed page.
        HashSet<String> keep=new HashSet<>(),exported=new HashSet<>();
        if(retained!=null)for(int i=0;i<Math.min(retained.length(),80);i++){
            String id=retained.optString(i);
            if(history.contains(id)||offered.contains(id))keep.add(id);
        }
        ArrayDeque<JSONObject> items=new ArrayDeque<>();
        int chars=0;
        String query="SELECT id,provider,body,sent,status,error,reply,received,extras,unread,owner,seq FROM turns WHERE room=?"+
            range+" ORDER BY seq "+(descending?"DESC":"ASC")+(page?" LIMIT 24":" LIMIT 80");
        String first="",last="",lo="",hi="";
        try(Cursor c=db.rawQuery(query,args)){
            while(c.moveToNext()){
                String id=c.getString(0),k=c.getString(1),text=c.getString(2),answer=c.getString(6);
                String extras=c.getString(8);
                chars+=text.length()+(answer==null?0:answer.length())+(extras==null?0:extras.length());
                if(!items.isEmpty()&&chars>(page?120000:450000))break;
                if(descending||items.isEmpty()){first=id;lo=c.getString(11);}
                if(!descending||items.isEmpty()){last=id;hi=c.getString(11);}
                JSONObject reply=null;
                if(answer!=null){
                    boolean unread=c.getInt(9)==1&&c.getString(10).equals(accounts.get(k));
                    if(unread)exported.add(id);
                    reply=new JSONObject().put("id","a-"+id).put("provider",k).put("mine",false)
                        .put("unread",unread).put("text",answer).put("at",c.getLong(7)).put("status","done");
                }
                JSONObject mine=new JSONObject().put("id",id).put("provider",k).put("mine",true)
                    .put("text",text).put("at",c.getLong(3)).put("status",c.getString(4)).put("error",c.getString(5));
                if(extras!=null)mine.put("extras",new JSONObject(extras));
                if(descending){if(reply!=null)items.addFirst(reply);items.addFirst(mine);}
                else{items.addLast(mine);if(reply!=null)items.addLast(reply);}
            }
        }
        if(items.isEmpty())throw new IOException(page?"invalid":"unknown-room");
        JSONObject result=new JSONObject().put("messages",new JSONArray(items)).put("pending",pending(room));
        if(coordinator)result.put("superGenie",true);
        if(!one("SELECT id FROM turns WHERE room=? AND seq<? LIMIT 1",room,lo).isEmpty())result.put("before",first);
        if(page&&!one("SELECT id FROM turns WHERE room=? AND seq>? LIMIT 1",room,hi).isEmpty())result.put("after",last);
        offeredRoom=room;suspended=false;
        history.clear();history.addAll(keep);
        if(page)history.addAll(exported);
        else{offered.clear();offered.addAll(exported);}
        return result;
    }
    boolean superGenie(String room){
        return "1".equals(one("SELECT super_genie FROM turns WHERE room=? ORDER BY seq LIMIT 1",room));
    }
    void ordinaryOnly(String room)throws IOException{
        if(superGenie(room))throw new IOException("unsupported");
    }
    void checkMode(String room,String provider,String owner,boolean coordinator)throws IOException{
        if(coordinator&&!"chatgpt".equals(provider))throw new IOException("unsupported");
        try(Cursor c=db.rawQuery("SELECT super_genie,owner FROM turns WHERE room=? ORDER BY seq LIMIT 1",new String[]{room})){
            if(!c.moveToFirst())return;
            if((c.getInt(0)==1)!=coordinator)throw new IOException("invalid");
            if(coordinator&&!c.getString(1).equals(owner))throw new IOException("account");
        }
    }
    void checkOwner(String room,String provider,String owner)throws IOException{
        if(owner.isEmpty())throw new IOException("signin");
        if(!one("SELECT id FROM turns WHERE room=? AND provider=? AND owner<>? LIMIT 1",room,provider,owner).isEmpty())
            throw new IOException("account");
    }
    boolean duplicate(String room,String id,String k,String text)throws IOException{
        try(Cursor c=db.rawQuery("SELECT room,provider,body FROM turns WHERE id=?",new String[]{id})){
            if(!c.moveToFirst())return false;
            if(!room.equals(c.getString(0))||!k.equals(c.getString(1))||!text.equals(c.getString(2)))throw new IOException("invalid");
            return true;
        }
    }
    String begin(String room,String id,String k,String owner,String text)throws Exception{
        return begin(room,id,k,owner,text,null);
    }
    String begin(String room,String id,String k,String owner,String text,String extras)throws Exception{
        return begin(room,id,k,owner,text,extras,false);
    }
    String begin(String room,String id,String k,String owner,String text,String extras,boolean agent)throws Exception{
        return begin(room,id,k,owner,text,extras,agent,null);
    }
    String begin(String room,String id,String k,String owner,String text,String extras,boolean agent,JSONArray sources)throws Exception{
        return begin(room,id,k,owner,text,extras,agent,sources,false);
    }
    String begin(String room,String id,String k,String owner,String text,String extras,boolean agent,JSONArray sources,boolean coordinator)throws Exception{
        checkMode(room,k,owner,coordinator);
        if(coordinator&&(agent||sources!=null))throw new IOException("unsupported");
        if(sources!=null){
            if((!"chatgpt".equals(k)&&!"codex".equals(k))||sources.length()<1||sources.length()>256)
                throw new IOException("invalid");
            for(int i=0;i<sources.length();i++)
                if(!(sources.get(i) instanceof String)||!WORK_SOURCE.matcher(sources.getString(i)).matches())throw new IOException("invalid");
            if(!one("SELECT id FROM turns WHERE room=? AND work_sources IS NOT NULL",room).isEmpty())throw new IOException("invalid");
        }
        if(owner.isEmpty())throw new IOException("signin");
        if(extras!=null&&extras.length()>128000)throw new IOException("media-size");
        if(pending(room))throw new IOException("busy");
        if(one("SELECT id FROM turns WHERE room=? LIMIT 1",room).isEmpty()&&
            Integer.parseInt(one("SELECT count(DISTINCT room) FROM turns"))>=256)throw new IOException("room-limit");
        checkOwner(room,k,owner);
        String handle=one("SELECT handle FROM turns WHERE room=? AND provider=? AND owner=? AND status='done' AND "+
            (agent?"handle LIKE 'agent:%'":"handle NOT LIKE 'agent:%'")+" ORDER BY seq DESC LIMIT 1",room,k,owner);
        db.execSQL("INSERT INTO turns(id,room,provider,owner,body,sent,status,extras,work_sources,super_genie) VALUES(?,?,?,?,?,?,'pending',?,?,?)",
            new Object[]{id,room,k,owner,text,System.currentTimeMillis(),extras,sources==null?null:sources.toString(),coordinator?1:0});
        return handle;
    }
    JSONArray history(String room,String owner,String message)throws Exception{
        if(superGenie(room))checkOwner(room,"chatgpt",owner);
        ArrayDeque<JSONObject> input=new ArrayDeque<>();
        int chars=message.length();
        try(Cursor c=db.rawQuery("SELECT body,reply FROM turns WHERE room=? AND owner=? AND provider='chatgpt' AND status='done' ORDER BY seq DESC LIMIT 40",new String[]{room,owner})){
            while(c.moveToNext()){
                String q=c.getString(0),a=c.getString(1);
                if(q.isEmpty())q="[Previous attachment omitted]";
                chars+=q.length()+a.length();
                if(chars>120000)break;
                input.addFirst(new JSONObject().put("role","assistant").put("content",a));
                input.addFirst(new JSONObject().put("role","user").put("content",q));
            }
        }
        return new JSONArray(input).put(new JSONObject().put("role","user").put("content",message));
    }
    // Only these fixed reasons may identify a reply we could not safely read.
    // The provider may already have processed the request.
    static boolean uncertain(String error){
        switch(error){
            case "uncertain":case "reply-cutoff":case "reply-format":
            case "reply-media":case "reply-encoding":case "reply-json":case "reply-fields":case "reply-size":
                return true;
            default:return false;
        }
    }
    void recordSteps(String id,JSONObject extras){
        String value=extras.toString();
        if(value.length()<=160000)db.execSQL("UPDATE turns SET extras=? WHERE id=? AND status='pending' AND super_genie=0",new Object[]{value,id});
    }
    void finish(String id,String answer,String handle,String error){
        String status=error.isEmpty()?"done":uncertain(error)?"uncertain":"cancelled".equals(error)?"cancelled":"failed";
        int unread=error.isEmpty()&&answer!=null&&!answer.trim().isEmpty()?1:0;
        db.execSQL("UPDATE turns SET reply=?,handle=?,received=?,status=?,error=?,unread=? WHERE id=? AND status='pending'",
            new Object[]{error.isEmpty()?answer:null,error.isEmpty()?handle:null,System.currentTimeMillis(),status,error,unread,id});
    }
    void delete(String room)throws IOException{
        if(pending(room))throw new IOException("busy");
        db.delete("turns","room=?",new String[]{room});
    }
    public void close(){db.close();}
}
