package io.akeyo.genie.qa;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.*;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.*;
import android.os.Bundle;
import android.os.Handler;
import android.util.Size;
import android.view.Surface;

import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.List;

/** All camera, codec and buffer operations run on the foreground call's media thread.
 * Only encoded access units cross JNI. No frame is written to storage. */
final class CallCamera implements AutoCloseable {
    interface Link {
        boolean live();
        boolean send(byte[] frame);
        byte[] poll();
        boolean orientation(int turns);
        void size(boolean local,int width,int height);
        void fail();
    }

    private static final String AVC=MediaFormat.MIMETYPE_VIDEO_AVC;
    private final Handler worker;
    private final Link link;
    private final VideoFrames frames=new VideoFrames();
    private final MediaCodec.BufferInfo output=new MediaCodec.BufferInfo();
    private volatile CameraDevice device;
    private CameraCaptureSession capture;
    private MediaCodec encoder,decoder;
    private Surface self,transmit,display;
    private volatile boolean closed;
    private byte[] pending;
    private int failures;
    private boolean rendered;

    CallCamera(Handler worker,Link link){this.worker=worker;this.link=link;}

    private static Size selectSize(StreamConfigurationMap map) {
        Size[] sizes=map.getOutputSizes(MediaCodec.class);
        Size[] textures=map.getOutputSizes(SurfaceTexture.class);
        if(sizes==null||textures==null)return null;
        List<Size> preview=Arrays.asList(textures);
        Size best=null;
        for(Size s:sizes){
            int w=s.getWidth(),h=s.getHeight();
            if(w>1280||h>720||w<176||h<144||!preview.contains(s))continue;
            if(best==null||Math.abs(w*h-640*480)<Math.abs(best.getWidth()*best.getHeight()-640*480))best=s;
        }
        return best;
    }
    // Metadata only, before a video offer. No camera device is opened here.
    static boolean ready(Context context){
        try{
            CameraManager manager=context.getSystemService(CameraManager.class);
            for(String id:manager.getCameraIdList()){
                CameraCharacteristics camera=manager.getCameraCharacteristics(id);
                if(!Integer.valueOf(CameraCharacteristics.LENS_FACING_FRONT).equals(camera.get(CameraCharacteristics.LENS_FACING)))continue;
                StreamConfigurationMap map=camera.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
                if(map!=null&&selectSize(map)!=null&&camera.get(CameraCharacteristics.SENSOR_ORIENTATION)!=null)return true;
            }
        }catch(Exception ignored){}
        return false;
    }

    private boolean live(){return !closed&&link.live();}
    private void fail(){if(live())link.fail();}

