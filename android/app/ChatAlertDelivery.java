package io.akeyo.genie.qa;

/** Compare a message event separately from the revision that authorizes
 * its buttons. No address or content is written to delivery preferences. */
final class ChatAlertDelivery {
    final String marker;
    final boolean changed, fresh;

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
