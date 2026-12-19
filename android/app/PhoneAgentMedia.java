package io.akeyo.genie.qa;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.media.MediaMuxer;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import org.json.JSONArray;
import org.json.JSONObject;

/** Worker-only local media tools. File capabilities come from the room registry.
 * No paths, URLs, codec names or output filenames are interpreted from tool JSON. */
final class PhoneAgentMedia {
    private static final long MAX=64L<<20, RESERVE=16L<<20;
    private static final int EDGE=1280;
    private PhoneAgentMedia(){}
    private static void require(boolean ok,String reason)throws IOException{
        if(!ok)throw new IOException(reason);
    }
    private static void check()throws IOException{
        require(!Thread.currentThread().isInterrupted(),"cancelled");
    }
    private static void space(File target,long next)throws IOException{
        check();
        require(next<=MAX,"media-size");
        require(target.getParentFile().getUsableSpace()>=RESERVE+Math.max(0,next-target.length()),"storage");
    }
    private static long millis(JSONObject args,String key,long fallback)throws IOException{
        Object v=args.opt(key);
        if(v==null)return fallback;
        require(v instanceof Number,"bad-range");
        long n=((Number)v).longValue();
        require(n>=0&&n<=Long.MAX_VALUE/1000&&n==((Number)v).doubleValue(),"bad-range");
        return n;
    }
    static JSONObject run(String action,File source,File output,JSONObject args)throws Exception{
        check();
        boolean inspect="info".equals(action)||"waveform".equals(action);
        require(inspect||"frame".equals(action)||"extract_audio".equals(action)||"trim".equals(action),"unsupported");
        require(source!=null&&Files.isRegularFile(source.toPath(),LinkOption.NOFOLLOW_LINKS)&&source.length()>0,"media-format");
        if(args==null)args=new JSONObject();
        boolean created=false,done=false;
        try{
            if(!inspect){
                require(output!=null&&output.isAbsolute()&&output.createNewFile(),"storage");
                created=true;space(output,1L<<20);
            }
            JSONObject result;
            if("info".equals(action)||"frame".equals(action)){
                result=inspect(source,inspect?null:output,millis(args,"time_ms",0));
            }else{
                long start=millis(args,"start_ms",0)*1000;
                long end=millis(args,"end_ms",Long.MAX_VALUE/1000)*1000;
                require(end>start,"bad-range");
                try(FileInputStream in=new FileInputStream(source)){
                    MediaExtractor ex=new MediaExtractor();
                    try{
                        ex.setDataSource(in.getFD());
                        if("trim".equals(action))result=trim(ex,output,start,end);
                        else{
                            long rate=inspect?0:millis(args,"sample_rate",0);
                            require(rate==0||rate==16000,"unsupported");
                            result=audio(ex,inspect?null:output,start,end,(int)rate);
                        }
                    }finally{ex.release();}
                }
            }
            check();
            if(created){
                require(output.length()>0,"media-format");
                space(output,output.length());result.put("bytes",output.length());
            }
            done=true;return result;
        }catch(IOException e){
            String reason=e.getMessage();
            if(reason!=null&&reason.matches("media-format|media-size|storage|cancelled|bad-range|unsupported"))throw e;
            throw new IOException("media-format");
        }catch(RuntimeException e){throw new IOException("media-format");}
        finally{if(created&&!done)output.delete();}
    }
    private static String safeMime(String mime)throws IOException{
        require(mime!=null&&mime.length()<=100&&mime.matches("(audio|video|image)/[a-zA-Z0-9+._-]+"),"media-format");
        return mime;
    }
    private static int get(MediaFormat fmt,String key,int def){
        return fmt.containsKey(key)?fmt.getInteger(key):def;
    }
    private static int track(MediaExtractor ex,String prefix){
        for(int i=0;i<ex.getTrackCount();i++){
            String mime=ex.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
            if(mime!=null&&mime.startsWith(prefix))return i;
        }
        return -1;
    }
    private static long duration(MediaFormat fmt){
        return fmt.containsKey(MediaFormat.KEY_DURATION)?fmt.getLong(MediaFormat.KEY_DURATION):0;
    }
    private static JSONObject inspect(File source,File target,long ms)throws Exception{
        // Header-only image detection doesn't expand the original into a bitmap.
        BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;
        try(FileInputStream in=new FileInputStream(source)){
            BitmapFactory.decodeFileDescriptor(in.getFD(),null,opts);
        }
        JSONObject info=new JSONObject().put("bytes",source.length());
        if(opts.outWidth>0&&opts.outHeight>0&&opts.outMimeType!=null&&opts.outMimeType.startsWith("image/")){
            if(target==null)return info.put("type","image").put("mime",safeMime(opts.outMimeType))
                .put("width",opts.outWidth).put("height",opts.outHeight);
            require(ms==0,"bad-range");
            Bitmap img=ImageDecoder.decodeBitmap(ImageDecoder.createSource(source),(decoder,header,s)->{
                int w=header.getSize().getWidth(),h=header.getSize().getHeight();
                double scale=Math.min(1d,(double)EDGE/Math.max(w,h));
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                decoder.setTargetSize(Math.max(1,(int)Math.round(w*scale)),Math.max(1,(int)Math.round(h*scale)));
            });
            return jpeg(img,target);
        }
        try(FileInputStream in=new FileInputStream(source)){
            if(target!=null){
                MediaMetadataRetriever reader=new MediaMetadataRetriever();
                try{
                    reader.setDataSource(in.getFD());
                    String value=reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                    if(value!=null){long d=Long.parseLong(value);require(d<=0||ms<d,"bad-range");}
                    Bitmap frame=reader.getScaledFrameAtTime(ms*1000,MediaMetadataRetriever.OPTION_CLOSEST,EDGE,EDGE);
                    return jpeg(frame,target).put("requested_time_ms",ms);
                }finally{reader.release();}
            }
            MediaExtractor ex=new MediaExtractor();
            try{
                ex.setDataSource(in.getFD());
                int v=track(ex,"video/"),a=track(ex,"audio/");
                require(v>=0||a>=0,"media-format");
                info.put("type",v>=0?"video":"audio");
                long length=0;
                if(v>=0){
                    MediaFormat f=ex.getTrackFormat(v);
                    info.put("video_codec",safeMime(f.getString(MediaFormat.KEY_MIME)))
                        .put("width",f.getInteger(MediaFormat.KEY_WIDTH)).put("height",f.getInteger(MediaFormat.KEY_HEIGHT))
                        .put("rotation",get(f,MediaFormat.KEY_ROTATION,0));
                    length=duration(f);
                }
                if(a>=0){
                    MediaFormat f=ex.getTrackFormat(a);
                    info.put("audio_codec",safeMime(f.getString(MediaFormat.KEY_MIME)))
                        .put("sample_rate",f.getInteger(MediaFormat.KEY_SAMPLE_RATE))
                        .put("channels",f.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                    length=Math.max(length,duration(f));
                }
                // Streamed WebM recordings frequently omit a duration field.
                if(length<=0){
                    ex.selectTrack(v>=0?v:a);
                    do{check();length=Math.max(length,ex.getSampleTime());}while(ex.advance());
                    info.put("estimated_duration",true);
                }
                return info.put("duration_ms",Math.max(0,length/1000));
            }finally{ex.release();}
        }
    }
    private static JSONObject jpeg(Bitmap image,File file)throws Exception{
        require(image!=null,"media-format");
        try(FileOutputStream out=new FileOutputStream(file)){
            check();require(image.compress(Bitmap.CompressFormat.JPEG,90,out),"storage");
            return new JSONObject().put("type","image").put("mime","image/jpeg")
                .put("width",image.getWidth()).put("height",image.getHeight());
        }finally{image.recycle();}
    }

    private static JSONObject audio(MediaExtractor ex,File target,long from,long to,int rate)throws Exception{
        int index=track(ex,"audio/");
        require(index>=0,"unsupported");
        MediaFormat fmt=ex.getTrackFormat(index);
        ex.selectTrack(index);
        if(from>0)ex.seekTo(from,MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
        try(Pcm pcm=new Pcm(target,from,to,rate)){
            if("audio/raw".equals(fmt.getString(MediaFormat.KEY_MIME))){
                ByteBuffer b=ByteBuffer.allocateDirect(256<<10);
                while(ex.getSampleTrackIndex()==index&&ex.getSampleTime()<to){
                    check();b.clear();
                    int n=read(ex,b);
                    if(n<0)break;
                    pcm.consume(fmt,b,0,n,ex.getSampleTime());
                    if(!ex.advance())break;
                }
            }else{
                MediaCodec codec=MediaCodec.createDecoderByType(safeMime(fmt.getString(MediaFormat.KEY_MIME)));
                try{
                    codec.configure(fmt,null,null,0);codec.start();
                    decode(ex,codec,pcm,to);
                }finally{codec.release();}
            }
            return pcm.finish();
        }
    }
    private static int read(MediaExtractor ex,ByteBuffer b)throws IOException{
        require((ex.getSampleFlags()&(MediaExtractor.SAMPLE_FLAG_ENCRYPTED|MediaExtractor.SAMPLE_FLAG_PARTIAL_FRAME))==0,"unsupported");
        require(ex.getSampleSize()<=b.capacity(),"unsupported");
        return ex.readSampleData(b,0);
    }
    private static void decode(MediaExtractor ex,MediaCodec codec,Pcm pcm,long end)throws Exception{
        MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
        boolean eos=false;
        long progress=System.nanoTime();
        MediaFormat fmt=null;
        while(true){
            check();
            require(System.nanoTime()-progress<10_000_000_000L,"media-format");
            int i=eos?-1:codec.dequeueInputBuffer(0);
            if(i>=0){
                long t=ex.getSampleTime();
                int n=-1;
                if(ex.getSampleTrackIndex()>=0&&t<end){
                    ByteBuffer b=codec.getInputBuffer(i);require(b!=null,"media-format");
                    b.clear();n=read(ex,b);
                }
                if(n<0){codec.queueInputBuffer(i,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM);eos=true;}
                else{codec.queueInputBuffer(i,0,n,t,0);ex.advance();}
                progress=System.nanoTime();
            }
            int j=codec.dequeueOutputBuffer(info,i>=0?0:5000);
            if(j==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED)fmt=codec.getOutputFormat();
            if(j<0)continue;
            try{
                if(info.size>0&&(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                    if(fmt==null)fmt=codec.getOutputFormat();
                    pcm.consume(fmt,codec.getOutputBuffer(j),info.offset,info.size,info.presentationTimeUs);
                }
            }finally{codec.releaseOutputBuffer(j,false);}
            if((info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0)return;
            progress=System.nanoTime();
        }
    }

    /** A single streaming pass. Peak buckets merge pairwise for recordings
     * with no declared length. The optional WAV never lives in memory. */
    private static final class Pcm implements AutoCloseable {
        final File file;
        final FileOutputStream out;
        final long from,to;
        final int desired;
        final ByteBuffer chunk=ByteBuffer.allocate(32768).order(ByteOrder.LITTLE_ENDIAN);
        final double[] peaks=new double[96];
        int hz,channels,outputRate,phase;
        long frames,bucket=1,written;
        double peak,power,sum;
        Pcm(File file,long from,long to,int desired)throws IOException{
            this.file=file;this.from=from;this.to=to;this.desired=desired;
            out=file==null?null:new FileOutputStream(file);
            if(out!=null)chunk.position(44);
        }
        void consume(MediaFormat fmt,ByteBuffer data,int offset,int bytes,long time)throws IOException{
            int rate=fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE),count=fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            require(rate>0&&rate<=768000&&count>0&&count<=64,"unsupported");
            if(hz==0){
                hz=rate;channels=count;outputRate=desired==0?hz:desired;bucket=Math.max(1,hz/1000);
            }
            require(hz==rate&&channels==count,"unsupported");
            int encoding=get(fmt,MediaFormat.KEY_PCM_ENCODING,AudioFormat.ENCODING_PCM_16BIT);
            boolean floats=encoding==AudioFormat.ENCODING_PCM_FLOAT;
            require(floats||encoding==AudioFormat.ENCODING_PCM_16BIT,"unsupported");
            int stride=(floats?4:2)*channels;
            require(data!=null&&offset>=0&&bytes>=0&&offset<=data.capacity()-bytes&&bytes%stride==0,"media-format");
            int start=Math.max(0,(int)Math.ceil(((double)from-time)*hz/1e6));
            int stop=Math.min(bytes/stride,(int)Math.ceil(((double)to-time)*hz/1e6));
            if(stop<=start)return;
            data.order(ByteOrder.nativeOrder());data.limit(offset+bytes);data.position(offset+start*stride);
            for(int i=start;i<stop;i++){
                double mono=0,max=0;
                for(int c=0;c<channels;c++){
                    double value=floats?data.getFloat():data.getShort()/32768d;
                    require(Double.isFinite(value),"media-format");
                    value=Math.max(-1,Math.min(1,value));
                    mono+=value;max=Math.max(max,Math.abs(value));power+=value*value;
                }
                if(out!=null)write(mono/channels);
                else{
                    if(frames>=bucket*peaks.length){
                        for(int b=0;b<peaks.length/2;b++)peaks[b]=Math.max(peaks[2*b],peaks[2*b+1]);
                        java.util.Arrays.fill(peaks,peaks.length/2,peaks.length,0d);
                        bucket*=2;
                    }
                    int b=(int)(frames/bucket);
                    peaks[b]=Math.max(peaks[b],max);peak=Math.max(peak,max);
                }
                frames++;
            }
        }
        // Average fractional source-frame spans across decoder callbacks.
        private void write(double mono)throws IOException{
            for(int left=outputRate;left>0;){
                int n=Math.min(left,hz-phase);sum+=mono*n;phase+=n;left-=n;
                if(phase==hz){
                    chunk.putShort((short)Math.max(-32768,Math.min(32767,Math.round(sum*32768/hz))));
                    if(!chunk.hasRemaining())flush();
                    phase=0;sum=0;
                }
            }
        }
        private void flush()throws IOException{
            written+=chunk.position();
            space(file,written);
            try{out.write(chunk.array(),0,chunk.position());}catch(IOException e){throw new IOException("storage");}
            chunk.clear();
        }
        JSONObject finish()throws Exception{
            require(frames>0,"bad-range");
            JSONObject result=new JSONObject().put("start_ms",from/1000).put("sample_rate",outputRate);
            if(out!=null){
                flush();require(written>44,"bad-range");
                int size=(int)written-44;
                chunk.putInt(0x46464952).putInt(size+36).putInt(0x45564157).putInt(0x20746d66)
                    .putInt(16).putShort((short)1).putShort((short)1).putInt(outputRate).putInt(outputRate*2)
                    .putShort((short)2).putShort((short)16).putInt(0x61746164).putInt(size);
                out.getChannel().position(0);out.write(chunk.array(),0,44);
                return result.put("type","audio").put("mime","audio/wav").put("channels",1)
                    .put("duration_ms",size*500L/outputRate);
            }
            JSONArray envelope=new JSONArray();
            for(int i=0;i*bucket<frames;i++)envelope.put(Math.round(peaks[i]*10000)/10000d);
            return result.put("channels",channels).put("duration_ms",frames*1000L/hz)
                .put("peak",peak).put("rms",Math.sqrt(power/frames/channels))
                .put("bucket_ms",1000d*bucket/hz).put("peaks",envelope);
        }
        public void close()throws IOException{if(out!=null)out.close();}
    }

    /** Copy encoded samples only. Starting at the next video keyframe avoids
     * disclosing content before the requested cut. No fallback to an earlier GOP. */
    private static JSONObject trim(MediaExtractor ex,File file,long from,long to)throws Exception{
        int v=track(ex,"video/"),a=track(ex,"audio/");
        require(v>=0,"unsupported");
        MediaFormat video=ex.getTrackFormat(v);
        ex.selectTrack(v);
        if(from>0)ex.seekTo(from,MediaExtractor.SEEK_TO_NEXT_SYNC);
        while(ex.getSampleTrackIndex()>=0&&(ex.getSampleTime()<from||
            (ex.getSampleFlags()&MediaExtractor.SAMPLE_FLAG_SYNC)==0)){
            check();require(ex.advance(),"bad-range");
        }
        long first=ex.getSampleTime();
        require(first>=from&&first<to,"bad-range");
        if(a>=0)ex.selectTrack(a);
        try(FileOutputStream out=new FileOutputStream(file)){
            MediaMuxer mux=new MediaMuxer(out.getFD(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            try{
                int rotation=get(video,MediaFormat.KEY_ROTATION,0);
                if(rotation==90||rotation==180||rotation==270)mux.setOrientationHint(rotation);
                int videoId=mux.addTrack(video),audioId=a<0?-1:mux.addTrack(ex.getTrackFormat(a));
                MediaCodec.BufferInfo packet=new MediaCodec.BufferInfo();
                ByteBuffer buffer=ByteBuffer.allocateDirect(256<<10);
                long last=first,bytes=0,threshold=0;
                boolean started=false;
                mux.start();
                do{
                    check();
                    int idx=ex.getSampleTrackIndex();
                    long t=ex.getSampleTime();
                    if(idx<0||t>=to)break;
                    if(t<first)continue;
                    require(idx==v||idx==a,"media-format");
                    long n=ex.getSampleSize();
                    require(n>0&&n<=(8L<<20),"unsupported");
                    bytes+=n;require(bytes<=MAX,"media-size");
                    if(bytes>=threshold){space(file,bytes);threshold=bytes+(1L<<20);}
                    if(n>buffer.capacity())buffer=ByteBuffer.allocateDirect(Integer.highestOneBit((int)n-1)<<1);
                    buffer.clear();
                    require(read(ex,buffer)==n,"media-format");
                    boolean key=(ex.getSampleFlags()&MediaExtractor.SAMPLE_FLAG_SYNC)!=0;
                    if(idx==v&&!started){require(key&&t==first,"bad-range");started=true;}
                    packet.set(0,(int)n,t-first,key?MediaCodec.BUFFER_FLAG_KEY_FRAME:0);
                    mux.writeSampleData(idx==v?videoId:audioId,buffer,packet);
                    last=Math.max(last,t);
                }while(ex.advance());
                require(started,"bad-range");
                mux.stop();
                return new JSONObject().put("type","video").put("mime","video/mp4")
                    .put("start_ms",first/1000).put("last_sample_ms",last/1000);
            }catch(IllegalArgumentException e){throw new IOException("unsupported");}
            finally{try{mux.release();}catch(RuntimeException ignored){}}
        }
    }
}