    @SuppressLint("MissingPermission") // native owner confirmation and runtime grant checked by ChatVideo
    void open(Context context,SurfaceTexture preview,SurfaceTexture remote,int rotation) throws Exception {
        if(!live())return;
        CameraManager manager=context.getSystemService(CameraManager.class);
        for(String id:manager.getCameraIdList()){
            CameraCharacteristics camera=manager.getCameraCharacteristics(id);
            if(!Integer.valueOf(CameraCharacteristics.LENS_FACING_FRONT).equals(camera.get(CameraCharacteristics.LENS_FACING)))continue;
            StreamConfigurationMap map=camera.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size size=map==null?null:selectSize(map);
            if(size==null)continue;
            int w=size.getWidth(),h=size.getHeight();
            int turns=(camera.get(CameraCharacteristics.SENSOR_ORIENTATION)/90+rotation)&3;
            if(!link.orientation(turns)||!live())break;
            preview.setDefaultBufferSize(w,h);
            link.size(true,turns%2==1?h:w,turns%2==1?w:h);
            self=new Surface(preview);
            display=new Surface(remote);
            MediaFormat format=MediaFormat.createVideoFormat(AVC,w,h);
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            format.setInteger(MediaFormat.KEY_BIT_RATE,480000);
            format.setInteger(MediaFormat.KEY_FRAME_RATE,30);
            format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
            format.setInteger(MediaFormat.KEY_PROFILE,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);
            encoder=MediaCodec.createEncoderByType(AVC);
            encoder.setCallback(new MediaCodec.Callback(){
                public void onInputBufferAvailable(MediaCodec c,int i){}
                public void onOutputBufferAvailable(MediaCodec c,int i,MediaCodec.BufferInfo info){
                    if(!live())return;
                    try{
                        byte[] bytes=null;
                        try{
                            ByteBuffer b=c.getOutputBuffer(i);
                            if(b!=null&&info.size>0){
                                b.position(info.offset);b.limit(info.offset+info.size);
                                if((info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)!=0)frames.configure(b,null);
                                else bytes=frames.frame(b,(info.flags&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0);
                            }
                        }finally{c.releaseOutputBuffer(i,false);}
                        if(bytes!=null&&bytes.length>0&&live()){
                            if(link.send(bytes))failures=0;
                            else if(++failures>=10)fail();
                        }
                    }catch(RuntimeException e){fail();}
                }
                public void onOutputFormatChanged(MediaCodec c,MediaFormat f){
                    try{if(live())frames.configure(f.getByteBuffer("csd-0"),f.getByteBuffer("csd-1"));}
                    catch(RuntimeException e){fail();}
                }
                public void onError(MediaCodec c,MediaCodec.CodecException e){fail();}
            },worker);
            encoder.configure(format,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
            transmit=encoder.createInputSurface();
            encoder.start();
            decoder=MediaCodec.createDecoderByType(AVC);
            MediaFormat sink=MediaFormat.createVideoFormat(AVC,640,480);
            sink.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE,1<<20);
            decoder.configure(sink,display,null,0);
            decoder.start();
            if(!live())return;
            manager.openCamera(id,new CameraDevice.StateCallback(){
                public void onOpened(CameraDevice dev){
                    if(!live()){dev.close();return;}
                    // Opening outlives the media thread if the user leaves during
                    // the OS handoff. Always receive this callback on the main
                    // looper and close the device even after worker shutdown.
                    device=dev;
                    if(!live()){dev.close();return;}
                    try{
                        dev.createCaptureSession(Arrays.asList(self,transmit),new CameraCaptureSession.StateCallback(){
                            public void onConfigured(CameraCaptureSession session){
                                if(!live()){session.close();return;}
                                capture=session;
                                try{
                                    CaptureRequest.Builder request=dev.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                                    request.addTarget(self);request.addTarget(transmit);
                                    session.setRepeatingRequest(request.build(),null,worker);
                                }catch(Exception e){fail();}
                            }
                            public void onConfigureFailed(CameraCaptureSession session){session.close();fail();}
                        },worker);
                    }catch(Exception e){fail();}
                }
                public void onDisconnected(CameraDevice dev){dev.close();fail();}
                public void onError(CameraDevice dev,int reason){dev.close();fail();}
            },new Handler(android.os.Looper.getMainLooper()));
            return;
        }
        fail();
    }

    void keyframe(){
        if(!live()||encoder==null)return;
        Bundle params=new Bundle();
        params.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME,0);
        encoder.setParameters(params);
    }

    // Pump without blocking for either packets or output buffers. Only render
    // the remote surface after a decoded frame and negotiated orientation.
    void hideRemote(){if(rendered)decoder.flush();rendered=false;pending=null;}
    boolean decode(){
        if(!live()||decoder==null)return false;
        if(pending==null)pending=link.poll();
        if(pending!=null&&pending.length>0){
            int index=decoder.dequeueInputBuffer(0);
            if(index>=0){
                ByteBuffer b=decoder.getInputBuffer(index);
                b.clear();
                if(pending.length>b.remaining()){fail();return false;}
                b.put(pending);
                decoder.queueInputBuffer(index,0,pending.length,System.nanoTime()/1000,0);
                pending=null;
            }
        }else pending=null;
        while(live()){
            int n=decoder.dequeueOutputBuffer(output,0);
            if(n==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                MediaFormat f=decoder.getOutputFormat();
                link.size(false,f.getInteger(MediaFormat.KEY_WIDTH),f.getInteger(MediaFormat.KEY_HEIGHT));
            }else if(n>=0){
                decoder.releaseOutputBuffer(n,true);
                rendered=true;
            }else break;
        }
        return rendered;
    }

    void stopCapture(){
        CameraDevice active=device;
        if(active!=null)try{active.close();}catch(RuntimeException ignored){}
    }

    public void close(){
        if(closed)return;
        closed=true;
        if(capture!=null)try{capture.close();}catch(RuntimeException ignored){}
        stopCapture();
        if(encoder!=null)try{encoder.release();}catch(RuntimeException ignored){}
        if(decoder!=null)try{decoder.release();}catch(RuntimeException ignored){}
        if(self!=null)self.release();
        if(display!=null)display.release();
        if(transmit!=null)transmit.release();
        pending=null;
    }
}
