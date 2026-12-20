// Keep one encoder and one output track across pauses. A new microphone
// can feed that track without keeping any physical input alive while paused.
window.createRecordingSource=function(context,media){
 let audio=context,output,input,current=media,disposed=false;
 const stop=m=>m?.getTracks().forEach(t=>t.stop());
 function release(){
  input?.disconnect();input=null;
  stop(current);current=null;
  if(output&&!disposed&&audio.state==='running')audio.suspend().catch(()=>{})
 }
 function attach(m){
  if(!output||disposed||current){stop(m);throw Error('No paused recording')}
  current=m;
  try{
   input=audio.createMediaStreamSource(m);input.connect(output);
   audio.resume().catch(()=>{})
  }catch(e){release();throw e}
 }
 function dispose(){
  if(disposed)return;
  disposed=true;release();stop(output?.stream);
  if(audio&&!context)audio.close().catch(()=>{})
 }
 try{
  audio??=new (window.AudioContext||window.webkitAudioContext)();
  output=audio.createMediaStreamDestination();
  output.channelCount=1;
  input=audio.createMediaStreamSource(media);input.connect(output);
  audio.resume().catch(()=>{})
 }catch{
  // Older WebViews can still save a playable draft using the direct track.
  input?.disconnect();stop(output?.stream);input=output=null
 }
 return {stream:output?.stream||media,get context(){return audio},get source(){return input},resumable:!!output,release,attach,dispose}
};
