package io.akeyo.genie.qa;

import java.time.*;
import java.time.format.*;
import java.util.Locale;
import okhttp3.HttpUrl;
import org.json.*;

/** Read-only, bounded views for the foreground native dialog. Never exposed to JS. */
enum GoogleWorkspace {
    CALENDAR("calendar.events.readonly"), DRIVE("drive.metadata.readonly");

    final String scope;
    GoogleWorkspace(String permission){scope="oauth2:https://www.googleapis.com/auth/"+permission;}

    HttpUrl.Builder request(String term,Instant now){
        if(!term.isEmpty()&&!GmailRules.query(term))throw new IllegalArgumentException();
        HttpUrl.Builder url=new HttpUrl.Builder().scheme("https").host("www.googleapis.com");
        if(this==CALENDAR){
            if(!term.isEmpty())throw new IllegalArgumentException();
            return url.addPathSegments("calendar/v3/calendars/primary/events")
                .addQueryParameter("timeMin",now.toString())
                .addQueryParameter("timeMax",now.plus(Duration.ofDays(7)).toString())
                .addQueryParameter("singleEvents","true").addQueryParameter("orderBy","startTime")
                .addQueryParameter("maxResults","20")
                .addQueryParameter("fields","nextPageToken,items(summary,start(date,dateTime),htmlLink)");
        }
        String filter="trashed = false";
        if(!term.isEmpty())filter+=" and name contains '"+term.replace("\\","\\\\").replace("'","\\'")+"'";
        return url.addPathSegments("drive/v3/files").addQueryParameter("spaces","drive")
            .addQueryParameter("q",filter).addQueryParameter("orderBy","modifiedTime desc")
            .addQueryParameter("pageSize","20")
            .addQueryParameter("fields","nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime,size,capabilities(canDownload))");
    }
    String describe(JSONObject row,ZoneId zone,Locale locale)throws JSONException{
        DateTimeFormatter datetime=DateTimeFormatter.ofLocalizedDateTime(FormatStyle.SHORT).withLocale(locale).withZone(zone);
        DateTimeFormatter day=DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale);
        String title=row.optString(this==CALENDAR?"summary":"name","…").replaceAll("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}]"," ");
        String when;
        if(this==CALENDAR){
            JSONObject start=row.getJSONObject("start");
            when=start.has("date")?day.format(LocalDate.parse(start.getString("date"))):
                datetime.format(OffsetDateTime.parse(start.getString("dateTime")));
        }else when=datetime.format(Instant.parse(row.getString("modifiedTime")));
        if(title.length()>180)title=title.substring(0,180)+"…";
        return when+"\n\u2068"+title+"\u2069";
    }
}
