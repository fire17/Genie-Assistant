package io.akeyo.genie.qa;

import java.security.GeneralSecurityException;

final class GalleryTicketTest {
    private static void reject(GalleryTicket issuer,String value)throws Exception{
        try{issuer.open(value);throw new AssertionError("Expected a stale or invalid item");}
        catch(GeneralSecurityException|IllegalArgumentException expected){}
    }
    public static void main(String[] args)throws Exception{
        GalleryTicket session=new GalleryTicket(),other=new GalleryTicket();
        for(String mime:new String[]{"image/jpeg","image/webp","image/png","video/mp4"}){
            GalleryTicket.Row a=new GalleryTicket.Row(19,200,205,4000123456L,202,mime);
            GalleryTicket.Row changed=new GalleryTicket.Row(19,200,205,4000123456L,203,mime);
            String pick=session.seal(a),key=session.key(a);
            assert pick.matches("[A-Za-z0-9_-]{40,160}")&&key.matches("[A-Za-z0-9_-]{40,160}");
            GalleryTicket.Row read=session.open(pick);
            assert a.same(read)&&!read.same(changed);
            assert read.video()==mime.startsWith("video/");
            assert session.key(read).equals(key)&&!session.key(changed).equals(key);
            assert !key.equals(other.key(a));
            reject(other,pick);
            reject(session,pick.substring(1));
            reject(session,null);
            reject(session,"content://files/any");
            assert ChatSaveCopy.extension(mime)!=null;
        }
        try{
            new GalleryTicket.Row(1,2,3,4,5,"application/pdf");
            throw new AssertionError("Unexpected non-visual media");
        }catch(IllegalArgumentException expected){}
        assert ChatSaveCopy.extension("../../other")==null;
        assert ChatSaveCopy.extension(null)==null;
        for(String bad:new String[]{null,""," .","../foo","x/y.jpg","a\\b","foo\nbar","f\u202Etxt.exe","content:doc","foo\u2069.png"})
            assert ChatSaveCopy.telegramName(bad).equals("Telegram.bin");
        assert ChatSaveCopy.telegramName("דו״ח חודשי.pdf").equals("דו״ח חודשי.pdf");
        System.out.println("Gallery row round trips, selection identity, session isolation, changed rows and export types passed");
    }
}
