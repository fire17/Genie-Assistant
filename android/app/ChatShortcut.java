package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.*;
import android.content.pm.*;
import android.graphics.drawable.Icon;
import android.widget.Toast;

/** One stable launcher shortcut. Never put a recipient, tool or voice command into a launcher intent. */
final class ChatShortcut {
    private static final String ID="genie-chat";
    static Intent intent(Context context){
        return new Intent(context,GenieChat.class).setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    }
    static void request(Activity owner,boolean manual){
        if(owner.isFinishing()||owner.isDestroyed()||!owner.hasWindowFocus())return;
        SharedPreferences prefs=owner.getSharedPreferences("chat.shortcut",Context.MODE_PRIVATE);
        if(!manual&&prefs.getBoolean("offered",false))return;
        try{
            ShortcutManager manager=owner.getSystemService(ShortcutManager.class);
            if(manager!=null&&manager.isRequestPinShortcutSupported()){
                for(ShortcutInfo info:manager.getPinnedShortcuts()){
                    if(ID.equals(info.getId())&&info.isEnabled()){
                        prefs.edit().putBoolean("offered",true).apply();
                        if(manual)Toast.makeText(owner,"Genie Chat is already pinned",Toast.LENGTH_SHORT).show();
                        return;
                    }
                }
                int icon=owner.getResources().getIdentifier("opal_chat","drawable",owner.getPackageName());
                ShortcutInfo target=new ShortcutInfo.Builder(owner,ID)
                    .setActivity(new ComponentName(owner,GenieChat.class))
                    .setShortLabel("Genie Chat").setLongLabel("Genie Chat")
                    .setIcon(Icon.createWithResource(owner,icon)).setIntent(intent(owner)).build();
                if(manager.requestPinShortcut(target,null)){
                    // Accepted for display, not proof of placement. Respect a later dismissal.
                    prefs.edit().putBoolean("offered",true).apply();
                    return;
                }
            }
        }catch(RuntimeException unavailable){android.util.Log.w("Genie","Launcher pin request unavailable");}
        if(manual)Toast.makeText(owner,"Drag Genie Chat from your app drawer to your Home screen",Toast.LENGTH_LONG).show();
    }
}
