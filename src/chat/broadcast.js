// Private capabilities installed by the corresponding chat adapters. No
// route or draft is selected by opening a SuperList or preparing a preview.
let broadcastHistory,broadcastWA,broadcastFeed,reserveBroadcastTelegram;
const smartBroadcast=(()=>{
 const l=inboxLabel,B=broadcastText,store='genie.broadcast.profiles.v1';
 const reserveDirect=window.genieDirect?.takeBroadcast?.();
 const group=t=>!!(t.group||t.jid?.endsWith('@g.us'));
 const available=t=>!t.broadcast&&!t.agent&&!t.lab&&!t.peer&&!t.providerRoom&&!t.personal&&!t.pending&&
  (t.wa?!!(t.archiveOwner&&t.jid&&/@(s\.whatsapp\.net|lid|g\.us)$/.test(t.jid)):
   t.direct?!!reserveDirect:t.feed?!!(t.canSend&&t.sourceID&&t.address&&(t.account||['sms','gmail'].includes(t.feed))):false);
 const routes=t=>(t.mainMembers||t.archiveMembers||[t.root||t]).filter(available);
 const routeKey=t=>JSON.stringify([inboxMain.key(t),t.address||'',t.identityPhone||'',group(t)]);
 const label=t=>t.direct?'Genie Direct':window.sourceStrip.label(inboxMain.source(t));
 const option=(v,text)=>{const o=node('option','',text);o.value=v;return o};
 function picker(title,values,value,change){
  const field=node('label','castField'),el=node('select');
  for(const [v,text] of values)el.append(option(v,text));
  el.value=value;el.onchange=()=>change(el.value);field.append(node('span','',title),el);return field
 }
 function field(title,value,change,large=false){
  const box=node('label','castField'),el=node(large?'textarea':'input');
  el.value=value;el.dir='auto';el.maxLength=large?4096:60;
  if(large)el.rows=3;
  el.oninput=()=>change(el.value);
  box.append(node('span','',title),el);return box
 }
 function profiles(){
  try{return new Map(JSON.parse(localStorage.getItem(store)||'[]'))}catch{return new Map()}
 }
 function save(key,p){
  try{
   const map=profiles();
   if(p)map.set(key,{name:p.name,form:p.form,style:p.style,history:p.history==='always'});
   else map.delete(key);
   if(map.size)localStorage.setItem(store,JSON.stringify([...map]));else localStorage.removeItem(store);
   return true
  }catch{return false}
 }
 function clear(){try{localStorage.removeItem(store)}catch{}}
 const current=()=>!document.hidden&&!active&&!chatInfo.hidden;
 const privateMode=()=>!!window.geniePrivacy?.incognito();
 const limit=t=>t.feed==='sms'?1600:t.direct?2000:4096;
 function open({items,head,body,tools,prev,title,exit}){
  const forms=B.forms.map((v,i)=>[v,[l('ניטרלי','Neutral · they'),l('את','Feminine · she'),l('אתה','Masculine · he'),l('אתם','Plural · mixed'),l('אתן','Plural · feminine')][i]]);
  const styles=B.styles.map((v,i)=>[v,[l('טבעי','Natural'),l('חם','Warm'),l('רשמי','Formal'),l('קצר','Concise')][i]]);
  const saved=profiles(),seen=new Set(),entries=[];
  let hidden=0;
  for(const row of items()){
   const choices=routes(row).filter(t=>!seen.has(routeKey(t)));
   if(!choices.length){hidden++;continue}
   for(const t of choices)seen.add(routeKey(t));
   const e={row,name:row.name,choices:choices.map(t=>({key:routeKey(t),label:label(t),name:t.name})),selected:!group(choices[0])};
   choose(e,0);entries.push(e)
  }
  function choose(e,index){
   e.index=index;
   const choice=e.choices[index],p=saved.get(choice.key);
   const r=routes(e.row).find(t=>routeKey(t)===choice.key);
   e.key=choice.key;e.group=group(r);e.max=limit(r);
   e.profile={name:typeof p?.name==='string'?B.clean(p.name):e.group?'':B.first(e.name),
    style:B.styles.includes(p?.style)?p.style:'auto',form:B.forms.includes(p?.form)?p.form:e.group?'mixed':'neutral',
    history:!e.group&&p?.history===true?'always':'off'};
   e.remember=!!p;e.hints=null
  }
  // Re-resolve even when list sync replaces a row under the same title.
  // Never silently switch to another route on send or context lookup.
  let destinations;
  function lookup(){
   if(destinations)return destinations;
   const live=new Map();
   for(const row of items())for(const t of routes(row))live.set(routeKey(t),{t,name:row.name});
   return destinations=e=>{
    const hit=live.get(e.key);
    if(hit?.name===e.name&&hit.t.name===e.choices[e.index].name)return hit.t
   }
  }
  const editor=node('div','superContent castPanel'),foot=node('div','castFoot');
  const status=node('small','castStatus'),action=btn('','castAction',advance);
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  foot.append(status,action);
  const sheet=chatInfo;
  title.textContent=l('תפוצה חכמה','Smart broadcast');sheet.setAttribute('aria-label',title.textContent);
  head.replaceChildren(prev,title);tools.hidden=true;
  body.replaceChildren(editor);sheet.append(foot);
  const here=()=>current()&&editor.isConnected&&foot.isConnected;
  const selected=()=>entries.filter(e=>e.selected);
  const showName=e=>e.name.length>26?Array.from(e.name).slice(0,24).join('')+'…':e.name;
  let step='write',text='',variant={},generation=0,plan=[],busy=false,stopped=false;
  const off=l('כבוי','Off'),once=l('רק הפעם','This time'),always=l('תמיד בשיחה זו','Always for this chat');
  const hint=msg=>node('p','superHint',msg);
  const section=msg=>node('h3','superSection',msg);
  function summary(e){
   const row=node('div','castSummary'),details=node('div','superText');
   details.append(node('bdi','',e.name),node('small','',e.choices[e.index].label+
    (e.group?' · '+l('קבוצה','Group'):'')+
    (e.profile.form==='neutral'?'':' · '+forms.find(([v])=>v===e.profile.form)[1])+(e.profile.history!=='off'&&!privateMode()?' · '+l('עם הקשר','With context'):'')));
   const route=routes(e.row).find(t=>routeKey(t)===e.key);
   if(route&&['sms','gmail'].includes(route.feed))details.append(node('bdi','castAddress',route.address));
   row.append(avatar(e.row,true),details);return row
  }
  function profile(e){
   const details=node('details','castCard'),top=node('summary'),row=summary(e);
   const select=node('input');select.type='checkbox';select.checked=e.selected;
   select.setAttribute('aria-label',e.name);
   select.onclick=ev=>ev.stopPropagation();
   select.onchange=()=>{e.selected=select.checked;count()};
   row.prepend(select);row.append(iconEl('next','superArrow'));
   top.append(row);details.append(top);
   details.ontoggle=()=>{if(details.open&&!details.querySelector('.castEdit'))edit()};
   function edit(){
    const p=e.profile,panel=node('div','castEdit');
    function refresh(){
     const fresh=summary(e);
     row.querySelector('.superText').replaceWith(fresh.querySelector('.superText'));
     count()
    }
    function persist(){
     if(e.remember){
      if(!save(e.key,p)){failure();return}
      saved.set(e.key,{...p,history:p.history==='always'})
     }
     refresh()
    }
    function failure(){
     status.textContent=l('השמירה נכשלה במכשיר','Couldn’t save preferences on this device');
     e.remember=false;if(p.history==='always')p.history='off';edit()
    }
    if(e.choices.length>1)panel.append(picker(l('שליחה דרך','Send via'),e.choices.map((v,i)=>[String(i),v.label]),String(e.index),v=>{
     choose(e,Number(v));refresh();edit()
    }));
    panel.append(field(l('שם לפנייה','Preferred name'),p.name,v=>{p.name=v;persist()}),
     picker(l('לשון פנייה','Address as'),forms,p.form,v=>{p.form=v;persist()}),
     picker(l('סגנון','Style'),styles,p.style,v=>{p.style=v;persist()}));
    if(!e.group&&!privateMode())panel.append(picker(l('הקשר מהשיחה','Use chat context'),[['off',off],['once',once],['always',always]],p.history,v=>{
     p.history=v;if(v==='always')e.remember=true;persist();edit()
    }));
    const remember=node('label','castRemember'),check=node('input');check.type='checkbox';check.checked=e.remember;
    check.onchange=()=>{
     e.remember=check.checked;
     if(!e.remember){
      if(!save(e.key,null)){failure();return}
      saved.delete(e.key);
      if(p.history==='always')p.history='off'
     }
     persist();edit()
    };
    remember.append(check,node('span','',l('שמירת ההעדפות במכשיר לערוץ הזה','Remember preferences for this route on this device')));
    panel.append(remember);
    details.querySelector('.castEdit')?.remove();details.append(panel)
   }
   return details
  }
  let total,toggle;
  function count(){
   const list=selected(),n=list.length;
   total.textContent=l('נבחרו '+n+' מתוך '+entries.length,n+' of '+entries.length+' selected');
   toggle.textContent=n===entries.length?l('ביטול בחירה','Clear all'):l('בחירה בהכול','Select all');
   action.textContent=l('תצוגה מקדימה','Review')+' · '+n;
   action.disabled=!n||!text.trim();
   const withContext=privateMode()?0:list.filter(e=>e.profile.history!=='off').length;
   status.textContent=withContext?l('הקשר מ־'+withContext+' שיחות','Using context from '+withContext+' chats'):l('ללא היסטוריית שיחות','Chat history off')
  }
  function page(list,render,target){
   let offset=0;
   const more=btn(l('עוד','Show more'),'superMore',add);
   function add(){
    more.remove();
    for(const e of list.slice(offset,offset+30))target.append(render(e));
    offset+=30;if(offset<list.length)target.append(more)
   }
   add();
   if(render===preview)revealNext=e=>{while(!e.state&&offset<list.length)add()}
  }
  function write(){
   ++generation;step='write';plan=[];busy=false;
   for(const e of entries){e.hints=null;e.state=null;e.message=''}
   const intro=hint(l('לכל שיחה תישלח הודעה נפרדת. לחיצה על שם מאפשרת להתאים את הפנייה והסגנון.','Each chat gets a separate message. Tap a name to set how you address them and choose a style.'));
   const message=field(l('הודעה משותפת','Message for everyone'),text,v=>{text=v;count()},true);
   const input=message.querySelector('textarea');
   input.placeholder=l('למשל, תוכל להגיע מחר?','For example, can you join us tomorrow?');
   const advanced=node('details','castCard'),more=node('summary','',l('התאמת הנוסח','Customize wording'));
   advanced.append(more,hint(l('השם נוסף אוטומטית. למיקום אחר השתמשו ב־{name}. פניות נפוצות מותאמות אוטומטית, למשל ״תוכל להגיע״. אפשר לקבוע נוסח מדויק לכל לשון פנייה.','Names are added automatically. Place {name} anywhere or use {subject}, {object} and {possessive}. Common Hebrew phrases adapt automatically. Override any form below.')));
   for(const [v,name] of forms)advanced.append(field(name,variant[v]||'',s=>{variant[v]=s},true));
   editor.replaceChildren(intro,message,advanced);
   const info=hint(privateMode()?l('במצב פרטי ההקשר כבוי.','Context is off in Incognito.'):
    l('רק באישור שלך, ג׳יני מזהה במכשיר סגנון ונושא מהודעות אחרונות בכל שיחה אישית. בלי ציטוטים או העברה לשירות חיצוני.','With your permission, Genie checks recent text in each private chat for tone and topic on this device. No quotes or external processing.'));
   editor.append(info);
   const people=node('div','castList'),bar=node('div','castTop');
   if(!privateMode()&&entries.some(e=>!e.group)){
    const choices=node('div','castOptions');
    for(const [value,caption] of [['once',l('הקשר לנבחרים רק הפעם','Use context once for selected chats')],['off',l('ללא הקשר','No context')]]){
     choices.append(btn(caption,'castLink',()=>{
      for(const e of selected())if(!e.group){
       // A one-off override never alters a saved opt-in.
       e.profile.history=value
      }
      fill()
     }))
    }
    editor.append(choices)
   }
   total=section('');toggle=btn('','castLink',()=>{
    const on=selected().length!==entries.length;
    for(const e of entries)e.selected=on;fill()
   });
   bar.append(total,toggle);editor.append(bar,people);
   function fill(){people.replaceChildren();page(entries,profile,people);count()}
   fill();
   if(hidden)editor.append(hint(l(hidden+' שיחות לא זמינות לשליחה',hidden+' chats unavailable for broadcast')));
   body.scrollTop=0;prev.focus({preventScroll:true})
  }
  function preview(e){
   const card=node('div','castCard'),top=summary(e),state=node('small','castState');
   const output=field(l('הודעה אישית','Personal message'),e.message,v=>{
    e.message=v;check()
   },true);
   const input=output.querySelector('textarea');
   input.maxLength=Math.max(4096,e.message.length);input.readOnly=step==='results';
   input.setAttribute('aria-label',e.name);
   e.state=state;
   card.append(top,output,state);
   if(e.hints)card.append(node('small','castFeedback',e.hints.topic||e.hints.style?
    l('הותאם לפי השיחה','Adapted from chat'):l('לא נמצאה התאמה בהקשר','No matching context')));
   if(step==='results')showState(e);else validate(e);
   return card
  }
  function validate(e){
   const valid=e.message.trim()&&e.message.trim().length<=e.max;
   if(e.state)e.state.textContent=valid?'':l('נדרשת הודעה עד '+e.max+' תווים','Enter a message up to '+e.max+' characters');
   return !!valid
  }
  const review=async()=>{
   const list=selected(),token=++generation;
   const live=lookup();
   if(!list.every(live)){status.textContent=stale();return}
   step='loading';action.disabled=true;
   status.textContent=l('מכינים את ההודעות…','Preparing messages…');
   const wanted=list.filter(e=>!e.group&&!privateMode()&&e.profile.history!=='off');
   const ready=()=>token===generation&&here();
   editor.inert=true;
   // Bounded local reads, never a network history fetch for other feeds.
   let index=0;
   async function prepare(){
    while(index<wanted.length&&ready()&&!privateMode()){
     const e=wanted[index++],t=lookup()(e);
     if(!t||routeKey(t)!==e.key)continue;
     try{
      const posts=t.wa?await broadcastHistory(t):t.direct?t.posts:[t.preview];
      if(ready()&&!privateMode())e.hints=B.hints(posts)
     }catch{}
    }
   }
   if(wanted.length)await Promise.all([prepare(),prepare()]);
   if(token!==generation||!editor.isConnected)return;
   editor.inert=false;
   if(!ready()||wanted.length&&privateMode()){write();return}
   plan=list;step='review';
   for(const e of list){
    const custom=variant[e.profile.form]?.trim();
    e.message=B.render(custom||text,e.profile,e.hints||{},!custom);
    e.result='';e.state=null
   }
   editor.replaceChildren(hint(l('בדקו את ההודעות וערכו כל אחת בנפרד. חזרה לכתיבה תיצור אותן מחדש.','Check each message and edit it here. Going back regenerates all previews.')));
   page(list,preview,editor);body.scrollTop=0;check()
  };
  const stale=()=>l('הרשימה או החשבון השתנו. יש לפתוח את התפוצה מחדש.','List or account changed. Reopen this broadcast.');
  function bulk(t){
   if(t.wa)return bindWhatsAppTap?.broadcast;
   if(t.direct)return reserveDirect;
   if(t.feed==='telegram'&&t.telegramMedia)return reserveBroadcastTelegram
  }
  function check(){
   const live=lookup(),bad=plan.filter(e=>!validate(e));
   const missing=plan.some(e=>!live(e));
   const all=!missing&&plan.every(e=>bulk(live(e)));
   action.disabled=busy||missing||!!bad.length||!plan.length;
   status.textContent=missing?stale():bad.length?l('יש לתקן '+bad.length+' הודעות',bad.length+' messages need edits'):
    all?l('שליחה נפרדת לכל שיחה','Separate messages'):l('נדרשת לחיצה לכל שיחה','One tap per chat');
   action.textContent=all?l('שליחה לכולם','Send all')+' · '+plan.length:l('שליחה אל ','Send to ')+showName(plan[0])
  }
  function showState(e){
   if(!e.state)return;
   e.state.dataset.result=e.result;
   e.state.textContent=({sent:l('נשלח','Sent'),queued:l('בתור לשליחה','Queued'),pending:l('בשליחה…','Sending…'),
    failed:l('לא נשלח','Not sent'),unknown:l('המצב לא ידוע · בדקו בשיחה','Uncertain · check the chat'),
    changed:l('היעד השתנה · לא נשלח','Destination changed · skipped')})[e.result]||''
  }
  let revealNext;
  function progress(){
   const next=plan.find(e=>!e.result);
   const sent=plan.filter(e=>e.result==='sent').length,queued=plan.filter(e=>e.result==='queued').length;
   const other=plan.filter(e=>e.result&&e.result!=='pending').length-sent-queued;
   status.textContent=[l('נשלחו ','Sent ')+sent+'/'+plan.length,queued?l('בתור ','Queued ')+queued:'',other?l('לבדיקה ','Check ')+other:''].filter(Boolean).join(' · ');
   action.textContent=busy?l('בשליחה…','Sending…'):next?l('שליחה אל ','Send to ')+showName(next):l('סיום','Done');
   action.disabled=busy;
   if(next&&!busy){
    revealNext(next);
    next.state.closest('.castCard').scrollIntoView({block:'nearest'})
   }
  }
  async function sendPlan(event){
   const live=lookup(),left=plan.filter(e=>!e.result);
   if(!left.length)return exit();
   if(left.some(e=>!live(e)||!validate(e)||e.hints&&privateMode())){status.textContent=stale();return}
   const all=step==='review'&&left.every(e=>bulk(live(e)));
   const targets=all?left:left.slice(0,1),requests=new Map(),grants=new Map();
   for(const e of targets){
    const t=live(e),bind=bulk(t);
    if(!bind)continue;
    if(!requests.has(bind))requests.set(bind,[]);
    requests.get(bind).push({e,jid:t.jid||t.sourceID,name:t.name,id:t.id,account:t.account,address:t.address,text:e.message.trim()})
   }
   for(const [bind,list] of requests){
    const allowed=bind(event,list);
    if(!allowed){status.textContent=stale();return}
    list.forEach(({e},i)=>grants.set(e,allowed[i]))
   }
   step='results';busy=true;stopped=false;
   editor.querySelectorAll('textarea').forEach(el=>{el.readOnly=true});
   const stop=()=>{stopped=true};
   const cancel=btn(l('עצירה','Stop'),'castLink',stop);
   if(all&&targets.length>1)head.append(cancel);
   document.addEventListener('visibilitychange',stop);
   try{
    for(const e of targets){
     if(!here()||stopped)break;
     const t=lookup()(e);
     if(!t||e.hints&&privateMode()){e.result='changed';showState(e);break}
     e.result='pending';showState(e);progress();
     try{
      const result=t.wa?await broadcastWA(t,e.message.trim(),grants.get(e)):
       t.direct?await grants.get(e)():await broadcastFeed(t,e.message.trim(),grants.get(e));
      e.result=result?.sent&&!result.error?'sent':result?.queued?'queued':
       ['changed','cancelled','storage','unavailable','invalid'].includes(result?.error)?'failed':'unknown'
     }catch{e.result='unknown'}
     showState(e);
     if(e.result==='unknown'||e.result==='failed')break
    }
   }finally{
    document.removeEventListener('visibilitychange',stop);
    cancel.remove();busy=false;
    if(editor.isConnected)progress()
   }
  }
  function advance(event){
   if(!event.isTrusted||busy||action.disabled||!here())return;
   if(step==='write')review();
   else if(step!=='loading')sendPlan(event)
  }
  write();
  return {back(){
   if(busy){stopped=true;return}
   if(step==='review'||step==='loading'){editor.inert=false;write()}
   else exit()
  },update(){destinations=null;if(step==='review')check()}}
 }
 return {open,clear,available:t=>routes(t).length>0}
})();
