package io.akeyo.genie.qa;

import java.io.IOException;
import org.json.JSONObject;

final class VideoRuntimeTest {
    private interface Check { void run()throws Exception; }
    private static void reject(Check task)throws Exception{
        try{task.run();throw new AssertionError("Accepted unsafe metadata");}
        catch(IOException expected){assert !expected.toString().contains("https:");}
    }
    public static void main(String[] args)throws Exception{
        JSONObject input=new JSONObject().put("url","https://a.googlevideo.com/media")
            .put("protocol","https").put("ext","mp4").put("duration",31.75)
            .put("vcodec","avc1.42001E").put("acodec","mp4a.40.2").put("availability","public")
            .put("headers",new JSONObject().put("Cookie","private").put("Authorization","private")
                .put("User-Agent","Mozilla/5.0 Sample").put("Referer","private"));
        JSONObject value=VideoRuntime.playable(input.toString());
        assert value.length()==4&&"video/mp4".equals(value.getString("mime"))&&value.getDouble("duration")==31.75;
        assert value.getJSONObject("headers").length()==1&&!value.toString().contains("private");
        for(Object[] row:new Object[][]{
            {"protocol","m3u8_native"},{"url","https://127.0.0.1/media"},{"url","https://a.googlevideo.com@bad.invalid/media"},
            {"url","https://a.googlevideo.com.invalid/media"},{"url","http://a.googlevideo.com/media"},
            {"duration","3"},{"duration",1801},{"duration",0},{"availability","unlisted"},{"age_limit",18},
            {"is_live",true},{"has_drm",true},{"has_drm","maybe"},{"live_status","is_live"},{"track","music"},
            {"categories","Music"},{"ext","m4a"},{"vcodec","none"},{"acodec","none"},{"vcodec","h265"}
        })reject(()->VideoRuntime.playable(new JSONObject(input.toString()).put((String)row[0],row[1]).toString()));
        for(String bad:new String[]{"https://www.youtube.com/watch?v=12345678901&list=x","http://www.instagram.com/reel/a/",
                "https://music.youtube.com/watch?v=12345678901","https://www.tiktok.com/@a/video/1\n--help",
                "https://www.youtube.com@127.0.0.1/watch?v=12345678901"})reject(()->VideoRuntime.resolve(null,null,bad));
        String py=args[0];
        assert "input".equals(VideoRuntime.invoke(new ProcessBuilder(py,"-ISB","-c","print(input())"),"input",3000));
        reject(()->VideoRuntime.invoke(new ProcessBuilder(py,"-ISB","-c","print('a'*32000)"),"",3000));
        reject(()->VideoRuntime.invoke(new ProcessBuilder(py,"-ISB","-c","import time; time.sleep(30)"),"",100));
        reject(()->VideoRuntime.invoke(new ProcessBuilder(py,"-ISB","-c","print(1); raise SystemExit(2)"),"",3000));
        System.out.println("Video metadata, input filtering, output cap and child timeout passed");
    }
}
