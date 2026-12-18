package io.akeyo.genie.qa;

import java.time.*;

/** Synthetic, offline boundary tests for native Gmail and Calendar handoffs. */
public final class WorkspaceActionsTest {
    private static void check(boolean value){if(!value)throw new AssertionError();}
    private static String size(int n){return new String(new char[n]).replace('\0','a');}

    public static void main(String[] args){
        check(WorkspaceActionRules.recipient("person+test@example.invalid"));
        for(String bad:new String[]{null,"","a@example.invalid,b@example.invalid","a@example.invalid?bcc=x",
            "a%0A@example.invalid","a@example.invalid\r\nBcc:other@example.invalid","name <user@example.invalid>"})
            check(!WorkspaceActionRules.recipient(bad));
        check(WorkspaceActionRules.line("שלום")&&WorkspaceActionRules.line(size(512)));
        check(!WorkspaceActionRules.line("Subject\nBcc:")&&!WorkspaceActionRules.line(size(513)));
        check(WorkspaceActionRules.body("שלום\nHello")&&WorkspaceActionRules.body(size(16384)));
        check(!WorkspaceActionRules.body("a\0b")&&!WorkspaceActionRules.body(size(16385)));

        String prefix="https://www.google.com/calendar/event?eid=";
        check(WorkspaceActionRules.eventLink(prefix+"dGVzdA%3D%3D"));
        check(WorkspaceActionRules.eventLink("https://calendar.google.com/calendar/u/0/r/eventedit/test_-01"));
        check(WorkspaceActionRules.eventLink("https://calendar.google.com/calendar/event?eid=dGVzdA=="));
        for(String bad:new String[]{null,"","javascript:alert(1)","intent://calendar.google.com/calendar/event?eid=x",
            "http://www.google.com/calendar/event?eid=x","https://www.google.com@other.invalid/calendar/event?eid=x",
            "https://calendar.google.com.other.invalid/calendar/event?eid=x","https://www.google.com/url?eid=x",
            prefix,prefix+"test%26action%3DDELETE",prefix+"test#fragment",prefix+"test\n",
            prefix+"test&continue=https://other.invalid",prefix+"test&eid=other",prefix+size(2050)})
            check(!WorkspaceActionRules.eventLink(bad));

        ZoneId zone=ZoneId.of("America/New_York");
        check(WorkspaceActionRules.start(LocalDateTime.parse("2026-01-01T22:45"),zone)
            ==Instant.parse("2026-01-02T03:45:00Z").toEpochMilli());
        for(String ambiguous:new String[]{"2026-03-08T02:30","2026-11-01T01:30"}){
            try{
                WorkspaceActionRules.start(LocalDateTime.parse(ambiguous),zone);
                throw new AssertionError();
            }catch(DateTimeException expected){}
        }
        System.out.println("Draft boundaries, Calendar URL allowlist and local clock transitions passed");
    }
}
