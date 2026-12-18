package io.akeyo.genie.qa;

import java.time.*;
import java.util.Locale;
import okhttp3.HttpUrl;
import org.json.JSONObject;

/** Synthetic request and presentation checks. No accounts or network. */
public final class GoogleWorkspaceTest {
    static void check(boolean condition){if(!condition)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        Instant now=Instant.parse("2026-12-28T07:00:00Z");
        GoogleWorkspace calendar=GoogleWorkspace.CALENDAR,drive=GoogleWorkspace.DRIVE;
        check(calendar.scope.endsWith("/calendar.events.readonly"));
        check(drive.scope.endsWith("/drive.metadata.readonly"));
        HttpUrl agenda=calendar.request("",now).build();
        check(agenda.isHttps()&&agenda.host().equals("www.googleapis.com"));
        check(agenda.encodedPath().equals("/calendar/v3/calendars/primary/events"));
        check(agenda.queryParameter("timeMin").equals(now.toString()));
        check(agenda.queryParameter("timeMax").equals("2027-01-04T07:00:00Z"));
        check(agenda.queryParameter("singleEvents").equals("true")&&agenda.queryParameter("maxResults").equals("20"));
        check(!agenda.queryParameter("fields").contains("attendees"));
        JSONObject event=new JSONObject().put("summary","Meeting\n\u202eexample")
            .put("start",new JSONObject().put("dateTime","2026-12-28T07:00:00+02:00"));
        String shown=calendar.describe(event,ZoneOffset.UTC,Locale.US);
        check(shown.contains("5:00")&&!shown.contains("\u202e")&&shown.split("\n").length==2);
        event.put("start",new JSONObject().put("date","2026-12-30"));
        check(calendar.describe(event,ZoneOffset.ofHours(-8),Locale.US).contains("Dec 30"));
        HttpUrl files=drive.request("a'b\\c&fields=*",now).build();
        check(files.isHttps()&&files.host().equals("www.googleapis.com")&&files.encodedPath().equals("/drive/v3/files"));
        check(files.queryParameter("q").equals("trashed = false and name contains 'a\\'b\\\\c&fields=*'"));
        check(files.queryParameterValues("fields").size()==1&&files.queryParameter("pageSize").equals("20"));
        check(!files.queryParameter("fields").contains("owners"));
        check(drive.request("",now).build().queryParameter("q").equals("trashed = false"));
        JSONObject file=new JSONObject().put("name","שלום").put("modifiedTime",now.toString());
        check(drive.describe(file,ZoneOffset.UTC,Locale.US).contains("שלום"));
        try{drive.request("a\nb",now);throw new AssertionError();}catch(IllegalArgumentException expected){}
        System.out.println("Workspace read scopes, limited queries, escaping and local event times passed");
    }
}
