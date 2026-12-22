package io.akeyo.genie.qa;

import java.util.ArrayDeque;
import java.util.UUID;

/** One live utterance and a short FIFO of finals, confined to the active foreground lease. */
final class DevCaptions {
    static final long TTL=30000;
    static final class Line {
        final String id;
        final int seq;
        final boolean done;
        final String text;
        final long at;
        Line(Line previous,String text,boolean done,long now){
            id=previous==null?UUID.randomUUID().toString().replace("-","").substring(16):previous.id;
            seq=previous==null?1:previous.seq+1;
            this.text=text;this.done=done;at=now;
        }
    }
    private final ArrayDeque<Line> finals=new ArrayDeque<>();
    private Line partial;
    void clear(){finals.clear();partial=null;}
    void expire(long now){
        while(!finals.isEmpty()&&now-finals.peek().at>=TTL)finals.remove();
        if(partial!=null&&now-partial.at>=TTL)partial=null;
    }
    void update(String text,boolean done,long now){
        expire(now);
        if(text.isEmpty()){if(done)partial=null;return;}
        if(!done&&partial!=null&&text.equals(partial.text))return;
        Line line=new Line(partial,text,done,now);
        if(done){
            if(finals.size()>=8)finals.remove();
            finals.add(line);partial=null;
        }else partial=line;
    }
    Line peek(long now){expire(now);return finals.isEmpty()?partial:finals.peek();}
    boolean ack(String id,long now){
        expire(now);
        if(finals.isEmpty()||!finals.peek().id.equals(id))return false;
        finals.remove();return true;
    }
}
