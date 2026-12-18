package io.akeyo.genie.qa;

import android.content.Context;
import android.content.Intent;

/** The previous "genie-chat" pins already target this launcher component.
 * Leave those pins in place and never request a second Home icon. */
final class ChatShortcut {
    private ChatShortcut(){}
    static Intent intent(Context context){
        return new Intent(context,GenieChat.class).setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    }
}
