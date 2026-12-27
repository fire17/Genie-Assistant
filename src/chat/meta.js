// Embedded in chatFeeds. Only the native Meta sign-in activity handles
// account access. This renderer receives session state and conversation data.
const metaLogos={
  messenger:'data:image/svg+xml;base64,MESSENGER_LOGO',
  instagram:'data:image/svg+xml;base64,INSTAGRAM_LOGO'
 };
const meta=(()=>{
 const bridge=window.GenieMeta;
 if(typeof bridge?.request!=='function')return null;
 const logos=metaLogos;
 let serial=0;
 const calls=new Map(),lanes=new Map(),drivers={};
 window.metaReply=(ticket,json)=>{
  const job=calls.get(ticket);
  if(!job)return;
  calls.delete(ticket);clearTimeout(job.timer);
  let response;
  try{response=JSON.parse(json)}catch{}
  job.done(response&&typeof response==='object'?response:{error:'connection'})
 };
 function native(provider,op,params={}){
  return new Promise(done=>{
   const ticket=++serial;
   const timer=setTimeout(()=>{
    calls.delete(ticket);done({error:op==='send'?'uncertain':'timeout'})
   },op==='state'?10000:60000);
   calls.set(ticket,{timer,done});
   try{bridge.request(ticket,JSON.stringify({...params,provider,op}))}
   catch{window.metaReply(ticket,'{"error":"connection"}')}
  })
 }
 function phase(id){
  const lane=lanes.get(id);
  return lane.issue||lane.status.phase||'off'
 }
 function detail(id){
  const p=phase(id);
  if(p==='ready')return lanes.get(id).loaded?l('מחובר','Connected'):l('טעינת שיחות…','Loading chats…');
  if(p==='login')return l('ממתינים לאישור','Awaiting sign-in');
  if(p==='connecting')return l('מתחבר…','Connecting…');
  if(p==='auth'||p==='challenge')return l('יש להיכנס שוב','Sign in again');
  if(p==='offline'||p==='failed')return l('החיבור נעצר · ניסיון נוסף','Connection paused · Retry');
  return l('חיבור חשבון','Connect account')
 }
 function paint(id){
  const row=chatInfo.querySelector('[data-source-list] .feedItem[data-provider="'+id+'"] bdi:last-child');
  if(row)row.textContent=detail(id);
  chatInfo.querySelector('[data-meta-sheet="'+id+'"]')?.sync()
 }
 function listed(id,error,count){
  const lane=lanes.get(id);
  lane.issue=error?(['auth','challenge'].includes(error)?error:'failed'):null;
  lane.loaded=!error;lane.count=count;
  paint(id)
 }
 async function state(id){
  const lane=lanes.get(id),revision=++lane.revision;
  const r=await native(id,'state');
  if(revision!==lane.revision)return {error:'cancelled'};
  const enabled=r.enabled===true&&r.phase==='ready'&&/^[a-f0-9]{32}$/.test(r.account);
  if(!enabled||lane.status.account!==r.account){lane.loaded=false;lane.first=null}
  lane.status={enabled,saved:r.saved===true,phase:r.phase,account:r.account};
  lane.issue=r.error||r.phase==='ready'&&!enabled?'failed':null;
  paint(id);return lane.status
 }
 // A second account event during a slow inbox request must not starve the
 // first render. Share the page, then catch up once. State checks stay live.
 async function firstPage(id,lane,params){
  if(lane.first?.account===params.account){
   lane.first.again=true;
   return lane.first.job
  }
  const page=lane.first={account:params.account,job:native(id,'list',params)};
  const result=await page.job;
  if(lane.first===page){
   lane.first=null;
   if(page.again&&!result.error)setTimeout(()=>{
    if(!document.hidden&&lane.status.enabled&&lane.status.account===page.account&&!lane.first)changed(id)
   },0)
  }
  return result
 }
 async function request(id,op,data){
  if(op==='state')return state(id);
  const lane=lanes.get(id);
  if(!lane.status.enabled||lane.status.account!==data.account)return {error:'cancelled'};
  const params={account:data.account};
  if(op==='send'||op==='thread'){
   if(typeof data.jid!=='string'||!data.jid||data.jid.length>255)return {error:'invalid'};
   params.jid=data.jid
  }
  if(op==='send'){
   if(data.confirmed!==true||typeof data.text!=='string'||!data.text.trim()||data.text.length>4096)return {error:'invalid'};
   params.text=data.text
  }else if(op==='list'||op==='thread'){
   if(data.before)params.before=data.before
  }else return {error:'invalid'};
  const r=op==='list'&&!params.before?await firstPage(id,lane,params):await native(id,op,params);
  if(lane.status.account!==params.account||!lane.status.enabled&&op!=='send')return {error:'cancelled'};
  if(r.error==='auth'||r.error==='challenge'){
   lane.status.enabled=false;lane.issue=r.error;paint(id);drop(id);
   notice(labels[id]+' · '+detail(id));
   return {error:'cancelled'}
  }
  if(r.error)return r;
  if(op==='list'||op==='thread'){
   const records=op==='list'?r.chats:r.messages;
   if(r.more&&!r.before&&records?.length)r.before=(op==='list'?records.at(-1):records[0]).at
  }
  return r
 }
 function open(id){
  const lane=lanes.get(id),provider=labels[id],facebook=id==='messenger';
  let removing=false,joining=false,signature;
  function back(){
   if(removing){removing=false;render();return}
   sources()
  }
  const body=panel(provider,back);
  body.dataset.metaSheet=id;
  const hero=node('div','metaHero'),logo=icon(id);
  logo.setAttribute('aria-hidden','true');
  const title=node('h3'),intro=node('p'),actions=node('div','metaActions'),fine=node('p','metaPrivacy');
  title.setAttribute('role','status');
  hero.append(logo,title,intro);
  body.append(hero,actions,fine);
  function button(text,action,style='metaPrimary'){
   const key=btn(text,style,e=>{
    if(!e.isTrusted||!key.isConnected||lane.busy||document.hidden)return;
    action()
   });
   actions.append(key)
  }
  async function begin(op){
   if(lane.busy)return;
   const prior=lane.status;
   lane.busy=op;joining=op!=='disconnect';removing=false;
   const revision=++lane.revision;
   paint(id);
   const result=await native(id,op,prior.account?{account:prior.account}:{});
   lane.busy=null;
   if(op==='disconnect'&&result.ok){
    lane.status={phase:'off'};lane.loaded=false;lane.issue=null;
    drop(id);
    if(body.isConnected){sources();notice(provider+' · '+l('נותק','Disconnected'))}
   }else if(revision===lane.revision){
    if(result.error){
     if(result.error!=='cancelled')lane.issue=['auth','challenge'].includes(result.error)?result.error:'failed';
     joining=false
    }else{
     lane.status={...prior,enabled:false,phase:result.phase||'connecting'};
     lane.loaded=false;lane.issue=null
    }
   }
   paint(id);
   if(!result.error)changed(id)
  }
  function disconnect(){
   if(lane.status.account)button(l('ניתוק החשבון','Disconnect account'),()=>{removing=lane.status.account;render()},'metaSecondary')
  }
  function render(){
   if(!body.isConnected)return;
   const s=lane.status,p=phase(id),ready=p==='ready'&&lane.loaded,existing=!!(s.saved||s.enabled||s.account);
   if(removing&&removing!==s.account)removing=false;
   const loading=!!lane.busy||!s.phase&&!lane.issue||p==='login'||p==='connecting'||p==='ready'&&!lane.loaded;
   if(ready&&joining&&!loading&&!removing&&lane.count){
    closeChatInfo();
    if(chatKind==='agents')selectChatKind('both');
    setMode('inbox');
    notice(provider+' · '+l('השיחות מוכנות','Chats ready'));return
   }
   const key=[stage.dir,p,loading,ready,existing,!!s.account,!!lane.count,lane.busy,removing].join('/');
   if(signature===key)return;
   signature=key;
   actions.replaceChildren();body.toggleAttribute('data-waiting',loading);
   fine.hidden=false;
   if(removing){
    title.textContent=l('לנתק את '+provider+'?','Disconnect '+provider+'?');
    intro.textContent=l('החיבור יוסר מהמכשיר. השיחות המקוריות יישארו בחשבון.','Genie will remove the connection from this device. Your original chats stay in your account.');
    button(l('ניתוק','Disconnect'),()=>begin('disconnect'),'metaDanger');
    button(l('ביטול','Cancel'),back,'metaSecondary');fine.hidden=true;return
   }
   if(loading){
    title.textContent=lane.busy==='disconnect'?l('מתנתק…','Disconnecting…'):
     p==='login'||lane.busy==='connect'?l('ממתינים לאישור','Waiting for sign-in'):
     p==='ready'?l('טעינת השיחות…','Loading chats…'):l('מתחבר…','Connecting…');
    intro.textContent=p==='login'?l('בסיום הכניסה נחזור לצ׳אט.','You’ll return to your chats after sign-in.'):
     l('אפשר לחזור לרשימת השיחות.','You can return to your inbox.');
    if(!lane.busy&&p!=='login')disconnect();
    fine.hidden=true;return
   }
   if(ready){
    title.textContent=l('החשבון מחובר','Account connected');
    intro.textContent=lane.count?l('ההודעות מופיעות ברשימת השיחות.','Your conversations are in your inbox.'):
     l('עדיין אין שיחות זמינות.','No chats are available yet.');
    button(l('לשיחות','Go to chats'),()=>{closeChatInfo();if(chatKind==='agents')selectChatKind('both');setMode('inbox')})
   }else{
    const retry=existing&&(p==='offline'||p==='failed');
    title.textContent=p==='offline'?l('אין חיבור כרגע','Connection paused'):
     p==='failed'?l('החיבור לא הושלם','Couldn’t connect'):
     p==='challenge'?l('נדרש אימות נוסף','Verification needed'):
     p==='auth'?l('יש להיכנס שוב','Sign in again'):
     l('השיחות שלך בג׳יני','Your chats in Genie');
    intro.textContent=retry?l('בדקו את החיבור לרשת ונסו שוב.','Check your network and try again.'):
     p==='challenge'?l('יש להשלים את האימות ב־'+provider+' ולנסות שוב.','Complete verification in '+provider+' and try again.'):
     l('הכניסה מתבצעת בדף של '+(facebook?'Facebook':'Instagram')+'. אחריה תוכלו לקרוא ולשלוח הודעות טקסט בג׳יני.',
       'Sign in on the '+(facebook?'Facebook':'Instagram')+' page to read and send text messages in Genie.');
    button(retry?l('ניסיון נוסף','Retry connection'):
     facebook?l('המשך עם Facebook','Continue with Facebook'):l('המשך עם Instagram','Continue with Instagram'),()=>begin(retry?'retry':'connect'))
   }
   disconnect();
   fine.textContent=l('החיבור אינו רשמי. פרטי החיבור נשמרים במכשיר זה.','Unofficial connection. Your sign-in session is stored on this device.')+
    (facebook?l(' Messenger עשוי לרשום את הטלפון כמכשיר לשיחות מוצפנות. ייתכן שהיסטוריה ישנה לא תהיה זמינה.',
     ' Messenger may register this phone for encrypted chats. Earlier messages may be unavailable.'):'')
  }
  body.sync=render;render();
  if(!lane.busy)changed(id)
 }
 for(const id of metaIDs){
  lanes.set(id,{status:{},revision:0});
  drivers[id]={open:()=>open(id),request:(op,data)=>request(id,op,data)}
 }
 window.metaChanged=id=>{if(isMeta(id))changed(id)};
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden||!started)return;
  for(const [id,lane] of lanes)if(!lane.busy&&(lane.status.saved||phase(id)!=='off'))changed(id)
 });
 function welcome(page,enter){
  const group=node('div','metaWelcome');
  for(const id of metaIDs){
   const key=btn(labels[id],'',e=>{
    if(!e.isTrusted||!key.isConnected||!enter())return;
    open(id)
   });
   key.dataset.source=id;key.prepend(icon(id));group.append(key)
  }
  page.append(group)
 }
 async function hasSaved(){
  const result=await Promise.all(metaIDs.map(id=>native(id,'state')));
  return result.some(s=>s.enabled||s.saved)
 }
 return {drivers,logos,listed,detail,phase,entry:{welcome,hasSaved}}
})();
