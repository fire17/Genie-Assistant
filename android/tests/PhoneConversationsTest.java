package io.akeyo.genie.qa;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

public final class PhoneConversationsTest {
    private static final String PHONE="synthetic-one",OTHER="synthetic-two";
    private static final String ROOM=id(800),SECOND=id(900);

    private static String id(int n){return String.format("%032x",n);}
    private static JSONArray read(String room,int n){
        return new JSONArray().put(new JSONObject().put("room",room).put("id",id(n)));
    }
    private static void add(PhoneConversations s,int n)throws Exception{
        s.begin(ROOM,id(n),"codex",PHONE,"Question");
        s.finish(id(n),"Answer","private-handle","");
    }
    // Build 164 (a312a4a) used schema 2. Keep its explicit column lists
    // independent of the current store, including when it sees schema 4.
    private static SQLiteDatabase schema164(){
        SQLiteDatabase db=SQLiteDatabase.openOrCreateDatabase(new File("provider-rooms.db"),null);
        db.execSQL("CREATE TABLE turns(seq INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,room TEXT NOT NULL,provider TEXT NOT NULL,owner TEXT NOT NULL,body TEXT NOT NULL,sent INTEGER NOT NULL,reply TEXT,received INTEGER,status TEXT NOT NULL,error TEXT,handle TEXT,extras TEXT,work_sources TEXT)");
        db.execSQL("CREATE INDEX by_room ON turns(room,seq)");
        db.execSQL("CREATE UNIQUE INDEX work_room ON turns(room) WHERE work_sources IS NOT NULL");
        db.execSQL("CREATE TABLE policy(name TEXT PRIMARY KEY,value TEXT NOT NULL)");
        db.setVersion(2);
        return db;
    }
    private static void write164(SQLiteDatabase db,int n){
        db.execSQL("INSERT INTO turns(id,room,provider,owner,body,sent,status,extras,work_sources) VALUES(?,?,?,?,?,?,'pending',?,?)",
            id(n),ROOM,"codex",PHONE,"Question "+n,n*10,new JSONObject().put("number",n).toString(),
            n==1?new JSONArray().put(id(1)+id(2)).toString():null);
        db.execSQL("UPDATE turns SET reply=?,handle=?,received=?,status=?,error=? WHERE id=? AND status='pending'",
            "Answer "+n,"resume-"+n,n*10+1,"done","",id(n));
    }
    private static void roundTrip(File dir,Map<String,String> owners)throws Exception{
        SQLiteDatabase old=schema164();
        try{
            old.execSQL("INSERT INTO policy VALUES (?,?)","example","preserved");
            write164(old,1);
        }finally{old.close();}
        try(PhoneConversations current=new PhoneConversations(dir)){
            assert current.badges(owners).length()==0;
            for(int n=2;n<=3;n++){
                String handle=current.begin(ROOM,id(n),"codex",PHONE,"Question "+n);
                assert handle.equals("resume-"+(n-1));
                current.finish(id(n),"Answer "+n,"resume-"+n,"");
            }
            current.thread(ROOM,owners);
            assert current.readReplies(read(ROOM,2),owners,false);
            assert current.badges(owners).getJSONObject(ROOM).getInt("count")==1;
        }
        // The old client only migrates versions 0 and 1. Its ordinary
        // reads and writes must work without resetting user_version.
        old=SQLiteDatabase.openOrCreateDatabase(new File(dir,"provider-rooms.db"),null);
        try{
            assert old.getVersion()==4;
            write164(old,4);
            try(Cursor rows=old.rawQuery("SELECT id,provider,body,sent,status,error,reply,received,extras FROM turns WHERE room=? ORDER BY seq DESC LIMIT 80",new String[]{ROOM})){
                for(int n=4;n>=1;n--){
                    assert rows.moveToNext()&&rows.getString(0).equals(id(n));
                    assert rows.getString(2).equals("Question "+n)&&rows.getString(6).equals("Answer "+n);
                    assert rows.getString(4).equals("done");
                }
                assert !rows.moveToNext();
            }
        }finally{old.close();}
        try(PhoneConversations current=new PhoneConversations(dir)){
            JSONArray messages=current.thread(ROOM,owners).getJSONArray("messages");
            assert messages.length()==8;
            for(int n=1;n<=4;n++){
                JSONObject q=messages.getJSONObject(2*n-2),a=messages.getJSONObject(2*n-1);
                assert q.getString("id").equals(id(n))&&q.getString("text").equals("Question "+n);
                assert a.getString("id").equals("a-"+id(n))&&a.getString("text").equals("Answer "+n);
                assert a.getBoolean("unread")==(n==3);
                if(n==1||n==4){
                    assert q.getJSONObject("extras").getInt("number")==n;
                    assert q.getLong("at")==n*10&&a.getLong("at")==n*10+1;
                }
            }
            JSONObject badge=current.badges(owners).getJSONObject(ROOM);
            assert badge.getInt("count")==1&&badge.getJSONArray("through").getString(0).equals(id(3));
            assert current.setting("example").equals("preserved");
            assert current.workLinks(OTHER,PHONE,null).getJSONObject(0).getJSONArray("sources").getString(0).equals(id(1)+id(2));
            String handle=current.begin(ROOM,id(5),"codex",PHONE,"Question 5");
            assert handle.equals("resume-4");
            current.finish(id(5),"Answer 5","resume-5","");
            assert current.badges(owners).getJSONObject(ROOM).getInt("count")==2;
        }
        System.out.println("Build 164 SQL → current store → 164 SQL → current store preserved transcript and unread state.");
    }
    interface Action {void run()throws Exception;}
    private static void rejects(String code,Action action)throws Exception{
        try{action.run();throw new AssertionError("Expected "+code);}
        catch(IOException e){assert code.equals(e.getMessage()):e.getMessage();}
    }
    private static void coordinator(File dir,Map<String,String> owners)throws Exception{
        String chat="chatgpt",room=id(1700),question="Coordinate a picnic";
        JSONObject request=new JSONObject().put("provider",chat).put("text","Start SuperGenie");
        assert !SuperGenie.requested(request);
        rejects("invalid",()->SuperGenie.requested(request.put("superGenie","true")));
        assert SuperGenie.requested(request.put("superGenie",true));
        rejects("unsupported",()->SuperGenie.requested(request.put("agent",true)));
        rejects("unsupported",()->SuperGenie.requested(request.put("agent","false")));
        assert SuperGenie.requested(request.put("agent",false).put("model","sample"));
        for(String name:new String[]{"workSources","workProvider","workspace","tools"}){
            rejects("unsupported",()->SuperGenie.requested(request.put(name,new JSONArray())));
            request.remove(name);
        }
        rejects("unsupported",()->SuperGenie.requested(request.put("provider","codex")));
        String policy=SuperGenie.outbound(new JSONArray()).getJSONObject(0).getString("content");
        assert policy.contains("UNSENT")&&policy.contains("SG1");
        try(PhoneConversations s=new PhoneConversations(dir)){
            rejects("invalid",()->s.checkMode(ROOM,chat,OTHER,true));
            rejects("unsupported",()->s.begin(room,id(1701),"codex",PHONE,question,null,false,null,true));
            rejects("unsupported",()->s.begin(room,id(1701),chat,OTHER,question,null,true,null,true));
            rejects("unsupported",()->s.begin(room,id(1701),chat,OTHER,question,null,false,new JSONArray().put(id(1)+id(2)),true));
            assert !s.superGenie(room);
            for(int n=1;n<=85;n++){
                String turn=id(1700+n),body=n==1?question:"Message "+n;
                s.begin(room,turn,chat,OTHER,body,null,false,null,true);
                if(n==1){
                    assert s.superGenie(room)&&s.duplicate(room,turn,chat,body);
                    rejects("account",()->s.checkMode(room,chat,PHONE,true));
                    rejects("invalid",()->s.checkMode(room,chat,OTHER,false));
                    rejects("unsupported",()->s.ordinaryOnly(room));
                    s.recordSteps(turn,new JSONObject().put("agent",true));
                }
                s.finish(turn,"Answer "+n,null,"");
            }
            assert !s.superGenie(ROOM);
        }
        try(PhoneConversations s=new PhoneConversations(dir)){
            JSONObject card=s.rooms(owners).getJSONObject(0);
            assert room.equals(card.getString("id"))&&card.getBoolean("superGenie")&&question.equals(card.getString("title"));
            JSONObject thread=s.thread(room,owners);
            assert thread.getBoolean("superGenie")&&!thread.toString().contains(question);
            JSONObject first=s.thread(room,owners,thread.getString("before"),true,null);
            assert first.getBoolean("superGenie")&&!first.toString().contains(policy);
            JSONObject mine=first.getJSONArray("messages").getJSONObject(0);
            assert question.equals(mine.getString("text"))&&!mine.has("extras");
            JSONArray history=s.history(room,OTHER,"Next");
            assert history.length()==81&&!history.toString().contains(question);
            for(int i=0;i<2;i++){
                JSONArray wire=SuperGenie.outbound(history);
                assert wire.length()==82&&wire.getJSONObject(0).getString("content").equals(policy);
                assert wire.getJSONObject(81).getString("content").equals("Next");
            }
            assert !history.toString().contains(policy)&&!s.rooms(owners).toString().contains(policy);
            assert !s.history(ROOM,OTHER,"Next").toString().contains(policy);
            assert s.workLinks(OTHER,PHONE,null).length()==0;
            Map<String,String> changed=new HashMap<>(owners);changed.put(chat,PHONE);
            assert !s.rooms(changed).toString().contains(room);
            rejects("account",()->s.thread(room,changed));
            rejects("account",()->s.history(room,PHONE,"Next"));
            rejects("invalid",()->s.begin(room,id(1801),chat,OTHER,"Next"));
            rejects("invalid",()->s.begin(room,id(1801),"codex",PHONE,"Switch"));
            rejects("account",()->s.begin(room,id(1801),chat,PHONE,"Next",null,false,null,true));
            s.delete(room);
            s.begin(room,id(1801),chat,OTHER,"Start SuperGenie");
            assert !s.thread(room,owners).has("superGenie");
            s.finish(id(1801),"Ordinary",null,"");
            s.delete(room);
        }
        System.out.println("Coordinator mode, history bounds, owner and workspace isolation passed.");
    }
    public static void main(String[] args)throws Exception{
        File dir=new File(".");
        Map<String,String> owners=new HashMap<>();
        owners.put("codex",PHONE);owners.put("chatgpt",OTHER);
        if(args.length==1&&args[0].equals("round-trip")){roundTrip(dir,owners);return;}
        SQLiteDatabase legacy=schema164();
        legacy.execSQL("INSERT INTO turns(id,room,provider,owner,body,sent,reply,status) VALUES(?,?,?,?,'Question',1,'Old reply','done')",id(0),ROOM,"codex",PHONE);
        legacy.close();
        try(PhoneConversations s=new PhoneConversations(dir)){
            assert s.badges(owners).length()==0;
            assert !s.thread(ROOM,owners).getJSONArray("messages").getJSONObject(1).getBoolean("unread");
            JSONObject note=new JSONObject().put("recordingSeconds",10).put("name","Voice.webm");
            String extras=new JSONObject().put("media",new JSONArray().put(note)).toString();
            s.begin(SECOND,id(601),"codex",PHONE,"",extras);
            assert !s.rooms(owners).getJSONObject(0).has("recordingSeconds");
            s.finish(id(601),null,null,"cancelled");
            JSONObject preview=s.rooms(owners).getJSONObject(0);
            assert preview.getLong("recordingSeconds")==10&&!preview.toString().contains("webm");
            assert !s.rooms().getJSONObject(0).has("recordingSeconds");
            s.begin(SECOND,id(602),"codex",PHONE,"",extras);
            s.finish(id(602),"Reply",null,"");
            assert !s.rooms(owners).getJSONObject(0).has("recordingSeconds");
            s.delete(SECOND);
            int serial=1000;
            for(String error:new String[]{"cancelled","uncertain","reply-cutoff","offline",""}){
                String turn=id(serial++);
                s.begin(ROOM,turn,"codex",PHONE,"Question");
                s.finish(turn,"   ",null,error);
            }
            assert s.badges(owners).length()==0;
            for(int n=1;n<=85;n++)add(s,n);
            s.finish(id(85),"Duplicate","ignored","");
            s.begin(ROOM,id(86),"chatgpt",OTHER,"Private");
            s.finish(id(86),"Answer","handle","");
            s.begin(SECOND,id(87),"codex",PHONE,"Question");
            s.finish(id(87),"Answer","handle","");
            s.begin(SECOND,id(88),"codex",PHONE,"Interrupted");
            JSONObject badges=s.badges(owners);
            assert badges.length()==2;
            assert badges.getJSONObject(ROOM).getInt("count")==86;
            assert badges.getJSONObject(ROOM).getJSONArray("through").length()==2;
            assert badges.getJSONObject(SECOND).getInt("count")==1;
            assert !badges.toString().contains("synthetic")&&!badges.toString().contains("Answer");
            JSONArray window=s.thread(ROOM,owners).getJSONArray("messages");
            assert window.length()==160&&!window.toString().contains("private-handle")&&!window.toString().contains(PHONE);
            assert window.getJSONObject(0).getString("id").equals(id(7));
            assert window.getJSONObject(159).getBoolean("unread");
            assert s.thread(ROOM,owners).getString("before").equals(id(7));
            try{
                s.thread(ROOM,owners,id(87),true,null);
                throw new AssertionError("cursor crossed rooms");
            }catch(IOException expected){assert "invalid".equals(expected.getMessage());}
            JSONObject earlier=s.thread(ROOM,owners,id(7),true,null);
            assert !earlier.has("before")&&earlier.getString("after").equals(id(6));
            JSONArray oldRows=earlier.getJSONArray("messages");
            assert oldRows.getJSONObject(0).getString("id").equals(id(0));
            assert oldRows.getJSONObject(oldRows.length()-1).getString("id").equals("a-"+id(6));
            s.suspendWindow();
            assert !s.readReplies(read(ROOM,6),owners,false);
            s.thread(ROOM,owners,null,false,new JSONArray().put(id(6)));
            assert s.readReplies(read(ROOM,6),owners,false);
            JSONObject later=s.thread(ROOM,owners,id(6),false,null);
            assert later.getJSONArray("messages").length()==48;
            assert later.getString("before").equals(id(7))&&later.getString("after").equals(id(30));
            s.thread(ROOM,owners,null,false,new JSONArray().put(id(1)));
            assert !s.readReplies(read(ROOM,1),owners,false);
            assert !s.readReplies(read(SECOND,85),owners,false);
            assert s.readReplies(read(ROOM,85),owners,false);
            assert s.readReplies(read(ROOM,85),owners,false);
            assert s.badges(owners).getJSONObject(ROOM).getInt("count")==84;
        }
        try(PhoneConversations s=new PhoneConversations(dir)){
            assert !s.pending(SECOND);
            assert s.badges(owners).getJSONObject(ROOM).getInt("count")==84;
            assert s.badges(owners).getJSONObject(SECOND).getInt("count")==1;
            assert !s.readReplies(read(ROOM,84),owners,false);
            s.thread(ROOM,owners);
            s.forgetWindow();
            assert !s.readReplies(read(ROOM,84),owners,false);
            s.thread(ROOM,owners);
            owners.put("codex","another-account");
            assert !s.readReplies(read(ROOM,84),owners,false);
            assert s.badges(owners).getJSONObject(ROOM).getInt("count")==1;
            assert !s.badges(owners).has(SECOND);
            assert !s.thread(SECOND,owners).getJSONArray("messages").getJSONObject(1).getBoolean("unread");
            assert !s.readReplies(read(ROOM,84),owners,false);
            assert !s.readReplies(read(ROOM,84),owners,true);
            owners.put("codex",PHONE);
            s.thread(ROOM,owners);
            try{
                s.readReplies(read(ROOM,84).put(read(SECOND,87).getJSONObject(0)),owners,false);
                throw new AssertionError("mixed-room passive batch accepted");
            }catch(IOException expected){assert "invalid".equals(expected.getMessage());}
            assert s.badges(owners).getJSONObject(ROOM).getInt("count")==84;
            add(s,89);
            assert !s.readReplies(read(ROOM,89),owners,false);
            assert s.readReplies(read(ROOM,84),owners,true);
            assert s.badges(owners).getJSONObject(ROOM).getInt("count")==2;
            assert s.readReplies(read(ROOM,86),owners,true);
            JSONObject remaining=s.badges(owners).getJSONObject(ROOM);
            assert remaining.getInt("count")==1;
            assert remaining.getJSONArray("through").getString(0).equals(id(89));
            s.delete(ROOM);
            assert !s.badges(owners).has(ROOM);
            assert s.badges(owners).getJSONObject(SECOND).getInt("count")==1;
        }
        try(PhoneConversations s=new PhoneConversations(dir)){
            char[] large=new char[240000];java.util.Arrays.fill(large,'X');
            for(int n=1;n<=3;n++){
                s.begin(ROOM,id(n),"codex",PHONE,"Large");
                s.finish(id(n),new String(large),"","");
            }
            assert s.thread(ROOM,owners).getString("before").equals(id(3));
            JSONObject middle=s.thread(ROOM,owners,id(3),true,null);
            assert middle.getJSONArray("messages").length()==2;
            assert middle.getString("before").equals(id(2))&&middle.getString("after").equals(id(2));
            assert !s.thread(ROOM,owners,id(2),false,null).has("after");
        }
        coordinator(dir,owners);
        System.out.println("Provider unread migration, window, paging, restart, account, race and deletion passed.");
    }
}
