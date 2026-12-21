package io.akeyo.genie.qa;

public final class MetaPolicyTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        String instagram="instagram",messenger="messenger";
        check(MetaPolicy.landed(instagram,"https://www.instagram.com/direct/inbox/"));
        check(MetaPolicy.landed(messenger,"https://m.facebook.com/home.php"));
        for(String url:new String[]{"https://www.facebook.com.bad.invalid/","https://www.facebook.com@other.invalid/",
            "https://www.facebook.com:8310/","https://foo.facebook.com/","http://www.facebook.com/",
            "https://www.instagram.com/","file:///","content://anything","javascript:alert(1)","intent://app"}){
            check(!MetaPolicy.safe(messenger,url));
        }
        check(!MetaPolicy.landed(messenger,"https://www.facebook.com/checkpoint/"));
        check(!MetaPolicy.landed(instagram,"https://www.instagram.com/accounts/login/"));
        check(!MetaPolicy.landed(instagram,"https://www.facebook.com/"));
        check(MetaPolicy.session(instagram,null)==null);
        check(MetaPolicy.session(messenger,"unexpected=discard")==null);
        check(MetaPolicy.session(messenger,"datr=fixture; xs=fixture; c_user=1; other=ignored").size()==3);
        check(MetaPolicy.session(instagram,"sessionid=fixture; ds_user_id=1; csrftoken=fixture; other=ignored").size()==3);
        check(!MetaPolicy.operation("export")&&!MetaPolicy.operation("loginURL"));
        check(MetaPolicy.gesture("connect")&&MetaPolicy.gesture("send")&&MetaPolicy.gesture("retry")&&MetaPolicy.gesture("disconnect"));
        check(!MetaPolicy.scope("../outside"));
        System.out.println("Meta sign-in navigation, provider boundaries and gesture policy passed");
    }
}
