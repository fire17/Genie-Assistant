const by=id=>document.getElementById(id),stage=by('stage'),screenCanvas=by('voiceStrip'),
 c=screenCanvas.getContext('2d',{alpha:true,willReadFrequently:true}),line=by('stripe'),status=by('status'),hint=by('hint'),live=by('live'),demo=by('demo'),spark=by('spark');
const clock=()=>performance.now()*.001;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const idle='בהפעלה קולית המכשיר ממתין לקריאה. אחרי הזיהוי, הדיבור נשלח ל־Realtime דרך APIPlan.';
const errors={
 auth:'יש לבדוק את החיבור לחשבון ב־APIPlan.',configuration:'הפעלת השיחה ב־APIPlan נכשלה.',
 model_mismatch:'לא התקבל חיבור ל־Realtime 2.1. אפשר לנסות שוב.',
 timeout:'החיבור התעכב. אפשר לנסות שוב.',busy:'החיבור עמוס. נסו שוב.',
 rate_limit:'השירות הגיע למגבלת השימוש בחשבון.',connection:'החיבור ל־APIPlan נסגר. לחצו על שיחה חיה כדי להתחבר שוב.',
 upstream:'השיחה הסתיימה עקב בעיית תקשורת. אפשר לנסות שוב.',
 mic:'אין גישה למיקרופון. יש לאפשר גישה בדפדפן ולנסות שוב, או להפעיל הדגמה.',
 local:'לשיחה חיה יש לפתוח את נימה דרך הקישור המקומי או קובץ ההפעלה.',
 audio:'הדפדפן לא הצליח להפעיל שמע. נסו לפתוח בדפדפן אחר.'
};
function meters(){return {user:new Envelope(),ai:new Envelope()}}
let inputs=meters(),call=null,last=-1,touched=214,opened=-10,burst=null,amount=0;
EDITOR_CONTROLS
c.setTransform(2.4,0,0,2.4,0,screenCanvas.height-2.4*H);
requestAnimationFrame(()=>draw());
function label(name,color){
 if(status.textContent!==name){status.textContent=name;status.style.setProperty('--ink',color||'#aeb0c9')}
}
function ui(){
 window.waChat?.refreshCallStrip?.();
 for(const b of [line,live,demo])b.setAttribute('aria-pressed',String(!!call&&(b===line||b.id===call.kind)));
 updateLine();
 live.querySelector('span').textContent=call?.kind==='live'?'סיום שיחה':'שיחה חיה';
 demo.querySelector('span').textContent=call?.kind==='demo'?'עצירה':'הדגמה';
 stage.dataset.open=String(!!call||silent);document.querySelector('.micIndicator').hidden=!(arm||call?.kind==='live');
 by('engine').textContent=call?.kind==='demo'?'Cedar · Marin':'APIPlan · Realtime 2.1';wakeUI();
}
WAKE_CONTROLS
function monitor(ctx){
 const node=ctx.createAnalyser();node.fftSize=1024;
 const pcm=new Float32Array(node.fftSize);
 return {node,read(mic){
   node.getFloatTimeDomainData(pcm);
   let square=0;
   for(let i=0;i<pcm.length;i++)square+=pcm[i]*pcm[i];
   const rms=Math.sqrt(square/pcm.length);
   return clamp((Math.sqrt(rms)-(mic?.055:.031))*(mic?3.75:3.31))
 }}
}
function playPCM(session,binary,readId){
 const {ctx,ai}=session,raw=new Int16Array(binary);
 if(!raw.length)return;
 const data=ctx.createBuffer(1,raw.length,24000);
 const floats=data.getChannelData(0);
 for(let i=0;i<raw.length;i++)floats[i]=raw[i]/32768;
 const source=ctx.createBufferSource();source.readId=readId;source.buffer=data;source.connect(ai.node);
 const when=session.until>=ctx.currentTime?session.until:ctx.currentTime+.062;
 session.until=when+data.duration;session.sources.add(source);source.onended=()=>{session.sources.delete(source);source.disconnect()};
 source.start(when);
}
const clips=['QUESTION_AUDIO','ANSWER_AUDIO','BACKCHANNEL_AUDIO'];
async function sample(s){
 s.user.node.connect(s.ctx.destination);
 const list=await Promise.all(clips.map(v=>s.ctx.decodeAudioData(Uint8Array.from(atob(v),x=>x.charCodeAt(0)).buffer)));
 if(s!==call)return;
 const at=s.ctx.currentTime+.32;
 for(const [index,offset,level] of [[0,0,1],[1,3.79,1],[2,6.38,.68]]){
  const source=s.ctx.createBufferSource(),gain=s.ctx.createGain();
  source.buffer=list[index];gain.gain.value=level;
  source.connect(gain).connect(index===1?s.ai.node:s.user.node);
  const when=at+offset;
  source.start(when);s.until=Math.max(s.until,when+source.buffer.duration);
 }
 s.ready=true;label('הדגמה','#c7c6ff');
 hint.textContent='שיחה מוקלטת לדוגמה. לקראת הסוף שני הקולות נשמעים יחד. המיקרופון כבוי.'
}
function meterLevel(key,indicator,value){
 const level=value.toFixed(3);
 if(stage.dataset[key]===level)return;
 stage.dataset[key]=level;
 by(indicator).style.setProperty('--volume',value.toFixed(2))
}
function stripCovered(){
 return (stage.hasAttribute('data-peer')&&!stage.hasAttribute('data-line-surface'))||stage.hasAttribute('data-wa-screen')||
  stage.hasAttribute('data-setup')||document.documentElement.hasAttribute('data-chat-cover')
}
function idleStripHidden(){
 // Mirror only full covers of #voiceStrip, without forcing layout on every
 // frame. Composer copies this canvas and native handoff still needs meters.
 if(stage.hasAttribute('data-gc')||stage.hasAttribute('data-native-strip'))return false;
 if(stripCovered())return true;
 return stage.classList.contains('in-chat')&&(by('chatInfo')?.hidden===false||by('picture')?.hidden===false||
  by('waUpload')?.hidden===false||by('chatActions')?.hidden===false||by('emojis')?.hasAttribute('data-edit-defaults'))
}
// Only park the frame loop for full panels with stable lifecycle signals.
// Overlays may be removed from the DOM, so those only skip their paints.
let parked=false;
const coverWatch=new MutationObserver(()=>{
 if(!stripCovered()||stage.hasAttribute('data-gc')||stage.hasAttribute('data-native-strip')||call||silent)resumeStrip()
});
function resumeStrip(){
 if(!parked)return;
 parked=false;coverWatch.disconnect();last=-1;
 requestAnimationFrame(draw)
}
function draw(){
 const next=requestAnimationFrame(draw);
 const t=clock(),dt=last<0?.05:t-last;
 if(document.hidden||dt<(call||silent||burst||amount>0?.006:.032))return;
 last=t;
 const s=call,hot=s?.ready;
 const [l,r]=(hot||s?.kind==='live')?[s.user.read(s.kind==='live'),s.ai.read(false)]:silent?silentMix(t-opened):[0,0];
 inputs.user.update(t,l,style.smoothing);inputs.ai.update(t,r,style.smoothing);
 const u=inputs.user.lit,a=inputs.ai.lit;
 if(hot&&s.kind==='demo'&&s.ctx.currentTime>s.until+.22)stop();
 if(hot&&s.kind==='live'){
   if((u>.14&&a>.14)||t<(s.both||-1)){
     if(u>.14&&a>.14)s.both=t+.29;
     label('שני קולות','#e5c5ff');
   }else if(a>.08||s.until>s.ctx.currentTime)label('נימה עונה','#ffbfad');
   else if(s.generating&&u<.09)label('חושבת…','#e7cbff');
   else label('מקשיבה','#90fcfa');
 }
 const active=!!call||silent;elapsedMotion+=Math.min(.066,dt)*style.speed/100;
 if(reduced.matches)amount=active?1:0;
 else amount=clamp(amount+(active?dt/.34:-dt/.43));
 const fade=curve(amount),pulse=burst?sparkleLife(t-burst.start,burst.duration):0;
 if(burst&&t>=burst.start+burst.duration){burst=null;spark.classList.remove('lit')}
 const glitter=Math.max(fade,pulse)+.54*fade*pulse;
 meterLevel('user','you',u);meterLevel('ai','nima',a);
 const gleams=glitter.toFixed(3);
 if(stage.dataset.glitter!==gleams)stage.dataset.glitter=gleams;
 if(stage.style.getPropertyValue('--wallpaper')!==String(style.wallpaper/100))stage.style.setProperty('--wallpaper',style.wallpaper/100);
 if(!active&&!amount&&!burst&&idleStripHidden()){
  if(stripCovered()){
   parked=true;cancelAnimationFrame(next);
   coverWatch.observe(stage,{attributeFilter:['data-peer','data-line-surface','data-wa-screen','data-setup','data-gc','data-native-strip','data-open']});
   coverWatch.observe(document.documentElement,{attributeFilter:['data-chat-cover']})
  }
  return
 }
 c.clearRect(-1,H-311,W+2,312);
 hairline(c,reduced.matches?0:t+(inputs.timeOffset||0),fade,t-opened,touched,inputs,{glitter,moving:!reduced.matches,style,elapsedMotion});
 if(stage.hasAttribute("data-gc"))composePanel.waveFrame();
}
// The light strip is always the call control, even when a task is minimized.
line.onclick=e=>{
 if(dictate)return enableDictation();
 if(call)return stop();
 // The signed chat's capture listener owns Magic Line gestures. An
 // unavailable surface or lost gesture must never open a second provider.
 if(typeof inChatTask!=='undefined'&&inChatTask&&typeof window.GenieHost?.magicLive==='function'){
  return phoneToast(stage.dir==='rtl'?'Live 1.1 לא זמין בתצוגה הזו':'Live 1.1 is unavailable in this view')
 }
 const r=line.getBoundingClientRect();
 toggle('live',e.detail?390*clamp((e.clientX-r.left)/r.width):195)
};
live.onclick=()=>{if(dictate)return enableDictation();if(testing)return stop(null,true);if(call?.kind==='live')return stop();toggle('live')};
demo.onclick=()=>toggle('demo');
spark.onclick=()=>{burst=requestSparkles(clock());spark.classList.add('lit');resumeStrip()};
window.addEventListener('pagehide',()=>stop(null,true));
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop(null,true);amount=0;burst=null;spark.classList.remove('lit')}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented){if(visibleTool){if(floatLayer.hasAttribute("data-expanded"))collapseSheet();else if(widgetOpen())foldWidget();else if(floatPill.hidden)quickBack();else exitUtilities()}else if(stage.classList.contains('in-chat'))goBack();else if(!panel.hidden&&!call&&!silent)setPanel(false);else stop(null,true)}});
ui();hint.textContent=idle;
