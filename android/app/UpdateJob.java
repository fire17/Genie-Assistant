package io.akeyo.genie.qa;

import android.app.job.*;
import android.content.*;

/** The scheduler owns the timing. Do not replace a pending job on each resume. */
public final class UpdateJob extends JobService {
    private static final int ID=48107;
    private volatile JobParameters running;

    static void schedule(Context app,boolean enabled){
        JobScheduler jobs=app.getSystemService(JobScheduler.class);
        if(jobs==null)return;
        try{
            if(!enabled){jobs.cancel(ID);return;}
            // Replace the legacy unmetered-only job once, using the same ID.
            // Rescheduling on every resume would keep resetting the interval.
            JobInfo pending=jobs.getPendingJob(ID);
            if(pending!=null&&pending.getNetworkType()==JobInfo.NETWORK_TYPE_ANY)return;
            jobs.schedule(new JobInfo.Builder(ID,new ComponentName(app,UpdateJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .setPeriodic(JobInfo.getMinPeriodMillis())
                .build());
        }catch(RuntimeException unavailable){
            // Foreground checks are independent of background scheduling.
        }
    }

    @Override public boolean onStartJob(JobParameters params){
        running=params;
        if(AppUpdates.background(getApplicationContext(),()->running==params,()->{
            if(running==params){
                running=null;
                jobFinished(params,false);
            }
        }))return true;
        running=null;
        return false;
    }

    @Override public boolean onStopJob(JobParameters params){
        // The stop message may carry a different parcel for this same scheduled job.
        if(params.getJobId()==ID)running=null;
        return false;
    }
}
