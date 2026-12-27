package io.akeyo.genie.qa;

public final class ChatAlertDeliveryTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        check(ChatAlertDelivery.preference(null)==2);
        for(int style=0;style<=3;style++)check(ChatAlertDelivery.preference(style)==style);
        for(Object bad:new Object[]{"2",false,4,-1})check(ChatAlertDelivery.preference(bad)==0);
        check(ChatAlertDelivery.counts("Telegram",1,1,true).equals("New Telegram message"));
        check(ChatAlertDelivery.counts("SMS",3,1,false).equals("3 הודעות חדשות ב־SMS"));
        check(ChatAlertDelivery.style(-1)==0&&ChatAlertDelivery.style(4)==0);
        for(String kind:new String[]{"photo","video","audio","sticker","file","contact","location","poll"}){
            String en=ChatAlertDelivery.attachment(kind,true,""),he=ChatAlertDelivery.attachment(kind,false,"");
            check(!en.isEmpty()&&!he.isEmpty()&&!en.equals(he));
        }
        check(ChatAlertDelivery.attachment("other",true,"summary").equals("summary"));
        String event="00112233445566778899aabbccddeeff",next="11112233445566778899aabbccddeeff";
        ChatAlertDelivery receipt=new ChatAlertDelivery("","v1",2,event);
        check(receipt.fresh&&receipt.post(()->false));
        ChatAlertDelivery duplicate=new ChatAlertDelivery(receipt.marker,"v1",2,event);
        check(!duplicate.changed&&!duplicate.post(()->true));
        ChatAlertDelivery edit=new ChatAlertDelivery(receipt.marker,"v2",2,event);
        check(!edit.fresh&&edit.post(()->true)&&!edit.post(()->false));
        ChatAlertDelivery partial=new ChatAlertDelivery(edit.marker,"v2",1,event);
        check(!partial.fresh&&partial.post(()->true)&&!partial.post(()->false));
        ChatAlertDelivery arrival=new ChatAlertDelivery(partial.marker,"v3",2,next);
        check(arrival.fresh&&arrival.post(()->false));
        check(receipt.visible(false,false,false));
        check(!duplicate.visible(false,false,false)&&duplicate.visible(false,true,false));
        check(!edit.visible(false,false,false)&&edit.visible(false,false,true)&&edit.visible(true,false,false));
        check(ChatAlertDelivery.counts("WhatsApp",218,5,true).equals("218 messages in 5 chats"));
        check(ChatAlertDelivery.counts("WhatsApp",1,1,false).equals("הודעה חדשה ב־WhatsApp"));
        check(ChatAlertDelivery.content("audio","🎙 Voice message",false,"fallback").contains("הודעה קולית"));
        check(ChatAlertDelivery.content("audio","voice-note.webm",true,"fallback").equals("Audio"));
        check(ChatAlertDelivery.content("photo","Sunset",true,"fallback").equals("Photo · Sunset"));
        check(ChatAlertDelivery.content("text","",true,"fallback").equals("fallback"));
        long now=10000000;
        ChatAlertDelivery.Burst burst=new ChatAlertDelivery.Burst();
        check(!burst.alert(true,now-121000,now,0));
        check(burst.alert(true,now-200,now,0));
        for(int t=0;t<3000;t+=150)check(!burst.alert(true,now,now,t));
        check(!burst.alert(false,now,now,4000)&&burst.alert(true,now,now,4100));
        for(String legacy:new String[]{"v1","v1:2"}){
            ChatAlertDelivery migrated=new ChatAlertDelivery(legacy,"v1",2,event);
            check(!migrated.fresh&&migrated.post(()->true)&&!migrated.post(()->false));
        }
    }
}
