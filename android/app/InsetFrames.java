package io.akeyo.genie.qa;

/** Coalesce IME motion on the UI thread. A settled inset always bypasses the queue. */
final class InsetFrames {
    interface Sink { void send(String data,Runnable done); }
    private final Sink sink;
    private String lastSent,pending;
    private boolean busy;
    private int generation;

    InsetFrames(Sink sink){this.sink=sink;}

    void reset(){
        generation++;
        busy=false;
        lastSent=pending=null;
    }

    void offer(String data,boolean moving){
        // A pending value may already equal the final inset without ever
        // reaching the WebView. Only compare against dispatched values.
        pending=null;
        if(data.equals(lastSent))return;
        if(moving&&busy){pending=data;return;}
        lastSent=data;
        if(!moving){sink.send(data,null);return;}
        busy=true;
        int session=generation;
        sink.send(data,()->{
            if(session!=generation)return;
            busy=false;
            if(pending!=null)offer(pending,true);
        });
    }
}
