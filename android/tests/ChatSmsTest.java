package io.akeyo.genie.qa;

import java.util.Arrays;

/** Pure synthetic cases. No Android runtime, SIM, inbox or contacts needed. */
public final class ChatSmsTest {
    private static void check(boolean condition){if(!condition)throw new AssertionError();}
    private static void contacts(){
        String a="+12025550123",b="+12025550124",local="2025550123";
        check(a.equals(SmsRules.typedNumber("\u200e+1 (202) 555-0123\u200f")));
        check(local.equals(SmsRules.typedNumber("202-555-0123")));
        for(Object bad:new Object[]{null,123456789L,"","123","++12025550123","+0123456789",
                "1234567890123456","2025550123;555","*1234567#","2025550123x5",a+","+b,"tel:"+a}){
            check("".equals(SmsRules.typedNumber(bad)));
        }
        check(a.equals(SmsRules.contactNumber("+1 (202) 555-0123",null)));
        check(a.equals(SmsRules.contactNumber("\u200e+1\u00a0202\u202f555\u20110123\u200f",null)));
        check("".equals(SmsRules.contactNumber("1-202-555-0123 x12",a)));
        check(a.equals(SmsRules.contactNumber("(202) 555-0123",a)));
        check("".equals(SmsRules.contactNumber(local,null)));
        check("".equals(SmsRules.contactNumber(a,b)));
        check("".equals(SmsRules.contactNumber(a+",123",a)));
        check("".equals(SmsRules.contactNumber(null,a)));

        SmsRules.Owner exact=new SmsRules.Owner(a);
        exact.add(21,"5550123","");
        exact.add(21,b,b);
        check(exact.id==0);
        exact.add(27,local,a);
        exact.add(27,a,a);
        check(exact.id==27&&a.equals(exact.number));
        exact.add(42,a,a);
        exact.add(27,a,a);
        check(exact.id<0&&exact.number.isEmpty());
        SmsRules.Owner conflicting=new SmsRules.Owner(a);
        conflicting.add(27,a,a);
        conflicting.add(42,a,"");
        check(conflicting.id<0);

        // An imported local address needs its own exact number, not a
        // regional guess or a fuzzy provider match on its last digits.
        SmsRules.Owner imported=new SmsRules.Owner(local);
        imported.add(27,a,a);
        imported.add(27,"5550123",a);
        check(imported.id==0);
        imported.add(27,"(202) 555-0123",a);
        check(imported.id==27&&a.equals(imported.number));
        imported.add(27,local,b);
        check(imported.id<0);
        SmsRules.Owner missing=new SmsRules.Owner(local);
        missing.add(27,local,"");
        check(missing.id<0);

        SmsRules.PhoneSet set=new SmsRules.PhoneSet();
        set.add(a,"Home",0,a);set.add(b,"Mobile",0,b);set.add(local,"Unknown",3,local);
        check(set.labels.size()==2&&set.primary().isEmpty());
        check(set.addresses.size()==2&&!set.addresses.contains(local));
        set.add(a,"Mobile",0,"(202) 555-0123");
        check(set.addresses.containsAll(Arrays.asList(a,b,local,"(202) 555-0123")));
        set.add(a,"Mobile",0,"2025550123;extension");
        set.add(a,"Mobile",0,"+12025550125");
        check(set.addresses.size()==4);
        SmsRules.PhoneSet saved=new SmsRules.PhoneSet();
        String mobile="+447700900123",national="07700900123";
        saved.add(mobile,"Mobile",0,mobile);saved.add(a,"Home",0,a);
        check(saved.searchAddresses(n->n).equals(saved.addresses));
        java.util.Set<String> aliases=saved.searchAddresses(n->{
            if(n.equals(national))return mobile;
            if(n.equals(local))return a;
            return "+19999999999";
        });
        check(aliases.size()==4&&aliases.containsAll(Arrays.asList(mobile,a,national,local)));
        check(!aliases.contains("7700900123")&&!aliases.contains("900123"));
        check(saved.labels.size()==2&&!saved.addresses.contains(national));
        set.add(a,"Main",1,a);check(a.equals(set.primary()));
        set.add(b,"Mobile",2,b);check(b.equals(set.primary()));
        set.add(a,"Home",2,a);check(set.primary().isEmpty());
        set.add(b,"Office",3,b);set.add(b,"Other",1,b);
        check(b.equals(set.primary())&&"Office".equals(set.labels.get(b)));
        check("א".equals(SmsRules.bounded("א🌟ב",2)));
        check("א".equals(SmsRules.bounded(" \u202eא\u2069 ",32)));
        check(SmsRules.bounded(null,32).isEmpty());
    }
    public static void main(String[] args){
        contacts();
        String target="+12025550123";
        check(SmsRules.numeric("+1 (202) 555-0123").equals(target));
        check(SmsRules.valid(target,"Testing"));
        SmsRules.InboxHead head=new SmsRules.InboxHead();
        check(head.stale(0)&&!head.stale(-1));
        head.loaded(0);check(!head.stale(0)&&head.stale(1));
        head.loaded(2);check(head.stale(1)&&head.stale(3)&&!head.stale(2));
        head.loaded(-1);check(!head.stale(2));
        head.reset();check(head.stale(2));
        SmsRules.Destination first=new SmsRules.Destination(target),other=new SmsRules.Destination(target);
        check(first.matches(target,first.ticket)&&!other.matches(target,first.ticket));
        check(!first.matches("+12025550124",first.ticket)&&!first.matches(target,null));
        check(!SmsRules.international("2025550123")&&!SmsRules.international("+123")&&!SmsRules.international(null));
        check(SmsRules.valid("02025550123","בדיקה"));
        String local="2025550123";
        check(!SmsRules.knownSim(-1)&&!SmsRules.knownSim(Integer.MAX_VALUE));
        // The same phone may be reachable through both SIMs. A changed
        // subscription during Android permission approval must stop the send.
        check(SmsRules.sameSim(3,3)&&!SmsRules.sameSim(3,4));
        check(!SmsRules.sameSim(3,-1)&&!SmsRules.sameSim(-1,-1));
        check(!SmsRules.sameSim(Integer.MAX_VALUE,Integer.MAX_VALUE));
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
        System.out.println("SMS multi-number contacts, ambiguity, imported numbers, thread recipients, SIM matching, cursors, revocation, locked reads and per-part sent outcomes passed");
    }
}
