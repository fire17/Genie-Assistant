package io.akeyo.genie.qa;

import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Stateless gallery rows. Selection can span filters and arbitrary pages
 * without accumulating a native table of media identifiers or thumbnails.
 * A new gallery gets fresh, memory-only keys. No paths are accepted from JS.
 */
final class GalleryTicket {
    private static final String[] TYPES={"image/jpeg","image/png","image/webp","video/mp4"};
    private static final int IV=12, RECORD=5*8+1, LENGTH=IV+RECORD+16;
    private static final Base64.Encoder ENCODER=Base64.getUrlEncoder().withoutPadding();
    private final SecretKeySpec encryption,identity;
    private final SecureRandom random=new SecureRandom();

    GalleryTicket(){
        byte[] key=new byte[32];
        random.nextBytes(key);
        encryption=new SecretKeySpec(key,"AES");
        random.nextBytes(key);
        identity=new SecretKeySpec(key,"HmacSHA256");
        Arrays.fill(key,(byte)0);
    }
    static final class Row {
        final long id,added,modified,size,generation;
        final String mime;
        Row(long id,long added,long modified,long size,long generation,String mime){
            if(id<=0||added<0||modified<0||size<=0||!Arrays.asList(TYPES).contains(mime))
                throw new IllegalArgumentException();
            this.id=id;this.added=added;this.modified=modified;this.size=size;
            this.generation=generation;this.mime=mime;
        }
        boolean video(){return TYPES[3].equals(mime);}
        boolean same(Row other){
            return other!=null&&id==other.id&&added==other.added&&modified==other.modified&&
                    size==other.size&&generation==other.generation&&mime.equals(other.mime);
        }
        private byte[] record(){
            return ByteBuffer.allocate(RECORD).putLong(id).putLong(added).putLong(modified)
                .putLong(size).putLong(generation).put((byte)Arrays.asList(TYPES).indexOf(mime)).array();
        }
    }
    String key(Row row)throws GeneralSecurityException{
        Mac mac=Mac.getInstance("HmacSHA256");
        mac.init(identity);
        return ENCODER.encodeToString(mac.doFinal(row.record()));
    }
    String seal(Row row)throws GeneralSecurityException{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,encryption,random);
        byte[] iv=cipher.getIV();
        if(iv.length!=IV)throw new GeneralSecurityException();
        return ENCODER.encodeToString(ByteBuffer.allocate(LENGTH).put(iv).put(cipher.doFinal(row.record())).array());
    }
    Row open(String ticket)throws GeneralSecurityException{
        if(ticket==null||ticket.length()!=(LENGTH*4+2)/3)throw new IllegalArgumentException();
        byte[] bytes=Base64.getUrlDecoder().decode(ticket);
        if(bytes.length!=LENGTH||!ticket.equals(ENCODER.encodeToString(bytes)))throw new IllegalArgumentException();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,encryption,new GCMParameterSpec(128,bytes,0,IV));
        ByteBuffer data=ByteBuffer.wrap(cipher.doFinal(bytes,IV,LENGTH-IV));
        return new Row(data.getLong(),data.getLong(),data.getLong(),data.getLong(),data.getLong(),TYPES[data.get()]);
    }
}
