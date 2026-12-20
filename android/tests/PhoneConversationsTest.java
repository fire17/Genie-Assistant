package io.akeyo.genie.qa;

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
    public static void main(String[] args)throws Exception{
        File dir=new File(".");
        Map<String,String> owners=new HashMap<>();
        owners.put("codex",PHONE);owners.put("chatgpt",OTHER);
        SQLiteDatabase legacy=SQLiteDatabase.openOrCreateDatabase(new File("provider-rooms.db"),null);
        legacy.execSQL("CREATE TABLE turns(seq INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,room TEXT NOT NULL,provider TEXT NOT NULL,owner TEXT NOT NULL,body TEXT NOT NULL,sent INTEGER NOT NULL,reply TEXT,received INTEGER,status TEXT NOT NULL,error TEXT,handle TEXT,extras TEXT,work_sources TEXT)");
        legacy.execSQL("INSERT INTO turns(id,room,provider,owner,body,sent,reply,status) VALUES(?,?,?,?,'Question',1,'Old reply','done')",id(0),ROOM,"codex",PHONE);
        legacy.setVersion(2);legacy.close();
        try(PhoneConversations s=new PhoneConversations(dir)){
            assert s.badges(owners).length()==0;
            assert !s.thread(ROOM,owners).getJSONArray("messages").getJSONObject(1).getBoolean("unread");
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
        System.out.println("Provider unread migration, window, paging, restart, account, race and deletion passed.");
    }
}
