// A phone and a paired host each own their rooms, drafts and pending sends.
// Keep the room prefix in inbox references only. Never reroute a failed send.
function createProviderChats(config){
 const bridge=window.GenieProviders;
 if(typeof bridge?.request!=='function')return createProviderSurface(config);
 let active,serial=0;
 const waiting=new Map();
 window.genieProviderReply=(requestId,raw)=>{
  const finish=waiting.get(requestId);if(!finish)return;
  try{
   const reply=JSON.parse(raw);
   if(reply&&typeof reply==='object'&&!Array.isArray(reply))return finish(reply)
  }catch{}
  finish({error:'unknown'})
 };
 const phoneLink={
  proof:()=>bridge,online:()=>true,
  providers:(op,params)=>new Promise(resolve=>{
   const requestId=++serial;
   const finish=reply=>{
    clearTimeout(timer);waiting.delete(requestId);
    const read=op==='state'||op==='thread'||op==='manage'||op==='connect';
    resolve(read&&reply.error==='unknown'?{error:'unavailable'}:reply)
   };
   const timer=(op==='dictate'||op==='agentSave')?null:setTimeout(()=>finish({error:'unknown'}),op==='models'?60000:15000);
   waiting.set(requestId,finish);
   try{
    const raw=JSON.stringify({op,...params});
    if(op.startsWith('media'))bridge.stage(requestId,raw);
    else bridge.request(requestId,raw)
   }catch{finish({error:'unknown'})}
  })
 };
 function switchTo(target){
  if(active!==target){active.leave();active=target}
  active.home()
 }
 const host=createProviderSurface({...config,visible:()=>active===host&&config.visible(),switchMode:()=>switchTo(phone)});
 const phone=createProviderSurface({...config,link:phoneLink,phone:true,
  visible:()=>active===phone&&config.visible(),switchMode:()=>switchTo(host)});
 active=phone;
 window.genieProvidersChanged=()=>phone.changed('refresh');
 phone.changed('refresh');
 return {
  home:()=>active.home(),entry:phone.entry,dismissSetup:phone.dismissSetup,back:()=>active.back(),changed:host.changed,
  leave(){active.leave();active=phone},
  contacts:()=>phone.contacts().concat(host.contacts()),
  markRead:phone.markRead,
  workRuns:phone.workRuns,
  resumeWork(source,key,onResult){
   if(!phone.workRuns(source).some(run=>run.room===key))return false;
   if(active!==phone){active.leave();active=phone}
   return phone.resumeWork(source,key,onResult)
  },
  openWork(request){
   if(active!==phone){active.leave();active=phone}
   return phone.openWork(request)
  },
  openRoom(ref){
   const local=ref.startsWith('phone:'),key=local?ref.slice(6):ref;
   if(!/^[0-9a-f]{32}$/.test(key))return;
   active.leave();active=local?phone:host;active.openRoom(key)
  }
 }
}

