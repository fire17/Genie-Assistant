package io.akeyo.genie.qa;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Arrays;
import org.json.JSONObject;
import okhttp3.Request;

/** Used only after the app server verifies the existing account and plan.
 * Android can alias the private storage root. Never follow a link inside it. */
final class CodexLineSession {
    static Request request(File noBackup) throws IOException {
        byte[] bytes;
        try{
            Path base=noBackup.toPath().toRealPath();
            Path dir=base.resolve("phone-codex"), home=dir.resolve("home"), file=home.resolve("auth.json");
            if(!Files.isDirectory(dir,LinkOption.NOFOLLOW_LINKS)||!Files.isDirectory(home,LinkOption.NOFOLLOW_LINKS)
                ||!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)||!file.toRealPath().equals(file))
                throw new IOException();
            long size=Files.size(file);
            if(size<1||size>131072)throw new IOException();
            bytes=Files.readAllBytes(file);
        }catch(Exception invalid){throw new IOException("voice_storage");}
        try {
            JSONObject record=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
            if(!record.isNull("auth_mode")&&!"chatgpt".equalsIgnoreCase(record.optString("auth_mode")))
                throw new IOException();
            if(!record.isNull("OPENAI_API_KEY")&&!"".equals(record.opt("OPENAI_API_KEY")))throw new IOException();
            Object value=record.getJSONObject("tokens").opt("access_token");
            if(!(value instanceof String))throw new IOException();
            String access=(String)value;
            if(access.startsWith("sk-")||access.length()<20||access.length()>32768)throw new IOException();
            for(int i=0;i<access.length();i++)if(access.charAt(i)<33||access.charAt(i)>126)throw new IOException();
            return new Request.Builder().url("https://api.openai.com/v1/realtime?model=gpt-realtime-2.1")
                .header("Authorization","Bearer "+access).build();
        }catch(Exception invalid){throw new IOException("voice_session");}
        finally{Arrays.fill(bytes,(byte)0);}
    }
}
