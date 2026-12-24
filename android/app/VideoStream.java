package io.akeyo.genie.qa;

import android.content.Context;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import org.json.JSONObject;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import okhttp3.Call;
import okhttp3.CookieJar;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * Per-GenieSurface video leases. The native resolver supplies the media descriptor.
 * Only a random local URL crosses into the renderer. Release it when a player is
 * removed. Only explicit save() on a worker writes media to private storage.
 * The key is the lowercase SHA-256 of the canonical link, never the expiring
 * CDN URL. Duration is in seconds. Local leases support GET, HEAD and single
 * ranges. Close the instance when destroying its host. No lease survives it.
 */
final class VideoStream {
    private static final String ORIGIN="https://appassets.androidplatform.net";
    static final String PREFIX=ORIGIN+"/genie-video/";
    private static final long MIB=1024*1024, MAX=256*MIB, QUOTA=512*MIB, RESERVE=32*MIB;
    private static final int CHUNK=512*1024;
    private static final Pattern SPAN=Pattern.compile("(?i)bytes ([0-9]{1,12})-([0-9]{1,12})/([0-9]{1,12})");
    private static final Pattern KEY=Pattern.compile("[a-f0-9]{64}");
    private static final String[] EXT={".mp4",".webm"};

    private static int provider(String host){
        if(host==null||host.length()>253||!host.matches("[a-zA-Z0-9-]+(?:[.][a-zA-Z0-9-]+)+"))return 0;
        String name=host.toLowerCase(Locale.ROOT);
        if(name.endsWith(".googlevideo.com"))return 1;
        if(name.endsWith(".cdninstagram.com")||name.endsWith(".fbcdn.net"))return 2;
        if(name.endsWith(".tiktokcdn.com")||name.endsWith(".tiktokcdn-us.com")||
           name.endsWith(".tiktokcdn-eu.com")||name.endsWith(".tiktokv.com"))return 3;
        return 0;
    }
    static boolean allowedHost(String host){return provider(host)!=0;}
    static boolean allowedUrl(String value){
        if(value==null||value.length()>16384||!value.matches("[!-~]+"))return false;
        try{
            URI u=new URI(value);
            return "https".equalsIgnoreCase(u.getScheme())&&allowedHost(u.getHost())&&
                u.getUserInfo()==null&&u.getFragment()==null&&(u.getPort()==-1||u.getPort()==443)&&
                !u.getRawPath().isEmpty();
        }catch(URISyntaxException invalid){return false;}
    }
    // Filter the addresses OkHttp will actually dial, without a second lookup or proxy.
    static boolean publicAddress(InetAddress address){
        if(address.isAnyLocalAddress()||address.isLoopbackAddress()||address.isLinkLocalAddress()||
           address.isSiteLocalAddress()||address.isMulticastAddress())return false;
        byte[] b=address.getAddress();
        int x=b[0]&255,y=b[1]&255,z=b[2]&255;
        if(b.length==4)return x>0&&x<224&&!(x==100&&y>=64&&y<=127)&&
            !(x==192&&(y==0||y==88&&z==99))&&!(x==198&&(y==18||y==19||y==51&&z==100))&&
            !(x==203&&y==0&&z==113);
        return b.length==16&&(x&224)==32&&!(x==32&&(y==2||y==1&&
            (z<2||z==13&&(b[3]&255)==184)))&&!(x==63&&y==255);
    }
    private static final OkHttpClient NETWORK=new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .proxy(Proxy.NO_PROXY).cookieJar(CookieJar.NO_COOKIES)
        .connectTimeout(8,TimeUnit.SECONDS).readTimeout(12,TimeUnit.SECONDS)
        .dns(host->{
            if(!allowedHost(host))throw new UnknownHostException();
            List<InetAddress> result=Dns.SYSTEM.lookup(host);
            for(InetAddress address:result)if(!publicAddress(address))throw new UnknownHostException();
            return result;
        }).build();

