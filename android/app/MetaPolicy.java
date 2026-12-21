package io.akeyo.genie.qa;

import java.net.URI;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/** Login is restricted to an app-private sign-in profile. The local chat
 * page has no URL parameter, cookie API or arbitrary method on this bridge. */
final class MetaPolicy {
    static boolean known(String p){return "messenger".equals(p)||"instagram".equals(p);}
    static String domain(String p){
        if(!known(p))throw new IllegalArgumentException();
        return "instagram".equals(p)?"instagram.com":"facebook.com";
    }
    static String home(String p){return "https://www."+domain(p)+"/";}
    static boolean safe(String p,String url){
        if(!known(p)||url==null||url.indexOf('\\')>=0)return false;
        try{
            URI u=URI.create(url);
            if(!"https".equals(u.getScheme())||u.getRawUserInfo()!=null||u.getPort()!=-1)return false;
            String host=u.getHost(),base=domain(p);
            return base.equals(host)||("www."+base).equals(host)||("m."+base).equals(host)||
                "instagram".equals(p)&&Arrays.asList("www.facebook.com","m.facebook.com","accountscenter.instagram.com").contains(host);
        }catch(RuntimeException e){return false;}
    }
    static boolean landed(String p,String url){
        if(!safe(p,url))return false;
        URI u=URI.create(url);
        if(!u.getHost().endsWith(domain(p)))return false;
        String path=u.getPath();
        if(path.isEmpty()||path.equals("/"))return true;
        return "instagram".equals(p)?path.matches("/(?:accounts/onetap|direct(?:/inbox|/t/[0-9]+)?)/?"):
            path.equals("/home.php")||path.matches("/messages(?:/e2ee)?(?:/t/[0-9]+)?/?");
    }
    static Map<String,String> session(String p,String header){
        if(!known(p)||header==null||header.length()>32768)return null;
        boolean ig=p.equals("instagram");
        String[] keys=ig?new String[]{"sessionid","ds_user_id","csrftoken","rur","shbid","shbts","mid","ig_did"}:
            new String[]{"xs","c_user","datr","sb","fr"};
        Map<String,String> out=new HashMap<>();
        for(String pair:header.split(";")){
            int split=pair.indexOf('=');
            if(split<1)continue;
            String name=pair.substring(0,split).trim(),value=pair.substring(split+1).trim();
            if(!Arrays.asList(keys).contains(name)||value.isEmpty())continue;
            if(value.length()>4096||!value.matches("[!-~]+"))return null;
            out.putIfAbsent(name,value);
        }
        for(int i=0;i<3;i++)if(!out.containsKey(keys[i]))return null;
        return out.get(keys[1]).matches("[1-9][0-9]{0,19}")?out:null;
    }
    static boolean scope(String id){return id!=null&&id.matches("[a-f0-9]{32}");}
    static boolean operation(String op){
        return Arrays.asList("connect","retry","disconnect","state","list","thread","send").contains(op);
    }
    static boolean gesture(String op){
        return "connect".equals(op)||"retry".equals(op)||"disconnect".equals(op)||"send".equals(op);
    }
}
