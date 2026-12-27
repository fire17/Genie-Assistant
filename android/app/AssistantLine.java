package io.akeyo.genie.qa;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import java.io.IOException;
import java.util.function.BooleanSupplier;
import okhttp3.Request;

/** The Android assistant only. Resolve once, before opening a socket or releasing
 * buffered audio. No WebView bridge, background login, replay or route changes. */
final class AssistantLine {
    // Do not create a PhoneConversations instance: opening a second owner of
    // that store would reconcile in-flight chat sends as interrupted.
    private static boolean approved(Context context,String owner) {
        File db=new File(context.getNoBackupFilesDir(),"provider-rooms.db");
        if(owner==null||owner.isEmpty()||!db.isFile())return false;
        try(SQLiteDatabase ro=SQLiteDatabase.openDatabase(db.getPath(),null,SQLiteDatabase.OPEN_READONLY);
            Cursor row=ro.rawQuery("SELECT value FROM policy WHERE name=?",new String[]{PhoneProviders.LIMIT})){
            return row.moveToFirst()&&owner.equals(row.getString(0));
        }
    }
    static Request direct(Context context,BooleanSupplier active) throws IOException {
        if(!active.getAsBoolean())throw new IOException("cancelled");
        // The plan login can open a session yet fail to process a committed
        // turn. Prefer the signed-in Codex subscription used by the direct
        // voice bench. Only an absent binding yields to the approved plan.
        Request r=PhoneCodex.lineRequest(context,active);
        String source="line_codex";
        if(r==null && active.getAsBoolean()){
            r=PhoneChatGPT.lineRequest(context,active,owner->approved(context,owner));
            source="line_chatgpt";
        }
        if(!active.getAsBoolean())throw new IOException("cancelled");
        if(r==null)return null;
        if(!"https://api.openai.com/v1/realtime?model=gpt-realtime-2.1".equals(r.url().toString()))
            throw new IOException("unsafe");
        DebugStory.event(source);
        return r;
    }
}
