package io.akeyo.genie.qa;

public class StoryClockTest {
    static void check(boolean value){if(!value)throw new AssertionError();}
    public static void main(String[] args){
        check(StoryClock.testBuild("io.akeyo.genie.qa")&&StoryClock.testBuild("io.akeyo.genie.beta"));
        check(!StoryClock.testBuild("io.akeyo.genie"));
        check(StoryClock.pairedDefault(true,false,"off"));
        check(!StoryClock.pairedDefault(false,false,"off"));
        check(!StoryClock.pairedDefault(true,true,"off"));
        check(StoryClock.pairedDefault(true,true,"on"));
        StoryClock c=new StoryClock();
        long t=1800000000000L;
        byte[] voice={'G','V',1,2};
        c.crash(voice,t);
        check(c.rows.isEmpty());
        c.active(true,t,0);
        c.crash(null,t);
        c.crash(new byte[]{'G','V',1,9},t);
        c.crash(new byte[]{'G','V',1,2,3},t);
        check(c.rows.size()==3 && c.rows.getLast().name.equals("crash"));
        c.crash(voice,t);
        check(c.rows.removeLast().name.equals("crash"));
        check(c.rows.removeLast().name.equals("call_error"));
        c.clear();
        c.resume(1,"welcome",t,0);
        c.action(1,"role_open",t);
        check(c.rows.isEmpty() && c.current.isEmpty());
        c.active(true,t+500,500);
        c.screen(1,"welcome",t+700,700);
        c.action(1,"role_open",t+800);
        c.screen(1,"a phone number",t+800,800);
        c.action(1,"a message",t+800);
        check(c.rows.size()==2 && c.current.equals("welcome"));
        // Wall-clock changes cannot lengthen a visit.
        c.screen(1,"settings",t-1000,1250);
        check(c.rows.toArray(new StoryClock.Row[0])[2].duration==750);
        c.resume(2,"assistant",t+1500,1500);
        c.action(1,"wa_start",t+1510);
        check(c.current.equals("assistant") && c.rows.getLast().kind.equals("enter"));
        c.screen(1,"wa_request",t+1530,1530);
        check(c.current.equals("assistant"));
        c.pause(2,t+1700,1700);
        check(c.current.equals("wa_request") && c.elapsed(1900)==200);
        c.pause(1,t+2000,2000);
        check(c.current.isEmpty() && c.rows.getLast().duration==300 && c.elapsed(50000)==0);
        c.resume(1,"wa_request",t+50000,50000);
        c.screen(1,"wa_qr",t+50123,50123);
        StoryClock.Row[] list=c.rows.toArray(new StoryClock.Row[0]);
        check(list[list.length-2].duration==123);
        c.active(false,t+50150,50150);
        int n=c.rows.size();
        c.screen(1,"inbox",t+51000,51000);
        c.event("call_end",t+51100);
        check(c.rows.size()==n && c.current.isEmpty());
        c.active(true,t+52000,52000);
        check(c.current.equals("inbox") && c.elapsed(52100)==100);
        for(int i=0;i<500;i++)c.action(1,"wa_retry",t+53000+i);
        check(c.rows.size()==96 && c.rows.getLast().seq-c.rows.getFirst().seq==95);
        c.clear();
        check(c.rows.isEmpty() && c.current.isEmpty() && c.seq==0);
        try{
            c.restore(new StoryClock.Row(1,t,"event","wa_code","private",0));
            throw new AssertionError();
        }catch(IllegalArgumentException expected){}
        System.out.println("Timing consent, foreground, overlay restoration, bounded rows and content rejection passed.");
    }
}
