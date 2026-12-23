package io.akeyo.genie.qa;

/** All inputs synthetic. Also exports three public status strings to the private audio test. */
public final class DevObservationTest {
    public static void main(String[] args){
        DevObservation p=new DevObservation();
        if(args.length==1&&args[0].equals("--voice")){
            System.out.println(p.record("clipped","navigation",0).status());
            System.out.println(p.record("delay","calls",10000).status());
            System.out.println(p.record("recovered","calls",12000).status());
            System.out.println(p.record("delay","send",20000).status());
            return;
        }
        assert p.record("delay","private label",0)==null;
        assert p.record("clipped","calls",0)==null;
        assert p.record("unknown","calls",0)==null;
        assert p.record("recovered","calls",0)==null;
        DevObservation.Fact delay=p.record("delay","calls",100);
        assert delay.seq==1&&delay.status().contains("delayed");
        assert p.announce(delay,100,true);
        assert !p.announce(delay,101,true);
        assert p.record("delay","calls",110)==null;
        assert p.record("recovered","menu",300)==null;
        DevObservation.Fact resolved=p.record("recovered","calls",2000);
        assert p.announce(resolved,2000,true);
        assert p.record("recovered","calls",2001)==null;
        assert !p.announce(p.record("slow","interface",2200),2200,true);
        assert p.current(7201)==null;
        assert !p.announce(p.record("delay","send",8000),8100,false);
        DevObservation.Fact late=p.record("recovered","send",10500);
        assert late.status().contains("unconfirmed")&&!p.announce(late,10500,true);
        assert p.record("error","interface",11000)!=null;
        assert !p.announce(p.current(13000),13000,true);
        DevObservation.Fact clipped=p.record("clipped","header",14000);
        p.reset();
        assert p.current(14001)==null&&!p.announce(clipped,14001,true);
        assert p.record("recovered","calls",14002)==null;
        assert p.record("clipped","header",14003).seq>clipped.seq;
        System.out.println("Observation expiry, closed labels, busy, single recovery and reset passed");
    }
}
