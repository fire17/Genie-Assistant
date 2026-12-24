package io.akeyo.genie.qa;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.*;
import java.net.InetAddress;
import java.util.*;
import java.util.concurrent.*;
import okhttp3.*;
import org.json.JSONObject;

/** The interceptor owns every response. A DNS lookup is a test failure. */
public class VideoStreamTest {
    static final String KEY=String.join("",Collections.nCopies(64,"f"));
    static final String URL="https://asset.cdninstagram.com/link.mp4?private=fixture";
    static final byte[] BYTES=new byte[1400000];
    static final CountDownLatch transfer=new CountDownLatch(1);
    static int requests;
    static String mode="";
    static JSONObject descriptor(){
        return new JSONObject().put("url",URL).put("duration",120).put("mime","video/mp4")
            .put("headers",new JSONObject().put("Authorization","private").put("Cookie","private")
                .put("Referer","https://www.instagram.com/private").put("User-Agent","Mozilla/5.0 Test"));
    }
    static Response reply(Interceptor.Chain chain)throws IOException{
        Request q=chain.request();
        assert q.header("Cookie")==null&&q.header("Authorization")==null;
        assert "https://www.instagram.com/".equals(q.header("Referer"));
        assert "Mozilla/5.0 Test".equals(q.header("User-Agent"));
        requests++;
        Response.Builder b=new Response.Builder().request(q).protocol(Protocol.HTTP_1_1).message("test");
        if(mode.startsWith("redirect")&&q.url().encodedPath().equals("/link.mp4")){
            String target=mode.substring(8);
            return b.code(302).header("Location",target).body(ResponseBody.create(null,new byte[0])).build();
        }
        long[] bounds=ChatPlayback.range(q.header("Range"),BYTES.length);
        int first=(int)bounds[0],last=(int)bounds[1];
        assert last-first<524288;
        if(first>0&&mode.equals("network"))throw new IOException(URL);
        if(first>0&&mode.equals("blocked")){
            transfer.countDown();
            for(int i=0;i<400&&!chain.call().isCanceled();i++){
                try{Thread.sleep(5);}catch(InterruptedException stopped){throw new IOException();}
            }
            assert chain.call().isCanceled();
            throw new IOException(URL);
        }
        byte[] data=Arrays.copyOfRange(BYTES,first,last+1);
        if(mode.equals("format"))data[4]=0;
        if(mode.equals("webm")&&first==0)System.arraycopy(new byte[]{26,69,(byte)223,(byte)163},0,data,0,4);
        long size=mode.equals("oversize")?999999999:BYTES.length;
        if(mode.equals("tamper")&&first>0)size++;
        return b.code(mode.equals("ignore")?200:206)
            .header("ETag",mode.equals("different")&&first>0?"\"changed\"":"\"synthetic\"")
            .header("Content-Type",mode.equals("html")?"text/html":mode.equals("webm")?"video/webm":"video/mp4")
            .header("Content-Range","bytes "+first+"-"+last+"/"+size)
            .body(ResponseBody.create(null,data)).build();
    }
    static WebResourceResponse fetch(VideoStream source,String url,String range){
        WebResourceRequest r=new WebResourceRequest(url);
        if(range!=null)r.headers.put("Range",range);
        return source.intercept(r);
    }
    static void expect(WebResourceResponse r,int from,int to)throws Exception{
        assert r.status==206;
        assert r.headers.get("Content-Range").equals("bytes "+from+"-"+to+"/"+BYTES.length);
        assert r.headers.get("Content-Length").equals(String.valueOf(to-from+1));
        byte[] data=new byte[to-from+1];
        try(DataInputStream in=new DataInputStream(r.data)){
            in.readFully(data);assert in.read()==-1;
        }
        assert Arrays.equals(data,Arrays.copyOfRange(BYTES,from,to+1));
    }
    static void checkPolicy()throws Exception{
        for(String bad:new String[]{"http://foo.googlevideo.com/v","https://evilgooglevideo.com/a",
                "https://host.cdninstagram.com.bad.example/v","https://127.0.0.1/v",
                "https://evil@x.fbcdn.net/v","https://x.fbcdn.net:444/v","https://x.fbcdn.net/v#data",
                "https://x.fbcdn.net./v","file:///etc/data","https://foo.tiktokcdn.com\\@evil.example/v"})
            assert !VideoStream.allowedUrl(bad):bad;
        for(String host:new String[]{"googlevideo.com","fbcdn.net","cdninstagram.com","tiktokcdn.com",
                "tiktokcdn-eu.com","tiktokcdn-us.com","tiktokv.com"})
            assert VideoStream.allowedUrl("https://media."+host+"/v");
        for(String ip:new String[]{"127.0.0.1","10.3.4.5","172.18.4.5","192.168.1.2","100.78.0.1","0.0.0.0",
             "169.254.169.254","::1","fe80::1","fc00::1","2001:db8::1","2002:7f00:1::1","::ffff:127.0.0.1"})
            assert !VideoStream.publicAddress(InetAddress.getByName(ip)):ip;
        assert VideoStream.publicAddress(InetAddress.getByName("8.8.8.8"));
    }
    public static void main(String[] args)throws Exception{
        checkPolicy();
        new Random(25).nextBytes(BYTES);
        System.arraycopy(new byte[]{'f','t','y','p'},0,BYTES,4,4);
        OkHttpClient offline=new OkHttpClient.Builder().dns(h->{throw new AssertionError("Unexpected network");})
             .addInterceptor(VideoStreamTest::reply).build();
        File folder=new File(args[0]),cache=new File(folder,"saved-video");
        VideoStream s=new VideoStream(folder,offline);
        assert s.open(KEY,descriptor().put("duration",2000))==null;
        assert s.open("../file",descriptor())==null;
        String url=s.open(KEY,descriptor());
        assert requests==0&&!cache.exists()&&url.matches(VideoStream.PREFIX+"[a-f0-9]{32}");
        assert !url.contains(KEY)&&!url.contains("fixture");
        assert s.intercept(new WebResourceRequest(URL))==null;
        WebResourceRequest denied=new WebResourceRequest(url);
        denied.main=true;assert s.intercept(denied).status==404;
        denied.main=false;denied.headers.put("Origin","https://elsewhere.example");
        assert s.intercept(denied).status==404;
        assert fetch(s,url+"?x",null).status==404;
        assert fetch(s,url,"bytes=1-2,5-9").status==416;
        assert requests==0;
        WebResourceResponse first=fetch(s,url,"bytes=0-");
        assert first.status==206&&first.data.read()==(BYTES[0]&255)&&requests==1;
        first.data.close();assert !cache.exists();
        expect(fetch(s,url,"bytes=200-900000"),200,900000);
        expect(fetch(s,url,"bytes=-20"),BYTES.length-20,BYTES.length-1);
        assert fetch(s,url,"bytes=9999999-").status==416;
        WebResourceRequest head=new WebResourceRequest(url);
        head.method="HEAD";
        int previous=requests;
        WebResourceResponse h=s.intercept(head);
        assert h.status==200&&h.data.read()==-1&&previous==requests;
        WebResourceResponse paused=fetch(s,url,null);
        s.release(url);
        try{paused.data.read();throw new AssertionError();}catch(IOException expected){}
        assert fetch(s,url,null).status==404;
        for(String test:new String[]{"format","ignore","oversize","html","redirecthttp://asset.fbcdn.net/v",
                "redirecthttps://127.0.0.1/video","redirecthttps://x.googlevideo.com/v","redirect"+URL}){
            mode=test;url=s.open(KEY,descriptor());
            assert fetch(s,url,null).status==404:test;
            s.release(url);
        }
        mode="redirecthttps://foo.fbcdn.net/video";
        expect(fetch(s,s.open(KEY,descriptor()),"bytes=0-14"),0,14);
        mode="webm";
        String webm=s.open(KEY,descriptor().put("mime","video/webm"));
        WebResourceResponse sample=fetch(s,webm,"bytes=0-20");
        assert sample.mime.equals("video/webm")&&sample.status==206&&sample.data.read()==26;
        s.release(webm);
        assert cache.mkdirs();
        File previousSave=new File(cache,"existing.mp4");
        try(RandomAccessFile sparse=new RandomAccessFile(previousSave,"rw")){
            sparse.setLength(512L*1024*1024);
            mode="";
            try{s.save(KEY,descriptor(),n->{},()->false);throw new AssertionError();}
            catch(IOException expected){assert sparse.length()==512L*1024*1024;}
        }
        assert previousSave.delete();
        assert new File(cache,"interrupted.part").createNewFile();
        List<Integer> values=new ArrayList<>();
        for(String test:new String[]{"tamper","different","network","cancel","remove"}){
            mode=test;values.clear();
            try{
                s.save(KEY,descriptor(),n->{values.add(n);if(n>0&&mode.equals("remove"))s.remove(KEY);},
                    ()->mode.equals("cancel")&&values.size()>1);
                throw new AssertionError(test);
            }catch(IOException expected){
                assert !expected.toString().contains("fixture")&&expected.getCause()==null;
                assert s.saved(KEY)==null&&cache.list().length==0;
            }
        }
        // Remove must propagate even while a response has not delivered its first byte.
        mode="blocked";
        FutureTask<Boolean> inFlight=new FutureTask<>(()->{
            try{s.save(KEY,descriptor(),n->{},()->false);return false;}
            catch(IOException expected){return !expected.toString().contains("fixture");}
        });
        new Thread(inFlight).start();
        assert transfer.await(2,TimeUnit.SECONDS);
        s.remove(KEY);
        assert inFlight.get(3,TimeUnit.SECONDS)&&!s.hasSaved(KEY)&&cache.list().length==0;
        mode="";values.clear();
        String saved=s.save(KEY,descriptor(),values::add,()->false);
        assert saved!=null&&values.get(0)==0&&values.get(values.size()-1)==100;
        for(int i=1;i<values.size();i++)assert values.get(i)>values.get(i-1);
        int count=requests;
        assert cache.list().length==1&&cache.list()[0].equals(KEY+".mp4");
        s.close();assert fetch(s,saved,null).status==404;
        VideoStream replay=new VideoStream(folder,offline);
        String local=replay.saved(KEY);
        for(int i=0;i<80;i++)assert replay.hasSaved(KEY)&&!replay.hasSaved("../invalid");
        assert local!=null&&!local.equals(saved);
        expect(fetch(replay,local,"bytes=0-"),0,BYTES.length-1);
        expect(fetch(replay,local,"bytes=-500"),BYTES.length-500,BYTES.length-1);
        assert replay.save(KEY,null,n->{assert n==100;},()->false)!=null;
        assert requests==count;
        replay.remove(KEY);
        assert !replay.hasSaved(KEY)&&replay.saved(KEY)==null&&fetch(replay,local,null).status==404;
        replay.close();
        System.out.println("Video: bounded range reads, privacy, CDN validation, cancellation, offline save and removal passed");
    }
}
