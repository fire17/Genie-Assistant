// Mono 16 kHz PCM. Average each source interval including fractional
// ratios (e.g. 44.1 kHz). No monitor path back to the speaker.
class ViewMic extends AudioWorkletProcessor{
 constructor(){
  super();this.phase=0;this.sum=0;this.count=0;this.pos=0;this.buffer=new Int16Array(3200)
 }
 process(inputs){
  const channel=inputs[0]?.[0];
  if(!channel)return true;
  for(const value of channel){
   this.sum+=value;this.count++;this.phase+=16000;
   if(this.phase<sampleRate)continue;
   this.phase-=sampleRate;
   this.buffer[this.pos++]=Math.round(Math.max(-1,Math.min(1,this.sum/this.count))*32767);
   this.sum=0;this.count=0;
   if(this.pos===this.buffer.length){
    this.port.postMessage(this.buffer,[this.buffer.buffer]);
    this.pos=0;this.buffer=new Int16Array(3200)
   }
  }
  return true
 }
}
registerProcessor('genie-view-mic',ViewMic);
