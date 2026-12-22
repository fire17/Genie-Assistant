"""Exercise the real PhoneConversations store with a desktop JVM and temporary SQLite.

Uses the existing verified JSON dependency from cache. Only --ci permits a download.
"""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
deps = runpy.run_path(str(ROOT / "test-friend-native.py"))

# Use the same JSON line protocol as the FriendLink SQLite test adapter.
CURSOR = """
package android.database;
import org.json.JSONArray;
public class Cursor implements AutoCloseable {
    final JSONArray rows;
    int index=-1;
    public Cursor(JSONArray rows){this.rows=rows;}
    public boolean moveToNext(){return ++index<rows.length();}
    public boolean moveToFirst(){index=-1;return moveToNext();}
    public boolean isNull(int i){return rows.getJSONArray(index).isNull(i);}
    public String getString(int i){return rows.getJSONArray(index).optString(i,null);}
    public long getLong(int i){return rows.getJSONArray(index).optLong(i,0);}
    public int getInt(int i){return rows.getJSONArray(index).optInt(i,0);}
    public void close(){}
}
"""
DATABASE = """
package android.database.sqlite;
import java.io.*;
import android.database.Cursor;
import org.json.JSONArray;
public class SQLiteDatabase {
    private final Process child;
    private final BufferedReader reader;
    private final PrintWriter writer;
    private boolean commit;
    public static SQLiteDatabase openOrCreateDatabase(File file,Object factory){
        try{return new SQLiteDatabase(file);}catch(IOException e){throw new RuntimeException(e);}
    }
    private SQLiteDatabase(File file)throws IOException{
        child=new ProcessBuilder(System.getProperty("python"),System.getProperty("fixture"),"--sql",file.getName())
            .redirectError(ProcessBuilder.Redirect.INHERIT).start();
        reader=new BufferedReader(new InputStreamReader(child.getInputStream(),"UTF-8"));
        writer=new PrintWriter(new OutputStreamWriter(child.getOutputStream(),"UTF-8"),true);
    }
    private JSONArray execute(String sql,Object[] args){
        writer.println(new JSONArray().put(sql).put(args==null?new JSONArray():new JSONArray(args)));
        try{
            JSONArray result=new JSONArray(reader.readLine());
            if(result.length()!=2)throw new IllegalStateException(result.getString(0));
            return result;
        }catch(IOException e){throw new RuntimeException(e);}
    }
    public void execSQL(String sql,Object... args){execute(sql,args);}
    public Cursor rawQuery(String sql,String[] args){return new Cursor(execute(sql,args).getJSONArray(1));}
    public int delete(String table,String where,String[] args){
        return execute("DELETE FROM "+table+" WHERE "+where,args).getInt(0);
    }
    public void beginTransaction(){execSQL("BEGIN");commit=false;}
    public void setTransactionSuccessful(){commit=true;}
    public void endTransaction(){execSQL(commit?"COMMIT":"ROLLBACK");}
    public void setMaximumSize(long size){}
    public int getVersion(){return execute("PRAGMA user_version",null).getJSONArray(1).getJSONArray(0).getInt(0);}
    public void setVersion(int v){execSQL("PRAGMA user_version="+v);}
    public void close(){
        writer.close();
        try{
            if(child.waitFor()!=0)throw new IllegalStateException();
            reader.close();
        }catch(Exception e){throw new RuntimeException(e);}
    }
}
"""


def run(folder):
    jar = deps["dependency"](deps["DESKTOP"][1], folder, "--ci" in sys.argv)
    for name, text in (("Cursor", CURSOR), ("SQLiteDatabase", DATABASE)):
        (folder / (name + ".java")).write_text(text, encoding="utf8")
    sources = [folder / "Cursor.java", folder / "SQLiteDatabase.java",
               ROOT / "app/PhoneConversations.java", ROOT / "app/SuperGenie.java", ROOT / "tests/PhoneConversationsTest.java"]
    subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", jar, "-d", folder, *sources],
                   check=True, timeout=30)
    command = ["java", "-ea", "-Dpython=" + sys.executable, "-Dfixture=" + str(Path(__file__).resolve()),
               "-cp", os.pathsep.join((jar, str(folder))), "io.akeyo.genie.qa.PhoneConversationsTest"]
    subprocess.run(command, cwd=folder, check=True, timeout=35)
    # Exercise downgrade and re-upgrade on a separate empty database.
    isolated = folder / "round-trip"
    isolated.mkdir()
    subprocess.run([*command, "round-trip"], cwd=isolated, check=True, timeout=35)


if sys.argv[1:] == ["--sql", "provider-rooms.db"]:
    # A file-backed connection exercises real close/reopen, including PRAGMA
    # user_version. SQL and arguments only come from the local test process.
    import json
    import sqlite3
    db = sqlite3.connect("provider-rooms.db", isolation_level=None)
    for line in sys.stdin:
        sql, args = json.loads(line)
        try:
            cursor = db.execute(sql, args)
            print(json.dumps([cursor.rowcount, cursor.fetchall()]), flush=True)
        except sqlite3.Error as error:
            print(json.dumps([str(error)]), flush=True)
    db.close()
else:
    with tempfile.TemporaryDirectory(prefix="provider-unread-") as tmp:
        run(Path(tmp))
