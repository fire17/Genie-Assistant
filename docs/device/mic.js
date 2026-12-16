// The browser resamples to the context's 24 kHz rate. Batch 20 ms of mono PCM.
class Mic extends AudioWorkletProcessor {
 constructor(){super();this.buf=new Int16Array(480);this.at=0}
 process(inputs){
  const x=inputs[0]?.[0];
  if(x)for(const sample of x){
   this.buf[this.at++]=Math.round(Math.max(-1,Math.min(1,sample))*32767);
   if(this.at===480){
    this.port.postMessage(this.buf.buffer,[this.buf.buffer]);this.buf=new Int16Array(480);this.at=0
   }
  }
  return true
 }
}
registerProcessor('genie-mic',Mic);