    private static final class Lease {
        final String key,mime;
        final File file;
        final HttpUrl url;
        final String agent,referer;
        volatile long size;
        volatile String validator;
        Lease(String key,File file){
            this.key=key;this.file=file;size=file.length();
            mime=file.getName().endsWith(".mp4")?"video/mp4":"video/webm";
            url=null;agent=referer="";
        }
        Lease(String key,JSONObject metadata)throws IOException{
            this.key=key;file=null;
            String raw=metadata.optString("url","");
            mime=metadata.optString("mime","");
            double seconds=metadata.optDouble("duration",-1);
            if(!allowedUrl(raw)||!(seconds>0&&seconds<=1800)||!("video/mp4".equals(mime)||"video/webm".equals(mime)))
                throw unavailable();
            url=HttpUrl.parse(raw);
            if(url==null||!allowedHost(url.host()))throw unavailable();
            JSONObject headers=metadata.optJSONObject("headers");
            String ua=headers==null?"":headers.optString("User-Agent","");
            agent=ua.length()<=512&&ua.matches("Mozilla/5[.]0 [ -~]+")?ua:"";
            // Never copy arbitrary headers, cookies, credentials or the selected page path.
            referer=provider(url.host())==1?"https://www.youtube.com/":
                provider(url.host())==2?"https://www.instagram.com/":"https://www.tiktok.com/";
        }
    }
    private final File dir;
    private final OkHttpClient client;
    private final LinkedHashMap<String,Lease> leases=new LinkedHashMap<>(16,.75f,true);
    private final Set<Read> reads=new HashSet<>();
    private volatile boolean closed;
    // At most one explicit download, including during an activity recreation.
    private static final Object DISK=new Object();
    private static Read saving;

    VideoStream(Context context){this(context.getNoBackupFilesDir(),NETWORK);}
    VideoStream(File storage,OkHttpClient client){
        dir=new File(storage,"saved-video");this.client=client;
    }
    private static IOException unavailable(){return new IOException("Video unavailable");}
    private static boolean valid(String key){return key!=null&&KEY.matcher(key).matches();}
    private synchronized String issue(Lease lease){
        if(closed)return null;
        while(leases.size()>=24)release(leases.keySet().iterator().next());
        String local=PREFIX+UUID.randomUUID().toString().replace("-","");
        leases.put(local,lease);
        return local;
    }
    String open(String key,JSONObject metadata){
        if(!valid(key)||metadata==null)return null;
        try{return issue(new Lease(key,metadata));}
        catch(Exception invalid){return null;}
    }
    private File cached(String key){
        if(closed||!valid(key))return null;
        for(String ext:EXT){
            File file=new File(dir,key+ext);
            long size=file.length();
            if(size>=12&&size<=MAX&&file.isFile())return file;
        }
        return null;
    }
    // List rows only need availability. They must never evict a playing lease.
    boolean hasSaved(String key){
        synchronized(DISK){return cached(key)!=null;}
    }
    String saved(String key){
        synchronized(DISK){
            File file=cached(key);
            return file==null?null:issue(new Lease(key,file));
        }
    }
    synchronized void release(String local){
        Lease old=leases.remove(local);
        if(old!=null)for(Read read:new ArrayList<>(reads))if(read.source==old)read.close();
    }
    void remove(String key){
        if(!valid(key))return;
        synchronized(DISK){
            if(saving!=null&&key.equals(saving.source.key))saving.cancel();
            synchronized(this){
                for(String local:new ArrayList<>(leases.keySet()))if(leases.get(local).key.equals(key))release(local);
            }
            for(String ext:EXT)new File(dir,key+ext).delete();
        }
    }
    synchronized void close(){
        closed=true;leases.clear();
        for(Read read:new ArrayList<>(reads))read.close();
    }

