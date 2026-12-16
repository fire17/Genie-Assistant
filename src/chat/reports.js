const reportsKey='nima.wake.reports.v1',labsKey='nima.wake.settings.v1';
const idFor=()=>crypto.randomUUID();
function localRead(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
let reports=localRead(reportsKey,[]),options=localRead(labsKey,{});
if(!Array.isArray(reports))reports=[];
let nameOnly=options.nameOnly===true,testing=false,lastHit=null,hitTimer=0,lastMiss=-10,ack=null;
const tags={hi:'Hi Ginie',hey:'Hey Ginie',name:'ג׳יני',need:'בקשה',please:'בבקשה',wish:'משאלה',want:'בקשה'};
const showReports=by('reportPanel'),reportStatus=by('logStatus');
function paintFeedback(){
 const off=!!call||!arm?.listening;
 by('missedWake').disabled=off||clock()-lastMiss<1.25;
 by('falseWake').disabled=!lastHit||!!(call&&!call.auto);
 by('numFalse').textContent=reports.filter(e=>e.kind==='false').length;
 by('numMiss').textContent=reports.filter(e=>e.kind==='miss').length;
 for(const id of ['copyFeedback','eraseFeedback','undoOlder'])by(id).disabled=!reports.length;
 by('nameOnly').setAttribute('aria-checked',String(nameOnly));
 by('localOnly').setAttribute('aria-checked',String(testing));
 by('nameOnly').disabled=!!call;
 by('localOnly').disabled=!!call&&!testing;
 by('localOnly').querySelector('b').textContent=testing?'סיום הבדיקה המקומית':'התחלת בדיקת זיהוי מקומית';
 by('reportAck').hidden=!ack;
 by('undoOlder').hidden=!!ack;
 if(ack){
  by('ackText').textContent=ack.kind==='false'?'סומנה הפעלה שגויה':'סומן פספוס';
  by('intended').hidden=ack.kind!=='miss';
  by('intended').value=ack.expected||'unknown';
 }
 if(testing){
  live.querySelector('span').textContent='סיום בדיקה';
  by('engine').textContent='Local · Qwen3 ASR';
  wakeText.textContent='בדיקה מקומית'
 }
}
function changeNameMode(){
 if(call)return;
 nameOnly=!nameOnly;
 if(arm?.detector.readyState===1)arm.detector.send(nameOnly?'mode:on':'mode:off');
 try{localStorage.setItem(labsKey,JSON.stringify({nameOnly}))}catch{}
 ui()
}
function listeningHint(){
 hint.textContent=testing?'בדיקה מקומית פעילה. אחרי הצליל אפשר לנסות שוב. הקול נשאר במכשיר.':'הזיהוי מקומי. אחרי הצליל אפשר לדבר. בדיבור רצוף גם הקריאה נשלחת לשיחה. מעבר ללשונית אחרת מכבה את המיקרופון.';
}
by('nameOnly').onclick=changeNameMode;
// A diagnostic is an explicit, local-only microphone session, never a
// persistent preference that replaces the live call on a later visit.
by('localOnly').onclick=()=>{
 if(testing)return stop(null,true);
 if(call)return;
 if(!arm)return setArmed(true);
 testing=true;ui();
 if(arm.listening){label('בדיקה מקומית','#99f4e9');listeningHint()}
};
function rememberWake(msg){
 const hit=lastHit={...msg,at:Date.now(),nameOnly,testing};
 clearTimeout(hitTimer);
 by('lastMatch').textContent='זוהה · '+(tags[msg.family]||'ג׳יני');
 hitTimer=setTimeout(()=>{if(hit===lastHit&&!call?.auto){lastHit=null;by('lastMatch').textContent='';paintFeedback()}},90000);
 ack=null
}
function savedMessage(msg){reportStatus.textContent=msg}
let syncPending=null,pushing=false;
function saveFeedback(){
 try{localStorage.setItem(reportsKey,JSON.stringify(reports))}
 catch{savedMessage('אי אפשר לשמור בדפדפן. אפשר להעתיק את הדוח עכשיו.')}
 by('reportJSON').hidden=true;by('eraseFeedback').textContent='מחיקה';
 paintFeedback();
 // Mirror only the selected labels and numeric measurements to this Mac.
 // Neither audio nor free-form speech is part of the report.
 syncPending=JSON.stringify({type:'sync',reports});
 pushReports()
}
function pushReports(){
 if(pushing||!syncPending||location.protocol==='file:')return;
 pushing=true;
 let channel,finished=false,watch;
 const data=syncPending;syncPending=null;
 const finish=(ok)=>{
   if(finished)return;
   finished=true;clearTimeout(watch);pushing=false;
   if(channel){channel.onclose=channel.onerror=channel.onmessage=null;channel.close()}
   if(!ok)savedMessage('הסימונים נשמרו בדפדפן בלבד. אפשר להעתיק את הדוח.');
   if(syncPending)pushReports()
 };
 try{
   channel=new WebSocket('ws://127.0.0.1:43723/feedback');
   watch=setTimeout(()=>finish(false),6000);
   channel.onopen=()=>channel.send(data);
   channel.onmessage=e=>finish(JSON.parse(e.data).type==='saved');
   channel.onerror=channel.onclose=()=>finish(false);
 }catch{finish(false)}
}
function flag(kind){
 const mistake=kind==='false';
 if(mistake&&(!lastHit||call&&!call.auto))return;
 if(!mistake&&(!arm?.listening||call||clock()-lastMiss<1.25))return;
 const trace=mistake?lastHit:arm.trace&&Date.now()-arm.trace.at<11000?arm.trace:null;
 const record={id:idFor(),at:new Date().toISOString(),kind,
    family:trace?.family||'no-speech',expected:'unknown',nameOnly:trace?.nameOnly??nameOnly,
    testing:trace?.testing??testing,speechMs:trace?.speechMs||0,checks:trace?.checks||0,
    levelDb:trace?.levelDb??null,delayMs:trace?Date.now()-trace.at:null};
 if(mistake){
   lastHit=null;clearTimeout(hitTimer);by('lastMatch').textContent='';
   if(call?.auto)stop();
 }else{
   lastMiss=clock();setTimeout(paintFeedback,1350);
   // Flush an in-flight result from this missed attempt before retrying.
   resetListener(arm,0)
 }
 reports.unshift(record);reports.length=Math.min(100,reports.length);
 ack=record;savedMessage('');saveFeedback()
}
by('falseWake').onclick=()=>flag('false');
by('missedWake').onclick=()=>flag('miss');
by('intended').onchange=e=>{
 if(ack&&ack.kind==='miss'){ack.expected=e.target.value;saveFeedback()}
};
by('undoFeedback').onclick=by('undoOlder').onclick=()=>{
 if(!reports.length)return;
 reports.shift();ack=null;saveFeedback();savedMessage('הסימון האחרון בוטל.')
};
let confirmUntil=-1;
by('eraseFeedback').onclick=()=>{
 if(clock()>confirmUntil){
  confirmUntil=clock()+4;
  by('eraseFeedback').textContent='למחוק הכול?';
  setTimeout(()=>{if(clock()>confirmUntil)by('eraseFeedback').textContent='מחיקה'},4100);
  return
 }
 reports=[];ack=null;confirmUntil=-1;saveFeedback();savedMessage('הדיווחים נמחקו.')
};
by('copyFeedback').onclick=async()=>{
 const text=JSON.stringify({version:2,detector:'nima-wake-v2',reports},null,2);
 try{await navigator.clipboard.writeText(text);savedMessage('הדוח הועתק.')}
 catch{
   const field=by('reportJSON');field.hidden=false;field.value=text;field.focus();field.select();
   savedMessage('אפשר להעתיק את הטקסט המסומן.')
 }
};
