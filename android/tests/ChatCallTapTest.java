package io.akeyo.genie.qa;

public final class ChatCallTapTest {
    static void check(boolean condition){if(!condition)throw new AssertionError();}
    public static void main(String[] args){
        ChatCallTap route=new ChatCallTap();
        check(!route.choose("")&&!route.choose(null)&&!route.choose("fake"));
        route.show("first");
        String answer=route.ticket(true),reject=route.ticket(false);
        check(!answer.equals(reject)&&!answer.equals("first")&&!reject.equals("first"));
        check(!route.choose("first")&&!route.choose("answer"));
        check(route.choose(answer)&&route.waiting());
        check(!route.choose(answer)&&!route.choose(reject));
        check(route.take("first",false).isEmpty()&&route.waiting());
        check(route.take("first",true).equals("answer")&&!route.waiting());
        check(route.take("first",true).isEmpty()&&!route.choose(answer));
        route.show("second");
        check(!route.choose(reject)&&route.choose(route.ticket(false)));
        check(route.take("newer",true).isEmpty()&&!route.waiting());
        route.show("third");
        check(route.choose(route.ticket(false)));
        check(route.take("third",true).equals("reject"));
        route.show("fourth");
        String stale=route.ticket(true);
        check(route.choose(stale));
        route.show("");
        check(!route.waiting()&&!route.choose(stale)&&route.take("fourth",true).isEmpty());
        route.show("fifth");
        check(route.choose(route.ticket(true)));
        route.show("sixth");
        check(route.take("sixth",true).isEmpty());
        System.out.println("Incoming call prompts require one fresh unlocked action and matching live offer");
    }
}
