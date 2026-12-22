package io.akeyo.genie.qa;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;

/** A short-lived plain-text notice. Never a URL, script or general remote command. */
final class DevBulletin {
    private DevBulletin(){}
    static String decode(String op){
        if(op==null||!op.startsWith("bulletin.")||op.length()<11||op.length()>1289||(op.length()&1)==0)return "";
        byte[] bytes=new byte[(op.length()-9)/2];
        for(int i=0;i<bytes.length;i++){
            int a=nibble(op.charAt(9+2*i)), b=nibble(op.charAt(10+2*i));
            if(a<0||b<0)return "";
            bytes[i]=(byte)((a<<4)|b);
        }
        try{
            String value=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
            if(value.codePointCount(0,value.length())>160||value.trim().isEmpty())return "";
            for(int i=0;i<value.length();){
                int cp=value.codePointAt(i);
                int kind=Character.getType(cp);
                if(kind==Character.CONTROL||kind==Character.FORMAT||kind==Character.SURROGATE||
                   kind==Character.LINE_SEPARATOR||kind==Character.PARAGRAPH_SEPARATOR)return "";
                i+=Character.charCount(cp);
            }
            return value;
        }catch(CharacterCodingException invalid){return "";}
    }
    private static int nibble(char c){
        if(c>='0'&&c<='9')return c-'0';
        if(c>='a'&&c<='f')return c-'a'+10;
        return -1;
    }
}
