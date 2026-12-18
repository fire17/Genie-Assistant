package io.akeyo.genie.qa;

import java.util.ArrayList;

public final class PairingReturnTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        PairingReturn route=new PairingReturn();
        ArrayList<Runnable> queue=new ArrayList<>();
        ArrayList<Integer> notices=new ArrayList<>();
        // An immediate or even synchronous return must never leave an alert.
        route.approved(1,()->true,queue::add,()->notices.add(1));
        check(route.clear()==1);
        queue.remove(0).run();
        route.approved(2,()->{check(route.clear()==2);return true;},queue::add,()->notices.add(2));
        queue.remove(0).run();
        check(notices.isEmpty()&&route.clear()==0);
        // Android silently kept WhatsApp on top. A single tap target is due.
        route.approved(3,()->true,queue::add,()->notices.add(3));
        check(notices.isEmpty());
        Runnable pending=queue.remove(0);
        pending.run();pending.run();
        check(notices.size()==1&&notices.get(0)==3&&route.clear()==0);
        // No activity start when locked, or an explicit launch denial.
        route.approved(4,()->false,queue::add,()->notices.add(4));
        route.approved(5,()->{throw new SecurityException();},queue::add,()->notices.add(5));
        check(queue.isEmpty()&&notices.size()==3&&notices.get(1)==4&&notices.get(2)==5);
        // Stale callbacks cannot affect a new attempt.
        route.approved(6,()->true,queue::add,()->notices.add(6));
        route.approved(7,()->true,queue::add,()->notices.add(7));
        queue.remove(0).run();
        check(route.clear()==7);
        queue.remove(0).run();
        check(notices.size()==3&&queue.isEmpty());
        System.out.println("Pairing return confirms resume, handles silent and explicit launch denial, and ignores stale callbacks");
    }
}
