package io.akeyo.genie.qa;

import java.io.IOException;
import java.security.*;
import java.util.*;
import static io.akeyo.genie.qa.ReleaseControl.Decision.*;

final class ReleaseControlTest {
    static final long now=1_800_000_000L;
    static final byte[] seed=new byte[16];
    static KeyPair pair;
    interface Attempt { void run()throws Exception; }
    static void reject(Attempt attempt)throws Exception{
        try{attempt.run();throw new AssertionError("Expected rejection");}
        catch(IOException|GeneralSecurityException|IllegalArgumentException expected){}
    }
    static ReleaseControl update(ReleaseControl previous,String action)throws Exception{
        ReleaseControl next=ReleaseControlTool.edit(previous,action,previous==null?now:previous.issued+1);
        byte[] bytes=ReleaseControlTool.sign(next,pair.getPrivate());
        ReleaseControl checked=ReleaseControl.verify(bytes,pair.getPublic());
        checked.follows(previous);
        return checked;
    }
    public static void main(String[] args)throws Exception{
        KeyPairGenerator generator=KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);pair=generator.generateKeyPair();
        ReleaseControl start=update(null,"init");
        assert start.decision(5,seed,now,true,false)==OFFER;
        assert start.decision(5,seed,now,false,true)==HIDDEN;
        assert start.decision(5,seed,now-1,true,true)==HIDDEN;
        assert start.decision(5,seed,now+ReleaseControl.LIFETIME,true,true)==HIDDEN;
        ReleaseControl freeze=update(start,"freeze 101");
        assert freeze.decision(101,seed,now+3,true,true)==FROZEN;
        assert freeze.decision(102,seed,now+3,true,true)==OFFER;
        ReleaseControl open=update(freeze,"open 101");
        assert open.decision(101,seed,now+3,true,true)==OFFER;
        ReleaseControl cancelled=update(open,"cancel 101");
        assert cancelled.decision(101,seed,now+4,true,true)==CANCELLED;
        for(String action:Arrays.asList("open 101","freeze 101","roll 101 1 0 1 0 0","recover 101 101",
                "recover 101 102","init","refresh 301","roll 9 1 0 10001 0 0","roll 9 1 2 2 0 0",
                "roll 9 1 0 5000 0 2","roll 9 1 0 1 9999999999 0","freeze 2147483648","cancel 0",
                "cancel 1\n","recover 101 0","freeze -2","open 27","anything","freeze 1;echo"))
            reject(()->update(cancelled,action));
        ReleaseControl recover=update(cancelled,"recover 101 100");
        assert recover.restoreBundled(100,101,now+6,true);
        assert !recover.restoreBundled(100,102,now+6,true);
        assert !recover.restoreBundled(99,101,now+6,true);
        assert !recover.restoreBundled(100,101,now+6,false);
        assert !recover.restoreBundled(100,101,now+10+ReleaseControl.LIFETIME,true);
        assert !recover.restoreBundled(101,101,now+6,true);
        assert recover.decision(101,seed,now+6,true,true)==CANCELLED;
        reject(()->update(recover,"recover 101 99"));
        reject(()->new ReleaseControl(now+99,Collections.emptyMap()).follows(recover));
        reject(()->new ReleaseControl(now+1,Collections.emptyMap()).follows(freeze));
        reject(()->start.follows(open));
        recover.follows(recover);
        ReleaseControl timed=update(recover,"roll 102 43 0 10000 1800000100 1");
        assert timed.decision(102,seed,now+99,true,true)==STAGE;
        assert timed.decision(102,seed,now+99,true,false)==HIDDEN;
        assert timed.decision(102,seed,now+99,false,true)==HIDDEN;
        assert timed.decision(102,seed,now+100,true,true)==OFFER;
        assert timed.decision(102,null,now+100,true,true)==HIDDEN;
        ReleaseControl split=update(update(timed,"roll 102 43 0 2500 0 0"),"roll 103 43 2500 10000 0 0");
        ReleaseControl expanded=update(split,"roll 102 43 0 5000 0 0");
        int accepted=0;
        Random random=new Random(42);
        for(int i=0;i<5000;i++){
            random.nextBytes(seed);
            boolean a=split.decision(102,seed,now+20,true,true)==OFFER;
            boolean b=split.decision(103,seed,now+20,true,true)==OFFER;
            assert a!=b;
            if(a){
                accepted++;
                assert expanded.decision(102,seed,now+20,true,true)==OFFER;
            }
        }
        assert accepted>1050&&accepted<1450;
        byte[] wire=ReleaseControlTool.sign(expanded,pair.getPrivate());
        reject(()->ReleaseControl.verify(wire,generator.generateKeyPair().getPublic()));
        for(int index:new int[]{0,1,2,200,258,wire.length-1}){
            byte[] altered=wire.clone();altered[index]^=1;
            reject(()->ReleaseControl.verify(altered,pair.getPublic()));
        }
        reject(()->ReleaseControl.verify(Arrays.copyOf(wire,wire.length-1),pair.getPublic()));
        reject(()->ReleaseControl.verify(new byte[ReleaseControl.MAX_WIRE+1],pair.getPublic()));
        System.out.println("Signed lifecycle, replay, expiry, consent, delayed release, recovery and 5,000 cohort assignments passed.");
    }
}
