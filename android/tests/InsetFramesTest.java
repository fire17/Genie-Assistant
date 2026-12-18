package io.akeyo.genie.qa;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public final class InsetFramesTest {
    private final List<String> sent=new ArrayList<>();
    private final ArrayDeque<Runnable> replies=new ArrayDeque<>();
    private final InsetFrames frames=new InsetFrames((data,done)->{
        sent.add(data);
        if(done!=null)replies.add(done);
    });
    private void expect(String... expected){
        if(!sent.equals(Arrays.asList(expected)))throw new AssertionError("Dispatched "+sent);
        sent.clear();
    }
    private void exercise(){
        // Back from search. The very last animation tick has zero IME height
        // while the WebView is still applying a half-open keyboard.
        frames.offer("420",false);
        frames.offer("211",true);
        frames.offer("0",true);
        frames.offer("0",false);
        expect("420","211","0");
        replies.remove().run();
        frames.offer("0",false);
        expect();

        // Opening, reversing and settling while Chromium is busy.
        frames.offer("120",true);
        frames.offer("200",true);
        frames.offer("420",true);
        replies.remove().run();
        expect("120","420");
        frames.offer("230",true);
        frames.offer("420",false);
        replies.remove().run();
        expect();

        // A callback from a previous page must not flush a new page's queue.
        frames.offer("300",true);
        frames.offer("80",true);
        frames.reset();
        frames.offer("300",true);
        frames.offer("100",true);
        replies.remove().run();
        expect("300","300");
        replies.remove().run();
        expect("100");
        frames.offer("0",false);
        replies.remove().run();
        expect("0");
    }
    public static void main(String[] args){new InsetFramesTest().exercise();}
}
