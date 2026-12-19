// Provider chats use a dedicated paired host. No inbox, direct-agent or
// messaging credentials are read here. A switch only affects the next send.
function createProviderChats({t,pane,link,icon,connect,show,close,visible,list}){
 const catalog={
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
 const drafts=new Map(),attempts=new Map(),deleting=new Set();
 function saveDraft(r){
  drafts.delete(r.id);
  if(r.field.value)drafts.set(r.id,{text:r.field.value,k:r.k,at:Date.now()});
  if(drafts.size>24)drafts.delete(drafts.keys().next().value)
 }
 let rooms=[],states=[],room=null,body,overlay,checking=false,again=false,refresh=false,syncTimer,version=0,notice='';
 const state=k=>states.find(s=>s.id===k);
 const ready=k=>online()&&state(k)?.status==='ready';
 function explain(reason){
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
 function mark(k){
  const img=node('img','prMark');img.src=portrait(k);img.alt='';return img
 }
 function detail(main,sub){
  const text=node('span','prText'),name=node('strong','',main);
  name.dir='auto';text.append(name,node('small','',sub));return text
 }
 function option(k,action,current){
  const ok=ready(k),b=btn(null,'prRow',action);
  b.dataset.provider=k;b.disabled=!ok;
  const s=state(k),sub=!online()?explain('offline'):ok?catalog[k].brand:s?explain(s.reason||s.status):t('בודקים מינוי…','Checking subscription…');
  b.append(mark(k),detail(label(k),sub));
  if(ok)b.append(node('span','prChoice',current?t('נוכחי','Current'):t('בחירה','Choose')));
  return b
 }
 function contacts(){
  return rooms.map(r=>({peer:true,key:'pr-'+r.id,id:'pr-'+r.id,providerRoom:r.id,agent:true,name:r.title,avatar:portrait(r.provider),
   online:ready(r.provider),unread:0,feedLabels:label(r.provider),feedTerms:[label(r.provider),catalog[r.provider].brand],
   posts:[{at:r.at,text:r.pending?t('בתהליך…','Working…'):t('שיחת AI','AI chat')}]}))
 }
 function leave(){room=null;overlay=null;body=null}
 function dismiss(){
  if(!overlay)return;
  overlay.remove();overlay=null;
  for(const el of pane.children)el.inert=false
 }
 function back(){
  if(room&&deleting.has(room.id))return;
  if(overlay)dismiss();else if(room)home();else close()
 }
 function sheet(name){
  dismiss();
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
   t('היסטוריית השיחה תימחק מהמחשב. ייתכן שהספק שומר עותק.','This clears the chat from your host. The provider may keep its own history.'):
   t('הגישה מהטלפון תוסר. לניתוק קבוע יש להריץ revoke במחשב.','Removes access from this phone. Run revoke on your computer to clear the host.')),go)
 }
 function home(){
  leave();const head=show('providers');
  head.append(node('strong','prTitle',title()));
  if(peer())head.append(btn(t('רענון','Refresh'),'prLink',()=>sync(true)));
  body=node('div','prHome');pane.append(body);paint();sync()
 }
 function paint(){
  if(!body||room)return;
  const p=peer(),wrap=node('div','prWrap');
  if(!p){
   const logos=node('div','prLogos'),start=btn(t('חיבור המחשב שלי','Pair my computer'),'gcPrimary',()=>connect('assistants'));
   logos.append(...keys.map(mark));start.id='providerPair';
   wrap.classList.add('prWelcome');
   wrap.append(logos,node('h2','',t('שיחה אחת, כמה ספקים','One chat, your choice')),
    node('p','prHint',t('מתחילים עם Codex או Antigravity דרך המינוי שלך. אפשר להחליף ספק ולבחור מה לשתף בכל שלב.','Start with Codex or Antigravity on your subscription. Switch mid-chat and choose what to share.')),
    start,node('small','prHint',t('נדרש מחשב מחובר. הכניסה לחשבון נעשית רק בו.','Keep your computer online. Sign in only there.')))
  }else{
   const host=node('div','prHost');
   host.append(node('i',online()?'prOn':''),node('strong','',p.device||t('המחשב שלי','My computer')),
    btn(t('ניתוק','Disconnect'),'prLink',()=>confirmOp(false,async()=>{await link.unlink(p);if(visible())home()})));
   wrap.append(host);
   const hint=node('small','prHint',!online()?explain('offline'):notice|| (checking?t('בודקים מינוי…','Checking subscriptions…'):t('רק השימוש הכלול במינוי. אין מעבר אוטומטי.','Included usage only. No automatic switching.')));
   hint.setAttribute('role','status');wrap.append(hint,node('h3','',t('שיחה חדשה','New chat')));
   for(const k of keys)wrap.append(option(k,()=>openRoom(id(),k)));
   if(online()&&states.some(s=>s.status!=='ready')){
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
    b.append(mark(k),detail(a?t('ממתין לאישור','Awaiting confirmation'):t('טיוטה','Draft'),label(k)));wrap.append(b)
   }
   if(rooms.length)wrap.append(node('h3','',t('שיחות אחרונות','Recent chats')));
   for(const r of rooms){
    const b=btn(null,'prRow prRecent',()=>openRoom(r.id));b.dataset.room=r.id;
    b.append(mark(r.provider),detail(r.title,label(r.provider)+(r.pending?' · '+t('בתהליך…','Working…'):'')),node('time','',when(r.at)));wrap.append(b)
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
    const brief=JSON.parse(raw.slice(prefix.length,index));
    if(typeof brief==='string')return {brief,text:raw.slice(index+delimiter.length)}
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
  if(r.wait||r.busy||r.loading||attempts.has(r.id))return;
  const card=sheet(t('החלפת ספק','Switch provider'));card.id='providerPicker';
  card.append(node('p','prHint',t('לכל ספק זיכרון משלו בשיחה. כברירת מחדל רק ההודעה הבאה נשלחת.','Each provider remembers its own turns here. Only your next message is sent by default.')));
  const check=node('input',''),toggle=node('label','prToggle'),edit=node('textarea','prPreview');
  check.type='checkbox';check.id='providerContext';
  edit.dir='auto';edit.hidden=true;edit.maxLength=24000;edit.value=exchange(r);
  edit.placeholder=t('הוספת הקשר','Add a brief');edit.setAttribute('aria-label',edit.placeholder);
  check.onchange=()=>{edit.hidden=!check.checked};
  toggle.append(check,node('span','',edit.value?t('בדיקה ועריכה של השאלה והתשובה לצירוף','Include last exchange · review & edit'):t('צירוף הקשר להודעה הבאה','Add context to the next message')));
  card.append(toggle,edit);
  for(const k of keys)card.append(option(k,()=>{
   if(room!==r||!ready(k)||r.wait||r.busy)return;
   r.k=k;r.brief=check.checked?edit.value.trim():'';saveDraft(r);dismiss();controls(r);history(r,true)
  },r.k===k))
 }
 function envelope(r){return (r.brief?prefix+JSON.stringify(r.brief)+delimiter:'')+r.field.value.trim()}
 function controls(r){
  const {k,field,send,stop,change,hint,context,del}=r;
  const sent=attempts.get(r.id),size=!r.brief&&field.value.length<11600?0:Array.from(envelope(r)).length;
  if(change.dataset.choice!==k){
   change.dataset.choice=k;change.replaceChildren(mark(k),node('strong','',label(k)),node('span','','⌄'))
  }
  change.disabled=!!(r.wait||r.busy||r.loading||sent);del.disabled=!!(r.wait||r.busy||sent);del.hidden=!r.saved;
  send.hidden=!!r.wait;stop.hidden=!r.wait;stop.disabled=r.busy||!online()||!!sent;
  send.disabled=change.disabled||!ready(k)||!field.value.trim()||size>12000;
  r.review.hidden=!sent?.uncertain;
  context.hidden=!r.brief;context.textContent=t('עם הקשר להודעה אחת · הסרה ×','Sharing context once · Remove ×');
  hint.textContent=!online()?explain('offline'):sent?.uncertain?explain('unknown'):r.error?explain(r.error):
   size>11600?size.toLocaleString()+' / 12,000':
   r.loading?t('טוענים שיחה…','Loading chat…'):!ready(k)?explain(state(k)?.reason):
   r.wait?label(k)+t(' עובד…',' is working…'):sent?t('שולחים…','Sending…'):'';
  hint.hidden=!hint.textContent
 }
 function history(r,force=false){
  const box=r.stream,tail=r.messages.at(-1);
  const key=[tail?.id,tail?.status,r.messages.length].join();
  if(!force&&r.signature===key)return;
  r.signature=key;
  const end=box.scrollHeight-box.clientHeight-box.scrollTop<75||tail?.mine;
  const frag=document.createDocumentFragment();
  if(!tail&&!r.loading){
   const intro=node('div','prIntro');
   intro.append(mark(r.k),node('h2','',label(r.k)),node('p','prHint',t('זו שיחה נפרדת. אפשר להחליף ספק דרך השם למעלה.','This is a separate chat. Tap the name above to switch providers.')));
   frag.append(intro)
  }
  for(const m of r.messages){
   const bubble=node('article',m.mine?'prBubble prMine':'prBubble');
   const {text,brief}=m.mine?split(m.text):m;
   const by=node('header','',m.mine?t('אני','You'):label(m.provider));
   by.append(node('time','',when(m.at)));bubble.append(by);
   if(brief){
    const shared=node('details','prShared'),copy=node('div','',brief);copy.dir='auto';
    shared.append(node('summary','',t('הקשר שצורף','Shared context')),copy);bubble.append(shared)
   }
   const content=node('div','prContent',text);content.dir='auto';bubble.append(content);
   if(m.mine&&m.status!=='done'){
    const status=m.status==='pending'?t('בתור ל־','Queued for ')+label(m.provider):explain(m.status==='uncertain'?'uncertain':m.error||m.status);
    bubble.append(node('small','',status))
   }
   frag.append(bubble)
  }
  box.replaceChildren(frag);
  if(end)box.scrollTop=box.scrollHeight
 }
 async function loadRoom(r){
  if((!r.saved&&!attempts.has(r.id))||room!==r||!online())return;
  const seq=++r.read;
  const out=await link.providers('thread',{room:r.id});
  if(room!==r||seq!==r.read)return;
  if(!Array.isArray(out.messages)||out.messages.some(m=>!m||!known(m.provider)||typeof m.text!=='string')){
   if(out.error==='unknown-room'&&attempts.has(r.id)){r.saved=false;r.loading=false}
   else r.error=out.error||'unavailable';
   controls(r);return
  }
  r.messages=out.messages;r.wait=out.pending&&r.messages.at(-1)?.id;r.loading=false;r.saved=true;
  if(['offline','unknown-room','unavailable','stale'].includes(r.error))r.error='';
  const a=attempts.get(r.id);
  if(a&&r.messages.some(m=>m.mine&&m.id===a.params.id))accepted(a);
  controls(r);history(r)
 }
 function accepted(a){
  const key=a.params.room;
  attempts.delete(key);
  if(drafts.get(key)?.text===a.raw)drafts.delete(key);
  if(room?.id===key){
   if(room.field.value===a.raw){room.field.value='';room.field.style.height='auto'}
   room.brief='';room.saved=true;
   if(overlay?.querySelector('.prReview'))dismiss()
  }
 }
 function reviewDelivery(r){
  const a=attempts.get(r.id);if(!a?.uncertain)return;
  const card=sheet(label(a.params.provider)),preview=node('p','prContent prReview',a.params.text);preview.dir='auto';
  const retry=btn(t('ניסיון חוזר לאותה הודעה','Retry this exact message'),'gcPrimary',()=>{
   if(attempts.get(r.id)===a&&a.uncertain&&ready(r.k)){dismiss();dispatch(r,a)}
  });
  retry.disabled=!ready(r.k);
  card.append(preview,retry,btn(t('ביטול הניסיון ללא שליחה','Discard without resending'),'prLink',()=>{
   if(attempts.get(r.id)===a){
    accepted(a);r.saved=!!roomInfo(r.id)||!!r.messages.length;r.error='';r.loading=false;controls(r)
   }
  }))
 }
 function submit(r){
  if(room!==r||r.send.disabled||r.wait||!ready(r.k))return;
  if(attempts.size>=12){r.error='busy';controls(r);return}
  dispatch(r,{params:{room:r.id,id:id(),provider:r.k,text:envelope(r)},raw:r.field.value})
 }
 async function dispatch(r,a){
  const previous=a.uncertain;
  a.uncertain=false;attempts.set(r.id,a);r.error='';r.read++;controls(r);
  const out=await link.providers('send',a.params);
  if(attempts.get(r.id)!==a)return;
  const current=room?.id===r.id?room:null;
  if(out.accepted===true){
   accepted(a);if(current)current.wait=a.params.id
  }else if(previous||!out.error||out.error==='unknown')a.uncertain=true;
  else{
   attempts.delete(r.id);
   if(current)current.error=out.error
  }
  if(current){controls(current);if(out.accepted||a.uncertain)await loadRoom(current)}
  sync()
 }
 function openRoom(key,k){
  if(deleting.has(key))return;
  const saved=!k;
  k=attempts.get(key)?.params.provider||drafts.get(key)?.k||k||roomInfo(key)?.provider;if(!known(k))return;
  leave();
  const head=show('providers'),stream=node('div','prStream'),field=node('textarea',''),bar=node('div','gcEdit');
  const change=btn(null,'prSwitch',()=>picker(r)),hint=node('small','prStatus'),context=btn(null,'prLink prContext',()=>{r.brief='';controls(r)});
  change.id='providerSwitch';change.setAttribute('aria-haspopup','dialog');
  const del=icon('trash',t('מחיקת שיחה','Delete chat'),()=>confirmOp(true,async()=>{
   if(room!==r)return;
   deleting.add(key);r.busy=true;r.read++;controls(r);
   const out=await link.providers('delete',{room:key});
   deleting.delete(key);r.busy=false;
   if(out.ok||out.error==='unknown'){
    rooms=rooms.filter(x=>x.id!==key);drafts.delete(key);
    if(room===r)home();else sync()
   }else if(room===r){
    dismiss();r.error=out.error||'unavailable';controls(r);loadRoom(r)
   }
  }));
  head.append(change,del);
  const send=icon('dispatch',t('שליחה','Send'),()=>submit(r),'pearl gcSend');
  const stop=btn(t('עצירה','Stop'),'prStop',async()=>{
   if(r.busy||!r.wait)return;
   r.busy=true;r.read++;controls(r);
   const out=await link.providers('cancel',{room:key,id:r.wait});
   if(room!==r)return;
   r.busy=false;r.error=out.error||'';controls(r);await loadRoom(r);sync()
  });
  const review=btn(t('בדיקת ההודעה','Review delivery'),'prLink prContext',()=>reviewDelivery(r));review.id='providerReview';
  const r=room={id:key,k,saved,stream,field,send,stop,change,hint,context,del,review,loading:saved,read:0,messages:[]};
  stream.id='providerHistory';stream.setAttribute('role','log');
  field.id='providerDraft';field.dir='auto';field.rows=1;field.maxLength=24000;field.value=drafts.get(key)?.text||'';
  field.placeholder=t('הודעה','Message');field.setAttribute('aria-label',field.placeholder);
  field.oninput=()=>{
   saveDraft(r);r.error='';
   field.style.height='auto';field.style.height=Math.min(130,field.scrollHeight)+'px';controls(r)
  };
  keepTypingOnSend(send,field);
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit(r)}};
  hint.setAttribute('role','status');send.id='providerSend';stop.id='providerStop';
  bar.append(field,send,stop);pane.append(stream,hint,review,context,node('div','gcRule'),bar);
  controls(r);history(r);loadRoom(r)
 }
 function changed(event){
  if(event==='removed'){
   version++;states=[];rooms=[];drafts.clear();attempts.clear();deleting.clear();notice='';
   if(visible())home();list();return
  }
  if(event==='offline'){
   version++;states=[];
   if(room){room.read++;controls(room)}else paint();
   list();return
  }
  clearTimeout(syncTimer);syncTimer=setTimeout(()=>sync(),event==='refresh'?80:0)
 }
 async function sync(force=false){
  if(!online()||document.hidden)return;
  refresh||=force;
  if(checking){again=true;return}
  checking=true;const seq=version,p=peer(),params=refresh?{refresh:true}:{};
  refresh=false;
  if(force)paint();
  try{
   const data=await link.providers('state',params);
   if(seq!==version||p!==peer())return;
   if(!Array.isArray(data.providers)||!Array.isArray(data.rooms)){
    states=[];notice=explain(data.error)
   }else{
    states=data.providers.filter(s=>s&&known(s.id));notice='';
    rooms=data.rooms.filter(r=>r&&known(r.provider)&&/^[0-9a-f]{32}$/.test(r.id)&&typeof r.title==='string').slice(0,256)
   }
  }finally{
   checking=false;
   if(seq===version&&p===peer()){
    if(room){
     controls(room);
     if(!room.busy)loadRoom(room)
    }else paint();
    list()
   }
   if(again){again=false;sync()}
  }
 }
 return {home,openRoom,changed,leave,back,contacts}
}
