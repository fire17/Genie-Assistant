package io.akeyo.genie.qa;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

public final class CallRecTranscriptTest {
    private static void check(boolean valid){if(!valid)throw new AssertionError();}
    private static void denied(CallRecTranscript t,File file,BooleanSupplier gesture,String reason){
        try{t.request(file,gesture);throw new AssertionError(reason);}
        catch(IOException e){check(reason.equals(e.getMessage()));}
    }
    public static void main(String[] args)throws Exception{
        CallRecTranscript off=new CallRecTranscript();
        check(!off.available());
        denied(off,null,()->{throw new AssertionError();},"unavailable");
        File file=File.createTempFile("synthetic-",".bin");
        try{
            Files.write(file.toPath(),new byte[]{42});
            AtomicBoolean tapped=new AtomicBoolean(true);
            BooleanSupplier consume=()->tapped.getAndSet(false);
            CallRecTranscript fake=new CallRecTranscript((in,cancelled)->{
                check(in.read()==42&&in.read()==-1&&!cancelled.getAsBoolean());
                return "synthetic";
            });
            check(fake.available());
            denied(fake,file,()->false,"gesture");
            denied(fake,null,()->true,"missing");
            check("synthetic".equals(fake.request(file,consume)));
            denied(fake,file,consume,"gesture");
            CallRecTranscript[] task=new CallRecTranscript[1];
            task[0]=new CallRecTranscript((in,cancelled)->{
                denied(task[0],file,()->true,"busy");
                task[0].cancel();
                check(cancelled.getAsBoolean());
                return "discard";
            });
            denied(task[0],file,()->true,"cancelled");
            denied(new CallRecTranscript((in,cancelled)->" "),file,()->true,"empty");
        }finally{Files.deleteIfExists(file.toPath());}
        System.out.println("Offline transcript gate is disabled by default and enforces user gesture and cancellation");
    }
}
