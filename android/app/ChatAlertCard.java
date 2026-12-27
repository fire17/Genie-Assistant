package io.akeyo.genie.qa;

import android.app.*;
import android.graphics.*;
import android.graphics.drawable.Icon;
import android.icu.text.BreakIterator;
import org.json.JSONObject;
import static io.akeyo.genie.qa.ChatNotifications.english;
import static io.akeyo.genie.qa.ChatNotifications.label;

/** Only the private notification gets this data. No profile requests, media
 * downloads, contact permission, or second persistent copy of a message. */
final class ChatAlertCard {
    final String title,author,body;
    final boolean group;
    final long when;
    private final Icon picture;

    // Called on the watcher thread. Accept only bounded thumbnails from
    // the linked account's native cache. SystemUI crops the resulting icon.
    ChatAlertCard(String source,JSONObject preview,String summary){
        group=preview.optBoolean("group");
        title=first(preview.optString("name"),group?label(source+" group","קבוצת "+source):source);
        author=group?first(preview.optString("sender"),title):title;
        body=ChatAlertDelivery.content(preview.optString("kind"),preview.optString("text"),english(),summary);
        when=preview.optLong("time",System.currentTimeMillis());
        picture=portrait(preview.optString("portrait"),title);
    }
    private static String first(String s,String fallback){return s.trim().isEmpty()?fallback:s;}
    private static Icon portrait(String jpeg,String title){
        final int size=112;
        Bitmap image=null;
        if(!jpeg.isEmpty()&&jpeg.length()<180000){
            try{
                byte[] bytes=android.util.Base64.decode(jpeg,android.util.Base64.DEFAULT);
                BitmapFactory.Options opts=new BitmapFactory.Options();
                opts.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(bytes,0,bytes.length,opts);
                if(opts.outWidth>0&&opts.outWidth<=512&&opts.outHeight>0&&opts.outHeight<=512){
                    opts.inJustDecodeBounds=false;opts.inSampleSize=1;
                    while(opts.outWidth/(opts.inSampleSize*2)>=size)opts.inSampleSize*=2;
                    image=BitmapFactory.decodeByteArray(bytes,0,bytes.length,opts);
                }
            }catch(IllegalArgumentException ignored){}
        }
        if(image==null){
            image=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888);
            Canvas canvas=new Canvas(image);
            int[] colors={0xff136960,0xff50437e,0xff385b98,0xff8c4261,0xff7e5123};
            canvas.drawColor(colors[Math.floorMod(title.hashCode(),colors.length)]);
            Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setColor(Color.WHITE);paint.setTextAlign(Paint.Align.CENTER);
            paint.setTextSize(size*.52f);paint.setTypeface(Typeface.DEFAULT_BOLD);
            BreakIterator letters=BreakIterator.getCharacterInstance();
            letters.setText(title);
            int end=letters.next();
            if(end>0)canvas.drawText(title.substring(0,end),size/2f,(size-paint.ascent()-paint.descent())/2,paint);
        }
        return Icon.createWithBitmap(image);
    }
    void render(Notification.Builder builder,int style,String summary){
        if(ChatAlertDelivery.style(style)==0)return;
        String line=group&&!author.equals(title)?author+" · "+body:body;
        builder.setContentTitle(title).setContentText(line).setWhen(when).setLargeIcon(picture);
        if(style==2){
            Notification.MessagingStyle thread=new Notification.MessagingStyle(new Person.Builder().setName(label("You","אני")).build());
            Person.Builder from=new Person.Builder().setName(author);
            if(group)thread.setGroupConversation(true).setConversationTitle(title);
            else from.setIcon(picture);
            builder.setStyle(thread.addMessage(body,when,from.build()));
        }else if(style==3)builder.setStyle(new Notification.BigTextStyle().bigText(line).setSummaryText(summary));
    }
}
