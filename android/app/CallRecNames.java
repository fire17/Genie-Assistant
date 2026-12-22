package io.akeyo.genie.qa;

import java.time.DateTimeException;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Display hints from a user-selected legacy recording. Never resolve a
 * filename, date or label to a person, destination or call identifier. */
final class CallRecNames {
    private CallRecNames(){}
    private static final String EXT="(?: \\([0-9]{1,5}\\))?\\.m4a";
    private static final Pattern LOCAL=Pattern.compile(
        "([0-9]{8}_[0-9]{6})__([a-z0-9_+-]{1,40})(?:@([a-z0-9_+-]{1,40}))?"+EXT,Pattern.CASE_INSENSITIVE);
    private static final Pattern SHARED=Pattern.compile(
        "CallRec (.{1,100}) ([0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}\\.[0-9]{2})"+EXT,Pattern.CASE_INSENSITIVE);
    private static final Pattern TIMESTAMP=Pattern.compile("[0-9]{10}|[0-9]{13}|"
        +"[0-9]{4}[-_]?[0-9]{2}[-_]?[0-9]{2}(?:[T _-]?[0-9]{2}[.:_-]?[0-9]{2}(?:[.:_-]?[0-9]{2})?)?");
    private static final Pattern PATH=Pattern.compile("(?i)%2f|%5c|://");
    private static final Pattern CONTROL=Pattern.compile("[\\p{Cntrl}\\p{Zl}\\p{Zp}\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]");
    private static final DateTimeFormatter LOCAL_TIME=format("uuuuMMdd_HHmmss");
    private static final DateTimeFormatter SHARED_TIME=format("uuuu-MM-dd HH.mm");
    private static DateTimeFormatter format(String pattern){
        return DateTimeFormatter.ofPattern(pattern,Locale.ROOT).withResolverStyle(ResolverStyle.STRICT);
    }
    private static String filename(String name){
        if(name==null||name.length()>1024||PATH.matcher(name).find())return "";
        int last=Math.max(name.lastIndexOf('/'),name.lastIndexOf('\\'));
        return CONTROL.matcher(name.substring(last+1)).replaceAll(" ").trim();
    }
    static long originalTime(String name,long fallback){
        String file=filename(name);
        Matcher local=LOCAL.matcher(file),shared=SHARED.matcher(file);
        try{
            LocalDateTime date;
            if(local.matches())date=LocalDateTime.parse(local.group(1),LOCAL_TIME);
            else if(shared.matches())date=LocalDateTime.parse(shared.group(2),SHARED_TIME);
            else return fallback;
            // CallRec stored wall time without an offset. Do not move an invalid
            // spring-forward time into the next hour without warning.
            ZoneId zone=ZoneId.systemDefault();
            if(date.getYear()<1970||zone.getRules().getValidOffsets(date).isEmpty())return fallback;
            return date.atZone(zone).withLaterOffsetAtOverlap().toInstant().toEpochMilli();
        }catch(DateTimeException invalid){return fallback;}
    }
    static boolean silent(String name){
        Matcher local=LOCAL.matcher(filename(name));
        return local.matches()&&local.group(3)!=null
            &&local.group(3).toLowerCase(Locale.ROOT).endsWith("-silent")&&originalTime(name,-1)>=0;
    }
    static String label(String name){
        String file=filename(name);
        Matcher local=LOCAL.matcher(file),shared=SHARED.matcher(file);
        String title;
        if(local.matches())title=pretty(local.group(2));
        else if(shared.matches())title=pretty(shared.group(1).trim());
        else{
            title=file.replaceFirst("(?i)\\.[a-z][a-z0-9]{0,9}$","").trim();
            if(TIMESTAMP.matcher(title).matches()||title.matches("\\.*"))return "";
        }
        if(title.length()<=100)return title;
        return title.substring(0,Character.isHighSurrogate(title.charAt(99))?99:100).trim();
    }
    private static String pretty(String value){
        String lang=Locale.getDefault().getLanguage();
        boolean he="he".equals(lang)||"iw".equals(lang);
        String tag=value.toLowerCase(Locale.ROOT);
        if(tag.startsWith("test-")||tag.equals("הקלטת ניסיון"))return he?"הקלטת ניסיון":"Test recording";
        switch(tag){
            case "incoming":case "שיחה נכנסת":return he?"שיחה נכנסת":"Incoming call";
            case "outgoing":case "שיחה יוצאת":return he?"שיחה יוצאת":"Outgoing call";
            case "manual":case "הקלטה ידנית":return he?"הקלטה ידנית":"Manual recording";
            case "voip":case "שיחת אינטרנט":return he?"שיחת אינטרנט":"Internet call";
            case "call":case "שיחה":return he?"שיחה":"Call";
            case "whatsapp":return "WhatsApp";
            case "whatsapp-business":return "WhatsApp Business";
            case "meet":return "Google Meet";
            case "telegram":case "signal":case "viber":case "messenger":case "skype":
            case "zoom":case "discord":case "teams":case "instagram":
                return Character.toUpperCase(tag.charAt(0))+tag.substring(1);
            default:return value;
        }
    }
}
