package io.akeyo.genie.qa;

import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.function.BooleanSupplier;
import java.util.function.IntUnaryOperator;
import javax.net.ssl.HttpsURLConnection;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** Public QA builds only. The feed supplies numbers and hashes, never URLs or actions. */
final class UpdateFeed {
    static final String PACKAGE="io.akeyo.genie.qa";
    static final String SIGNER="ac08b799b607c33781b48b8945c58d5c6ec29ae02f0bf6853196e4f3ba041739";
    static final int MAX_BYTES=256*1024*1024;
    static final long TRANSFER_NANOS=180_000_000_000L;
    private static final String BASE="https://github.com/fire17/Genie-Assistant/releases/download/genie-qa/";
    private static final String DIRECT="https://github.com/fire17/Genie-Assistant/releases/download/genie-direct/";
    private static final String EARLY="https://github.com/fire17/Genie-Assistant/releases/download/genie-development/";
    private static final int DIRECT_LIMIT=4608;
    final boolean direct,early;
    private final String offer;
    private final long expires;
    final int version,bytes;
    final String sha,name;
    private final String manifest;

    private UpdateFeed(int version,boolean arm64,int bytes,String sha,String manifest,String offer,long expires,boolean early){
        this.early=early;
        this.offer=offer;
        this.expires=expires;
        direct=!offer.isEmpty();
        this.version=version;
        this.bytes=bytes;
        this.sha=sha;
        name="Genie-"+version+(arm64?"-arm64":"")+".apk";
        this.manifest=manifest;
    }
    static UpdateFeed parse(String data,boolean arm64)throws IOException{
        return parse(data,arm64,false);
    }
    static UpdateFeed parse(String data,boolean arm64,boolean early)throws IOException{
        String asset=" [1-9][0-9]{0,8} [0-9a-f]{64}";
        if(!data.matches("qa1 [1-9][0-9]{0,9}"+asset+asset+"\n"))throw new IOException();
        String[] fields=data.trim().split(" ");
        long code=Long.parseLong(fields[1]);
        int arm=Integer.parseInt(fields[2]),all=Integer.parseInt(fields[4]);
        if(code>Integer.MAX_VALUE||arm>MAX_BYTES||all>MAX_BYTES)throw new IOException();
        return new UpdateFeed((int)code,arm64,arm64?arm:all,fields[arm64?3:5],data,"",0,early);
    }
    // A display hint bound to this installation and ABI. On tap the live
    // manifest must still match this exact offer before any transfer.
    String snapshot(long base,long installedAt){
        // Only a standard QA offer can survive a restart as a display hint.
        if(direct||early)return "";
        return base+" "+installedAt+" "+name+"\n"+manifest;
    }
    static UpdateFeed cached(String snapshot,long base,long installedAt,boolean arm64){
        if(snapshot==null||snapshot.length()>384)return null;
        try{
            UpdateFeed feed=parse(snapshot.substring(snapshot.indexOf('\n')+1),arm64);
            return feed.version>base&&snapshot.equals(feed.snapshot(base,installedAt))?feed:null;
        }catch(IOException invalid){return null;}
    }
    private boolean valid(){return !direct||System.currentTimeMillis()/1000L<expires;}
    boolean newer(long installed,int staged){
        return valid()&&version>Math.max(installed,staged);
    }
    boolean sameApk(UpdateFeed other){
        return other!=null&&valid()&&early==other.early&&offer.equals(other.offer)&&name.equals(other.name)&&bytes==other.bytes&&sha.equals(other.sha);
    }
    boolean matches(int requested,long installed,int page){
        return requested==version&&newer(installed,page);
    }
    static boolean fresh(long at,long now,boolean manual){
        return at>0&&now>=at&&now-at<=(manual?120000L:30000L);
    }
    static boolean restore(int expected,int installed,long at,long now,boolean manual,boolean interactive,boolean locked){
        return expected>0&&expected==installed&&interactive&&!locked&&fresh(at,now,manual);
    }
    boolean accepts(long installed,String packageName,long code,String signer){
        return valid()&&version>installed&&version==code&&PACKAGE.equals(packageName)&&SIGNER.equals(signer);
    }
    static MessageDigest digest(){
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
    static String hex(byte[] bytes){
        StringBuilder out=new StringBuilder();
        for(byte b:bytes)out.append(Character.forDigit((b&255)>>4,16)).append(Character.forDigit(b&15,16));
        return out.toString();
    }
    static boolean trusted(URL url){
        String host=url.getHost();
        return "https".equals(url.getProtocol())&&url.getUserInfo()==null&&url.getPort()==-1&&
            ("github.com".equals(host)||"release-assets.githubusercontent.com".equals(host)||
             "objects.githubusercontent.com".equals(host));
    }
    static void copy(InputStream in,OutputStream out,int limit,String expected)throws IOException{
        copy(in,out,limit,expected,()->true);
    }
    static void copy(InputStream in,OutputStream out,int limit,String expected,BooleanSupplier active)throws IOException{
        byte[] block=new byte[32768];
        MessageDigest digest=digest();
        long start=System.nanoTime();
        int count=0;
        for(int n;(n=in.read(block))!=-1;){
            if(!active.getAsBoolean())throw new InterruptedIOException();
            count+=n;
            if(count>limit||System.nanoTime()-start>TRANSFER_NANOS)throw new IOException();
            digest.update(block,0,n);
            if(out!=null)out.write(block,0,n);
        }
        if(expected!=null&&(count!=limit||!expected.equals(hex(digest.digest()))))throw new IOException();
    }
    static void fetch(String file,OutputStream out,int limit,String expected,BooleanSupplier active)throws IOException{
        fetch(file,limit,active,stream->{copy(stream,out,limit,expected,active);return null;});
    }
    // Distinguish an explicit missing policy from a transport or stream failure.
    static final class PolicyMissing extends IOException {}
    interface Reader<T,E extends Exception> { T read(InputStream stream)throws E; }
    // The request owns the stream even when a reader stops at a signed header.
    static <T,E extends Exception> T fetch(String file,int limit,BooleanSupplier active,Reader<T,E> reader)throws IOException,E{
        return fetchAt(BASE,file,limit,active,reader);
    }
    private static <T,E extends Exception> T fetchAt(String base,String file,int limit,BooleanSupplier active,Reader<T,E> reader)throws IOException,E{
        // A CDN may cache a redirect to yesterday's manifest even with useCaches off.
        // Share a short public bucket across installations. Never put a device ID in a URL.
        boolean metadata=file.equals("update.txt")||file.startsWith("control-v1")||file.equals("offers.txt");
        URL url=new URL(base+file+(metadata?"?t="+System.currentTimeMillis()/10000L:""));
        for(int redirects=0;redirects<=3&&trusted(url);redirects++){
            if(!active.getAsBoolean())throw new InterruptedIOException();
            HttpsURLConnection connection=(HttpsURLConnection)url.openConnection();
            try{
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(15000);
                connection.setUseCaches(false);
                connection.setRequestProperty("Accept-Encoding","identity");
                connection.setRequestProperty("User-Agent","Genie-QA");
                int status=connection.getResponseCode();
                if(status==301||status==302||status==303||status==307||status==308){
                    String location=connection.getHeaderField("Location");
                    if(location==null)throw new IOException();
                    url=new URL(url,location);
                    continue;
                }
                if(status==404&&("control-v1.bin".equals(file)||"control-v1-reserve.bin".equals(file)))
                    throw new PolicyMissing();
                if(status!=200||connection.getContentLengthLong()>limit)throw new IOException();
                try(InputStream stream=connection.getInputStream()){return reader.read(stream);}
            }finally{connection.disconnect();}
        }
        throw new IOException();
    }
    static UpdateFeed latest(boolean arm64,BooleanSupplier active)throws IOException{
        return channel(arm64,active,false);
    }
    static UpdateFeed channel(boolean arm64,BooleanSupplier active,boolean early)throws IOException{
        return fetchAt(early?EARLY:BASE,"update.txt",256,active,in->{
            ByteArrayOutputStream buffer=new ByteArrayOutputStream();
            copy(in,buffer,256,null,active);
            return parse(new String(buffer.toByteArray(),StandardCharsets.US_ASCII),arm64,early);
        });
    }
    // All opted-in installations request the same object. The recipient code
    // stays local. Only matching an unexpired scope can select the separate tag.
    static UpdateFeed direct(String data,boolean arm64,String code,long now)throws IOException{
        if(data==null||data.length()>DIRECT_LIMIT||code==null||!code.matches("GDU1-[0-9a-f]{64}"))throw new IOException();
        String[] lines=data.split("\n",-1);
        if(lines.length<4||lines.length>67||!lines[lines.length-1].isEmpty()||
                !lines[0].matches("gd1 [1-9][0-9]{9} [1-9][0-9]{9} [0-9a-f]{32}"))throw new IOException();
        String[] header=lines[0].split(" ");
        long issued=Long.parseLong(header[1]),expires=Long.parseLong(header[2]);
        if(issued>now||expires<=now||expires-issued>86400)return null;
        UpdateFeed apk=parse(lines[1]+"\n",arm64);
        byte[] expected;
        try{
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(code.getBytes(StandardCharsets.US_ASCII),"HmacSHA256"));
            String body=lines[0]+"\n"+apk.manifest;
            expected=hex(mac.doFinal(body.getBytes(StandardCharsets.US_ASCII))).getBytes(StandardCharsets.US_ASCII);
        }catch(java.security.GeneralSecurityException unavailable){throw new IOException();}
        String matched=null;
        for(int i=2;i<lines.length-1;i++){
            if(!lines[i].matches("[0-9a-f]{64}"))throw new IOException();
            if(MessageDigest.isEqual(expected,lines[i].getBytes(StandardCharsets.US_ASCII))){
                if(matched!=null)throw new IOException();
                matched=lines[i];
            }
        }
        return matched==null?null:new UpdateFeed(apk.version,arm64,apk.bytes,apk.sha,apk.manifest,matched,expires,false);
    }
    static UpdateFeed latest(boolean arm64,BooleanSupplier active,String code)throws IOException{
        return latest(arm64,active,code,false,v->1);
    }
    // Visible offers beat preloads. A tie stays with the earlier source,
    // so the regular QA channel wins once the same build has been promoted.
    private static UpdateFeed choose(UpdateFeed current,UpdateFeed candidate,IntUnaryOperator priority){
        if(current==null)return candidate;
        if(candidate==null)return current;
        int a=priority.applyAsInt(current.version),b=priority.applyAsInt(candidate.version);
        return b>a||b==a&&candidate.version>current.version?candidate:current;
    }
    static UpdateFeed latest(boolean arm64,BooleanSupplier active,String code,boolean early,IntUnaryOperator priority)throws IOException{
        UpdateFeed selected=null;
        try{selected=latest(arm64,active);}catch(IOException unavailable){/* Independent channels. */}
        if(!active.getAsBoolean())throw new InterruptedIOException();
        if(code!=null&&code.matches("GDU1-[0-9a-f]{64}"))try{
            UpdateFeed targeted=fetchAt(DIRECT,"offers.txt",DIRECT_LIMIT,active,in->{
                ByteArrayOutputStream buffer=new ByteArrayOutputStream();
                copy(in,buffer,DIRECT_LIMIT,null,active);
                return direct(new String(buffer.toByteArray(),StandardCharsets.US_ASCII),arm64,code,System.currentTimeMillis()/1000L);
            });
            selected=choose(selected,targeted,priority);
        }catch(IOException unavailable){/* Optional. */}
        if(!active.getAsBoolean())throw new InterruptedIOException();
        if(early)try{
            selected=choose(selected,channel(arm64,active,true),priority);
        }catch(IOException unavailable){/* A missing developer feed leaves the existing channels usable. */}
        if(!active.getAsBoolean())throw new InterruptedIOException();
        if(selected==null)throw new IOException();
        return selected;
    }
    void download(File target,BooleanSupplier active)throws IOException{
        if(!valid())throw new IOException();
        try(OutputStream out=new FileOutputStream(target)){
            fetchAt(early?EARLY:direct?DIRECT:BASE,name,bytes,active,in->{
                copy(in,out,bytes,sha,()->active.getAsBoolean()&&valid());
                return null;
            });
        }
    }
    void verify(File target)throws IOException{
        try(InputStream in=new FileInputStream(target)){
            copy(in,null,bytes,sha);
        }
    }
}
