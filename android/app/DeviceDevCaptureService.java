package io.akeyo.genie.qa;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.*;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.*;
import java.util.List;
import static io.akeyo.genie.qa.ChatNotifications.label;

/** Foreground, one-shot playback capture. Never creates a display. No playback
 * token, buffer, recording, user name or caller identity is stored on disk. */
public final class DeviceDevCaptureService extends Service {
    private static final int NOTICE=48131;
    private static final String CHANNEL="genie.development.audio";
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Object route=new Object();
    private final MediaProjection.Callback revoked=new MediaProjection.Callback(){
        @Override public void onStop(){if(projection!=null){DeviceDev.projectionEnded(lease);lost("media");}}
    };
    private final AudioManager.AudioRecordingCallback recorders=new AudioManager.AudioRecordingCallback(){
        @Override public void onRecordingConfigChanged(List<AudioRecordingConfiguration> active){
            if(mic!=null&&occupied(active))lost("mic");
        }
    };
    private int id;
    private long lease;
    private volatile boolean wantMic,wantMedia,paused,done;
    private AudioManager manager;
    private MediaProjection projection;
    private volatile Pipe mic,media;

    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        int next=intent==null?0:intent.getIntExtra("session",0);
        if("stop".equals(intent==null?null:intent.getAction())){
            if(id!=0&&next==id)DeviceDevCapture.cancel(id);
            if(id==0)stopSelf(startId);
        }else if(id==0&&!DeviceDevCapture.attach(this,next))finish();
        return START_NOT_STICKY;
    }
    private Notification notice(){
        PendingIntent stop=PendingIntent.getService(this,id,
            new Intent(this,DeviceDevCaptureService.class).setAction("stop").putExtra("session",id),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(label("Genie · Developer sharing","ג׳יני · שיתוף לפיתוח"))
            .setContentText(label("Audio to paired computer","שיתוף שמע עם המחשב המקושר"))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(true).setOnlyAlertOnce(true)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,
                label("Stop sharing","עצירת השיתוף"),stop).build());
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }
    boolean begin(int session,long lease,boolean microphone,Intent grant,boolean jerry){
        id=session;this.lease=lease;
        wantMic=microphone&&DeviceDev.allow(lease,"mic");
        wantMedia=grant!=null&&DeviceDev.allow(lease,"media");
        paused=jerry;
        if(!wantMic&&!wantMedia)return false;
        try{
            manager=getSystemService(AudioManager.class);
            NotificationManager notices=getSystemService(NotificationManager.class);
            NotificationChannel channel=new NotificationChannel(CHANNEL,
                label("Developer sharing","שיתוף לפיתוח"),NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null,null);
            notices.createNotificationChannel(channel);
            if(!ChatNotifications.allowed(this)||notices.getNotificationChannel(CHANNEL).getImportance()==NotificationManager.IMPORTANCE_NONE)
                return false;
            int types=wantMedia?ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION:0;
            if(wantMic&&Build.VERSION.SDK_INT>=30)types|=ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            startForeground(NOTICE,notice(),types);
            if(wantMedia){
                try{
                    projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,grant);
                    if(projection==null)throw new IllegalStateException();
                    projection.registerCallback(revoked,main);
                }catch(RuntimeException denied){lost("media");}
            }
            if(wantMic)manager.registerAudioRecordingCallback(recorders,main);
            resume();
            return !done;
        }catch(RuntimeException denied){return false;}
    }
    private boolean occupied(List<AudioRecordingConfiguration> active){
        Pipe input=mic,output=media;
        for(AudioRecordingConfiguration c:active){
            int session=c.getClientAudioSessionId();
            if(input!=null&&input.session==session){
                if(c.isClientSilenced())return true;
            }else if(output==null||output.session!=session)return true;
        }
        return false;
    }
    private void resume(){
        if(done)return;
        synchronized(route){
            if(wantMedia&&projection!=null&&media==null){
                media=new Pipe("media",48000,2,paused);
                media.start();
            }
        }
        if(wantMic&&!paused&&mic==null){
            try{
                if(manager.getMode()!=AudioManager.MODE_NORMAL||GeniePhone.inCall()||ChatCallService.inCall()||
                   occupied(manager.getActiveRecordingConfigurations())){lost("mic");return;}
            }catch(RuntimeException denied){lost("mic");return;}
            synchronized(route){
                if(done||paused||!wantMic||mic!=null)return;
                mic=new Pipe("mic",16000,1,false);
                mic.start();
            }
        }
    }
    private void lost(String source){
        if(done)return;
        disable(source);
        DeviceDev.unavailable(lease,source);
    }
    void jerry(boolean starting){
        if(done||paused==starting)return;
        synchronized(route){
            paused=starting;
            // Only Jerry's dedicated output tap can carry Jerry audio.
            // Rebuild playback with Genie excluded for the entire call.
            if(media!=null){media.close();media=null;}
            if(starting&&mic!=null){mic.close();mic=null;}
        }
        main.post(this::resume);
    }
    void disable(String source){
        synchronized(route){
            if("mic".equals(source)){
                wantMic=false;
                if(mic!=null){mic.close();mic=null;}
            }else if("media".equals(source)){
                wantMedia=false;
                if(media!=null){media.close();media=null;}
            }
        }
        main.post(()->{
            if(!wantMedia)endProjection();
            if(!wantMic&&!wantMedia)finish();
        });
    }
    private void endProjection(){
        MediaProjection p=projection;projection=null;
        if(p==null)return;
        try{p.unregisterCallback(revoked);}catch(RuntimeException ignored){}
        try{p.stop();}catch(RuntimeException ignored){}
    }
    void finish(){
        release();stopSelf();
    }
    private void release(){
        if(done)return;
        done=true;
        DeviceDevCapture.detached(this);
        if(manager!=null)try{manager.unregisterAudioRecordingCallback(recorders);}catch(RuntimeException ignored){}
        synchronized(route){
            if(mic!=null){mic.close();mic=null;}
            if(media!=null){media.close();media=null;}
        }
        endProjection();
        stopForeground(STOP_FOREGROUND_REMOVE);
    }
    @Override public void onDestroy(){release();super.onDestroy();}

    private final class Pipe extends Thread {
        final String source;
        final int rate,channels;
        final boolean playback,excludeApp;
        volatile int session=-1;
        private AudioRecord record;
        private volatile boolean closed;
        Pipe(String source,int rate,int channels,boolean excludeApp){
            super("genie-dev-"+source);
            this.source=source;this.rate=rate;this.channels=channels;this.excludeApp=excludeApp;
            playback="media".equals(source);
        }
        boolean live(){
            return !done&&!closed&&(playback?media==this&&wantMedia&&excludeApp==paused:mic==this&&wantMic&&!paused);
        }
        @Override public void run(){
            byte[] bytes=new byte[rate/50*channels*2];
            try{
                if(!live()||!DeviceDev.allow(lease,source))return;
                int mask=channels==1?AudioFormat.CHANNEL_IN_MONO:AudioFormat.CHANNEL_IN_STEREO;
                int encoding=AudioFormat.ENCODING_PCM_16BIT;
                int min=AudioRecord.getMinBufferSize(rate,mask,encoding);
                if(min<=0)return;
                AudioRecord.Builder builder=new AudioRecord.Builder().setAudioFormat(new AudioFormat.Builder()
                    .setEncoding(encoding).setSampleRate(rate).setChannelMask(mask).build())
                    .setBufferSizeInBytes(Math.max(min,bytes.length*4));
                if(playback){
                    AudioPlaybackCaptureConfiguration.Builder cap=new AudioPlaybackCaptureConfiguration.Builder(projection)
                        .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                        .addMatchingUsage(AudioAttributes.USAGE_GAME)
                        .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN);
                    if(excludeApp)cap.excludeUid(android.os.Process.myUid());
                    builder.setAudioPlaybackCaptureConfig(cap.build());
                }else builder.setAudioSource(MediaRecorder.AudioSource.MIC);
                AudioRecord r=builder.build();
                synchronized(route){
                    if(!live()){r.release();return;}
                    record=r;
                    session=r.getAudioSessionId();
                    r.startRecording();
                }
                if(r.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING)return;
                int check=0;
                while(live()){
                    int n=r.read(bytes,0,bytes.length,AudioRecord.READ_BLOCKING);
                    if(n<=0||!live()||!DeviceDev.allow(lease,source))break;
                    if(!playback&&((++check%8)==0||check==1)&&
                        (GeniePhone.inCall()||ChatCallService.inCall()||manager.getMode()!=AudioManager.MODE_NORMAL))break;
                    if(live())DeviceDev.samples(lease,source,bytes,n,rate,channels);
                }
            }catch(RuntimeException denied){
                // Unsupported source, permission change, or route loss.
            }finally{
                java.util.Arrays.fill(bytes,(byte)0);
                synchronized(route){clear();}
                main.post(()->{if(live())lost(source);});
            }
        }
        void close(){closed=true;clear();}
        private void clear(){
            AudioRecord r=record;record=null;
            if(r==null)return;
            try{r.stop();}catch(RuntimeException ignored){}
            try{r.release();}catch(RuntimeException ignored){}
        }
    }
}
