package io.akeyo.genie.qa;

import java.time.Instant;
import java.util.Collections;
import java.util.Locale;
import java.util.TimeZone;

public final class CallRecNamesTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static void time(String name,String expected){
        check(CallRecNames.originalTime(name,-1)==Instant.parse(expected).toEpochMilli());
    }
    private static void title(String name,String expected){check(expected.equals(CallRecNames.label(name)));}
    public static void main(String[] args){
        Locale locale=Locale.getDefault();
        TimeZone zone=TimeZone.getDefault();
        try{
            Locale.setDefault(Locale.US);
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Jerusalem"));
            String incoming="20250228_153024__incoming@vr-silent.m4a";
            String exported="CallRec שיחה נכנסת 2025-02-28 15.30.m4a";
            String mobile="20250630_011220__whatsapp-business@mic (1).M4A";
            time(incoming,"2025-02-28T13:30:24Z");
            time(exported,"2025-02-28T13:30:00Z");
            time(mobile,"2025-06-29T22:12:20Z");
            check(CallRecNames.silent(incoming));
            check(!CallRecNames.silent(exported)&&!CallRecNames.silent(mobile));
            title(incoming,"Incoming call");
            title(exported,"Incoming call");
            title(mobile,"WhatsApp Business");
            title("20250630_011220__meet.m4a","Google Meet");
            title("20250630_011220__test-1@mic.m4a","Test recording");
            title("CallRec Telegram 2024-02-29 08.17 (3).m4a","Telegram");
            Locale.setDefault(new Locale("he","IL"));
            title(incoming,"שיחה נכנסת");
            title(exported,"שיחה נכנסת");
            title("20250630_011220__manual@mic.m4a","הקלטה ידנית");
            title("20250630_011220__outgoing.m4a","שיחה יוצאת");
            title("20250630_011220__voip.m4a","שיחת אינטרנט");
            title("CallRec WhatsApp 2024-02-29 08.17.m4a","WhatsApp");
            for(String invalid:new String[]{null,"","demo-silent.m4a","20250229_053024__manual@mic-silent.m4a",
                "CallRec Sender 2024-01-01 24.30.m4a","20250630_011220__manual@mic-silent.m4a.mp3"}){
                check(CallRecNames.originalTime(invalid,17)==17&&!CallRecNames.silent(invalid));
            }
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"));
            check(CallRecNames.originalTime("20250309_021200__manual.m4a",17)==17);
            title(null,"");
            title("20250716_151200.wav","");
            title("2025-07-16 15.12.m4a","");
            title("1720000000000.wav","");
            title("content://example.invalid/name.ogg","");
            title("hidden%2fpart.mp3","");
            title("music/demo/sample · ארכיון.opus","sample · ארכיון");
            title("C:\\music\\clip.WAV","clip");
            title("A\u202EB\nC.mp3","A B C");
            String longName=String.join("",Collections.nCopies(99,"a"));
            title(longName+"🎧.ogg",longName);
            title(longName+"bc.mp3",longName+"b");
        }finally{Locale.setDefault(locale);TimeZone.setDefault(zone);}
        System.out.println("CallRec recording names preserve local dates and labels across legacy and exported formats");
    }
}