    private void room(long bytes)throws IOException{
        if(!dir.isDirectory()&&!dir.mkdirs())throw unavailable();
        File[] files=dir.listFiles();
        if(files==null||dir.getUsableSpace()<bytes+RESERVE)throw unavailable();
        int count=0;
        for(File f:files){
            if(f.getName().endsWith(".part")){if(!f.delete())throw unavailable();continue;}
            bytes+=f.length();
            if(++count>=64||bytes>QUOTA)throw unavailable();
        }
    }
    String save(String key,JSONObject metadata,IntConsumer progress,BooleanSupplier cancelled)throws IOException{
        File temp=null;
        Read job=null;
        try{
            if(!valid(key)||cancelled.getAsBoolean())throw unavailable();
            synchronized(DISK){
                String existing=saved(key);
                if(existing!=null){progress.accept(100);return existing;}
                if(saving!=null)throw unavailable();
                Lease source=new Lease(key,metadata);
                job=new Read(source,cancelled);
                saving=job;
            }
            progress.accept(0);
            long total=job.probe();
            synchronized(DISK){
                job.check();room(total);
                temp=File.createTempFile("video-",".part",dir);
            }
            byte[] buffer=new byte[32768];
            long written=0;
            int percent=0;
            try(FileOutputStream out=new FileOutputStream(temp)){
                for(int n;(n=job.read(buffer))!=-1;){
                    out.write(buffer,0,n);written+=n;
                    int next=(int)Math.min(99,written*100/total);
                    if(next>percent){percent=next;progress.accept(percent);}
                }
                if(written!=total)throw unavailable();
                out.getFD().sync();
            }
            String playable;
            synchronized(DISK){
                job.check();
                File dest=new File(dir,key+("video/mp4".equals(job.source.mime)?EXT[0]:EXT[1]));
                if(!temp.renameTo(dest))throw unavailable();
                playable=issue(new Lease(key,dest));
                if(playable==null){dest.delete();throw unavailable();}
            }
            progress.accept(100);
            return playable;
        }catch(Exception failure){throw unavailable();}
        finally{
            if(job!=null){
                job.close();
                synchronized(DISK){
                    if(temp!=null)temp.delete();
                    if(saving==job)saving=null;
                }
            }
        }
    }

    private static String header(WebResourceRequest request,String name){
        for(Map.Entry<String,String> h:request.getRequestHeaders().entrySet())
            if(name.equalsIgnoreCase(h.getKey()))return h.getValue();
        return null;
    }
    WebResourceResponse intercept(WebResourceRequest request){
        String local=request.getUrl().toString();
        if(!local.startsWith(PREFIX))return null;
        Map<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","private, no-store");
        headers.put("X-Content-Type-Options","nosniff");
        headers.put("Cross-Origin-Resource-Policy","same-origin");
        Read stream=null;
        try{
            String origin=header(request,"Origin"),ref=header(request,"Referer");
            boolean head="HEAD".equals(request.getMethod());
            if(request.isForMainFrame()||(!head&&!"GET".equals(request.getMethod()))||
               origin!=null&&!ORIGIN.equals(origin)||ref!=null&&!ref.startsWith(ORIGIN+"/"))
                return ChatPlayback.empty(404,headers);
            String range=header(request,"Range");
            Lease source;
            synchronized(this){
                source=leases.get(local);
                if(source==null)return ChatPlayback.empty(404,headers);
                if(range!=null&&!range.matches("(?i)bytes=[0-9]{0,19}-[0-9]{0,19}"))return ChatPlayback.empty(416,headers);
                stream=new Read(source,()->false);
            }
            long total=stream.probe();
            long[] interval=ChatPlayback.range(range,total);
            headers.put("Accept-Ranges","bytes");
            if(interval==null){
                headers.put("Content-Range","bytes */"+total);
                return ChatPlayback.empty(416,headers);
            }
            stream.seek(interval[0],interval[1]);
            headers.put("Content-Length",Long.toString(interval[1]-interval[0]+1));
            if(range!=null)headers.put("Content-Range","bytes "+interval[0]+"-"+interval[1]+"/"+total);
            WebResourceResponse response=new WebResourceResponse(source.mime,null,
                range==null?200:206,range==null?"OK":"Partial Content",headers,
                head?new ByteArrayInputStream(new byte[0]):stream);
            if(!head)stream=null; // WebView owns the stream until it finishes or seeks.
            return response;
        }catch(Exception unavailable){return ChatPlayback.empty(404,headers);}
        finally{if(stream!=null)stream.close();}
    }

