package io.akeyo.genie.qa;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;

/** Reserved for an offline engine. No engine ships and no recorder event calls this. */
final class CallRecTranscript {
    interface OfflineEngine {
        String recognize(InputStream audio, BooleanSupplier cancelled) throws IOException;
    }
    private final OfflineEngine engine;
    private final AtomicReference<AtomicBoolean> active=new AtomicReference<>();

    CallRecTranscript(){this(null);}
    CallRecTranscript(OfflineEngine engine){this.engine=engine;}
    boolean available(){return engine!=null;}

    // A future native caller must resolve the private recording itself and consume
    // a fresh user gesture for that recording. No WebView paths or consent flags.
    String request(File selected, BooleanSupplier consumeGesture) throws IOException {
        if(!available())throw new IOException("unavailable");
        AtomicBoolean stopped=new AtomicBoolean();
        if(!active.compareAndSet(null,stopped))throw new IOException("busy");
        try{
            if(consumeGesture==null||!consumeGesture.getAsBoolean())throw new IOException("gesture");
            if(selected==null||!Files.isRegularFile(selected.toPath(),LinkOption.NOFOLLOW_LINKS))
                throw new IOException("missing");
            BooleanSupplier cancelled=()->stopped.get()||Thread.currentThread().isInterrupted();
            if(cancelled.getAsBoolean())throw new IOException("cancelled");
            try(InputStream audio=Files.newInputStream(selected.toPath(),LinkOption.NOFOLLOW_LINKS)){
                String result=engine.recognize(audio,cancelled);
                if(cancelled.getAsBoolean())throw new IOException("cancelled");
                if(result==null||result.trim().isEmpty())throw new IOException("empty");
                return result;
            }
        }finally{active.set(null);}
    }
    void cancel(){
        AtomicBoolean current=active.get();
        if(current!=null)current.set(true);
    }
}