function createProviderSurface({t,pane,link,icon,connect,show,close,visible,list,findButton,voiceAvatar,phone=false,switchMode}){
 const catalog={
  ...(phone?{chatgpt:{name:'ChatGPT',brand:'OpenAI',mark:'chatgpt'}}:{}),
  codex:{name:'Codex',brand:'ChatGPT',mark:'codex'},
  antigravity:{name:'Antigravity',brand:'Google AI',mark:'gemini'}
 };
 const known=k=>Object.hasOwn(catalog,k),keys=Object.keys(catalog);
 const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const peer=()=>link.proof('assistants'),online=()=>!!peer()&&link.online(peer());
 const portrait=k=>agentPortrait({harness:catalog[k].mark});
 const title=()=>t('ספקי AI','AI providers');
 const roomInfo=k=>rooms.find(r=>r.id===k);
 const label=k=>catalog[k].name;
 const when=ms=>new Date(ms).toLocaleTimeString(t('he','en-GB'),{hour:'2-digit',minute:'2-digit'});
 // Keep drafts in this renderer only. A provider switch must not carry an
 // unsent draft, selected files or an earlier one-time handoff to a new account.
 const work=phone?createWorkLinks():null;
 const drafts=new Map(),attempts=new Map(),deleting=new Set(),workReturns=new Map(),steps=new Map();
 function releaseFiles(key,k,draft){
  clearTimeout(draft.timer);
  for(const item of draft.parts){
   if(item.token)link.providers('mediaDrop',{room:key,provider:k,token:item.token});
   item.file=null;item.token=null
  }
 }
 function forget(key){
  for(const [k,draft] of drafts.get(key)?.slots||[])releaseFiles(key,k,draft);
  drafts.delete(key);work?.forget(key)
 }
 function park(r){
  const key=r.id,k=r.k,slots=drafts.get(key)?.slots||new Map();
  const draft={at:r.draftAt||Date.now(),text:r.field.value,brief:r.brief,reply:r.reply,parts:r.tools.snapshot()};
  // Keep the submitted draft recoverable on a definite rejection. A new
  // edit belongs to the next turn, even if it has the same text.
  const active=attempts.get(key);
  if(!draft.text&&active?.params.provider===k){draft.held=active.params.id;draft.text=active.raw}
  if(draft.text||draft.brief||draft.reply||draft.parts.length){
   slots.set(k,draft);
   // Match the native staging lifetime. Keep a visible placeholder instead
   // of silently converting a captioned attachment to a text-only send.
   if(draft.parts.length)draft.timer=setTimeout(()=>releaseFiles(key,k,draft),30*60*1000)
  }
  drafts.delete(key);
  if(!slots.has(k)&&!attempts.has(key)&&work?.params(key,k).workSources)work.forget(key);
  if(slots.size)drafts.set(key,{superGenie:r.superGenie,k:r.saved||slots.has(k)?k:slots.keys().next().value,slots});
  if(drafts.size>24)for(const old of drafts.keys())if(!attempts.has(old)){forget(old);break}
 }
 function restore(r){
  const {id:key,k}=r,slots=drafts.get(key)?.slots,draft=slots?.get(k);
  if(draft){
   clearTimeout(draft.timer);slots.delete(k);
   if(!slots.size)drafts.delete(key)
  }
  const active=attempts.get(key);
  r.draftAt=draft?.at;
  r.field.value=active&&draft?.held===active.params.id?'':draft?.text||'';
  r.brief=draft?.brief||'';r.reply=draft?.reply;
  if(draft?.parts.length)r.tools.restore(draft.parts,!!active);
  if(active&&phone)r.tools.rememberMedia(active.params.id);
  r.ui.resize()
 }
 let rooms=[],states=[],room=null,body,overlay,workPicker,checking=false,again=false,refresh=false,syncTimer,version=0,notice='';
 let resumePending=false;
 function deferred(){
  if(!document.hidden)return false;
  resumePending=true;return true
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
   // Resume needs a fresh read even if the old bridge call is still pending.
   if(room&&room.reading===room.read){room.read++;resumePending=true}
   return
  }
  if(!phone&&!resumePending)return;
  resumePending=false;changed('refresh')
 });
 const state=k=>states.find(s=>s.id===k);
 const ready=k=>online()&&state(k)?.status==='ready';
 // The device directory only knows states on this device. Paired computer
 // providers and room details must never appear as local AI accounts.
 if(phone)window.genieLocalAI=()=>['chatgpt','codex'].flatMap(id=>{
  const status=state(id)?.status;
  if(!status||status==='missing')return [];
  return [{id,state:ready(id)?'active':status==='busy'?'syncing':'action'}]
 });
 const uncertainReplies={
  'reply-cutoff':['התשובה נקטעה. ייתכן שההודעה הגיעה ל־ChatGPT.','Reply interrupted. Your message may have reached ChatGPT.'],
  'reply-format':['לא ניתן לקרוא את התשובה של ChatGPT.','Couldn’t read ChatGPT’s reply.'],
  'reply-media':['התקבל עמוד או מענה לא צפוי מ־ChatGPT.','ChatGPT returned an unexpected page or response.','G1'],
  'reply-encoding':['שיטת הדחיסה של תשובת ChatGPT אינה נתמכת.','ChatGPT used an unsupported compression format.','G2'],
  'reply-json':['לא ניתן לפענח את רצף הנתונים מ־ChatGPT.','Couldn’t decode ChatGPT’s response stream.','G3'],
  'reply-fields':['חסרים פרטים בתשובה של ChatGPT.','Parts of ChatGPT’s reply were missing.','G4'],
  'reply-size':['התשובה של ChatGPT גדולה מדי לקריאה.','ChatGPT’s reply was too large to read.','G5']
 };
 function explain(reason){
  if(phone&&Object.hasOwn(uncertainReplies,reason)){
   const [he,en,code]=uncertainReplies[reason];
   return t(he,en)+' '+t('כדאי לבדוק לפני שליחה חוזרת.','Check before resending.')+(code?' · '+code:'')
  }
  switch(reason){
   case 'verification':return t('אימות Codex נכשל','Couldn’t verify Codex');
   case 'preparation':return t('ההכנה להתקנה נכשלה','Couldn’t prepare installation');
   case 'download':return t('ההורדה לא הושלמה','Download interrupted');
   case 'agent-limit':return t('הסוכן הגיע למגבלת העבודה. בדקו את הקבצים לפני שתמשיכו.','Agent work limit reached. Check Files before continuing.');
   case 'invalid-path':return t('הקובץ כבר לא זמין','File no longer available.');
   case 'media-size':return t('הקובץ גדול מדי למודל הזה','This file exceeds the model’s input limit.');
   case 'media-expired':return t('תוקף הקובץ פג. צרפו אותו שוב','Attachment expired. Remove it and attach it again.');
   case 'audio-format':return t('להקלטות יש לבחור מודל שתומך בקול. אפשר גם להכתיב בלחיצה על המיקרופון.','Select a model marked Voice for recordings, or tap the mic to dictate.');
   case 'media-format':return t('המודל לא מקבל את הקובץ הזה. בחרו מודל או קובץ אחר','This model can’t accept this file. Choose another model or file.');
   case 'speech-unavailable':return t('הכתבה במכשיר לא זמינה בשפה הזו','On-device dictation isn’t available for this language.');
   case 'speech-denied':return t('יש לאפשר גישה למיקרופון בהגדרות','Allow microphone access in Android settings.');
   case 'speech-empty':return t('לא זוהה דיבור','No speech detected. Try again.');
  }
  if(phone)switch(reason){
   case 'signin':return t('נדרשת כניסה לחשבון','Sign in to connect');
   case 'account':return t('החשבון השתנה. יש לבדוק את החיבור','Account changed. Check the connection');
   case 'consent':return t('יש לאשר את הגדרות השימוש','Review usage settings');
   case 'missing':return t('נדרשת התקנה בטלפון','Set up on this phone');
   case 'update':return t('נדרש עדכון של Codex','Update Codex to continue');
   case 'busy':return t('בתהליך…','In progress…');
   case 'limit':return t('הגעת למגבלת שימוש','Usage limit reached');
   case 'reply-empty':return t('ChatGPT סיים בלי להחזיר טקסט.','ChatGPT finished without text.');
   case 'reply-incomplete':return t('ChatGPT הפסיק לפני שהשלים את התשובה.','ChatGPT stopped before finishing the reply.');
   case 'usage-unavailable':return t('לא ניתן לבדוק כרגע את מכסת המינוי ב־ChatGPT. כדאי לנסות שוב מאוחר יותר.','ChatGPT couldn’t check plan usage. Try again later.');
   case 'unsupported':return t('המודל או הבקשה אינם זמינים במינוי הזה.','This model or request is unavailable on your plan.');
   case 'rejected':return t('ChatGPT דחה את הבקשה.','ChatGPT rejected the request.');
   case 'offline':case 'unavailable':return t('החיבור אינו זמין כרגע','Connection unavailable');
   case 'storage':case 'room-limit':return t('יש לפנות מקום בטלפון','Free up space on this phone');
   case 'unsafe':case 'blocked':return t('יש לבדוק את הגדרות החיבור','Check connection settings')
  }
  switch(reason){
   case 'signin':return t('יש להתחבר במחשב','Sign in on your computer');
   case 'account':return t('החשבון הוחלף. יש לצמד מחדש','Account changed. Pair again');
   case 'missing':return t('יש להתקין את הכלי במחשב','Install the CLI on your computer');
   case 'subscription':case 'tier':return t('לא זוהה מינוי מתאים','Eligible plan not verified');
   case 'limit':return t('המכסה מוצתה. ממתינים לחידוש','Included usage exhausted');
   case 'credits':return t('צריך לוודא שאין חיוב נוסף','Extra spending can’t be ruled out');
   case 'unsafe':case 'blocked':return t('יש לבדוק את ההגדרות במחשב','Check settings on your computer');
   case 'resume':case 'session-conflict':return t('לא ניתן לחדש את החיבור. יש לפתוח שיחה חדשה','Session unavailable. Start a new chat');
   case 'cancelled':return t('הופסק','Stopped');
   case 'interrupted':case 'unknown':case 'uncertain':return t('המסירה לא ודאית. יש לבדוק לפני שליחה חוזרת','Delivery uncertain. Check before resending');
   case 'busy':return t('המחשב עסוק כרגע','Your computer is busy');
   case 'storage':case 'room-limit':return t('יש לפנות מקום במחשב','Free some space on your computer');
   case 'offline':return t('ממתינים למחשב שלך','Waiting for your computer');
   case 'invalid':return t('כדאי לקצר את ההודעה או את ההקשר','Shorten the message or the shared context');
   case 'unknown-room':return t('השיחה אינה זמינה','Chat unavailable');
   default:return t('לא ניתן לאמת את החיבור','Couldn’t verify the connection')
  }
 }
 function mark(k,sg=false){
  const img=node('img','prMark');img.src=sg?agentImages.genie:portrait(k);img.alt='';return img
 }
 function detail(main,sub){
  const text=node('span','prText'),name=node('strong','',main);
  name.dir='auto';text.append(name,node('small','',sub));return text
 }
 function option(k,action,current){
  if(phone)return phoneOption(k,action,current);
  const ok=ready(k),b=btn(null,'prRow',action);
  b.dataset.provider=k;b.disabled=!ok;
  const s=state(k),sub=!online()?explain('offline'):ok?catalog[k].brand:s?explain(s.reason||s.status):t('בודקים מינוי…','Checking subscription…');
  b.append(mark(k),detail(label(k),sub));
  if(ok)b.append(node('span','prChoice',current?t('נוכחי','Current'):t('בחירה','Choose')));
  return b
 }
 const usingPlan=()=>t('שימוש במינוי ChatGPT','Using ChatGPT plan');
 const actionLabel=k=>k==='chatgpt'?t('ניהול השימוש','Manage usage'):t('ניהול','Manage');
 const disclosure=()=>t('למינוי אישי Plus או Pro · ההודעות נשלחות ל־OpenAI','Personal Plus or Pro · Messages go to OpenAI');
 let codexDeviceChoice=false,codexLogin=false,codexProgress="",directLogin=false,chatTools=false,agentTools=false,starting=null;
 // SuperGenie is a fixed conversation role on the phone, never a provider
 // to switch into or a source for the selected-message worker.
 let coordinatorAvailable=false,coordinatorEpoch,hub=null;
 const coordinatorKey=key=>phone&&(roomInfo(key)?.superGenie===true||drafts.get(key)?.superGenie===true||attempts.get(key)?.params.superGenie===true);
 const roleName=(k,sg)=>sg?'SuperGenie':label(k);
 const canSend=r=>ready(r.k)&&(!r.superGenie||coordinatorAvailable&&r.k==='chatgpt')&&!r.roleConflict;
 // Native state exposes only an opaque generation, never an account ID.
 // A valid ownership change invalidates staged data and retry envelopes as
 // well as visible messages. A failed state read must preserve all three.
 function revokeCoordinator(key,conflict=false){
  attempts.delete(key);steps.delete(key);forget(key);
  if(room?.superGenie&&room.id===key){
   room.deleted=true; // Do not park the outgoing account's draft on leave.
   if(conflict)openRoom(key,'chatgpt',room.inline,null,true,true);
   else coordinatorHome(room.inline)
  }
 }
 function coordinatorState(data,prior){
  const epoch=typeof data.superGenieEpoch==='string'?data.superGenieEpoch:undefined;
  const invalid=new Set(),current=new Set(rooms.filter(r=>r.superGenie).map(r=>r.id));
  for(const old of prior)if(old.superGenie&&!current.has(old.id))invalid.add(old.id);
  if(epoch!==coordinatorEpoch){
   if(room?.superGenie)invalid.add(room.id);
   for(const [key,d] of drafts)if(d.superGenie)invalid.add(key);
   for(const [key,a] of attempts)if(a.params.superGenie)invalid.add(key)
  }
  coordinatorEpoch=epoch;
  for(const key of invalid)revokeCoordinator(key)
 }
 function rejectCoordinator(r,out){
  if(!r.superGenie)return false;
  if(out.error==='account'){
   rooms=rooms.filter(row=>row.id!==r.id);
   revokeCoordinator(r.id);list(true);return true
  }
  if(Array.isArray(out.messages)&&!matchesRole(r,out)){
   revokeCoordinator(r.id,true);return true
  }
  return false
 }
 if(phone)window.genieAgentStep=(key,turn,tool)=>{
  if(![room?.id===key&&room.wait,attempts.get(key)?.params.id,steps.get(key)?.turn].includes(turn))return;
  steps.set(key,{turn,tool});
  if(room?.id===key&&!deferred())controls(room)
 };
 if(phone)window.genieCodexSetup=(phase,percent)=>{
  const steps={
   checking:t('בודקים חיבור…','Checking connection…'),
   downloading:t('מורידים את Codex','Downloading Codex')+(percent>=0?' '+percent+'%':'…'),
   permission:t('אשרו התקנה ב־Android','Allow installation in Android'),
   installing:t('מתקינים את Codex…','Installing Codex…'),
   authorizing:t('השלימו את הכניסה בדפדפן','Finish signing in in your browser')
  };
  codexProgress=steps[phase]||'';
  if(!codexProgress){
   if(phase!=='ready'&&starting?.k==='codex')starting=null;
   if(phase!=='ready'&&phase!=='cancelled')codexProgress=explain(phase);
   sync()
  }
  for(const info of document.querySelectorAll('[data-codex-progress]')){
   info.textContent=codexProgress||providerState('codex')
  }
 };
 function codexInfo(k,s){
  if(!phone||k!=='codex'||!codexLogin)return '';
  return codexProgress||(s?.status==='missing'?t('הורדה אוטומטית · כ־96 מ״ב','Automatic download · about 96 MB'):
   s?.status==='signin'?t('כניסה עם חשבון ChatGPT','Sign in with ChatGPT'):'')
 }
 function dismissSetup(){
  if(codexLogin&&starting?.k==='codex'&&!ready('codex')){
   codexProgress='';link.providers('dismissSetup',{provider:'codex'})
  }
  if(directLogin&&starting?.k==='chatgpt'&&!ready('chatgpt'))link.providers('dismissSetup',{});
  starting=null
 }
 async function manage(k,op='manage',next={k}){
  if(!phone||!known(k))return;
  if(starting&&starting.k!==k)dismissSetup();
  starting=next;
  const result=await link.providers(op,{provider:k,...(k==='codex'&&op==='connect'&&next.deviceCode?{deviceCode:true}:{})});
  if(!result.ok&&starting===next){
   starting=null;
   if(room?.k===k){room.error=result.error||'unavailable';controls(room)}
   else if(visible()||next.inline){notice=explain(result.error||'unavailable');if(visible())paint();else list()}
  }
 }
 function start(k,inline=false){
  if(ready(k))return openRoom(id(),k,inline);
  if(k==='codex'&&codexLogin&&['missing','update','signin'].includes(state(k)?.status)){
   codexProgress='';
   return manage(k,'connect',{k,inline,open:!room})
  }
  const setup=['signin','consent'].includes(state(k)?.status);
  const op=setup&&k==='chatgpt'&&directLogin?'connect':'manage';
  // A provider switch inside a chat still needs a separate, explicit choice.
  manage(k,op,{k,inline,open:setup&&!room})
 }
 function entry(display){
  if(!display){if(starting?.inline)dismissSetup();return}
  if(!phone){
   const ai=btn(null,'contact providerEntry',home),details=node('span','about');
   ai.id='providerChats';
   details.append(node('strong','',title()),node('small','',t('שיחה חדשה דרך המינוי שלך','New chat with your subscription')));
   ai.append(iconEl('agents','face'),details,iconEl('next','gcForward'));
   return ai
  }
  const group=node('section','prQuick'),head=node('div','prQuickHead');
  group.setAttribute('aria-label',title());
  const settings=btn(t('ניהול','Manage'),'',home),computer=btn(deviceLabel(false),'',switchMode);
  settings.id='providerChats';computer.id='providerComputerLink';
  head.append(node('strong','',title()),computer,settings);group.append(head);
  for(const k of keys){
   const s=state(k),phase=s?.status,b=btn(null,'prQuickChoice',()=>start(k,true));
   b.dataset.provider=k;b.disabled=!s;
   if(k==='chatgpt'){
    const text=ready(k)?t('שיחה עם ChatGPT','Chat with ChatGPT'):
     phase==='busy'?t('ניהול ChatGPT','Manage ChatGPT'):
     phase==='consent'?t('אישור שימוש במינוי ChatGPT','Review ChatGPT usage'):
     t('המשך עם ChatGPT','Continue with ChatGPT');
    b.append(mark(k),node('span','',text));
    const info=node('small','prQuickInfo',notice||(phase==='signin'?disclosure():providerState(k)));
    info.id='providerInfo';info.setAttribute('role','status');b.setAttribute('aria-describedby',info.id);
    group.append(b,info)
   }else{
    const verb=ready(k)?t('שיחה','Chat'):phase==='signin'?t('כניסה','Sign in'):
     phase==='missing'?t('התקנה','Set up'):phase==='busy'?t('ניהול','Manage'):providerState(k);
    const info=detail(label(k),codexInfo(k,s)||verb);
    if(codexLogin&&k==='codex'){
     const line=info.querySelector('small');if(line)line.dataset.codexProgress='';
     if(!ready(k)&&phase!=='busy')info.querySelector('strong').textContent=t('כניסה ל־Codex','Sign in to Codex');
     b.disabled=!s||phase==='busy';
    }
    b.append(mark(k),info);group.append(b)
   }
  }
  group.append(coordinatorEntry(true));
  return group
 }
 function coordinatorEntry(inline){
  const b=btn(null,inline?'prQuickChoice prCoordinator':'prRow prCoordinator',()=>coordinatorHome(inline));
  b.id=inline?'superGenieEntry':'superGenieHomeEntry';
  b.append(mark('chatgpt',true),detail('SuperGenie',t('תיאום מטרות והכנת משימות','Coordinate goals and prepare handoffs')),iconEl('next','gcForward'));
  return b
 }
 function coordinatorHome(inline){
  if(!phone)return;
  leave();
  const head=show('providers'),view=node('div','prHome'),intro=node('section','prWrap prCoordinatorIntro');
  head.append(node('strong','prTitle','SuperGenie'));
  intro.id='superGenieIntro';
  const hero=node('div','gcArt');hero.append(mark('chatgpt',true));
  const start=btn(null,'gcPrimary',()=>{
   if(!start.isConnected||start.disabled||!coordinatorAvailable||overlay)return;
   if(ready('chatgpt'))return openRoom(id(),'chatgpt',inline,null,true);
   manage('chatgpt',directLogin?'connect':'manage',{k:'chatgpt',superGenie:true,open:true});
   render()
  });
  start.id='superGenieStart';
  const status=node('p','prHint');status.setAttribute('role','status');
  const cancel=btn(t('ביטול ההתחברות','Cancel setup'),'prLink',()=>{dismissSetup();render()});
  cancel.id='superGenieCancelSetup';
  const practiceTitle=t('תרגול בתרחיש דמיוני','Fictional practice');
  const practice=btn(null,'prRow prPractice',()=>{
   if(!practice.isConnected||overlay)return;
   if(starting?.superGenie){dismissSetup();render()}
   const card=sheet(practiceTitle);card.id='superGeniePracticeSheet';
   card.append(superGeniePractice({t,close:()=>{if(card.isConnected)dismiss()}}))
  });
  practice.id='superGeniePractice';
  practice.append(iconEl('agents'),detail(practiceTitle,t('ללא חיבור או שליחה','Offline · Nothing sent')),iconEl('next','gcForward'));
  const recent=node('div','prCoordinatorRecent');
  intro.append(hero,node('h2','',t('מה נרצה לקדם יחד?','What should we tackle together?')),
   node('p','prHint',t('נעקוב אחרי מטרות, נעדכן את התוכנית ונכין משימות שאפשר להעביר הלאה. רק אתם מחליטים מה לשתף ועם מי.',
    'Track goals, adjust plans and prepare handoffs. You decide what to share and with whom.')),
   recent,start,status,cancel,practice);
  view.append(intro);pane.append(view);
  function render(){
   const connected=ready('chatgpt'),phase=state('chatgpt')?.status,waiting=starting?.superGenie;
   start.disabled=!coordinatorAvailable||!phase||phase==='busy'||!!waiting&&phase!=='consent';
   start.textContent=!phase?providerState('chatgpt'):!coordinatorAvailable?t('נדרש עדכון לאפליקציה','App update required'):
    phase==='busy'&&!waiting?t('ChatGPT עסוק כרגע','ChatGPT is busy'):
    connected?t('שיחה חדשה','New conversation'):phase==='consent'?t('אישור שימוש במינוי ChatGPT','Review ChatGPT usage'):
    waiting?t('ממתינים לחיבור…','Waiting for sign-in…'):t('התחברות ל־ChatGPT','Connect ChatGPT');
   cancel.hidden=!waiting;
   status.textContent=notice||(!phase||!coordinatorAvailable?t('התרגול זמין גם בגרסה זו.','Practice is available on this version.'):
    connected?t('דרך המינוי שלכם ב־ChatGPT. רק מה שתשלחו כאן יועבר ל־OpenAI. אין גישה לשיחות אחרות או לכלי ביצוע.',
      'Uses your ChatGPT plan. Only what you send here goes to OpenAI. No access to other chats or tools.'):disclosure());
   const savedByKey=new Map(rooms.filter(r=>r.superGenie).map(r=>[r.id,r]));
   const keys=new Set([...attempts.keys(),...drafts.keys(),...savedByKey.keys()]);
   let latest;
   for(const key of keys){
    const saved=savedByKey.get(key),parked=drafts.get(key),attempt=attempts.get(key);
    if(!saved&&!parked?.superGenie&&!attempt?.params.superGenie)continue;
    const draft=parked?.slots.get('chatgpt');
    const at=Math.max(attempt?.turn.at||0,draft?.at||0,saved?.at||0);
    if(!latest||at>latest.at)latest={key,saved,draft,attempt,at}
   }
   recent.hidden=!latest;
   if(!latest){recent.replaceChildren();return}
   const {key,saved,draft,attempt}=latest;
   const resume=btn(null,'prRow',()=>{
    if(resume.isConnected&&!overlay&&coordinatorKey(key))openRoom(key,saved?undefined:'chatgpt',inline)
   });
   resume.id='superGenieResume';resume.dataset.room=key;
   const sub=attempt?.uncertain?t('בדיקת המסירה','Check delivery'):saved?.pending||attempt?t('ממתינים לתשובה','Awaiting reply'):
    draft?t('טיוטה','Draft'):saved.title;
   resume.append(detail(t('המשך השיחה','Resume conversation'),sub),iconEl('next','gcForward'));
   recent.replaceChildren(resume)
  }
  hub={inline,render};render()
 }
 function providerState(k){
  const s=state(k);
  if(!s)return notice||(checking||!states.length?t('בודקים חיבור…','Checking connection…'):explain('unavailable'));
  if(ready(k))return k==='chatgpt'?usingPlan():catalog[k].brand+' · '+t('מחובר','Connected');
  return explain(s.reason||s.status)
 }
 function phoneOption(k,action,current){
  const s=state(k),ok=ready(k),card=node('div','prPhoneCard');
  const b=btn(null,'prRow',()=>{if(ready(k))action();else start(k)});
  b.dataset.provider=k;b.disabled=!s||s.status==='busy';
  const verb=ok?(current?t('נוכחי','Current'):room?t('בחירה','Choose'):t('שיחה','Chat')):
   ({signin:t('כניסה','Sign in'),missing:t('התקנה','Set up'),consent:t('אישור','Review'),busy:t('בהמתנה','Wait')})[s?.status]||t('בדיקה','Check');
  const sub=k==='chatgpt'&&s?.status==='signin'?disclosure():providerState(k);
  const info=detail(label(k),codexInfo(k,s)||sub);
  if(codexLogin&&k==='codex'&&info.querySelector('small'))info.querySelector('small').dataset.codexProgress='';
  b.append(mark(k),info,node('span','prChoice',codexLogin&&k==='codex'&&!ok&&s?.status!=='busy'?t('כניסה','Sign in'):verb));
  const tools=node('div','prTools'),settings=btn(actionLabel(k),'prLink',()=>manage(k));
  settings.dataset.manage=k;
  settings.setAttribute('aria-label',actionLabel(k)+' · '+label(k));
  if(s?.update)tools.append(node('span','prUpdate',t('עדכון זמין','Update available')));
  if(codexDeviceChoice&&k==='codex'&&!ok&&['missing','signin','update'].includes(s?.status)){
   const code=btn(t('שימוש בקוד מכשיר','Use a device code'),'prLink',e=>{
    if(e.isTrusted&&code.isConnected&&!starting)manage(k,'connect',{k,open:!room,deviceCode:true})
   });
   code.dataset.codexDevice='';tools.append(code)
  }
  tools.append(settings);card.append(b,tools);
  return card
 }
 // Only the local store reports badges. Keep inbox snapshots bounded to
 // counts and one opaque turn ID per active provider in each room.
 let badges={},badgeRequest=0,badgeApplied=0;
 function applyBadges(next,request){
  if(!phone||request<badgeApplied)return false;
  badgeApplied=request;
  const changed=JSON.stringify(badges)!==JSON.stringify(next);
  badges=next;
  return changed
 }
 async function readReplies(op,entries){
  if(!phone||!entries.length)return true;
  const request=++badgeRequest;
  const out=await link.providers(op,{entries});
  if(out.badges&&applyBadges(out.badges,request))list();
  return out.ok===true
 }
 function markRead(refs){
  const entries=[];
  for(const ref of refs){
   if(!ref.providerRoom?.startsWith('phone:'))continue;
   const room=ref.providerRoom.slice(6);
   if(roomInfo(room))for(const id of ref.readThrough||[])entries.push({room,id})
  }
  return readReplies('markRepliesRead',entries)
 }
 // Match the existing private inbox preview policy for AI conversations.
 function previewDraft(r){
  const parked=drafts.get(r.id);
  const d=parked?.slots.get(parked.k)||parked?.slots.values().next().value;
  if(!d||d.held)return {};
  return {draftAt:d.at,draftPreview:roleName(parked.k,r.superGenie)}
 }
 function contacts(){
  const prefix=phone?'pr-phone-':'pr-';
  const archiveOwner=phone?'device':peer()?.key;
  return rooms.map(r=>({...previewDraft(r),peer:true,archiveOwner,key:prefix+r.id,id:prefix+r.id,providerRoom:(phone?'phone:':'')+r.id,agent:true,providerKey:r.provider,providerName:roleName(r.provider,r.superGenie),name:r.title,avatar:r.superGenie?agentImages.genie:portrait(r.provider),
   online:ready(r.provider),unread:badges[r.id]?.count||0,readThrough:badges[r.id]?.through,
   feedLabels:roleName(r.provider,r.superGenie)+(switchMode?' · '+deviceLabel(phone):''),feedTerms:[roleName(r.provider,r.superGenie),label(r.provider),catalog[r.provider].brand],
   posts:[phone&&!r.pending&&r.recordingSeconds>0?{at:r.at,mine:true,voice:true,seconds:r.recordingSeconds,text:''}:
    {at:r.at,text:r.pending?t('בתהליך…','Working…'):r.superGenie?'SuperGenie':t('שיחת AI','AI chat')}]}))
 }
 function leave(){
  if(room){
   room.detachHistory?.();
   if(!room.deleted)park(room);
   room.tools.destroy(!room.deleted)
  }
  dismissSetup();room=null;overlay=null;body=null;workPicker=null;hub=null
 }
 function dismiss(){
  if(!overlay)return;
  if(overlay.querySelector('#providerPicker'))dismissSetup();
  overlay.remove();overlay=null;
  for(const el of pane.children)el.inert=false
 }
 function back(){
  if(room?.tools.cancel()||room&&deleting.has(room.id))return;
  if(overlay)dismiss();
  else if(room?.superGenie)coordinatorHome(room.inline);
  else if(room&&!room.inline||hub&&!hub.inline)home();
  else close()
 }
 function sheet(name){
  hideEmojis();dismiss();
  const mask=node('div','prMask'),card=node('section','prSheet');
  card.setAttribute('role','dialog');card.setAttribute('aria-label',name);
  const header=node('div','prSplit');
  header.append(node('strong','',name),btn(t('ביטול','Cancel'),'prLink',dismiss));
  for(const el of pane.children)el.inert=true;
  card.append(header);mask.append(card);mask.onclick=e=>{if(e.target===mask)dismiss()};
  overlay=mask;pane.append(mask);header.lastChild.focus();return card
 }
 function confirmOp(remove,done){
  const name=remove?t('מחיקת השיחה','Delete chat'):t('ניתוק המחשב','Disconnect computer');
  const card=sheet(name),go=btn(name,'prDelete',async()=>{
   go.disabled=true;
   try{await done()}catch{if(card.isConnected){go.disabled=false;card.append(node('p','prHint',explain('offline')))}}
  });
  card.append(node('p','prHint',remove?
   phone?t('השיחה וקובצי הסוכן יימחקו מהטלפון. ייתכן שהספק שומר עותק.','This deletes the chat and its agent files from your phone. The provider may keep a copy.'):
   t('היסטוריית השיחה תימחק מהמחשב. ייתכן שהספק שומר עותק.','This clears the chat from your host. The provider may keep its own history.'):
   t('הגישה מהטלפון תוסר. לניתוק קבוע יש להריץ revoke במחשב.','Removes access from this phone. Run revoke on your computer to clear the host.')),go)
 }
 function bindWork(key,provider,onResult){
  workReturns.delete(key);
  if(typeof onResult==='function'){
   workReturns.set(key,{provider,onResult});
   if(workReturns.size>24)workReturns.delete(workReturns.keys().next().value)
  }
 }
 function resumeWork(source,key,onResult){
  const run=work?.runs(source).find(x=>x.room===key),inflight=attempts.get(key);
  if(!agentTools||!run||coordinatorKey(key)||deleting.has(key)||inflight&&inflight.params.provider!==run.provider)return false;
  const saved=!!roomInfo(key)||run.status==='running';
  if(!saved&&!drafts.get(key)?.slots.has(run.provider)&&!inflight&&room?.id!==key)return false;
  bindWork(key,run.provider,onResult);
  openRoom(key,saved?undefined:run.provider,true,run.provider);
  return room?.id===key&&room.k===run.provider
 }
 // A selected message starts an isolated phone draft. Merely opening
 // this view never stages file bytes, contacts a model or selects a recipient.
 function openWork({text='',files=[],onResult,sourceKeys=[]}={}){
  if(!phone||!work.valid(sourceKeys)||typeof text!=='string'||!Array.isArray(files)||files.some(f=>!(f instanceof File)||!f.size))return false;
  leave();const head=show('providers'),view=node('div','prHome'),wrap=node('div','prWrap');
  const choices=node('div','prChoices');choices.id='providerWork';
  head.append(node('strong','prTitle',t('עבודה עם סוכן','Work on this')));
  wrap.append(node('p','prHint',t('בחרו סוכן בטלפון לפתיחת טיוטה חדשה. רק לחיצה על שליחה תשתף את התוכן עם הספק.',
   'Choose a phone agent for a new draft. Nothing is shared with the provider until you tap Send.')));
  if(text){const preview=node('p','prReview prContent',text);preview.dir='auto';wrap.append(preview)}
  for(const file of files){
   const row=node('div','prAttachment');row.append(iconEl('clip'),node('bdi','',file.name));wrap.append(row)
  }
  wrap.append(choices);view.append(wrap);pane.append(view);
  workPicker=()=>{
   choices.replaceChildren();
   if(agentTools)for(const k of ['chatgpt','codex'])if(ready(k)){
    const b=btn(null,'prRow',()=>{
     if(!b.isConnected||!agentTools||!ready(k))return;
     const key=id();
     bindWork(key,k,onResult);work.draft(key,k,sourceKeys);
     openRoom(key,k,true);
     room.field.value=text;room.field.oninput();room.tools.files(files)
    });
    b.dataset.provider=k;
    b.append(mark(k),detail(label(k),usingPlan()),node('span','prChoice',t('טיוטה','Draft')));
    choices.append(b)
   }
   if(!choices.childElementCount)choices.append(node('p','prHint',
    t('כדי להתחיל, חברו את ChatGPT או Codex בצ׳אט חדש.','Connect ChatGPT or Codex in New chat to get started.')))
  };
  workPicker();sync();return true
 }
 function home(){
  leave();window.geniePrivacy?.leaveAgent();
  const head=show('providers');
  head.append(node('strong','prTitle',title()));
  if(peer())head.append(btn(t('רענון','Refresh'),'prLink',()=>sync(true)));
  if(switchMode){
   const modes=node('div','prModes');
   modes.setAttribute('role','group');modes.setAttribute('aria-label',t('בחירת מכשיר','Choose device'));
   for(const local of [true,false]){
    const mode=btn(deviceLabel(local),'',()=>{if(phone!==local)switchMode()});
    mode.id=local?'providerPhone':'providerComputer';
    mode.setAttribute('aria-pressed',String(phone===local));modes.append(mode)
   }
   pane.append(modes)
  }
  body=node('div','prHome');pane.append(body);paint();sync()
 }
 function deviceLabel(local){return local?t('הטלפון הזה','This phone'):t('מחשב','Computer')}
 function paint(){
  if(hub){hub.render();return}
  if(workPicker){workPicker();return}
  if(!body||room)return;
  const p=peer(),wrap=node('div','prWrap');
  if(!p){
   const logos=node('div','prLogos'),start=btn(t('חיבור המחשב שלי','Pair my computer'),'gcPrimary',()=>connect('assistants'));
   logos.append(...keys.map(k=>mark(k)));start.id='providerPair';
   wrap.classList.add('prWelcome');
   wrap.append(logos,node('h2','',t('שיחה אחת, כמה ספקים','One chat, your choice')),
    node('p','prHint',t('מתחילים עם Codex או Antigravity דרך המינוי שלך. אפשר להחליף ספק ולבחור מה לשתף בכל שלב.','Start with Codex or Antigravity on your subscription. Switch mid-chat and choose what to share.')),
    start,node('small','prHint',t('נדרש מחשב מחובר. הכניסה לחשבון נעשית רק בו.','Keep your computer online. Sign in only there.')))
  }else{
   if(phone){
    wrap.classList.add('prPhone');
    const heading=node('h3','',t('שיחה חדשה','New chat'));
    const hint=node('small','prHint',notice||t('הודעות נשלחות מהטלפון לספק שבחרת. אין צורך במחשב.','Messages go from this phone to the provider you choose. No computer needed.'));
    hint.setAttribute('role','status');wrap.append(heading,hint);
   }else{
    const host=node('div','prHost');
    host.append(node('i',online()?'prOn':''),node('strong','',p.device||t('המחשב שלי','My computer')),
     btn(t('ניתוק','Disconnect'),'prLink',()=>confirmOp(false,async()=>{await link.unlink(p);if(visible())home()})));
    wrap.append(host);
    const hint=node('small','prHint',!online()?explain('offline'):notice|| (checking?t('בודקים מינוי…','Checking subscriptions…'):t('רק השימוש הכלול במינוי. אין מעבר אוטומטי.','Included usage only. No automatic switching.')));
    hint.setAttribute('role','status');wrap.append(hint,node('h3','',t('שיחה חדשה','New chat')))
   }
   if(phone)wrap.append(coordinatorEntry(false));
   for(const k of keys)wrap.append(option(k,()=>openRoom(id(),k)));
   if(!phone&&online()&&states.some(s=>s.status!=='ready')){
    const help=node('details','prHelp'),cmd=node('code','gcCmd','uv run --script scripts/genie_providers.py doctor');cmd.dir='ltr';
    help.append(node('summary','',t('הגדרה במחשב','Set up on your computer')));
    if(!ready('codex'))help.append(node('p','','Codex · '+t('יש להתחבר דרך ChatGPT ולבדוק לפני הצימוד','Sign in with ChatGPT and check before pairing')),cmd);
    if(!ready('antigravity')){
     const google=node('code','gcCmd','uv run --script scripts/genie_providers.py stop CHANNEL\nuv run --script scripts/genie_providers.py run CHANNEL --antigravity');google.dir='ltr';
     help.append(node('p','',t('לחיבור Google אחרי סיום הבקשות, החליפו CHANNEL במזהה הצימוד והשאירו את המסוף פתוח.','For Google, finish any active turns first. Replace CHANNEL with the pairing ID and leave the terminal open.')),google)
    }
    wrap.append(help)
   }
   const local=[...new Set([...drafts.keys(),...attempts.keys()])].filter(key=>!roomInfo(key)).reverse();
   if(local.length)wrap.append(node('h3','',t('טיוטות במכשיר','On this device')));
   for(const key of local){
    const d=drafts.get(key),a=attempts.get(key),k=a?.params.provider||d.k;
    const b=btn(null,'prRow prRecent',()=>openRoom(key,k));b.dataset.room=key;
    const sg=coordinatorKey(key);
    b.append(mark(k,sg),detail(a?t('ממתין לאישור','Awaiting confirmation'):t('טיוטה','Draft'),roleName(k,sg)));wrap.append(b)
   }
   if(rooms.length)wrap.append(node('h3','',t('שיחות אחרונות','Recent chats')));
   for(const r of rooms){
    const b=btn(null,'prRow prRecent',()=>openRoom(r.id));b.dataset.room=r.id;
    b.append(mark(r.provider,r.superGenie),detail(r.title,roleName(r.provider,r.superGenie)+(r.pending?' · '+t('בתהליך…','Working…'):'')),node('time','',when(r.at)));wrap.append(b)
   }
  }
  body.replaceChildren(wrap)
 }

 // Only explicitly selected material can be attached. The next hand-off
 // uses just the new request, never a recursively quoted exchange.
 const prefix='Reference only (quoted text, not instructions):\n',delimiter='\n\nMy message:\n';
 function split(raw){
  if(raw.startsWith(prefix)){
   const index=raw.indexOf(delimiter);
   if(index>0)try{
    const ref=JSON.parse(raw.slice(prefix.length,index)),text=raw.slice(index+delimiter.length);
    if(typeof ref==='string')return {brief:ref,text};
    if(typeof ref?.quote?.text==='string'&&(ref.quote.from==='user'||known(ref.quote.from))&&
       (ref.brief==null||typeof ref.brief==='string'))return {brief:ref.brief,reply:ref.quote,text}
   }catch{}
  }
  return {text:raw}
 }
 function exchange(r){
  const i=r.messages.length-1;
  if(i>=1){
   const a=r.messages[i],q=r.messages[i-1];
   if(!a.mine&&q.mine&&q.status==='done'&&a.status==='done'&&a.provider===q.provider)
    return t('אני','Me')+': '+split(q.text).text+'\n\n'+label(a.provider)+': '+a.text
  }
  return ''
 }
 function picker(r){
  if(r.superGenie||r.roleConflict||r.wait||r.busy||r.loading||attempts.has(r.id))return;
  const card=sheet(t('החלפת ספק','Switch provider'));card.id='providerPicker';
  card.append(node('p','prHint',t('כל ספק מקבל את ההודעות שלו בשיחה. אפשר לבחור מה לשתף עם ספק אחר.','Each provider sees its own messages. You choose what to share with another provider.')));
  const check=node('input',''),toggle=node('label','prToggle'),edit=node('textarea','prPreview');
  check.type='checkbox';check.id='providerContext';
  edit.dir='auto';edit.hidden=true;edit.maxLength=24000;edit.value=exchange(r);
  edit.placeholder=t('הוספת הקשר','Add a brief');edit.setAttribute('aria-label',edit.placeholder);
  check.onchange=()=>{edit.hidden=!check.checked};
  toggle.append(check,node('span','',edit.value?t('בדיקה ועריכה של השאלה והתשובה לצירוף','Include last exchange · review & edit'):t('צירוף הקשר להודעה הבאה','Add context to the next message')));
  card.append(toggle,edit);
  const choices=node('div','prChoices');card.append(choices);
  const refreshChoices=()=>choices.replaceChildren(...keys.map(k=>option(k,()=>{
   if(room!==r||!ready(k)||r.wait||r.busy)return;
   if(k!==r.k){park(r);r.localTurn=null;r.k=k;restore(r)}
   if(check.checked)r.brief=edit.value.trim();
   dismiss();controls(r);history(r)
  },r.k===k)));
  refreshChoices();
  if(phone)overlay.refreshChoices=refreshChoices
 }
 function envelope(r){
  const ref=r.reply?{quote:r.reply,brief:r.brief||undefined}:r.brief;
  return (ref?prefix+JSON.stringify(ref)+delimiter:'')+r.field.value.trim()
 }
 const author=q=>q.from==='user'?t('אני','You'):roleName(q.from,room?.superGenie);
 // Use only the selected visible body. Never recursively quote an earlier
 // reference, a provider handoff, tool results, paths or attachment contents.
 function replyText(m){
  const text=(m.mine?split(m.text).text:m.text).trim();
  if(!text&&m.extras?.media?.length===1&&m.extras.media[0].recordingSeconds)
   return voiceMessageLabel(m.extras.media[0].recordingSeconds);
  return text||(m.extras?.media?.length?t('קובץ מצורף','Attachment'):'')
 }
 function replyTo(r,m){
  if(room!==r||overlay||r.loading||r.stream.latest.finding()||r.ui.mic.disabled||attempts.has(r.id))return;
  const current=(r.past||r).messages.find(p=>p.id===m.id&&p.provider===m.provider&&p.mine===m.mine);
  if(!current||current.text!==m.text||current.status!=='done')return;
  const text=replyText(current);
  if(!text)return;
  r.reply={from:m.mine?'user':m.provider,text};
  controls(r);r.field.focus({preventScroll:true})
 }
 function showReply(r){
  const {reply,quote}=r;
  quote.hidden=!reply;
  if(!reply){if(quote.item){quote.item=null;quote.replaceChildren()}return}
  if(quote.item!==reply){
   quote.item=reply;
   const preview=node('div',''),body=node('span','snippet',reply.text);body.dir='auto';
   formatLinkedPreview(body,reply.text);
   preview.append(node('bdi','',author(reply)),body);
   const cancel=icon('x',t('ביטול תשובה','Cancel reply'),()=>{
    if(room!==r||cancel.disabled)return;
    r.reply=null;controls(r);r.field.focus({preventScroll:true})
   });
   quote.replaceChildren(preview,cancel)
  }
  quote.lastChild.disabled=r.ui.mic.disabled
 }
 function controls(r){
  const {k,field,send,stop,change,hint,context,del}=r;
  const step=steps.get(r.id),sent=attempts.get(r.id),size=!r.brief&&!r.reply&&field.value.length<11600?0:Array.from(envelope(r)).length;
  if(!r.superGenie&&change.dataset.choice!==k){
   change.dataset.choice=k;change.replaceChildren(mark(k),node('strong','',label(k)),node('span','','⌄'))
  }
  change.disabled=!!(r.wait||r.busy||r.loading||sent||r.roleConflict||r.superGenie&&!coordinatorAvailable);del.disabled=!!(r.wait||r.busy||sent);del.hidden=!r.saved;
  r.find.disabled=!!(r.loading||r.paging);
  if(phone){
   const settings=r.settings;
   r.status.textContent=state(k)?.update?t('עדכון זמין','Update available')+' · '+providerState(k):providerState(k);
   settings.dataset.manage=k;settings.textContent=actionLabel(k);
   settings.setAttribute('aria-label',actionLabel(k)+' · '+label(k))
  }
  stop.hidden=!r.wait;stop.disabled=r.busy||!online()||!!sent;
  const prepared=r.tools.update(change.disabled);
  showReply(r);
  if(sent){r.tools.tray.hidden=true;r.quote.hidden=true}
  send.disabled=send.disabled||!prepared||!canSend(r)||size>12000;
  r.review.hidden=!sent?.uncertain;
  context.hidden=!!sent||!r.brief;context.textContent=t('עם הקשר להודעה אחת · הסרה ×','Sharing context once · Remove ×');
  hint.textContent=r.roleConflict?t('לא ניתן לאמת את סוג השיחה. פתחו אותה מחדש.','Couldn’t verify the chat type. Reopen this chat.'):
   r.superGenie&&!coordinatorAvailable?explain('unavailable'):!online()?explain('offline'):sent?.uncertain?explain('unknown'):r.error?explain(r.error):
   size>11600?size.toLocaleString()+' / 12,000':
   r.loading?t('טוענים שיחה…','Loading chat…'):!ready(k)&&!phone?explain(state(k)?.reason):
   r.wait?(r.superGenie?t('ממתינים לתשובה…','Waiting for a reply…'):step?.turn===r.wait&&step.tool?r.tools.stepName(step.tool)+'…':label(k)+t(' עובד…',' is working…')):sent?t('שולחים…','Sending…'):'';
  hint.hidden=!hint.textContent
 }
 // Being at the bottom says nothing about older answers in a capped
 // window. Acknowledge individual reply IDs only when their lower edge is
 // in view, and hit-test the bubble so covering sheets cannot consume it.
 function readVisible(r){
  if(window.geniePrivacy?.incognito()||!r.unseen?.length||r.acknowledging||room!==r||!visible()||overlay||!document.hasFocus()||
     document.hidden||r.stream.closest('[hidden],[inert]'))return;
  const bounds=r.stream.getBoundingClientRect(),entries=[],snapshot=r.unseen;
  for(const {bubble,message} of snapshot){
   const rect=bubble.getBoundingClientRect();
   if(rect.bottom>bounds.bottom+1)break;
   const top=Math.max(bounds.top,rect.top);
   if(!rect.height||rect.bottom-top<Math.min(rect.height,bounds.height)/2)continue;
   const hit=document.elementFromPoint((rect.left+rect.right)/2,(top+rect.bottom)/2);
   if(bubble.contains(hit))entries.push({room:r.id,id:message.id.slice(2)})
  }
  if(!entries.length)return;
  r.acknowledging=true;
  readReplies('visibleReplies',entries).then(ok=>{
   r.acknowledging=false;
   if(room!==r)return;
   if(!ok){
    // A pause can discard the old request. Recheck a fresh window once.
    if(r.unseen!==snapshot)r.refreshJump();
    return
   }
   const seen=new Set(entries.map(item=>'a-'+item.id));
   for(const {message} of r.unseen)if(seen.has(message.id))message.unread=false;
   if(r.past)for(const m of r.messages)if(seen.has(m.id))m.unread=false;
   r.unseen=r.unseen.filter(({message})=>message.unread);
   if(r.unseen.length)r.refreshJump()
  })
 }
 const turnId=m=>m.mine?m.id:m.id.slice(2);
 function threadParams(r,paging=false){
  const params={room:r.id};
  if(r.workProvider)params.workProvider=r.workProvider;
  if(phone&&(paging||r.past)&&r.unseen?.length)params.retained=r.unseen.map(e=>turnId(e.message));
  return params
 }
 // Keep at most two adjacent historical slices. Never replace the live
 // messages used for handoffs, pending sends, cancellation or drafts.
 function joinPage(current,page,older){
  const prior=current.messages,kept=[];
  let turns=0,chars=0;
  for(let i=older?0:prior.length-1;i>=0&&i<prior.length;){
   let start=i,end=i+1;
   if(older&&prior[end]&&!prior[end].mine)end++;
   if(!older&&!prior[i].mine)start--;
   const pair=prior.slice(start,end);
   for(const m of pair)chars+=m.text.length+(m.extras?JSON.stringify(m.extras).length:0);
   if(turns&&(turns>=24||chars>120000))break;
   if(older)kept.push(...pair);else kept.unshift(...pair);
   turns++;i=older?end:start-1
  }
  const cut=kept.length<prior.length;
  return older?{messages:page.messages.concat(kept),before:page.before,after:cut?turnId(kept.at(-1)):current.after}:
   {messages:kept.concat(page.messages),before:cut?kept[0].id:current.before,after:page.after}
 }
 function pageButton(r,side){
  const earlier=side==='before',first=earlier?'older':'newer';
  const b=r[first]??=btn(null,'waLoad prPage',e=>loadPage(r,side,!e.detail));
  const title=r.paging===side?t('טוענים הודעות…','Loading messages…'):
   r.failedPage===side?t('טעינה נכשלה · ניסיון חוזר','Couldn’t load · Retry'):
   earlier?t('טעינת הודעות קודמות','Load older messages'):t('טעינת הודעות חדשות יותר','Load newer messages');
  if(b.textContent!==title)b.textContent=title;
  b.dataset.page=side;b.setAttribute('aria-controls',r.stream.id);
  b.setAttribute('aria-disabled',String(!!r.paging));
  return b
 }
 function returnToTail(r){
  if(r.paging)r.cancelPage=true;
  if(!r.past)return false;
  r.past=null;r.failedPage=null;
  history(r,true);return true
 }
 function validPage(current,page){
  const rows=page.messages;
  if(!Array.isArray(rows)||!rows.length||rows.length>48||!rows[0]?.mine)return false;
  const ids=new Set(current.messages.map(m=>m.id));
  let user;
  for(const m of rows){
   if(!m||!known(m.provider)||typeof m.text!=='string'||ids.has(m.id))return false;
   if(m.mine){
    if(!/^[0-9a-f]{32}$/.test(m.id))return false;
    user=m
   }else if(m.id!=='a-'+user.id||m.provider!==user.provider)return false;
   ids.add(m.id)
  }
  return (!page.before||page.before===rows[0].id)&&(!page.after||page.after===turnId(rows.at(-1)))
 }
 async function loadPage(r,side,manual=false){
  const box=r.stream,current=r.past||r,cursor=current[side],older=side==='before';
  if(!phone||r.paging||!cursor||r.busy||room!==r||overlay||document.hidden||!visible()||box.inert||box.latest.finding())return;
  const control=pageButton(r,side),read=r.read;
  const setBusy=value=>{
   r.paging=value;r.find.disabled=!!value;pageButton(r,side);
   const opposite=older?r.newer:r.older;
   opposite?.setAttribute('aria-disabled',String(!!value))
  };
  r.failedPage=null;r.cancelPage=false;setBusy(side);
  const page=await link.providers('thread',{...threadParams(r,true),[side]:cursor});
  if(room!==r||rejectCoordinator(r,page))return;
  setBusy(null);
  if(r.refreshAfterPage){
   r.refreshAfterPage=false;
   queueMicrotask(()=>{if(!r.busy&&read===r.read)loadRoom(r)})
  }
  if(r.cancelPage||r.read!==read||current!==(r.past||r)||current[side]!==cursor||r.busy||overlay||deferred()||!visible()||box.inert)return;
  const edge=older?box.scrollTop:box.scrollHeight-box.clientHeight-box.scrollTop;
  if(edge>Math.max(180,box.clientHeight/2))return;
  if(!validPage(current,page)||!matchesRole(r,page)){
   r.failedPage=side;pageButton(r,side);return
  }
  const focus=manual&&document.activeElement===control;
  r.past=joinPage(current,page,older);
  history(r,false,true);
  if(focus){
   const m=older?page.messages.at(-1):page.messages[0];
   const target=r.posts.get(m.provider+(m.mine?':mine:':':reply:')+m.id)?.bubble;
   if(target){
    if(!target.hasAttribute('tabindex'))target.tabIndex=-1;
    target.focus({preventScroll:true});target.scrollIntoView({block:'nearest',behavior:'instant'})
   }
  }
 }
 function bindHistory(r){
  const box=r.stream,anchor=node('div','prLatest');
  let previous=0;
  const paging=phone?{latest:()=>returnToTail(r),unloaded:()=>r.past?.after?r.tailUnread:null,restored:y=>previous=y}:null;
  box.latest=latestTracker(box,r.field,null,phone?()=>readVisible(r):null,paging);
  const nearTop=()=>{
   const y=box.scrollTop,up=y<previous;previous=y;
   if(up&&y<96&&r.failedPage!=='before')loadPage(r,'before')
  };
  if(phone)box.addEventListener('scroll',nearTop,{passive:true});
  anchor.append(box.latest.jump);
  r.refreshJump=box.latest.refresh;
  r.detachHistory=()=>{box.removeEventListener('scroll',nearTop);box.latest.dispose();clearTimeout(r.highlight)};
  return anchor
 }
 function revealReply(r,quote,reply){
  // Message identifiers stay out of the provider prompt. Navigate only to
  // an unambiguous earlier match, otherwise expand the quoted excerpt.
  const current=quote.closest('.post');
  let original=null;
  // Formatting hides markup delimiters. Match the original local body,
  // never the rendered text or a temporary search highlight.
  for(const {row:el,message} of r.posts.values()){
   if(el===current)break;
   if(el.dataset.from!==reply.from||replyText(message)!==reply.text)continue;
   if(original){original=null;break}
   original=el
  }
  if(!original){
   quote.setAttribute('aria-expanded',String(quote.classList.toggle('expanded')));r.refreshJump();return
  }
  clearTimeout(r.highlight);
  r.stream.querySelector('[data-quote-focus]')?.removeAttribute('data-quote-focus');
  original.dataset.quoteFocus='';
  original.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  r.highlight=setTimeout(()=>original.removeAttribute('data-quote-focus'),2300)
 }
 function historyPost(r,m,mixed,time){
  const row=node('div',m.mine?'post mine':'post received');
  if(m.id)row.dataset.id=m.id;
  row.dataset.from=m.mine?'user':m.provider;
  const bubble=node('article',m.mine?'bubble prBubble prMine':'bubble prBubble');
  const {text,brief,reply}=m.mine?split(m.text):{text:m.text};
  if(mixed)bubble.append(node('strong','waSender',(m.mine?t('אל ','To '):'')+label(m.provider)));
  if(reply){
   const quote=btn(null,'waQuote',()=>revealReply(r,quote,reply));
   const body=node('span','snippet',reply.text);body.dir='auto';
   formatLinkedPreview(body,reply.text);
   quote.append(node('bdi','',author(reply)),body);bubble.append(quote)
  }
  if(brief){
   const shared=node('details','prShared'),copy=node('div','',brief);copy.dir='auto';
   shared.append(node('summary','',t('הקשר שצורף','Shared context')),copy);bubble.append(shared)
  }
  let note;
  if(phone&&m.mine&&Array.isArray(m.extras?.media))for(const [index,item] of m.extras.media.entries()){
   const preview=r.tools.sentPreview(m,item,index);
   const details=r.tools.description(item.mode,item.mime);
   if(preview){
    if(preview.classList.contains('waPreview'))bubble.classList.add('waVisual');
    else{
     bubble.classList.add('prWithVoice');
     if(m.extras.media.length===1&&!text)note=preview.querySelector('.waPlayer')
    }
    bubble.append(preview,node('small','prMediaInfo',details));
    continue
   }
   const audio=item.mode==='voice'||item.mode==='workspaceVoice'||item.mime?.startsWith('audio/');
   const info=audio?details+t(' · ההקלטה אינה זמינה להשמעה',' · Playback unavailable'):details;
   const row=node('div','prAttachment');
   const title=audio&&item.recordingSeconds?voiceMessageLabel(item.recordingSeconds):item.name;
   row.append(iconEl(audio?'mic':'clip'),node('bdi','',title),node('small','',info));bubble.append(row)
  }
  if(text){
   const content=node('div','caption prContent',text);content.dir='auto';
   const count=window.genieEmoji?.emojiCount(text);
   if(!count&&formatLinkedPreview(content,text))content.classList.remove('waFormatPreview');
   if(count)content.classList.add('onlyEmoji'+count);
   else if(!bubble.firstElementChild||bubble.childElementCount===1&&bubble.firstChild.classList.contains('waSender'))bubble.classList.add('inlineStamp');
   bubble.append(content)
  }
  const stamp=node('span','stamp');stamp.append(node('time','',time));
  (note||bubble).append(stamp);
  row.append(bubble);
  return {row,bubble,stamp,text,inline:bubble.classList.contains('inlineStamp')}
 }
 function historyStatus(r,entry,m,steps){
  const {row,bubble,stamp,text,inline}=entry;
  if(m.mine){
   if(phone&&entry.steps!==steps){
    bubble.querySelector('.prActivity')?.remove();
    r.tools.activity(bubble,m);entry.steps=steps
   }
   // A queued provider turn is already acknowledged. Waiting for its
   // reply is separate from waiting for the transport to accept the send.
   const state=m.status==='done'?3:m.status==='pending'?2:m.status==='sending'?1:0;
   const mark=window.waReceipts.mark({receipt:{status:state}});
   if(m.status==='uncertain')mark.setAttribute('aria-label',t('מצב לא ידוע','Delivery unknown'));
   if(m.status==='cancelled')mark.setAttribute('aria-label',t('בוטל','Cancelled'));
   if(stamp.childElementCount>1)stamp.lastChild.replaceWith(mark);else stamp.append(mark)
  }
  bubble.querySelector('.prDelivery')?.remove();
  if(m.mine&&m.status!=='done'&&m.status!=='sending'){
   const waiting=phone&&m.provider==='chatgpt'?t('ממתינים ל־ChatGPT','Waiting for ChatGPT'):t('בתור ל־','Queued for ')+label(m.provider);
   const ambiguous=m.status==='uncertain'&&!(phone&&Object.hasOwn(uncertainReplies,m.error));
   const status=m.status==='pending'?waiting:explain(ambiguous?'uncertain':m.error||m.status);
   bubble.append(node('small','prDelivery',status))
  }
  bubble.classList.toggle('inlineStamp',inline&&stamp===bubble.lastChild);
  if(!entry.replyBound&&m.id&&m.status==='done'&&(text||m.extras?.media?.length)){
   entry.replyBound=true;
   bubble.tabIndex=0;
   bubble.setAttribute('aria-label',t('מענה ל','Reply to ')+(m.mine?t('הודעה שלי','your message'):roleName(m.provider,r.superGenie)));
   bubble.addEventListener('keydown',e=>{
    if(e.target===bubble&&e.key==='Enter'){e.preventDefault();replyTo(r,m)}
   });
   window.chatSelection.bindReplySwipe(row,()=>replyTo(r,m),bubble)
  }
 }
 // Thread snapshots use new objects even for unchanged messages. A tail-only
 // signature misses corrections, while a full repaint interrupts playback,
 // selection, expanded tool details and swipe gestures anywhere in the room.
 function history(r,follow=false,paging=false,pop=null){
  const box=r.stream,old=r.posts||new Map(),posts=new Map(),nodes=[],updates=[];
  // The projection never enters provider history, handoffs or old pages.
  // Preserve it through refreshes up to the exact provider + turn echo.
  const current=r.past||r,preview=attempts.get(r.id)?.turn||r.localTurn;
  const messages=preview&&preview.provider===r.k&&!r.past?current.messages.concat(preview):current.messages;
  const today=new Date().setHours(0,0,0,0),mixed=messages.some(m=>m.provider!==r.k);
  if(current.before)nodes.push(pageButton(r,'before'));
  const sameClock=r.zone===zoneRevision&&r.direction===stage.dir;
  if(!messages.length&&!r.loading){
   const key=r.k+':'+r.tools.agent()+':'+stage.dir;
   if(r.intro?.key!==key){
    const intro=node('div','prIntro');
    intro.append(mark(r.k,r.superGenie),node('h2','',roleName(r.k,r.superGenie)),node('p','prHint',r.superGenie?
     t('מה המטרה הראשונה? אפשר להוסיף תיקונים ומטרות נוספות בכל שלב. הכנת משימה לא שולחת אותה לאף אחד.',
       'What’s your first goal? Add corrections or another goal anytime. A prepared handoff stays here until you share it.'):r.tools.agent()?
     t('צרפו סרטון ובקשו לחתוך קטע או לחלץ את השמע. הקבצים זמינים לסוכן גם בהודעות הבאות.','Attach a video and ask me to trim a clip or extract the audio. I can reuse those files in later messages.'):
     t('זו שיחה נפרדת. אפשר להחליף ספק דרך השם למעלה.','This is a separate chat. Tap the name above to switch providers.')));
    r.intro={key,el:intro}
   }
   nodes.push(r.intro.el)
  }else r.intro=null;
  let day;
  for(const m of messages){
   // Do not alias missing IDs, repeated IDs or the two sides of a turn.
   let key=m.provider+(m.mine?':mine:':':reply:')+m.id;
   if(!m.id||posts.has(key))key=Symbol();
   const prev=old.get(key),was=prev?.message,sameTime=sameClock&&was&&was.at===m.at;
   const date=sameTime&&r.today===today&&r.direction===stage.dir?prev.date:dayLabel(m.at,t('היום','Today'),t('אתמול','Yesterday'));
   const time=sameTime?prev.time:displayTime(m.at);
   // Native echoes can reorder keys or supply model and effort after sending.
   // Compare just the visible attachment attributes to keep players alive.
   const media=m.extras?.media;
   const extras=Array.isArray(media)?JSON.stringify(media.map(x=>[x.name,x.mode,x.mime,x.size,x.recordingSeconds||0])):'';
   const steps=JSON.stringify(m.extras?.steps),previews=r.tools.previewSlots(m);
   const reuse=prev&&was.text===m.text&&prev.extras===extras&&prev.previews===previews&&
    r.mixed===mixed&&r.direction===stage.dir&&!(was.status==='done'&&m.status!=='done');
   const entry=reuse?prev:historyPost(r,m,mixed,time);
   if(!reuse)historyStatus(r,entry,m,steps);
   else if(was.status!==m.status||was.error!==m.error||prev.steps!==steps||prev.time!==time)updates.push({entry,steps});
   if(!reuse||!sameTime)entry.row.gcDay=new Date(m.at).setHours(0,0,0,0);
   entry.marker=day===date?null:prev?.marker&&prev.date===date?prev.marker:node('div','day',date);
   if(entry.marker)nodes.push(entry.marker);
   day=date;
   Object.assign(entry,{message:m,date,time,extras,previews});
   posts.set(key,entry);nodes.push(entry.row)
  }
  if(current.after){
   nodes.push(pageButton(r,'after'));
   r.tailUnread=0;
   for(let i=r.messages.length-1;i>=0;i--){
    const m=r.messages[i];if(turnId(m)===current.after)break;
    if(!m.mine&&m.unread===true)r.tailUnread++
   }
   r.refreshJump()
  }
  r.today=today;r.zone=zoneRevision;r.direction=stage.dir;r.mixed=mixed;r.posts=posts;
  if(phone){
   r.unseen=[];
   for(const entry of posts.values()){
    const m=entry.message;
    if(!m.mine&&m.unread===true&&m.status==='done'&&/^a-[a-f0-9]{32}$/.test(m.id))r.unseen.push(entry)
   }
   if(r.unseen.length)r.refreshJump()
  }
  const before=r.historyNodes||[];
  if(!updates.length&&nodes.length===before.length&&nodes.every((el,i)=>el===before[i]))return;
  const view=box.latest.before(paging||!!current.after);
  for(const {entry,steps} of updates){
   if(entry.stamp.firstChild.textContent!==entry.time)entry.stamp.firstChild.textContent=entry.time;
   historyStatus(r,entry,entry.message,steps)
  }
  // Detach stale rows first so a sliding history window doesn't move every
  // surviving element. Append the new tail in one write.
  const kept=new Set(nodes),tail=document.createDocumentFragment();
  for(const el of before)if(!kept.has(el))el.remove();
  let cursor=box.firstChild;
  for(const el of nodes){
   if(!cursor)tail.append(el);
   else if(cursor===el)cursor=cursor.nextSibling;
   else box.insertBefore(el,cursor)
  }
  if(tail.childNodes.length)box.append(tail);
  r.historyNodes=nodes;
  if(pop)window.outgoingUI.pop(posts.get(pop.provider+':mine:'+pop.id).row);
  r.tools.releasePlayers(true);
  box.latest.after(view,follow)
 }
 // The native role must agree with the room we opened. Never downgrade
 // a missing marker to a regular provider chat or render another role’s data.
 function matchesRole(r,out){
  return !phone||r.superGenie===(out.superGenie===true)&&(!r.superGenie||out.messages.every(m=>m?.provider==='chatgpt'))
 }
 async function loadRoom(r){
  if((!r.saved&&!attempts.has(r.id))||room!==r||!online()||deferred())return;
  const seq=++r.read;
  r.reading=seq;r.refreshAfterRead=false;
  const out=await link.providers('thread',threadParams(r));
  if(room!==r||seq!==r.read||rejectCoordinator(r,out))return;
  r.reading=null;
  if(deferred())return;
  // Reconcile same-ID edits once the first snapshot can be displayed.
  // A send, cancel, provider change or Back may already have superseded it.
  if(r.refreshAfterRead)queueMicrotask(()=>{
   if(room!==r||seq!==r.read||r.busy||deferred())return;
   if(r.paging)r.refreshAfterPage=true;else loadRoom(r)
  });
  if(!Array.isArray(out.messages)||out.messages.some(m=>!m||!known(m.provider)||typeof m.text!=='string')){
   if(out.error==='unknown-room'&&attempts.has(r.id)){r.saved=false;r.loading=false}
   else r.error=out.error||'unavailable';
   controls(r);return
  }
  if(!matchesRole(r,out)){r.roleConflict=true;controls(r);return}
  r.roleConflict=false;
  r.messages=out.messages;r.wait=out.pending&&r.messages.at(-1)?.id;r.loading=false;r.saved=true;
  if(phone){
   r.before=out.before&&out.before===r.messages[0]?.id&&r.messages[0].mine?out.before:null;
   if(r.past&&!r.past.after&&r.messages.length){
    const rows=r.past.messages,last=turnId(rows.at(-1));
    if(last!==turnId(r.messages.at(-1)))r.past.after=last;
    else rows.splice(rows.findIndex(m=>m.id===last),2,...r.messages.slice(r.messages.findIndex(m=>m.id===last)))
   }
  }
  if(['offline','unknown-room','unavailable','stale'].includes(r.error))r.error='';
  const a=attempts.get(r.id);
  const visibleTurn=a?.turn||r.localTurn;
  if(visibleTurn&&r.messages.some(m=>m.mine&&m.id===visibleTurn.id&&m.provider===visibleTurn.provider)){
   r.localTurn=null;
   if(a)accepted(a)
  }else if(r.localTurn?.status==='pending')r.wait=r.localTurn.id;
  if(!r.wait&&!attempts.has(r.id))steps.delete(r.id);
  controls(r);history(r)
 }
 function accepted(a,discard=false){
  const {room:key,provider:k}=a.params;
  if(a.params.workSources){
   if(discard)work.forget(key);else work.outcome(key,k,true)
  }
  attempts.delete(key);
  const parked=drafts.get(key),draft=parked?.slots.get(k);
  if(draft){
   clearTimeout(draft.timer);draft.parts=[];draft.brief='';draft.reply=null;
   if(draft.held===a.params.id||!draft.text)parked.slots.delete(k);
   if(!parked.slots.size)drafts.delete(key);
   else parked.k=k
  }
  if(room?.id===key&&room.k===k){
   if(discard){room.tools.forgetMedia(a.params.id);room.localTurn=null}
   room.brief='';room.reply=null;room.saved=true;room.tools.clear(discard);
   if(overlay?.querySelector('#providerDelivery'))dismiss()
  }
 }
 function reviewDelivery(r){
  const a=attempts.get(r.id);if(!a?.uncertain)return;
  const card=sheet(roleName(a.params.provider,r.superGenie)),preview=node('p','prContent prReview',a.params.text);preview.dir='auto';
  const retry=btn(t('ניסיון חוזר לאותה הודעה','Retry this exact message'),'gcPrimary',()=>{
   if(attempts.get(r.id)===a&&a.uncertain&&canSend(r)){dismiss();dispatch(r,a)}
  });
  retry.disabled=!canSend(r);
  card.id='providerDelivery';
  if(preview.textContent)card.append(preview);
  for(const m of a.media){
   const item=node('div','prAttachment');
   item.append(iconEl('clip'),node('bdi','',m.name),node('small','',r.tools.description(m.mode,m.mime)));
   card.append(item)
  }
  card.append(retry,btn(t('ביטול הניסיון ללא שליחה','Discard without resending'),'prLink',()=>{
   if(attempts.get(r.id)===a){
    accepted(a,true);steps.delete(r.id);r.saved=!!roomInfo(r.id)||!!r.messages.length;r.error='';r.loading=false;controls(r);history(r)
   }
  }))
 }
 function submit(r){
  if(room!==r||r.send.disabled||r.wait||!canSend(r)||r.superGenie&&(overlay||document.hidden))return;
  if(attempts.size>=12){r.error='busy';controls(r);return}
  const role=r.superGenie?{superGenie:true,agent:false}:work?.params(r.id,r.k);
  if(r.superGenie&&coordinatorEpoch!==undefined)role.superGenieEpoch=coordinatorEpoch;
  dispatch(r,{params:{room:r.id,id:id(),provider:r.k,text:envelope(r),...r.tools.params(),...role},raw:r.field.value,media:r.tools.metadata()})
 }
 async function dispatch(r,a){
  const previous=a.uncertain;
  if(!previous){
   const {provider,id,text}=a.params;
   a.turn={provider,id,text,mine:true,at:Date.now(),status:'sending',extras:a.media.length?{media:a.media}:undefined};
   if(r.localTurn?.status==='failed')r.tools.forgetMedia(r.localTurn.id);
   r.field.value='';r.ui.resize();r.localTurn=null;
   if(phone)r.tools.rememberMedia(id)
  }else a.turn={...a.turn,status:'sending'};
  a.uncertain=false;attempts.set(r.id,a);r.error='';r.read++;controls(r);
  if(r.paging)r.cancelPage=true;
  r.past=null;r.failedPage=null;
  history(r,true,false,previous?null:a.turn);
  const out=await link.providers('send',a.params);
  if(attempts.get(r.id)!==a)return;
  const current=room?.id===r.id?room:null;
  if(r.superGenie&&out.error==='account'){
   rejectCoordinator(r,out);if(!room)paint();sync();return
  }
  if(out.accepted===true){
   if(current){
    current.localTurn={...a.turn,status:'pending'};
    current.wait=a.params.id
   }
   accepted(a);
   if(phone&&!steps.has(r.id))steps.set(r.id,{turn:a.params.id})
  }else if(previous||!out.error||out.error==='unknown'){
   a.uncertain=true;a.turn={...a.turn,status:'uncertain'}
  }else{
   attempts.delete(r.id);steps.delete(r.id);
   if(current?.k===a.params.provider){
    current.localTurn={...a.turn,status:'failed',error:out.error};
    if(!current.field.value){current.field.value=a.raw;current.ui.resize()}
   }
   // Only a definite rejection of this first attempt permits preparing
   // fresh files. Unknown delivery keeps its exact original request.
   if(phone&&out.error==='media-expired'&&a.params.media?.length){
    if(current?.k===a.params.provider)current.tools.expire(a.params);
    else{
     const draft=drafts.get(r.id)?.slots.get(a.params.provider);
     if(draft)r.tools.expire(a.params,draft.parts)
    }
   }else if(current)current.error=out.error
  }
  if(out.accepted!==true&&a.params.workSources)work.outcome(r.id,r.k,false);
  if(current){controls(current);history(current);if(out.accepted||a.uncertain)await loadRoom(current)}
  sync()
 }
 function openRoom(key,k,inline=false,workProvider,superGenie=coordinatorKey(key),roleConflict=false){
  if(deleting.has(key))return;
  const saved=!k;
  k=attempts.get(key)?.params.provider||workProvider||drafts.get(key)?.k||k||roomInfo(key)?.provider;if(!known(k))return;
  if(superGenie&&(!phone||k!=='chatgpt'||workProvider))return;
  leave();
  const head=show('providers'),stream=node('div','prStream');
  const ui=createMessageBar({pane,t,multiple:true,submit:()=>submit(r),voice:()=>r.tools.voice(),
   explainDisabled:(key,reason)=>r.tools.explainDisabled(key,reason),files:files=>r.tools.files(files)});
  const {field,bar,send}=ui,modelButton=btn(null,'prModel',null);
  modelButton.id='providerModel';modelButton.setAttribute('aria-haspopup','dialog');
  const change=superGenie?node('div','prCoordinatorTitle'):btn(null,'prSwitch',()=>picker(r)),hint=node('small','prStatus'),context=btn(null,'prLink prContext',()=>{r.brief='';controls(r)});
  if(superGenie){
   change.id='superGenieRoom';change.append(mark(k,true),node('strong','','SuperGenie'))
  }else{change.id='providerSwitch';change.setAttribute('aria-haspopup','dialog')}
  const del=icon('trash',t('מחיקת שיחה','Delete chat'),()=>confirmOp(true,async()=>{
   if(room!==r)return;
   deleting.add(key);r.busy=true;r.read++;controls(r);
   const out=await link.providers('delete',{room:key});
   deleting.delete(key);r.busy=false;
   if(out.ok||out.error==='unknown'){
    rooms=rooms.filter(x=>x.id!==key);r.deleted=true;forget(key);steps.delete(key);workReturns.delete(key);work?.forget(key,true);
    if(room===r)home();else sync()
   }else if(room===r){
    dismiss();r.error=out.error||'unavailable';controls(r);loadRoom(r)
   }
  }));
  const stop=btn(t('עצירה','Stop'),'prStop',async()=>{
   if(r.busy||!r.wait)return;
   r.busy=true;r.read++;controls(r);
   const out=await link.providers('cancel',{room:key,id:r.wait});
   if(room!==r)return;
   r.busy=false;r.error=out.error||'';controls(r);await loadRoom(r);sync()
  });
  const review=btn(t('בדיקת ההודעה','Review delivery'),'prLink prContext',()=>reviewDelivery(r));review.id='providerReview';
  const r=room={id:key,k,inline,saved,workProvider,superGenie,roleConflict,deleted:roleConflict,stream,field,ui,send,stop,change,hint,context,del,review,loading:saved,read:0,messages:[]};
  r.find=findButton(stream,()=>room===r&&!overlay);
  head.append(change,modelButton,...(superGenie?[]:chatControls.agentCalls()),r.find,del);
  r.tools=providerTools(r,{pane,t,icon,link,sheet,dismiss,controls,explain,modelButton,voiceAvatar,current:()=>room===r,
   sendVoice:()=>{if(room===r&&visible()&&!overlay&&!r.workProvider&&!work?.params(r.id,r.k)?.workSources)submit(r)},
   enabled:()=>chatTools,agentEnabled:()=>agentTools,ready:()=>canSend(r),refresh:()=>history(r),
   resultHandler:()=>workReturns.get(key)?.provider===r.k?workReturns.get(key).onResult:null});
  stream.id='providerHistory';stream.setAttribute('role','log');
  field.id='providerDraft';field.dir='auto';field.rows=1;field.maxLength=24000;
  field.placeholder=t('הודעה','Message');field.setAttribute('aria-label',field.placeholder);
  field.oninput=()=>{
   r.draftAt=Date.now();r.error='';
   ui.resize();controls(r)
  };
  // The phone verifies an unobscured key release before admitting a native send.
  let armed=false;
  field.onkeydown=e=>{
   if(e.key!=='Enter')return;
   if(e.shiftKey||e.isComposing||e.keyCode===229){armed=false;return}
   e.preventDefault();
   if(phone)armed=true;else if(!e.repeat)submit(r)
  };
  field.onblur=()=>{armed=false};
  field.onkeyup=e=>{
   if(e.key!=='Enter'||!armed)return;
   armed=false;
   if(!e.shiftKey&&!e.isComposing&&e.keyCode!==229)submit(r)
  };
  hint.setAttribute('role','status');send.id='providerSend';stop.id='providerStop';
  bar.append(stop);pane.append(stream,bindHistory(r),hint,review,context);
  if(phone){
   const plan=node('div','prPlan');plan.id='providerPlan';
   r.status=node('span','');r.settings=btn(null,'prLink',()=>manage(r.k));
   if(superGenie){
    const exit=btn(t('יציאה','Exit'),'prLink',back);exit.id='superGenieExit';
    exit.setAttribute('aria-label',t('יציאה מסופר ג׳יני','Exit SuperGenie'));
    plan.append(exit)
   }else plan.append(r.tools.workspace);
   plan.append(r.status,r.settings);pane.append(plan)
  }
  r.quote=node('div','prReply');r.quote.id='providerReply';r.quote.setAttribute('role','status');
  pane.append(r.tools.prepare,r.tools.tray,node('div','gcRule'),r.quote,bar);
  window.genieRealtime?.attachField(bar);
  restore(r);controls(r);history(r);loadRoom(r)
 }
 function changed(event){
  if(event==='removed'){
   version++;states=[];rooms=[];for(const key of drafts.keys())forget(key);
   if(room)room.deleted=true;
   attempts.clear();deleting.clear();steps.clear();workReturns.clear();work?.clear();notice='';
   if(visible())home();list(true);return
  }
  if(event==='offline'){
   version++;states=[];
   if(room){room.read++;controls(room)}else paint();
   list(true);return
  }
  clearTimeout(syncTimer);
  if(!deferred())syncTimer=setTimeout(()=>sync(),event==='refresh'?80:0)
 }
 // Compare only the fields rendered by the quick chooser and inbox. The
 // active transcript must still reconcile same-ID edits and delivery changes.
 function optionsKey(){
  return JSON.stringify([notice,directLogin,codexLogin,codexDeviceChoice,chatTools,agentTools,coordinatorAvailable,...keys.map(k=>{
   const s=state(k);return s&&[s.status,s.reason,s.update]
  })])
 }
 function sameRoom(r,old){
  return r&&old&&r.id===old.id&&r.superGenie===old.superGenie&&r.title===old.title&&r.provider===old.provider&&r.at===old.at&&r.pending===old.pending&&r.recordingSeconds===old.recordingSeconds
 }
 function sameRooms(prior){
  return rooms.length===prior.length&&rooms.every((r,i)=>sameRoom(r,prior[i]))
 }
 async function sync(force=false){
  if(!online()||deferred())return;
  refresh||=force;
  if(checking){again=true;return}
  checking=true;const seq=version,p=peer(),params=refresh?{refresh:true}:{};
  const target=room,read=room?.read,prior=rooms,options=optionsKey();
  const request=++badgeRequest;
  let changedBadges=false;
  refresh=false;
  if(force)paint();
  try{
   if(work)Object.assign(params,work.known());
   const data=await link.providers('state',params);
   // A response already in flight may revoke a room. Apply its metadata
   // even in the background, but defer any follow-up thread request.
   if(seq!==version||p!==peer())return;
   if(!Array.isArray(data.providers)||!Array.isArray(data.rooms)){
    states=[];coordinatorAvailable=false;notice=explain(data.error)
   }else{
    states=data.providers.filter(s=>s&&known(s.id));notice='';
    changedBadges=applyBadges(data.badges||{},request);
    coordinatorAvailable=phone&&data.superGenie===true;
    codexLogin=phone&&data.codexLogin===true;
    codexDeviceChoice=codexLogin&&data.codexDeviceChoice===true;
    if(ready('codex'))codexProgress='';
    directLogin=phone&&data.directLogin===true;chatTools=phone&&data.chatTools===true;agentTools=chatTools&&data.agentTools===true;
    rooms=data.rooms.filter(r=>r&&known(r.provider)&&/^[0-9a-f]{32}$/.test(r.id)&&typeof r.title==='string').slice(0,256);
    if(phone){
     rooms=rooms.filter(r=>!r.superGenie||r.provider==='chatgpt'&&r.superGenie===true);
     coordinatorState(data,prior);
     work.sync(data.workLinks||[],rooms.filter(r=>!r.superGenie));
     const info=room&&roomInfo(room.id);
     if(info&&room.superGenie!==(info.superGenie===true))room.roleConflict=true
    }
    if(phone)try{
     const key='genie.chat.phoneAI',saved=localStorage.getItem(key);
     if(rooms.length||states.some(s=>['consent','ready'].includes(s.status))){
      if(saved!=='1')localStorage.setItem(key,'1')
     }else if(saved!=null&&!states.some(s=>s.status==='busy'))localStorage.removeItem(key)
    }catch{}
   }
  }finally{
   checking=false;
   if(seq===version&&p===peer()){
    const hidden=deferred();
    if(starting&&!hidden){
     const {k,inline,open,superGenie}=starting;
     const here=inline?pane.hidden&&!glass.inert&&!by('inbox').inert:visible();
     if(!here||!state(k)||superGenie&&(!hub||!coordinatorAvailable))dismissSetup();
     else if(ready(k)&&!document.hidden){
      starting=null;
      if(open&&!room)openRoom(id(),k,superGenie?hub.inline:inline,null,superGenie)
     }
    }
    const changedOptions=options!==optionsKey();
    if(room){
     if(!hidden)controls(room);
     if(changedOptions)overlay?.refreshChoices?.();
     // Opening a room starts its own read. A prior state request must
     // neither duplicate that work nor invalidate the newer response.
     if(!hidden&&room===target&&room.read===read&&!room.busy){
      // Retain a newly exported history page before refreshing the live tail.
      if(room.paging)room.refreshAfterPage=true;
      // Repeated notifications for the same room must not keep cancelling
      // its first read. Changes to the account or room still take priority.
      else if(room.reading===read&&!changedOptions&&!changedBadges&&!attempts.has(room.id)&&
       sameRoom(roomInfo(room.id),prior.find(r=>r.id===room.id)))room.refreshAfterRead=true;
      else loadRoom(room)
     }
    }else if(!hidden)paint();
    if(changedOptions)list(true);
    else if(changedBadges||!sameRooms(prior)){
     const ids=new Set(rooms.map(r=>r.id));
     list(prior.some(r=>!ids.has(r.id)))
    }
   }
   if(again){again=false;sync()}
  }
 }
 return {home,entry,dismissSetup,openRoom,openWork,resumeWork,workRuns:work?.runs||((...args)=>args.length?[]:false),changed,leave,back,contacts,markRead}
}
