package io.akeyo.genie.qa;

import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** Main thread only. A successful startActivity call is not proof that
 * Android brought Chat to the foreground. Only an actual resume confirms it. */
final class PairingReturn {
    static final int RESUME_GRACE_MS=600;
    private long pending;

    void approved(long token,BooleanSupplier launch,Consumer<Runnable> defer,Runnable fallback){
        pending=token;
        Runnable check=()->{
            if(pending!=token)return;
            pending=0;
            fallback.run();
        };
        try{
            if(launch.getAsBoolean()){
                defer.accept(check);
                return;
            }
        }catch(RuntimeException denied){ /* Android can also reject the launch explicitly. */ }
        check.run();
    }

    long clear(){
        long token=pending;
        pending=0;
        return token;
    }
}
