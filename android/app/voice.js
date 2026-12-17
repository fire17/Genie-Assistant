let deviceLinked=false,deviceInput=0;
const pcmBytes=str=>Uint8Array.from(atob(str),ch=>ch.charCodeAt(0)).buffer;
function deviceSocket(s){
 const ws={readyState:1,bufferedAmount:0,
   send(text){if(typeof text==='string')GenieHost.send('T',text)},
   close(){this.readyState=3;if(s.linked)GenieHost.send('E','');else GenieHost.listen(false)}
 };
 return ws
}
async function toggle(kind,origin=195){
 if(call)return stop();
 if(voiceNote)return;
 const ctx=context(),s=start('live',ctx,origin);
 s.linked=deviceLinked;
 deviceInput=0;
 s.user.read=()=>deviceInput*=.92;
 try{
  await ctx.resume();
  if(call!==s)return;
  if(s.linked){link(s);GenieHost.send('B','')}
  else {s.ws=deviceSocket(s);s.ready=true;GenieHost.listen(true)}
 }catch{stop('audio')}
}
window.deviceEvent=(type,data)=>{
 const s=call;
 if(type==='resume')return roleState();
 if(type==='pause'){if(s)stop();return}
 if(type==='home'){if(s)stop();exitUtilities();closeMessages();return}
 if(type==='assist'){deviceReady();if(!s)toggle('live');return}
 if(type==='L'||type==='D'){
   deviceLinked=type==='L';if(s&&s.linked!==deviceLinked)stop();return
 }
 if(type==='P'){
   const ctx=context(),raw=pcmBytes(data);
   const probe={ctx,ai:monitor(ctx),until:0,sources:new Set()};
   probe.ai.node.connect(ctx.destination);playPCM(probe,raw);
   setTimeout(()=>ctx.close(),1200);GenieHost.send('S',data);return
 }
 if(type==='Q'){GenieHost.send('T',JSON.stringify({type:'health',open:!!s,user:+stage.dataset.user,ai:+stage.dataset.ai}));return}
 if(!s)return;
 if(!s.linked){
   if(type==='level')deviceInput=clamp(+data/10);
   if(type==='permission'){if(data==='yes')GenieHost.listen(true);else stop('mic')}
   if(type==='words'){stop();typedQuick(data)}
   if(type==='unavailable'){stop();phoneToast('הזיהוי הקולי אינו זמין במכשיר הזה');runQuick({kind:'actions'})}
   return
 }
 if(type==='J'){s.ws?.onmessage?.({data});deviceStatus();return}
 if(type==='M'){
    const pcm=new Int16Array(pcmBytes(data));let total=0;
    for(const n of pcm)total+=n*n;
    deviceInput=clamp(Math.sqrt(total/pcm.length)/3000);
    GenieHost.send('U',data)
 }
 if(type==='A'&&s.ready){
    s.ws.onmessage({data:pcmBytes(data)});GenieHost.send('S',data)
 }
};
