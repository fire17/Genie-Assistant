package io.akeyo.genie.qa;

/** No call, audio, user content or network. */
public final class DevLiveProofTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        String id="0123456789abcdef",next="0123456789abcdea",cat="🐈",rocket="🚀";
        String command="emoji."+id+".1f408";
        check(!new DevLiveProof(7,false).offer(id,cat,0));
        check(!new DevLiveProof(0,true).offer(id,cat,0));
        DevLiveProof p=new DevLiveProof(7,true);
        for(String text:new String[]{"","hi",rocket+cat,"<script>","תציג חתול","\uD83D","👨‍👦","\n","1f408"}){
            check(!p.offer(id,text,0));
        }
        check(p.offer(id,cat,100));check(p.hex().equals("1f408"));
        check(p.consume(8,command,200).isEmpty());
        check(p.consume(7,command+"1",200).isEmpty());
        check(p.consume(7,"emoji."+id+".1f680",200).isEmpty());
        check(p.consume(7,command,99).isEmpty());
        check(p.consume(7,command,222).equals(cat)&&p.elapsed(222)==122);
        check(p.consume(7,command,223).isEmpty());
        check(p.offer(id,cat,300)&&p.offer(next,rocket,320));
        check(p.consume(7,command,321).isEmpty());
        check(!p.valid(7,320+DevLiveProof.TTL));
        check(p.consume(7,"emoji."+next+".1f680",320+DevLiveProof.TTL).isEmpty());
        check(p.offer(id,"❤️",400));check(p.hex().equals("2764"));
        p.close();
        check(p.consume(7,"emoji."+id+".2764",401).isEmpty());
        check(!p.offer(next,cat,402));
        System.out.println("Dev Live proof scope, explicit opt-in, expiry, replacement and replay passed");
    }
}
