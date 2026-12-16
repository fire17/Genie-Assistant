// A host supplies capture and the session transport. Draft policy and replay
// events use the same editor as the assistant, including late-turn protection.
let playback;
function stopReading(){
 const r=readJob;if(!r)return;
 readJob=null;clearTimeout(r.timer);
 if(r.device)speechSynthesis.cancel();
 else{
  send({type:'cancel_read',id:r.id});
  for(const source of r.sources)try{source.stop()}catch{}
 }
 render()
}
function readBack(text){
 if(!text.trim())return;
 stopReading();
 if(!call||portable){
  if(!window.speechSynthesis)return phoneToast('Read aloud is unavailable on this device.');
  const speech=new SpeechSynthesisUtterance(text);
  speech.lang=/[א-ת]/.test(text)?'he-IL':'en-US';
  const job=readJob={device:true,text};
  speech.onend=speech.onerror=()=>{if(readJob===job){readJob=null;render()}};
  speechSynthesis.speak(speech);render();return
 }
 const job=readJob={id:crypto.randomUUID(),text,sources:new Set(),until:0};
 job.timer=setTimeout(stopReading,22000);editor.lastRead=text;
 send({type:'read_draft',id:job.id,text});render()
}
function play(m){
 const r=readJob;if(!r||r.id!==m.id||!playback)return;
 clearTimeout(r.timer);
 if(m.type==='read_audio'){
  const data=new Int16Array(Uint8Array.from(atob(m.audio),c=>c.charCodeAt(0)).buffer);
  const buffer=playback.createBuffer(1,data.length,24000),samples=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++)samples[i]=data[i]/32768;
  const src=playback.createBufferSource();src.buffer=buffer;src.connect(playback.destination);
  r.until=Math.max(playback.currentTime+.02,r.until);src.start(r.until);r.until+=buffer.duration;
  r.sources.add(src);src.onended=()=>r.sources.delete(src);
  r.timer=setTimeout(stopReading,Math.max(22000,(r.until-playback.currentTime)*1000+2000))
 }else{
  if(m.failed)phoneToast('Readback was interrupted.');
  r.timer=setTimeout(()=>{if(readJob===r){readJob=null;render()}},Math.max(0,(r.until-playback.currentTime)*1000+100))
 }
}
const editor=new VoiceWriter({
 limit:draft.maxLength,read:()=>draft.value,selection,
 replace(text){draft.value=text;saveChat();draft.scrollTop=draft.scrollHeight},
 preview:composeTrace.preview,trace:(job,m,status,after,question)=>{
  composeTrace.voice(active,job,m,status,after,question);
  choices=[];
  if(question&&status!=='manual')choices=(m.options||[]).filter(t=>{
   if(!job.selection)return t!==after;
   const [a,b]=job.selection;
   return t.startsWith(job.draft.slice(0,a))&&t.endsWith(job.draft.slice(b))&&t.length>=a+job.draft.length-b
  });
  if(status==='manual')phoneToast('Your typed change was kept.');
  if(status==='failed')phoneToast('That edit could not be applied. Try again.')
 },
 travel:(before,after,action)=>composeTrace.travel(active,before,after,action),
 reading:()=>!!readJob,stopReading,readBack,streamOption:enabled=>{confirmStream={enabled,expires:performance.now()+45000}},
 post:send,finish,render
});
function send(msg){if(call&&(call.ready||portable))transport.send(call,{...msg,key:dictate.key})}
function receive(s,m){
 if(call!==s)return;
 if(m.type==='error')return end('Could not continue this voice session.');
 if(m.type==='archive_error'){s.archiveError=true;return phoneToast('Local trace storage unavailable.')}
 if(m.type==='ready'){
  Object.assign(s,{ready:true,archive:m.archive,model:m.model,composeBuild:m.build});
  return send({type:'screen',view:'thread',writer:true,dictate:dictate.key,streaming:prefs.streaming,language:dictate.language})
 }
 if(m.key!==dictate.key)return;
 if(m.type==='writer_ready'){
  clearTimeout(s.timeout);editor.receive(m);transport.begin(s);return
 }
 if(m.type==='stream_unavailable'){dictate.streamUnavailable=true;return phoneToast('Continuing without live captions.')}
 if(m.type==='read_audio'||m.type==='read_end')return play(m);
 if(['writing_start','writing_turn','written','dictation'].includes(m.type))editor.receive(m)
}
async function start(){
 if(call)return;
 stopReading();editor.reset();choices=[];
 const s=call={id:crypto.randomUUID()};
 dictate={key:s.id,language:prefs.language||(/[א-ת]/.test(draft.value)?'he':''),get reading(){return readJob}};
 render();
 try{
  if(!portable){playback=new AudioContext();playback.resume().catch(()=>{})}
  await transport.open(s);
  if(call===s&&!editor.ready)s.timeout=setTimeout(()=>end('Voice service did not respond.'),18000)
 }catch(e){if(call===s)end(e.message||'Could not start listening.')}
}
function finish(){
 const s=call;if(!s||s.closing)return;
 if(!editor.ready)return end();
 if(portable){s.closing=true;transport.pause(s);s.timeout=setTimeout(()=>{if(call===s)end()},2500);render();return}
 s.closing=true;stopReading();transport.pause(s);
 send({type:'finish_writing'});
 s.tail=setTimeout(()=>{if(call===s){s.drained=true;render()}},1150);
 s.timeout=setTimeout(()=>{if(call===s)end('The last edit timed out.')},23500);render()
}
function end(message){
 const s=call;if(!s)return;
 call=null;clearTimeout(s.timeout);clearTimeout(s.tail);
 stopReading();transport.close(s);playback?.close().catch(()=>{});playback=null;
 editor.reset();confirmStream=null;dictate=null;render();
 if(message)phoneToast(message)
}
window.addEventListener('pagehide',()=>{end();stopReading()});
render();
