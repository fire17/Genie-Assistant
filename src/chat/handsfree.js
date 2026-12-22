// The offline listener and a live call share one AudioContext and one mic.
// Standby has no APIPlan socket. The detector can nominate only the current
// utterance. Audio before its onset is excluded when opening a conversation.
const wakeKey=by('wake'),wakeText=by('wakeText');
let arm=null;
REPORT_JS
Object.assign(errors,{
 detector:'הזיהוי המקומי לא זמין. יש לפתוח את Start Nima מחדש. אפשר עדיין לבחור בשיחה חיה.',
 occupied:'הפעלה קולית כבר פעילה בחלון אחר. יש לכבות אותה שם תחילה.',
 suspended:'ההאזנה נעצרה. כדי להמשיך, יש להפעיל שוב את ההפעלה הקולית.'
});
function context(){return new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'})}
function wakeUI(){
 wakeKey.setAttribute('aria-checked',String(!!arm));
 wakeKey.setAttribute('aria-busy',String(!!arm&&!arm.listening&&!call));
 wakeKey.disabled=!!call&&!arm;
 wakeText.textContent=!arm?'הפעלה קולית':call?'כיבוי המיקרופון':arm.listening?'ממתינה לקריאה':'מתחברת…';
 previewButton.disabled=!!call||!!arm;paintFeedback();
}
function closeSocket(socket){
 if(!socket)return;
 socket.onmessage=socket.onerror=socket.onclose=null;
 try{socket.close(1000)}catch{}
}
function release(d){
 if(!d)return;
 clearTimeout(d.watch);clearInterval(d.check);clearTimeout(d.reset);
 if(d.capture)d.capture.port.onmessage=null;
 for(const n of [d.mic,d.capture,d.user?.node,d.ai?.node])n?.disconnect();
 d.stream?.getTracks().forEach(track=>{track.onended=track.onmute=null;track.stop()});
 closeSocket(d.detector);d.ring=[];
 if(d.ctx.state!=='closed')d.ctx.close().catch(()=>{});
}
function stop(error,all=false){
 const old=call;call=null;
 if(old?.archive){
  stage.removeAttribute('data-saving-call');
  if(tab==='calls'&&detail===null)setTimeout(()=>{if(tab==='calls'&&detail===null)renderDock()},420)
 }
 if(old){
  clearTimeout(old.watch);clearTimeout(old.unanswered);clearTimeout(old.retry);
  closeSocket(old.ws);old.queue=[];
  for(const source of old.sources||[]){try{source.stop()}catch{}source.disconnect()}
  old.ai.node.disconnect();old.speaker?.disconnect();
  if(!old.shared)release(old);
 }
 if(all||error){const a=arm;arm=null;testing=false;release(a)}
 if(silent)preview(false);
 ui();label(error?'אין חיבור':'במנוחה',error?'#ffaaa4':'');
 hint.textContent=error?(errors[error]||errors.connection):idle;
 if(old?.kind==="live")onVoiceClosed(error);
 if(arm&&old){
   if(lastHit&&Date.now()-lastHit.at>90000)lastHit=null;
   resetListener(arm,old.kind==='test'?50:460);
 }
}
function resetListener(d,delay){
 d.listening=false;d.ring=[];d.count=0;d.waiting=false;d.trace=null;
 label('חוזרת להמתנה','#d2c6fa');
 hint.textContent='הזיהוי המקומי מופעל מחדש.';
 clearTimeout(d.reset);ui();
 d.reset=setTimeout(()=>{
   if(arm!==d||call)return;
   if(d.detector.readyState!==1)return stop('detector');
   d.waiting=true;d.watch=setTimeout(()=>{if(arm===d&&!call)stop('detector')},4500);
   d.detector.send('reset')
 },delay);
}
async function acquire(d){
 const current=()=>d===call||d===arm;
 const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
 if(!current()){stream.getTracks().forEach(t=>t.stop());return}
 d.stream=stream;
 for(const track of stream.getAudioTracks()){
   track.onended=()=>{if(current())stop('mic')};
   track.onmute=()=>setTimeout(()=>{if(current()&&track.muted)stop('suspended')},1200)
 }
 await d.ctx.audioWorklet.addModule('/capture.js');
 if(!current())return;
 d.capture=new AudioWorkletNode(d.ctx,'nima-input',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
 d.mic=d.ctx.createMediaStreamSource(stream);
 d.capture.port.onmessage=({data})=>{
   if(!current()||voiceNote)return;
   if(call&&(d===call||call.shared===d)){
     if(call.kind==='test'||call.finishWriting)return;
     if(call.queue.length>=1050)return stop('busy');
     call.queue.push(data);flush(call);return
   }
   if(!d.listening)return;
   if(d.detector.readyState!==1||d.detector.bufferedAmount>96000)return stop('detector');
   d.count++;d.ring.push(data);if(d.ring.length>225)d.ring.shift();
   d.detector.send(data);
 };
 d.mic.connect(d.user.node).connect(d.capture).connect(d.ctx.destination);
 return true
}
function listen(d){
 if(arm!==d||!d.localReady||!d.capture||call||document.hidden||!d.waiting)return;
 d.waiting=false;d.listening=true;d.lastTick=clock();d.ring=[];d.count=0;
 ui();label(testing?'בדיקה מקומית':'ממתינה לקריאה','#99f4e9');
 listeningHint();
}
function chime(s){
 const ctx=s.ctx;
 for(const [offset,freq,vol] of [[0,738,.039],[.063,1108,.024]]){
   const o=ctx.createOscillator(),g=ctx.createGain(),at=ctx.currentTime+offset;
   o.frequency.value=freq;
   g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(vol,at+.013);
   g.gain.exponentialRampToValueAtTime(.00001,at+.23);
   o.connect(g).connect(ctx.destination);
   s.sources.add(o);o.onended=()=>{s.sources.delete(o);o.disconnect();g.disconnect()};
   o.start(at);o.stop(at+.24)
 }
}
async function setArmed(localTest=false){
 if(voiceNote)return notice("קודם צריך לסיים את ההקלטה");
 if(arm)return stop(null,true);
 if(call||document.hidden)return;
 if(location.protocol==='file:')return stop('local');
 if(silent)preview(false);
 let ctx;try{ctx=context()}catch{return stop('audio')}
 testing=localTest;
 const d=arm={ctx,user:monitor(ctx),ring:[],count:0,waiting:true};
 ui();label('הפעלת זיהוי','#cfccff');
 hint.textContent='הזיהוי מתבצע במכשיר. יש לאפשר גישה למיקרופון ולהמתין לסימן ההאזנה.';
 try{
  const resume=ctx.resume();
  const socket=d.detector=new WebSocket('ws://127.0.0.1:43723/wake');
  d.watch=setTimeout(()=>{if(arm===d)stop('detector')},24000);
  socket.onerror=socket.onclose=()=>{if(arm===d)stop('detector')};
  socket.onmessage=ev=>{
   if(arm!==d)return;
   const msg=JSON.parse(ev.data);
   if(msg.type==='occupied')return stop('occupied');
   if(msg.type==='ready'&&d.waiting){clearTimeout(d.watch);d.localReady=true;socket.send(nameOnly?'mode:on':'mode:off');listen(d);return}
   if(!d.listening||call||document.hidden||voiceNote)return;
   d.lastTick=clock();
   if(msg.type==='trace'){d.trace={...msg,at:Date.now(),nameOnly,testing};return}
   if(msg.type!=='wake')return;
   if(msg.family==='name'&&!nameOnly){resetListener(d,0);return}
   const i=d.ring.length-(d.count-msg.start+1);
   if(!Number.isInteger(i)||i<0||i>=d.ring.length||msg.end>d.count||d.count-msg.end>45)return stop('detector');
   rememberWake(msg);
   // A request is part of the user's message. Only trim the name at a
   // confirmed pause, never trim the request itself.
   const phrase=['hi','hey','name'].includes(msg.family)?msg.end-msg.start+1:msg.cut||0;
   toggle('live',195,{listener:d,frames:d.ring.slice(i),phrase});
  };
  await resume;
  if(d!==arm)return;
  if(!await acquire(d))return;
  d.check=setInterval(()=>{
    if(d!==arm)return;
    if(ctx.state!=='running'||document.hidden)return stop('suspended');
    if(!voiceNote&&d.listening&&clock()-d.lastTick>4.2)stop('detector')
  },900);
  listen(d)
 }catch(e){if(arm===d)stop(!d.stream?'mic':'audio')}
}
wakeKey.onclick=()=>setArmed();
function activate(d,byVoice,frames=[],origin=195,phraseFrames=0){
 if(call||arm!==d||!d.listening||document.hidden)return;
 d.listening=false;d.ring=[];clearTimeout(d.watch);clearTimeout(d.reset);
 if(testing){
   const test=start('test',d.ctx,origin,d);test.auto=byVoice;test.ready=true;ui();
   chime(test);label(byVoice?'זוהתה קריאה':'בדיקה מקומית','#a3faff');
   hint.textContent='בדיקה מקומית · '+(tags[lastHit?.family]||'ג׳יני');
   test.watch=setTimeout(()=>{if(call===test)stop()},950);
   return
 }
 const s=start('live',d.ctx,origin,d);
 s.queue=frames;s.auto=byVoice;s.phraseFrames=phraseFrames;ui();
 if(byVoice)chime(s);
 link(s)
}
function start(kind,ctx,origin,shared=null,visualCall=null){
 // Wake and tap share this entry. Keep actual tasks (including drafts) in place.
 if(kind==='live'&&(visibleTool==='actions'||by('utilityHost').querySelector('[data-alarm-sample]')||stage.hasAttribute('data-sample')))hideUtilities();
 if(silent)preview(false);
 inputs=meters();touched=origin;opened=clock();elapsedMotion=0;
 const s=call={kind,ctx,shared,visualCall,ai:monitor(ctx),user:shared?.user||monitor(ctx),until:0,ready:false,generating:false,sources:new Set(),queue:[]};
 s.speaker=ctx.createGain();s.speaker.gain.value=geniePrefs.volume()/100;
 s.ai.node.connect(s.speaker).connect(ctx.destination);
 ui();label('מתחילה…','#d0bafc');
 return s
}
// A distinct pause lets us keep the salutation on-device. A continuous
// command stays intact, including the greeting, to avoid clipping syllables.
function keepRequest(s){
 const n=s.phraseFrames;
 if(!n||s.queue.length<n)return;
 const power=s.queue.slice(0,n+13).map(frame=>{
  const a=new Int16Array(frame);let sq=0;
  for(let i=0;i<a.length;i++)sq+=a[i]*a[i];
  return Math.sqrt(sq/a.length)/32768
 });
 const threshold=Math.min(.009,Math.max(.0016,Math.max(...power.slice(0,n))*.036));
 const lo=Math.max(4,n-8);
 let quiet=0;
 for(let i=lo;i<power.length;i++){
   quiet=power[i]<threshold?quiet+1:0;
   if(quiet>=5&&i>=n-2&&i-quiet+1<=n+5){
     s.queue.splice(0,i-2);
     return
   }
 }
}
function flush(s){
 if(!s.ready||s.ws.readyState!==1||s.retry)return;
 while(s.queue.length){
  if(s.ws.bufferedAmount>64000){
   s.retry=setTimeout(()=>{s.retry=null;if(s===call)flush(s)},22);
   return
  }
  s.ws.send(s.queue.shift())
 }
}
function link(s){
 label(s.auto?'שמעתי אותך':'מתחברת…','#a2f7f2');
 hint.textContent='אפשר לדבר עכשיו. הקול שלך יישלח ברגע שהחיבור יהיה מוכן.';
 const ws=s.ws=new WebSocket('ws://'+location.host+'/session');
 ws.binaryType='arraybuffer';
 s.watch=setTimeout(()=>{if(s===call)stop('timeout')},21000);
 ws.onerror=ws.onclose=()=>{if(s===call)stop('connection')};
 ws.onmessage=event=>{
   if(s!==call)return;
   if(event.data instanceof ArrayBuffer){if(s.ready)playPCM(s,event.data);return}
   const msg=JSON.parse(event.data);
   if(msg.type==='archive_error'){s.archiveError=true;stage.removeAttribute('data-saving-call');phoneToast('שמירת השיחה במחשב נכשלה');return}
   if(msg.type==='error'){stop(msg.code);return}
   s.lastActivity=clock();
   if(msg.type==='open_messages'){openMessages();return}
   if(msg.type==='phone_action'){runSpokenAction(s,msg);return}
   if(['read_audio','read_end','stream_unavailable','writer_ready','writing_start','writing_turn','dictation','written'].includes(msg.type)){receiveWords(s,msg);return}
   if(msg.type==='ready'&&!s.ready){
     if(msg.archive&&!s.archiveError){
      s.model=msg.model;s.composeBuild=msg.build;s.archive=msg.archive;stage.setAttribute('data-saving-call','');
      phoneToast('השיחה מוקלטת ונשמרת במחשב לבדיקה')
     }
     clearTimeout(s.watch);keepRequest(s);s.ready=true;voiceReady();flush(s);
     hint.textContent='אפשר לדבר כרגיל. בקשו למשל ״שימי טיימר לחמש דקות״. לחיצה נוספת על הפס מסיימת את השיחה.';
     label('מקשיבה','#90fcfa');
     // Release an unanswered wake. Once the user speaks the session has
     // the same lifetime as a tap, including time to read a task card.
     if(s.auto)s.unanswered=setTimeout(()=>{if(call===s)stop()},12000)
   }
   if(msg.type==='speech_start'){clearTimeout(s.unanswered);s.talking=true}
   if(msg.type==='speech_end')s.talking=false;
   if(msg.type==='responding')s.generating=true;
   if(msg.type==='done')s.generating=false;
 };
}
async function toggle(kind,origin=195,wake=null){
 if(voiceNote)return notice("קודם צריך לסיים את ההקלטה");
 // Ignore a late detection if a tap already started this call, or the
 // listener was replaced. A wake can start a call, never toggle it off.
 if(wake&&(call||arm!==wake.listener||!arm?.listening))return;
 if(call?.kind==='test'&&kind==='live')return stop();
 if(call){const same=call.kind===kind;stop(null,true);if(same)return}
 if(kind==='live'&&location.protocol==='file:')return stop('local');
 if(kind==='live'&&arm?.listening)return activate(arm,!!wake,wake?.frames,origin,wake?.phrase);
 if(kind==='live'&&testing)return;
 if(arm)stop(null,true);
 let ctx;try{ctx=context()}catch{return stop('audio')}
 const s=start(kind,ctx,origin);
 try{
   await ctx.resume();if(call!==s)return;
   if(kind==='demo')return await sample(s);
   label('אישור מיקרופון','#f4cfbf');
   hint.textContent='לאחר החיבור אפשר לדבר עם נימה. לחיצה נוספת תסיים את השיחה.';
   if(await acquire(s)&&s===call)link(s);
 }catch(e){if(s===call)stop(kind==='live'&&!s.stream?'mic':'audio')}
}
