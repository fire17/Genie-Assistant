"""Check Android status scope with a disposable JVM and pinned org.json."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os, runpy, subprocess

android = Path(__file__).resolve().parents[1]
helper = runpy.run_path(str(android/'test-friend-native.py'))
with TemporaryDirectory() as out:
    root = Path(out)
    jar = helper['dependency'](helper['DESKTOP'][1], root, True)
    test = root/'TestRoster.java'
    test.write_text('''
package io.akeyo.genie.qa;
import org.json.*;
public class TestRoster {
    static void check(boolean value){if(!value) throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        String own=DeviceRoster.id();
        JSONArray services=new JSONArray();
        for(String service:new String[]{"gmail","unknown","telegram","gmail"}){
            services.put(new JSONObject().put("id",service).put("state","active").put("password","private")
                .put("account",service.equals("telegram")?"Work":"private@example.invalid"));
        }
        JSONObject self=DeviceRoster.report(own,"Android",services).put("primary",false).put("lastSeen",100);
        check(!self.toString().contains("private")&&self.getJSONArray("services").length()==2);
        check(self.getJSONArray("services").getJSONObject(1).getString("account").equals("Work"));
        JSONArray links=new JSONArray();
        for(String kind:new String[]{"mac","iphone","web","android"}){
            links.put(DeviceRoster.report(DeviceRoster.id(),"Personal",services).put("kind",kind).put("lastSeen",100));
        }
        links.put(self);
        String raw=new JSONObject().put("devices",links).toString();
        JSONObject reply=DeviceRoster.validate(raw,own,110);
        check(!reply.getBoolean("primary")&&!reply.toString().contains(own));
        check(reply.getJSONArray("devices").length()==4);
        links.put(self);
        for(String bad:new String[]{raw.replace(own,DeviceRoster.id()),new JSONObject().put("devices",links).toString()}){
            try{DeviceRoster.validate(bad,own,110);throw new AssertionError();}catch(java.io.IOException expected){}
        }
    }
}
''',encoding='utf8')
    subprocess.run(['javac', '--release', '8', '-cp', str(jar), '-d', out, str(test), str(android/'app/DeviceRoster.java'),
                    str(android/'app/MacReset.java'),str(android/'app/MacWire.java'),
                    str(android/'tests/MacResetTest.java')],check=True)
    subprocess.run(['java','-cp',os.pathsep.join([out,str(jar)]),'io.akeyo.genie.qa.MacResetTest',out],check=True)
    subprocess.run(['java','-cp',os.pathsep.join([out,str(jar)]),'io.akeyo.genie.qa.TestRoster'],check=True)
print('Roster filtering, self exclusion, role, mixed devices and rejection passed')
