package io.akeyo.genie.qa;

import java.io.IOException;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** The directory exchanges capability labels, never a provider registration or chat record. */
final class DeviceRoster {
    static String id(){return UUID.randomUUID().toString().replace("-","");}
    private static String label(String raw) throws IOException {
        String s=raw.trim();
        if(s.isEmpty()||s.codePointCount(0,s.length())>48||s.matches("(?s).*[\\p{Cc}\\p{Cf}@].*"))
            throw new IOException();
        return s;
    }
    static JSONArray services(JSONArray raw) throws Exception {
        if(raw.length()>32)throw new IOException();
        JSONArray out=new JSONArray();
        Set<String> seen=new HashSet<>();
        for(int i=0;i<raw.length();i++){
            JSONObject value=raw.getJSONObject(i);
            String provider=value.getString("id"),status=value.getString("state");
            if(!provider.matches("whatsapp|telegram|sms|gmail|messenger|instagram|github|genie|agents|chatgpt|codex")||
               !status.matches("active|syncing|action|paused|offline|dependent"))continue;
            String account=value.optString("account","");
            if(!account.matches("Personal|Work|Account [1-9][0-9]?|אישי|עבודה|חשבון [1-9][0-9]?"))account="";
            if(!seen.add(provider+"."+account))continue;
            JSONObject item=new JSONObject().put("id",provider).put("state",status);
            if(!account.isEmpty())item.put("account",account);
            out.put(item);
        }
        return out;
    }
    static JSONObject report(String id,String name,JSONArray services)throws Exception{
        if(!id.matches("[0-9a-f]{32}"))throw new IOException();
        return new JSONObject().put("id",id).put("kind","android").put("name",label(name)).put("services",services(services));
    }
    static JSONObject validate(String text,String own,long now)throws Exception{
        return validate(new JSONObject(text),own,now);
    }
    static JSONObject validate(JSONObject data,String own,long now)throws Exception{
        JSONArray devices=data.getJSONArray("devices"),out=new JSONArray();
        if(devices.length()<2||devices.length()>64)throw new IOException();
        Set<String> seen=new HashSet<>();
        boolean primary=false;
        for(int i=0;i<devices.length();i++){
            JSONObject row=devices.getJSONObject(i);
            String id=row.getString("id"),kind=row.getString("kind");
            long last=row.getLong("lastSeen");
            if(!id.matches("[0-9a-f]{32}")||!seen.add(id)||!kind.matches("android|iphone|mac|web")||
                (i==0&&!kind.equals("mac"))||last<0)throw new IOException();
            if(id.equals(own)){
                if(!kind.equals("android"))throw new IOException();
                primary=Boolean.TRUE.equals(row.opt("primary"));
                continue;
            }
            // An incorrect remote clock must not turn a stale record into a permanent live presence.
            out.put(new JSONObject().put("id",id).put("kind",kind).put("name",label(row.getString("name")))
                .put("lastSeen",last>now+60000?0:Math.min(now,last)).put("services",services(row.getJSONArray("services"))));
        }
        if(!seen.contains(own))throw new IOException();
        return new JSONObject().put("devices",out).put("primary",primary);
    }
}
