package io.akeyo.genie.qa;

import java.time.*;
import java.util.regex.Pattern;

/** Validation for user-entered fields and Calendar API htmlLink values. */
final class WorkspaceActionRules {
    private WorkspaceActionRules(){}

    // Only specific Google event routes. No redirect targets, guest actions, or arbitrary parameters.
    private static final String ID="[a-zA-Z0-9_-]{1,2048}(?:=|%3D|%3d){0,2}";
    private static final Pattern LINK=Pattern.compile("https://(?:www|calendar)\\.google\\.com/calendar"+
        "(?:/u/[0-9]{1,3})?/(?:event\\?eid="+ID+"|r/eventedit/"+ID+")");
    static boolean eventLink(String link){
        return link!=null&&link.length()<=2200&&LINK.matcher(link).matches();
    }

    static boolean recipient(String to){
        // Exclude encoded headers even if a receiving mail client unescapes an address again.
        return GmailRules.address(to)&&!to.contains("%");
    }
    static boolean line(String text){
        if(text==null||text.length()>512)return false;
        for(int i=0;i<text.length();i++)if(Character.isISOControl(text.charAt(i)))return false;
        return true;
    }
    static boolean body(String text){
        return text!=null&&text.length()<=16384&&text.indexOf(0)<0;
    }

    /** Reject nonexistent or ambiguous local clock times rather than silently shifting the event. */
    static long start(LocalDateTime local,ZoneId zone){
        if(zone.getRules().getValidOffsets(local).size()!=1)throw new DateTimeException("Invalid local time");
        return local.atZone(zone).toInstant().toEpochMilli();
    }
}
