package io.akeyo.genie.qa;

public class ChatTypingTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        ChatTyping gate=new ChatTyping();
        long epoch=gate.epoch();
        check(gate.start(epoch,true,1)==0);
        check(gate.start(epoch,true,3)==0);
        check(gate.start(epoch,false,0)==0);
        long compose=gate.start(epoch,true,0);
        check(gate.dispatch(epoch,compose,false,true,0,0));
        check(!gate.dispatch(epoch,compose,false,false,0,1));
        check(!gate.dispatch(epoch,compose,false,true,1,1));
        check(!gate.dispatch(epoch,compose,true,true,3,1));
        check(!gate.dispatch(epoch,compose,false,true,0,1000));
        long pause=gate.start(epoch,true,0);
        check(!gate.dispatch(epoch,compose,false,true,0,20));
        long next=gate.start(epoch,true,2); // Read on reply alone is independent.
        check(gate.dispatch(epoch,pause,true,true,2,20));
        check(gate.dispatch(epoch,next,false,true,2,30));
        gate.clear();
        check(gate.start(epoch,true,0)==0);
        check(!gate.dispatch(epoch,next,false,true,0,31));
        check(!gate.dispatch(epoch,pause,true,true,0,31));
        epoch=gate.epoch();
        check(gate.dispatch(epoch,gate.start(epoch,true,0),false,true,0,1));
        ChatTyping.Watch watch=new ChatTyping.Watch();
        check(watch.current()<0&&watch.start()&&!watch.start());
        long old=watch.current();
        check(watch.queue(old)&&!watch.queue(old));
        check(watch.stop()&&!watch.stop());
        check(!watch.deliver(old)&&watch.current()<0);
        check(!watch.start()&&!watch.queue(old)); // resumed with same waiter
        long current=watch.current();
        check(watch.queue(current)&&!watch.deliver(old));
        check(watch.deliver(current)&&!watch.deliver(current));
        watch.done();
        check(watch.start()&&watch.stop());
        System.out.println("Typing privacy, foreground, expiry, chat switch and coalesced wake-ups passed");
    }
}
