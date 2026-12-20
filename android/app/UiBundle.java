package io.akeyo.genie.qa;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.function.BooleanSupplier;
import java.util.zip.GZIPInputStream;

/** The same authenticated header is kept next to the unpacked page for cold-start verification. */
final class UiBundle {
    static final class NativeChange extends IOException {}
    static final int MAX_WIRE=16*1024*1024, MAX_PAGE=32*1024*1024;
    private final byte[] digest;
    final int offset;
    private UiBundle(byte[] digest,int offset){this.digest=digest;this.offset=offset;}

    private static UiBundle header(InputStream raw,OutputStream save,PublicKey key,String host,int version)throws Exception{
        DataInputStream in=new DataInputStream(raw);
        byte[] header=new byte[76];
        in.readFully(header);
        ByteBuffer data=ByteBuffer.wrap(header);
        byte[] magic=new byte[8],target=new byte[32],digest=new byte[32];
        data.get(magic);
        if(!"GENIEUI1".equals(new String(magic,StandardCharsets.US_ASCII))||version<=0||data.getInt()!=version)
            throw new IOException("Wrong UI revision");
        data.get(target).get(digest);
        int n=in.readInt();
        if(n<128||n>1024)throw new IOException("Invalid signature length");
        byte[] signature=new byte[n];
        in.readFully(signature);
        Signature verifier=Signature.getInstance("SHA256withRSA");
        verifier.initVerify(key);
        verifier.update(header);
        if(!verifier.verify(signature))throw new SignatureException();
        // A failed fetch or invalid signature must never trigger a larger download.
        if(!UpdateFeed.hex(target).equals(host))throw new NativeChange();
        if(save!=null){
            DataOutputStream out=new DataOutputStream(save);
            out.write(header);
            out.writeInt(n);
            out.write(signature);
        }
        return new UiBundle(digest,80+n);
    }

    private void verify(InputStream in,OutputStream save,BooleanSupplier active)throws IOException{
        MessageDigest hash=UpdateFeed.digest();
        byte[] block=new byte[32768];
        int count=0;
        for(int n;(n=in.read(block))!=-1;){
            if(!active.getAsBoolean())throw new InterruptedIOException();
            if((count+=n)>MAX_PAGE)throw new IOException("UI too large");
            hash.update(block,0,n);
            if(save!=null)save.write(block,0,n);
        }
        if(count==0||!MessageDigest.isEqual(digest,hash.digest()))throw new IOException("Invalid page");
    }

    // Never buffer ahead of the signed host decision. Bound even chunked responses
    // and check cancellation while reading a header or a compressed block.
    private static final class Wire extends InputStream {
        private final InputStream source;
        private final BooleanSupplier active;
        private final long start=System.nanoTime();
        private int left=MAX_WIRE;
        private final byte[] single=new byte[1];
        Wire(InputStream source,BooleanSupplier active){this.source=source;this.active=active;}
        private void check()throws IOException{
            if(!active.getAsBoolean())throw new InterruptedIOException();
            if(left<0||System.nanoTime()-start>UpdateFeed.TRANSFER_NANOS)throw new IOException();
        }
        @Override public int read()throws IOException{
            return read(single,0,1)<0?-1:single[0]&255;
        }
        @Override public int read(byte[] data,int off,int len)throws IOException{
            check();
            int n=source.read(data,off,Math.min(len,left+1));
            if(n>0)left-=n;
            check();
            return n;
        }
    }
    static UiBundle unpack(InputStream source,File target,PublicKey key,String host,int version,BooleanSupplier active)throws Exception{
        Wire raw=new Wire(source,active);
        try(FileOutputStream out=new FileOutputStream(target)){
            UiBundle info=header(raw,out,key,host,version);
            try(InputStream in=new GZIPInputStream(raw,32768)){
                info.verify(in,out,active);
                // A gzip reader can finish before the HTTP response does.
                if(raw.read()!=-1)throw new IOException("Trailing UI data");
            }
            out.getFD().sync();
            return info;
        }
    }
    static UiBundle verifyStored(FileInputStream in,PublicKey key,String host,int version)throws Exception{
        UiBundle info=header(in,null,key,host,version);
        info.verify(in,null,()->true);
        return info;
    }
}
