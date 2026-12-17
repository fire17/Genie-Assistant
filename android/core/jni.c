#include "genie.h"
#include <jni.h>
#include <math.h>

#define JNI(name) JNICALL Java_io_akeyo_genie_qa_NativeLine_##name
JNIEXPORT jint JNI(size)(JNIEnv *env,jclass cls){return sizeof(Genie);}
static Genie *state(JNIEnv *env,jobject data){
    if((*env)->GetDirectBufferCapacity(env,data)<(jlong)sizeof(Genie))return NULL;
    return (*env)->GetDirectBufferAddress(env,data);
}
JNIEXPORT void JNI(init)(JNIEnv *env,jclass cls,jobject data,jfloatArray preset){
    Genie *g=state(env,data);
    if(!g)return;
    genie_init(g);
    if(preset && (*env)->GetArrayLength(env,preset)==G_COUNT-G_waveFill){
        jfloat styles[G_COUNT-G_waveFill];
        (*env)->GetFloatArrayRegion(env,preset,0,G_COUNT-G_waveFill,styles);
        for(int j=G_waveFill;j<G_COUNT;j++){
            float x=styles[j-G_waveFill];
            if(isfinite(x)&&x>=0&&x<=300)g->p[j]=x;
        }
    }
}
JNIEXPORT jint JNI(render)(JNIEnv *env,jclass cls,jobject data,jfloatArray out,
    jdouble t,jdouble dt,jdouble age,jfloat open,jfloat user,jfloat reply,jboolean moving){
    Genie *g=state(env,data);
    if(!g || (*env)->GetArrayLength(env,out)<GENIE_CAPACITY)return 0;
    float *p=g->p;
    p[G_TIME]=moving?t:0;p[G_AGE]=age;p[G_MOVING]=moving;
    p[G_MOTION]+=fmin(.066,dt)*p[G_speed]/100;
    p[G_OPEN]=p[G_GLITTER]=open*open*(3-2*open);
    genie_meter(p+G_U_NOW,dt,user,p[G_smoothing]);
    genie_meter(p+G_A_NOW,dt,reply,p[G_smoothing]);
    int count=genie_draw(g);
    if(count)(*env)->SetFloatArrayRegion(env,out,0,count,g->list);
    return count;
}

#define WHEEL(name) JNICALL Java_io_akeyo_genie_qa_PanelWheel_##name
JNIEXPORT void WHEEL(project)(JNIEnv *env,jclass cls,jfloatArray dst,jdouble fraction){
    float q[GENIE_DIAL_FLOATS];
    if((*env)->GetArrayLength(env,dst)<GENIE_DIAL_FLOATS)return;
    genie_dial(q,fraction);
    (*env)->SetFloatArrayRegion(env,dst,0,GENIE_DIAL_FLOATS,q);
}
JNIEXPORT void WHEEL(plan)(JNIEnv *env,jclass cls,jfloatArray dst,jdouble pos,jdouble target,jdouble v,jboolean moving){
    float q[3];
    if((*env)->GetArrayLength(env,dst)<3||!isfinite(pos)||!isfinite(target)||!isfinite(v))return;
    genie_glide(q,pos,target,v,moving);
    (*env)->SetFloatArrayRegion(env,dst,0,3,q);
}
JNIEXPORT jfloat WHEEL(ease)(JNIEnv *env,jclass cls,jfloat fraction,jfloat power){
    return (jfloat)genie_ease(fraction,power);
}
