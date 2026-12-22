package io.akeyo.genie.qa;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import javax.net.ssl.HttpsURLConnection;

/** The manifests come from the Python publisher on stdin. No external I/O. */
public final class DirectUpdateTest {
    private static String regular,offer,early;
    private static int publicReads,directReads;
    private static final String ROOT="/fire17/Genie-Assistant/releases/download/";
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static class Fake extends HttpsURLConnection {
        Fake(URL url){super(url);}
        public String getCipherSuite(){return "";}
        public java.security.cert.Certificate[] getLocalCertificates(){return null;}
        public java.security.cert.Certificate[] getServerCertificates(){return null;}
        public void connect(){} public void disconnect(){} public boolean usingProxy(){return false;}
        public int getResponseCode(){return 200;}
        public long getContentLengthLong(){return -1;}
        public InputStream getInputStream()throws IOException{
            check(url.getHost().equals("github.com")&&url.getRef()==null&&url.getUserInfo()==null);
            if(url.getPath().endsWith(".txt")){
                long bucket=System.currentTimeMillis()/10000L;
                check(("t="+bucket).equals(url.getQuery())||("t="+(bucket-1)).equals(url.getQuery()));
            }else check(url.getQuery()==null);
            String body;
            switch(url.getPath()){
                case ROOT+"genie-development/update.txt": body=early;break;
                case ROOT+"genie-development/Genie-101-arm64.apk": body="arm";break;
                case ROOT+"genie-development/Genie-101.apk": body="all";break;
                case ROOT+"genie-qa/update.txt": publicReads++;body=regular;break;
                case ROOT+"genie-direct/offers.txt": directReads++;body=offer;break;
                case ROOT+"genie-direct/Genie-101-arm64.apk": body="arm";break;
                case ROOT+"genie-direct/Genie-101.apk": body="all";break;
                default: throw new AssertionError();
            }
            if(body==null)throw new IOException();
            return new ByteArrayInputStream(body.getBytes(StandardCharsets.US_ASCII));
        }
    }
    private static UpdateFeed latest(String code)throws Exception{return UpdateFeed.latest(true,()->true,code);}
    private static void download(UpdateFeed feed,String bytes)throws Exception{
        File apk=File.createTempFile("fake-", ".apk");
        try{
            feed.download(apk,()->true);
            feed.verify(apk);
            check(new String(Files.readAllBytes(apk.toPath()),StandardCharsets.US_ASCII).equals(bytes));
        }finally{Files.delete(apk.toPath());}
    }
    public static void main(String[] ignored)throws Exception{
        URL.setURLStreamHandlerFactory(proto->"https".equals(proto)?new URLStreamHandler(){
            public URLConnection openConnection(URL url){return new Fake(url);}
        }:null);
        BufferedReader reader=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.US_ASCII));
        String first=reader.readLine(),second=reader.readLine(),outsider=reader.readLine();
        regular=reader.readLine()+"\n";
        String signed=reader.readLine()+"\n"+reader.readLine()+"\n"+reader.readLine()+"\n"+reader.readLine()+"\n";
        String replacement=reader.readLine()+"\n"+reader.readLine()+"\n"+reader.readLine()+"\n";
        check(latest(null).version==100&&latest("bad").version==100&&directReads==0);
        offer=signed;
        check(!latest(outsider).direct);
        UpdateFeed a=latest(first),b=UpdateFeed.latest(false,()->true,second);
        check(a.direct&&b.direct&&a.version==101&&a.sameApk(latest(first))&&!a.sameApk(latest(second)));
        check(a.snapshot(100,1).isEmpty()&&a.newer(100,0)&&!a.newer(101,0)&&!a.newer(100,101));
        check(a.accepts(100,UpdateFeed.PACKAGE,101,UpdateFeed.SIGNER));
        check(!a.accepts(101,UpdateFeed.PACKAGE,101,UpdateFeed.SIGNER));
        check(!a.accepts(100,UpdateFeed.PACKAGE,101,a.sha));
        check(!a.accepts(100,"wrong",101,UpdateFeed.SIGNER));
        download(a,"arm");
        download(b,"all");
        early=signed.split("\n")[1]+"\n";
        UpdateFeed dev=UpdateFeed.latest(true,()->true,null,true,v->1);
        check(dev.early&&!dev.direct&&dev.version==101&&dev.snapshot(100,1).isEmpty());
        check(!dev.sameApk(a)&&!dev.sameApk(UpdateFeed.parse(early,true)));
        download(dev,"arm");
        download(UpdateFeed.latest(false,()->true,null,true,v->1),"all");
        check(UpdateFeed.latest(true,()->true,first,true,v->1).direct);
        check(!UpdateFeed.latest(true,()->true,null,true,v->v==101?0:1).early);
        early="malformed";
        check(UpdateFeed.latest(true,()->true,null,true,v->1).version==100);
        long issued=Long.parseLong(signed.split(" ")[1]);
        check(UpdateFeed.direct(signed,true,first,issued-1)==null);
        check(UpdateFeed.direct(signed,true,first,issued+3600)==null);
        offer=replacement;
        check(latest(first).direct&&!a.sameApk(latest(first))&&!latest(second).direct);
        for(String invalid:new String[]{null,"",signed+"bad\n",signed.replace("101 ","102 "),
                signed.replace(a.sha,b.sha),signed.replace("gd1","gd9"),signed+signed,
                signed.substring(0,signed.length()-1),signed+new String(new char[4608])}){
            offer=invalid;
            check(!latest(first).direct);
        }
        offer=signed;
        regular=signed.split("\n")[1]+"\n";
        check(!latest(first).direct&&!a.sameApk(latest(first)));
        regular=regular.replace("101 ","102 ");
        check(latest(first).version==102&&!latest(first).direct);
        regular=null;
        check(a.sameApk(latest(first)));
        try{latest(outsider);throw new AssertionError();}catch(IOException expected){}
        int calls=publicReads+directReads;
        try{UpdateFeed.latest(true,()->false,first);throw new AssertionError();}catch(InterruptedIOException expected){}
        check(calls==publicReads+directReads);
        System.out.println("Targeted and ordinary signed APK feeds passed, including independent local recipient selection.");
    }
}
