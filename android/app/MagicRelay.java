package io.akeyo.genie.qa;

import java.util.ArrayDeque;
import java.util.UUID;
import org.json.JSONObject;

/** One foreground, opted-in Magic conversation. No Lab consumer, disk or raw audio. */
final class MagicRelay {
    private static final long TTL=30000;
    private static String id(){return UUID.randomUUID().toString().replace("-","").substring(16);}
    private static final class Entry {
        final long at;
        final String key=id(),role,value;
        final boolean done;
        Entry(long now,String role,String value,boolean done){
            this.at=now;this.role=role;this.value=value;this.done=done;
        }
    }
    private final ArrayDeque<Entry> queue=new ArrayDeque<>();
    private final String[] partial={"",""};
    private final String session=id();
    private String offered="";
    private int version,limit=28;
    private boolean repair=true,closed;
    void close(){
        closed=true;queue.clear();partial[0]=partial[1]=offered="";
    }
    void note(String kind,String value,long now){
        if(closed||value==null)return;
        int i=kind.startsWith("user")?0:1;
        boolean done=kind.endsWith("Done");
        if(kind.equals("handoff")||kind.equals("tool-status")||kind.equals("outcome")){
            if(value.matches("start|checking|unavailable|invalid|applied|indicated|executed|unchanged|expired"))
                put(new Entry(now,"tool",value,true));
        }else if(kind.matches("(user|assistant)(Delta|Done)")){
            String role=i==0?"user":"assistant";
            String text=done&&!value.isEmpty()?value:partial[i]+value;
            int start=Math.max(0,text.length()-1600);
            if(start>0&&Character.isLowSurrogate(text.charAt(start)))start++;
            text=text.substring(start);
            partial[i]=done?"":text;
            queue.removeIf(e->!e.done&&role.equals(e.role));
            if(!text.isEmpty())put(new Entry(now,role,text,done));
        }
    }
    private void put(Entry e){
        if(queue.size()>=24)queue.remove();
        queue.add(e);
    }
    JSONObject profile()throws Exception{
        return new JSONObject().put("version",version).put("limit",limit).put("repair",repair);
    }
    JSONObject command(String op,long now,boolean previews)throws Exception{
        if(closed)return null;
        while(!queue.isEmpty()&&now-queue.peek().at>=TTL)queue.remove();
        Entry e=queue.peek();
        JSONObject reply=new JSONObject().put("ok",true);
        if("magic.poll".equals(op)){
            reply.put("session",session).put("version",version).put("preview",previews);
            if(e==null)return reply;
            offered=e.key;
            return reply.put("id",e.key).put("role",e.role).put("input",e.value).put("done",e.done);
        }
        if(e!=null&&e.key.equals(offered)&&op.equals("magic.ack."+session+"."+e.key)){
            queue.remove();offered="";return reply;
        }
        // Only the data policy can change. No instructions, code, selectors,
        // permissions, grants or in-flight decisions cross this port.
        if(previews&&version<64&&op.matches("magic[.]tune[.]"+session+"[.]"+(version+1)+"[.]([89]|[1-3][0-9]|4[0-8])[.][01]")){
            String[] args=op.split("[.]");
            version++;limit=Integer.parseInt(args[4]);repair=args[5].equals("1");
            return reply.put("version",version);
        }
        return null;
    }
}
