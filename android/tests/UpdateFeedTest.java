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
    public static void main(String[] args)throws Exception{
        String sha="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        String feed="qa1 125 3 "+sha+" 4 "+UpdateFeed.SIGNER+"\n";
        UpdateFeed arm=UpdateFeed.parse(feed,true),all=UpdateFeed.parse(feed,false);
        expect(arm.name.equals("Genie-125-arm64.apk")&&arm.bytes==3&&arm.sha.equals(sha));
        expect(all.name.equals("Genie-125.apk")&&all.bytes==4&&all.sha.equals(UpdateFeed.SIGNER));
        expect(arm.accepts(124,UpdateFeed.PACKAGE,125,UpdateFeed.SIGNER));
        expect(!arm.accepts(125,UpdateFeed.PACKAGE,125,UpdateFeed.SIGNER));
        expect(!arm.accepts(126,UpdateFeed.PACKAGE,125,UpdateFeed.SIGNER));
        expect(!arm.accepts(124,"other",125,UpdateFeed.SIGNER));
        expect(!arm.accepts(124,UpdateFeed.PACKAGE,126,UpdateFeed.SIGNER));
        expect(!arm.accepts(124,UpdateFeed.PACKAGE,125,sha));
        for(String invalid:new String[]{feed.replace("qa1","qa2"),feed.replace("125 ","9999999999 "),
            feed.replace(" 3 "," 268435457 "),feed.replace(sha,"bad"),feed+"x",feed.trim(),feed+feed})
            reject(()->UpdateFeed.parse(invalid,true));
        expect(UpdateFeed.trusted(new URL("https://release-assets.githubusercontent.com/foo")));
        for(String url:new String[]{"http://github.com","https://github.com.evil.invalid",
            "https://user@github.com","https://github.com:99","https://example.org"})
            expect(!UpdateFeed.trusted(new URL(url)));
        expect(!UpdateFeed.downloadAllowed(true,false));
        expect(UpdateFeed.downloadAllowed(false,false));
        expect(UpdateFeed.downloadAllowed(true,true));
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        UpdateFeed.copy(input("abc"),out,3,sha);
        expect("abc".equals(out.toString("US-ASCII")));
        reject(()->UpdateFeed.copy(input("ab"),out,3,sha));
        reject(()->UpdateFeed.copy(input("abcX"),out,3,sha));
        reject(()->UpdateFeed.copy(input("abd"),out,3,sha));
        System.out.println("QA update feed and verification policy passed");
    }
}
