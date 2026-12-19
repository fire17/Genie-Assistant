package io.akeyo.genie.qa;

public final class ChatAlertDeliveryTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        for(int style=0;style<=3;style++)check(ChatAlertDelivery.style(style)==style);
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
        for(String legacy:new String[]{"v1","v1:2"}){
            ChatAlertDelivery migrated=new ChatAlertDelivery(legacy,"v1",2,event);
            check(!migrated.fresh&&migrated.post(()->true)&&!migrated.post(()->false));
        }
    }
}
