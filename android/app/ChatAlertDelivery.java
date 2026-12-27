package io.akeyo.genie.qa;

/** Compare a message event separately from the revision that authorizes
 * its buttons. No address or content is written to delivery preferences. */
final class ChatAlertDelivery {
    final String marker;
    final boolean changed, fresh;

    // Bound both the notification shade and the size of a single preview read.
    static final int MAX_CARDS=5;
    static final class Burst {
        private long lastSound=-1;
        boolean alert(boolean fresh,long stamp,long now,long elapsed){
            if(!fresh||stamp<=0||now-stamp>120000||lastSound>=0&&elapsed-lastSound<3000)return false;
            lastSound=elapsed;
            return true;
        }
    }
    static String counts(String source,int count,int chats,boolean en){
        if(chats>1)return en?count+" messages in "+chats+" chats":count+" הודעות ב־"+chats+" שיחות";
        return en?(count==1?"New "+source+" message":count+" new "+source+" messages"):
            (count==1?"הודעה חדשה ב־"+source:count+" הודעות חדשות ב־"+source);
    }
    static String content(String kind,String body,boolean en,String fallback){
        if("text".equals(kind))return body.isEmpty()?fallback:body;
        if("audio".equals(kind)&&"🎙 Voice message".equals(body))return en?"🎙 Voice message":"🎙 הודעה קולית";
        String what=attachment(kind,en,fallback);
        if(body.isEmpty()||"audio".equals(kind))return what;
        return what+" · "+body;
    }
    // Only a missing preference inherits the conversation default. Explicit
    // private (0) survives upgrades and malformed saved values fail closed.
    static int preference(Object stored){
        if(stored==null)return 2;
        return stored instanceof Integer?style((Integer)stored):0;
    }
    static int style(int saved){return saved>=1&&saved<=3?saved:0;}
    static String attachment(String kind,boolean en,String fallback){
        switch(kind){
            case "photo":return en?"Photo":"תמונה";
            case "video":return en?"Video":"סרטון";
            case "audio":return en?"Audio":"שמע";
            case "sticker":return en?"Sticker":"מדבקה";
            case "file":return en?"Document":"מסמך";
            case "contact":return en?"Contact":"איש קשר";
            case "location":return en?"Location":"מיקום";
            case "poll":return en?"Poll":"סקר";
            default:return fallback;
        }
    }

    ChatAlertDelivery(String previous,String version,int count,String event){
        marker=version+":"+count+":"+event;
        changed=!marker.equals(previous);
        // Older builds recorded version or version:count. A migration can
        // refresh a visible row but must never replay an old sound.
        fresh=!previous.equals(version)&&!previous.startsWith(version+":")
                &&!(event.length()==32&&previous.endsWith(":"+event));
    }
    boolean visible(boolean restyle,boolean showing,boolean folded){
        return fresh||restyle||showing||folded;
    }
    boolean post(java.util.function.BooleanSupplier showing){
        return fresh||changed&&showing.getAsBoolean();
    }
}
