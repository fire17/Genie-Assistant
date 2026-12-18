package io.akeyo.genie.qa;

import java.util.Arrays;

/** Pure synthetic cases. No Android runtime, SIM, inbox or contacts needed. */
public final class ChatSmsTest {
    private static void check(boolean condition){if(!condition)throw new AssertionError();}
    public static void main(String[] args){
        String target="+12025550123";
        check(SmsRules.numeric("+1 (202) 555-0123").equals(target));
        check(SmsRules.valid(target,"Testing"));
        check(SmsRules.valid("02025550123","בדיקה"));
        String local="2025550123";
        check(!SmsRules.knownSim(-1)&&!SmsRules.knownSim(Integer.MAX_VALUE));
        check(SmsRules.matchesRecipient(local,local,3,3));
        check(!SmsRules.matchesRecipient(local,local,3,4));
        check(!SmsRules.matchesRecipient(local,local,-1,4));
        check(!SmsRules.matchesRecipient(local,local,-1,-1));
        check(!SmsRules.matchesRecipient(local,local,Integer.MAX_VALUE,Integer.MAX_VALUE));
        check(SmsRules.matchesRecipient(target,target,-1,4));
        check(SmsRules.matchesRecipient(target,target,3,4));
        check(!SmsRules.matchesRecipient(target,target,3,-1));
        check(!SmsRules.matchesRecipient(target,"+12025550124",3,3));
        check(!SmsRules.matchesRecipient(target,local,3,3));
        check(!SmsRules.matchesRecipient(target,null,3,3));
        check(!SmsRules.matchesRecipient("Company","Company",3,3));
        for(String bad:new String[]{"","20255","*321#","+00000000","+12025550123,2","12025550123;3",
                "12025550123\n","12025550123@other","1234567890123456","12+3456789","Service2025550123"}){
            check(!SmsRules.valid(bad,"test"));
            check(!SmsRules.phone(SmsRules.numeric(bad)));
        }
        check(!SmsRules.valid(target,null)&&!SmsRules.valid(target," \t\n")&&!SmsRules.valid(target,"a\0b"));
        char[] chars=new char[1600];Arrays.fill(chars,'א');
        check(SmsRules.valid(target,new String(chars))&&!SmsRules.valid(target,new String(chars)+"!"));

        check(SmsRules.jid("47@sms")&&!SmsRules.jid("47@s.whatsapp.net")&&!SmsRules.jid("1 OR 1=1@sms"));
        check(SmsRules.cursor("")&&SmsRules.cursor("1000:25"));
        for(String bad:new String[]{"1000","1:","1:0 OR 1","0:1:2","1000:-2"})check(!SmsRules.cursor(bad));
        check(Arrays.equals(SmsRules.args("1000:25"),new String[]{"1000","1000","25"}));
        check(Arrays.equals(SmsRules.args("1000:25","47"),new String[]{"47","1000","1000","25"}));
        check(Arrays.equals(SmsRules.args("","47"),new String[]{"47"}));

        check(SmsRules.readError(7,7,true,true,false,false)==null);
        check(SmsRules.readError(7,7,true,true,true,true)==null);
        check("permission".equals(SmsRules.readError(7,7,true,false,false,false)));
        check("permission".equals(SmsRules.readError(7,7,true,true,true,false)));
        check("cancelled".equals(SmsRules.readError(7,7,false,true,true,true)));
        check("cancelled".equals(SmsRules.readError(7,9,true,true,true,true)));

        SmsRules.Parts send=new SmsRules.Parts(3);
        check(send.record(2,true)==null&&send.record(2,false)==null);
        check(send.record(-1,true)==null&&send.record(3,false)==null);
        check(send.record(0,false)==null&&"partial".equals(send.record(1,true)));
        check(send.record(1,true)==null);
        SmsRules.Parts success=new SmsRules.Parts(2);
        check(success.record(1,true)==null&&"sent".equals(success.record(0,true)));
        check("failed".equals(new SmsRules.Parts(1).record(0,false)));
        System.out.println("SMS thread recipients, SIM matching, cursors, revocation, locked reads and per-part sent outcomes passed");
    }
}