    /** A WebView range can be open-ended. Pull bounded chunks only as the player
     * reads them, so a probe or abandoned player never starts a full download. */
    private final class Read extends InputStream {
        final Lease source;
        private final BooleanSupplier cancelled;
        private volatile boolean stopped;
        private volatile Call call;
        private volatile InputStream body;
        private long position,end,chunkEnd=-1;
        Read(Lease source,BooleanSupplier cancelled)throws IOException{
            this.source=source;this.cancelled=cancelled;
            synchronized(VideoStream.this){
                if(closed||reads.size()>=10)throw unavailable();
                reads.add(this);
            }
        }
        void check()throws IOException{
            if(stopped||cancelled.getAsBoolean()||Thread.currentThread().isInterrupted())throw unavailable();
        }
        long probe()throws IOException{
            check();
            if(source.size==0){
                load(0,65535);
                if(total<12)throw unavailable();
                BufferedInputStream in=new BufferedInputStream(body);
                body=in;in.mark(12);
                byte[] first=new byte[12];
                new DataInputStream(in).readFully(first);
                in.reset();
                boolean mp4=first[4]=='f'&&first[5]=='t'&&first[6]=='y'&&first[7]=='p';
                boolean webm=first[0]==0x1a&&first[1]==0x45&&first[2]==(byte)0xdf&&first[3]==(byte)0xa3;
                if(!("video/mp4".equals(source.mime)?mp4:webm))throw unavailable();
                source.size=total;
            }
            end=source.size-1;
            return source.size;
        }
        void seek(long first,long last)throws IOException{
            position=first;end=last;
            if(first!=0)drop();
            if(source.file!=null){
                FileInputStream in=new FileInputStream(source.file);
                body=in;in.getChannel().position(first);chunkEnd=last;
            }
            check();
        }
        private long total;
        private void load(long start,long last)throws IOException{
            HttpUrl url=source.url;
            for(int hop=0;hop<=3;hop++){
                check();
                Request.Builder q=new Request.Builder().url(url)
                    .header("Range","bytes="+start+"-"+last)
                    .header("Accept-Encoding","identity").header("Referer",source.referer);
                if(!source.agent.isEmpty())q.header("User-Agent",source.agent);
                if(source.validator!=null)q.header("If-Range",source.validator);
                Call current=client.newCall(q.build());call=current;
                check();
                Response r=current.execute();
                try{
                    check();
                    if(r.isRedirect()){
                        String next=r.header("Location");
                        if(next==null||next.length()>16384||next.indexOf('\\')>=0)throw unavailable();
                        url=url.resolve(next);
                        if(url==null||!allowedUrl(url.toString())||provider(url.host())!=provider(source.url.host()))
                            throw unavailable();
                        continue;
                    }
                    // A server ignoring Range cannot be used as a progressive source.
                    Matcher span=SPAN.matcher(r.header("Content-Range",""));
                    if(r.code()!=206||!span.matches()||r.body()==null||
                       !"identity".equalsIgnoreCase(r.header("Content-Encoding","identity")))throw unavailable();
                    long from=Long.parseLong(span.group(1)),to=Long.parseLong(span.group(2));
                    total=Long.parseLong(span.group(3));
                    String type=r.header("Content-Type","").split(";",2)[0].trim();
                    if(from!=start||to!=Math.min(last,total-1)||to<from||total>MAX||
                       source.size>0&&total!=source.size||r.body().contentLength()>=0&&r.body().contentLength()!=to-from+1||
                       !source.mime.equalsIgnoreCase(type)&&!"application/octet-stream".equalsIgnoreCase(type))
                        throw unavailable();
                    String etag=r.header("ETag","");
                    // A failed If-Range would be a full 200 response, already rejected above.
                    if(source.validator!=null&&!etag.isEmpty()&&!source.validator.equals(etag))throw unavailable();
                    if(start==0&&etag.length()<=128&&etag.matches("\"[!#-~]+\""))source.validator=etag;
                    chunkEnd=to;body=r.body().byteStream();r=null;
                    return;
                }finally{if(r!=null)r.close();}
            }
            throw unavailable();
        }
        @Override public int read()throws IOException{
            byte[] one=new byte[1];return read(one,0,1)<0?-1:one[0]&255;
        }
        @Override public int read(byte[] b,int off,int len)throws IOException{
            if(len==0)return 0;
            try{
                check();
                if(position>end)return -1;
                if(position>chunkEnd){
                    drop();load(position,Math.min(position+CHUNK-1,end));
                }
                int count=body.read(b,off,(int)Math.min(len,Math.min(end,chunkEnd)-position+1));
                if(count<=0)throw unavailable();
                check();position+=count;
                return count;
            }catch(Exception failure){close();throw unavailable();}
        }
        void cancel(){
            stopped=true;
            Call active=call;
            if(active!=null)active.cancel();
        }
        private void drop(){
            InputStream current=body;
            if(current!=null)try{current.close();}catch(IOException|RuntimeException ignored){}
            body=null;call=null;chunkEnd=-1;
        }
        @Override public void close(){
            cancel();drop();
            synchronized(VideoStream.this){reads.remove(this);}
        }
    }
}
