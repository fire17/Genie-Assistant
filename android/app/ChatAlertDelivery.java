package io.akeyo.genie.qa;

/** Compare a message event separately from the revision that authorizes
 * its buttons. No address or content is written to delivery preferences. */
final class ChatAlertDelivery {
    final String marker;
    final boolean changed, fresh;

    // Restoring an unknown preview style must not opt anyone in to content.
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
    boolean post(java.util.function.BooleanSupplier showing){
        return fresh||changed&&showing.getAsBoolean();
    }
}
