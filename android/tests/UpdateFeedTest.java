package io.akeyo.genie.qa;

import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public final class UpdateFeedTest {
    private interface Checked {void run()throws Exception;}
    private static void reject(Checked action)throws Exception{
        try{action.run();throw new AssertionError("accepted invalid input");}
        catch(IOException expected){}
    }
    private static void expect(boolean value){if(!value)throw new AssertionError();}
    private static InputStream input(String text){return new ByteArrayInputStream(text.getBytes(StandardCharsets.US_ASCII));}
    private static void returnDuringInstall(){
        UpdateReturnState state=UpdateReturnState.pending(false,false);
        expect(!state.launch()&&!state.notifyUser());
        // An automatic submission can be made by a job while Chat is stopped.
        state=state.resume(false);
        expect(!state.launch());
        state=state.focus(true);
        expect(state.launch()&&state.notifyUser());
        // A transient blur, a pause + resume and switching back from Home.
        expect(!state.focus(false).notifyUser());
        expect(state.focus(false).focus(true).launch());
        expect(state.focus(false).resume(true).launch());
        expect(!state.stop().notifyUser());
        expect(state.stop().resume(false).focus(true).launch());
        // A system review always pauses the app. A full stop is ambiguous:
        // let the user tap to return, even if window focus changes afterward.
        state=UpdateReturnState.pending(true,true).focus(false);
        expect(state.launch());
        state=state.stop();
        expect(!state.launch()&&state.notifyUser());
        expect(!state.focus(true).launch());
        state=state.resume(true);
        expect(!state.notifyUser()&&!state.focus(true).launch());
        expect(!UpdateReturnState.pending(true,true).resume(false).notifyUser());
    }
    private static void offerChecks(String manifest,UpdateFeed shown)throws Exception{
        expect(shown.matches(125,123,124));
        expect(!shown.matches(126,123,124));
        expect(!shown.matches(125,125,0));
        expect(!shown.matches(125,123,125));
        expect(!shown.matches(125,123,126));
        expect(!shown.sameApk(null));
        expect(shown.sameApk(UpdateFeed.parse(manifest,true)));
        expect(!shown.sameApk(UpdateFeed.parse(manifest.replace("125 ","126 "),true)));
        expect(!shown.sameApk(UpdateFeed.parse(manifest.replace(" 3 "," 4 "),true)));
        expect(!shown.sameApk(UpdateFeed.parse(manifest.replace(shown.sha,UpdateFeed.SIGNER),true)));
        expect(!shown.sameApk(UpdateFeed.parse(manifest.replace(" 4 "," 3 ").replace(UpdateFeed.SIGNER,shown.sha),false)));
        reject(()->UpdateFeed.copy(input("abd"),null,shown.bytes,shown.sha));
    }
    public static void main(String[] args)throws Exception{
        returnDuringInstall();
        String sha="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        String feed="qa1 125 3 "+sha+" 4 "+UpdateFeed.SIGNER+"\n";
        UpdateFeed arm=UpdateFeed.parse(feed,true),all=UpdateFeed.parse(feed,false);
        offerChecks(feed,arm);
        expect(arm.name.equals("Genie-125-arm64.apk")&&arm.bytes==3&&arm.sha.equals(sha));
        expect(all.name.equals("Genie-125.apk")&&all.bytes==4&&all.sha.equals(UpdateFeed.SIGNER));
        expect(arm.accepts(124,UpdateFeed.PACKAGE,125,UpdateFeed.SIGNER));
        expect(!arm.accepts(125,UpdateFeed.PACKAGE,125,UpdateFeed.SIGNER));
        expect(!arm.accepts(126,UpdateFeed.PACKAGE,125,UpdateFeed.SIGNER));
        expect(!arm.accepts(124,"other",125,UpdateFeed.SIGNER));
        expect(!arm.accepts(124,UpdateFeed.PACKAGE,126,UpdateFeed.SIGNER));
        expect(!arm.accepts(124,UpdateFeed.PACKAGE,125,sha));
        expect(UpdateFeed.restore(125,125,100,200,false,true,false));
        expect(UpdateFeed.restore(125,125,100,45000,true,true,false));
        expect(!UpdateFeed.restore(125,125,100,45000,false,true,false));
        expect(!UpdateFeed.restore(125,125,100,125000,true,true,false));
        expect(!UpdateFeed.restore(125,126,100,200,false,true,false));
        expect(!UpdateFeed.restore(125,125,100,200,false,false,false));
        expect(!UpdateFeed.restore(125,125,100,200,false,true,true));
        expect(!UpdateFeed.restore(125,125,100,20,false,true,false));
        expect(!UpdateFeed.restore(0,125,0,200,false,true,false));
        expect(arm.newer(123,124));
        expect(!arm.newer(124,125));
        expect(!arm.newer(125,124));
        expect(!arm.newer(124,126));
        for(String invalid:new String[]{feed.replace("qa1","qa2"),feed.replace("125 ","9999999999 "),
            feed.replace(" 3 "," 268435457 "),feed.replace(sha,"bad"),feed+"x",feed.trim(),feed+feed})
            reject(()->UpdateFeed.parse(invalid,true));
        expect(UpdateFeed.trusted(new URL("https://release-assets.githubusercontent.com/foo")));
        for(String url:new String[]{"http://github.com","https://github.com.evil.invalid",
            "https://user@github.com","https://github.com:99","https://example.org"})
            expect(!UpdateFeed.trusted(new URL(url)));
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        UpdateFeed.copy(input("abc"),out,3,sha);
        expect("abc".equals(out.toString("US-ASCII")));
        ByteArrayOutputStream cancelled=new ByteArrayOutputStream();
        reject(()->UpdateFeed.copy(input("abc"),cancelled,3,sha,()->false));
        expect(cancelled.size()==0);
        reject(()->UpdateFeed.copy(input("ab"),out,3,sha));
        reject(()->UpdateFeed.copy(input("abcX"),out,3,sha));
        reject(()->UpdateFeed.copy(input("abd"),out,3,sha));
        System.out.println("QA update feed and verification policy passed");
    }
}
