#include <jni.h>
#include "_cgo_export.h"

JNIEXPORT jbyteArray JNICALL Java_io_akeyo_genie_qa_WhatsApp_exchange
(JNIEnv *env, jclass host, jstring path, jint channel, jbyteArray input) {
    const char *dir=(*env)->GetStringUTFChars(env,path,NULL);
    if (!dir) return NULL;
    jint n=(*env)->GetArrayLength(env,input);
    jbyte *bytes=(*env)->GetByteArrayElements(env,input,NULL);
    if (!bytes) { (*env)->ReleaseStringUTFChars(env,path,dir);return NULL; }
    int size=0;
    void *result=GenieWA((char *)dir,channel,bytes,n,&size);
    (*env)->ReleaseStringUTFChars(env,path,dir);
    (*env)->ReleaseByteArrayElements(env,input,bytes,JNI_ABORT);
    jbyteArray out=(*env)->NewByteArray(env,size);
    if(out && size) (*env)->SetByteArrayRegion(env,out,0,size,(jbyte *)result);
    free(result);
    return out;
}
