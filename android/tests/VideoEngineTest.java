package io.akeyo.genie.qa;

import java.io.*;
import java.net.URL;
import java.nio.file.Files;
import java.util.Arrays;

public class VideoEngineTest {
    public static void main(String[] args)throws Exception{
        String ig="https://www.instagram.com/reel/test_id/";
        assert ig.equals(LinkedVideo.canonical(ig+"?share=discard#fragment"));
        assert ig.equals(LinkedVideo.canonical("https://instagram.com/reels/test_id"));
        assert "https://www.youtube.com/watch?v=abcdefghijk".equals(LinkedVideo.canonical("https://youtu.be/abcdefghijk?t=10"));
        assert "https://www.youtube.com/watch?v=abcdefghijk".equals(LinkedVideo.canonical("https://m.youtube.com/shorts/abcdefghijk"));
        assert "https://www.tiktok.com/@example/video/123456789".equals(LinkedVideo.canonical("https://www.tiktok.com/@example/video/123456789?ignore"));
        for(String bad:Arrays.asList("file:///tmp/test","https://localhost/reel/test_id/","http://instagram.com/reel/test_id/",
                "https://instagram.com.evil.invalid/reel/test_id/","https://user@www.instagram.com/reel/test_id/",
                "https://youtube.com/watch?v=abcdefghijk&v=abcdefghijk","https://instagram.com/p/test_id/",ig+"--exec")){
            assert LinkedVideo.canonical(bad)==null;
        }
        VideoEngine.Release pin=new VideoEngine.Release(VideoEngine.BOOT);
        long published=pin.published+100000;
        String next="2026.12.15 "+published+" 3080686 "+pin.sha+"\n";
        String rows=next+pin.row+"\n";
        assert VideoEngine.select(rows,pin,published+2*86400-1,2)==pin;
        assert VideoEngine.select(rows,pin,published+2*86400,2).version.equals("2026.12.15");
        assert VideoEngine.select(rows,pin,published+6*86400,7)==pin;
        assert VideoEngine.select(rows,pin,published+8*86400,7).version.equals("2026.12.15");
        assert VideoEngine.select(rows,pin,published,0).version.equals("2026.12.15");
        assert VideoEngine.select(rows,pin,published-1,0)==pin;
        for(String bad:new String[]{next.replace("2026.12.15","../bad"),next.replace("3080686","99999999"),"","not a release\n"}){
            try{VideoEngine.select(bad,pin,published,0);throw new AssertionError();}catch(IOException expected){}
        }
        byte[] data=new byte[1000000];
        String sha=UpdateFeed.hex(UpdateFeed.digest().digest(data));
        VideoEngine.Release sample=new VideoEngine.Release("2026.12.15 "+published+" 1000000 "+sha);
        File dir=new File(args[0]),file=sample.path(dir);
        assert !sample.valid(dir);
        Files.write(file.toPath(),data);
        assert sample.valid(dir);
        data[27]=1;Files.write(file.toPath(),data);
        assert !sample.valid(dir);
        assert !UpdateFeed.trusted(new URL("https://github.com.evil.invalid/releases"));
        assert UpdateFeed.trusted(new URL("https://release-assets.githubusercontent.com/fixture"));
        System.out.println("Canonical video inputs, pinned update windows, manual refresh and tamper rejection passed");
    }
}
