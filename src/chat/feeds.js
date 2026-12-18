// Additional sources never enter the WhatsApp or demo stores. A presentation
// row refers to its original room. Only a user choice can link an email or
// Telegram address to a phone, and those links last for this session only.
window.chatFeeds=(()=>{
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 const labels={whatsapp:'WhatsApp',sms:'SMS',telegram:'Telegram',gmail:'Gmail'};
 const ids=['sms','telegram','gmail'],providers=new Map(),pending=new Map();
 const choices=new Map(),links=new Map(),drafts=new Map(),sending=new Set();
 const sms=window.GenieSms;
 let serial=0,room=null,started=false;
 window.smsReply=(id,json)=>{
  const done=pending.get(id);if(!done)return;
  pending.delete(id);
  try{done(JSON.parse(json))}catch{done({error:'invalid'})}
 };
 const driver=id=>id==='sms'?sms:window.genieProviders?.[id];
 async function ask(id,op,data={}){
  try{
   if(id!=='sms')return await driver(id).request(op,data)||{error:'missing'};
   return await new Promise(resolve=>{
    const ticket=++serial;
    pending.set(ticket,resolve);
    try{sms.request(ticket,JSON.stringify({op,...data}))}
    catch{pending.delete(ticket);resolve({error:'connection'})}
   })
  }catch{return {error:'connection'}}
 }
 const unavailable=()=>notice(l('המקור אינו זמין. יש לבדוק את החיבור.','Source unavailable. Check the connection.'));
 const phone=value=>/^\+[1-9]\d{6,14}$/.test(value)?value:'';
 const number=t=>t.wa&&!t.group&&/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(t.jid)?'+'+t.jid.split('@')[0]:t.feed==='sms'?phone(t.address):links.get(t.id);
 const destination=t=>t.wa?number(t)||t.name:t.address||t.name;
 const channel=t=>t.wa?'whatsapp':t.feed;
 const inbound=t=>t.lastInbound||0;
 const post=t=>t.wa?t.posts.at(-1):t.preview;
 function normalize(id,c){
  const address=id==='sms'?c.phone:c.address;
  if(!c.jid||typeof address!=='string'||!address&&c.canSend)return;
  const key=JSON.stringify([id,c.jid,address]);
  return {id:key,feed:id,sourceID:c.jid,name:c.name||address,address,unread:c.unread||0,canSend:c.canSend===true,
   lastInbound:c.lastInbound??(!c.mine?c.at:0),posts:[],feedLabels:labels[id],
   preview:{text:c.text,at:c.at,mine:c.mine,feed:id}}
 }
 function visibleSources(){return ids.flatMap(id=>providers.get(id)?.rows||[])}
 function groups(base){
  const groups=[],index=new Map();
  for(const t of [...base,...visibleSources()]){
   const key=number(t),group=key&&index.get(key);
   // Do not collapse separate threads on a single platform.
   if(group&&!group.some(row=>channel(row)===channel(t)))group.push(t);
   else{
    const one=[t];groups.push(one);
    if(key&&!group)index.set(key,one)
   }
  }
  return groups
 }
 function rows(wa){
  const base=wa?.live?wa.rows:[];
  if(!providers.size)return base;
  return groups(base).map(group=>{
   const t=group[0];
   if(group.length===1&&t.wa)return t;
   const latest=group.reduce((p,r)=>post(r)?.at>(p?.at||0)?post(r):p,null);
   return {...t,root:t,posts:latest?[latest]:[],unread:group.reduce((n,r)=>n+(r.unread||0),0),
    feedLabels:group.map(r=>labels[channel(r)]).join(' · '),
    feedTerms:group.flatMap(r=>[r.name,destination(r),post(r)?.text])}
  })
 }
 function decorate(){
  if(chatKind==='agents')return;
  for(const [id,state] of providers){
   if(state.before)chatRows.append(btn(l('שיחות נוספות','More chats')+' · '+labels[id],'waLoad',()=>changed(id,true)))
  }
 }
 function icon(id){
  const mark=iconEl(({sms:'bubble',whatsapp:'waPhone',telegram:'send',gmail:'feedMail'})[id],'feedMark');
  mark.dataset.source=id;mark.title=labels[id];mark.setAttribute('role','img');mark.setAttribute('aria-label',labels[id]);return mark
 }
 lineArt.feedMail='M3 5h18v14H3ZM3 5l9 8 9-8';
 function reset(){
  glass.removeAttribute('data-standalone');
  providers.clear();links.clear();choices.clear();drafts.clear();started=false;bind(null)
 }
 function start(){
  glass.toggleAttribute('data-standalone',!window.waChat.live);
  started=true;
  for(const id of ids)if(driver(id))changed(id)
 }
 function drop(id){
  const state=providers.get(id);
  if(!state)return;
  providers.delete(id);
  if(room?.members.some(t=>t.feed===id)){closeChatInfo();leaveRoom();stream.replaceChildren();draft.value=''}
  for(const t of state.rows){links.delete(t.id);drafts.delete(t.id)}
  for(const [key,c] of choices)if(c.feed===id)choices.delete(key);
  if(!active&&state.rows.length)makeList()
 }
 window.smsChanged=(enabled,contacts)=>{
  if(enabled===false||contacts===false&&providers.get('sms')?.contacts)drop('sms');
  if(enabled!==false)changed('sms')
 };
 async function changed(id,append=false){
  if(!started||!ids.includes(id)||!driver(id))return;
  const previous=providers.get(id),state={...previous,rows:previous?.rows||[]};
  providers.set(id,state);
  const current=()=>providers.get(id)===state;
  const status=await ask(id,'state');
  if(!current())return;
  if(status.error==='cancelled')return;
  state.loaded=!!status.enabled;
  if(!status.enabled){if(status.error&&state.rows.length)unavailable();drop(id);return}
  const list=append?state.rows.slice():[];
  let before=append?state.before:null;
  do{
   const data=await ask(id,'list',before?{before}:{});
   if(!current())return;
   if(data.error==='cancelled')return;
   if(!Array.isArray(data.chats)){drop(id);unavailable();return}
   for(const c of data.chats){const t=normalize(id,c);if(t)list.push(t)}
   if(before===data.before||!data.chats.length){before=null;break}
   before=data.before
  }while(before&&list.length<state.rows.length);
  Object.assign(state,{before,contacts:status.contacts,rows:[...new Map(list.map(t=>[t.id,t])).values()]});
  if(!active)makeList();
  else if(room?.members.some(t=>t.feed===id)){
   const item=room.members.find(t=>t.feed===id),next=state.rows.find(t=>t.id===item.id);
   if(!next){leaveRoom();unavailable();return}
   Object.assign(item,next);
   if(active===item)who.querySelector('strong').textContent=item.name;
   route();load(item)
  }else if(!room&&active.wa&&state.rows.some(t=>number(t)&&number(t)===number(active)))bind(active)
 }

 // Keep provider IDs and content out of WhatsApp actions, quote references,
 // receipt lookups, privacy checks and history cursors. Interleave DOM nodes
 // only, preserving mounted media and the reader's scroll anchor.
 function mixed(){return !!room?.t.wa}
 function external(){return !!active?.feed||!!room&&!room.route?.wa}
 function merge(){
  if(!room||room.t.historical)return;
  const pinned=stream.scrollHeight-stream.scrollTop-stream.clientHeight<36;
  const wa=[...stream.querySelectorAll('.post[data-wa-id]')];
  const extra=[...room.pages.values()].flatMap(page=>page.items);
  const items=extra.sort((a,b)=>a.at-b.at);
  stream.querySelectorAll('.feedEarlier').forEach(el=>el.remove());
  stream.querySelectorAll('.post[data-feed],.day:not(.waUnread)').forEach(el=>el.remove());
  let i=0;
  for(const item of items){
   while(i<wa.length&&wa[i].chatPost.at<=item.at)i++;
   let row=room.rendered.get(item);
   if(!row){
    row=addPost(item,document.createDocumentFragment(),true);
    room.rendered.set(item,row)
   }
   const next=wa[i]?.previousElementSibling?.matches('.waUnread')?wa[i].previousElementSibling:wa[i];
   stream.insertBefore(row,next||null)
  }
  let date;
  for(const row of stream.querySelectorAll('.post')){
   if(row.dataset.date!==date){
    date=row.dataset.date;
    const anchor=row.previousElementSibling?.matches('.waUnread')?row.previousElementSibling:row;
    anchor.before(node('div','day',date))
   }
   if(row.chatPost.wa){
    const stamp=row.querySelector('.stamp');
    if(stamp&&!stamp.querySelector('.feedMark'))stamp.prepend(icon('whatsapp'))
   }
  }
  for(const [t,page] of room.pages)if(page.before||page.error){
   const title=(page.error?l('ניסיון נוסף','Retry'):l('הודעות קודמות','Earlier messages'))+' · '+labels[t.feed];
   const more=btn(title,'feedEarlier',()=>{more.disabled=true;load(t,!page.error)});
   const control=stream.querySelector('.waLoad');if(control)control.after(more);else stream.prepend(more)
  }
  if(pinned)stream.scrollTop=stream.scrollHeight
 }
 async function load(t,older=false){
  const owner=room,page=owner.pages.get(t)||{items:[]},ticket=++serial;
  page.ticket=ticket;owner.pages.set(t,page);
  let before=older?page.before:null;
  let items=older?page.items:[];
  do{
   const r=await ask(t.feed,'thread',{jid:t.sourceID,...(before?{before}:{})});
   if(room!==owner||page.ticket!==ticket)return;
   if(!Array.isArray(r.messages)){page.error=true;merge();unavailable();return}
   const block=r.messages.map(p=>({at:p.at,text:p.text,mine:p.mine,feed:t.feed,key:p.id}));
   items=block.concat(items);
   if(before===r.before||!block.length){before=null;break}
   before=r.before
  }while(before&&items.length<page.items.length);
  page.error=false;page.before=before;page.items=[...new Map(items.map(p=>[p.key,p])).values()];
  for(const p of page.items)if(!p.mine)t.lastInbound=Math.max(inbound(t),p.at);
  route();merge()
 }
 const send=by('send'),badge=btn('','feedRoute',choose);
 badge.hidden=true;badge.setAttribute('aria-live','polite');by('sendForm').before(badge);
 function bind(t){
  if(t===room?.t){sync(t,t.posts,true);return}
  room=null;badge.hidden=true;badge.replaceChildren();glass.removeAttribute('data-feed-route');
  by('star').hidden=!!t?.feed;
  if(!t||!t.feed&&!t.wa||!providers.size)return;
  const members=groups(t.wa?[t]:[]).find(g=>g.some(r=>r.id===t.id));
  if(!members||members.length===1&&t.wa)return;
  if(t.feed)members[members.findIndex(r=>r.id===t.id)]=t;
  const key=number(t)||t.id;
  room={t,key,members,pages:new Map(),rendered:new WeakMap()};
  sync(t,t.posts);
  for(const item of members)if(item.feed)load(item)
 }
 function sync(t,batch,reorder=false){
  if(!room||room.t!==t)return;
  for(const p of batch)if(p.wa&&!p.mine&&!['deleted','notice','unavailable'].includes(p.kind))t.lastInbound=Math.max(inbound(t),p.at);
  route();
  if(reorder&&room.pages.size)merge()
 }
 function route(){
  const {members,key}=room,choice=choices.get(key);
  const latest=members.reduce((a,b)=>inbound(a)>=inbound(b)?a:b);
  const target=choice&&choice.at>=inbound(latest)?members.find(t=>t.id===choice.id):latest;
  if(room.route&&room.route!==target){
   if(draft.value)room.review=true;
   if(!target?.wa&&dictate)endDictation()
  }
  room.route=target;
  badge.hidden=false;
  if(!target?.wa&&room.t.compose)delete room.t.compose;
  const id=target?channel(target):'';
  const label=target?labels[id]+' · '+destination(target):l('בחירת יעד','Choose destination');
  if(badge.textContent!==label){
   badge.replaceChildren(...(id?[icon(id)]:[]),node('bdi','',label),iconEl('findDown'));
   badge.title=l('בחירת מקור לשליחה','Choose sending platform');
   send.setAttribute('aria-label',l('שליחה','Send')+' · '+label)
  }
  if(glass.dataset.feedRoute!==id)glass.dataset.feedRoute=id;
  if(target&&!target.wa&&replyTarget)room.review=true
 }
 function initialDraft(t){
  if(!room||room.t!==t)return;
  return room.route?.wa?t.draft||'':drafts.get(room.route?.id)||''
 }
 function keepDraft(t){
  if(!room||room.t!==t)return !!t.feed;
  if(room.submission&&draft.value!==room.submission.value)room.submission.edited=true;
  if(room.review){
   if(draft.value)return true;
   room.review=false
  }
  if(room.route?.wa)return false;
  if(room.route)drafts.set(room.route.id,draft.value);
  return true
 }
 function panel(title,back=closeChatInfo){
  hideMenu();hideEmojis();document.activeElement?.blur();
  const body=node('div','infoBody scroll feedPanel'),bar=node('div','infoBar');
  const close=dockBtn('next',l('חזרה','Back'),back,'next');
  bar.append(close,node('h2','',title));
  chatInfo.back=back;chatInfo.setAttribute('aria-label',title);
  by('room').inert=by('inbox').inert=true;
  chatInfo.replaceChildren(bar,body);chatInfo.hidden=false;close.focus({preventScroll:true});
  return body
 }
 function option(body,id,title,detail,fn){
  const key=btn('','feedItem',e=>{
   if(e.isTrusted&&body.isConnected)fn?.(key)
  }),label=node('span');
  key.disabled=!fn;
  if(id){key.dataset.provider=id;key.append(icon(id))}
  label.append(node('bdi','',title),node('bdi','',detail));key.append(label);body.append(key);return key
 }
 async function sources(){
  if(!started&&ids.some(driver)){
   window.chatFeeds.start();selectChatKind('people');setMode('inbox')
  }
  const body=panel(l('מקורות הודעות','Message sources'));
  const wa=window.waChat;
  option(body,'whatsapp','WhatsApp',wa.live?l('מחובר','Connected'):l('המשך עם WhatsApp','Continue with WhatsApp'),wa.live?null:()=>{
   closeChatInfo();wa.menuItems()[0]?.[2]()
  });
  const missing=l('לא זמין במכשיר זה','Unavailable on this device');
  const status=sms?await ask('sms','state'):{};
  if(!body.isConnected)return;
  const editSMS=op=>async button=>{
   button.disabled=true;
   const result=await ask('sms',op);
   if(result.error&&result.error!=='cancelled')notice(l('יש לבדוק את הרשאות ההודעות','Check your messaging permissions'));
   if(op==='disable'&&!result.error)drop('sms');else changed('sms');
   if(body.isConnected)sources()
  };
  option(body,'sms','SMS',!sms?missing:status.enabled?l('מחובר · ניתוק','Connected · Disconnect'):l('חיבור הודעות מהמכשיר','Connect device messages'),
   sms&&editSMS(status.enabled?'disable':'enable'));
  if(status.enabled)option(body,null,l('שמות מאנשי הקשר','Phone contact names'),status.contacts?l('הפסקת השימוש בשמות','Stop using contact names'):l('שימוש בשמות מהמכשיר','Use names from this device'),editSMS('contacts'));
  for(const id of ids.slice(1)){
   const adapter=driver(id);
   option(body,id,labels[id],!adapter?.open?missing:(adapter.paired?.()||providers.get(id)?.loaded)?l('ניהול החיבור','Manage connection'):l('חיבור חשבון','Connect account'),adapter?.open&&(()=>{
    closeChatInfo();adapter.open()
   }))
  }
  body.append(node('p','',l('שיחות עם אותו מספר בינלאומי מופיעות יחד. לצורך בחירה ידנית של היעד, יש ללחוץ לחיצה ארוכה על שליחה.','Chats with the same international number appear together. Hold Send to choose a destination.')))
 }
 function changeLink(item,numberToLink){
  const owner=room;
  const body=panel(numberToLink?l('קישור לאיש קשר','Link to contact'):l('הפרדת שיחות','Separate chats'),choose);
  body.append(node('p','',labels[item.feed]+' · '+item.address),node('p','',numberToLink||number(item)),
   node('p','',l('השינוי חל עד לסיום ההפעלה. הודעות לא יועברו בין החשבונות.','This change lasts for this session. Messages stay in their original accounts.')));
  option(body,null,numberToLink?l('זה אותו אדם · קישור','Same person · Link'):l('הפרדה','Separate'),'',()=>{
   if(room!==owner)return;
   choices.delete(owner.key);choices.delete(numberToLink);
   if(numberToLink)links.set(item.id,numberToLink);else links.delete(item.id);
   closeChatInfo();leaveRoom()
  })
 }
 function chooseLink(item){
  const body=panel(l('בחירת איש קשר','Choose a contact'),choose);
  const contacts=groups(window.waChat.rows).filter(g=>number(g[0])&&g.some(t=>t.wa||t.feed==='sms')&&!g.some(t=>t.feed===item.feed));
  for(const [t] of contacts)option(body,channel(t),t.name,number(t),()=>changeLink(item,number(t)));
  if(!contacts.length)body.append(node('p','',l('אין שיחות טלפון מתאימות','No eligible phone chats')))
 }
 function choose(){
  if(!room||voiceNote||dictate?.on)return;
  if(dictate)endDictation();
  const owner=room,body=panel(l('בחירת יעד','Choose destination'));
  body.append(node('p','',l('התשובה תישלח דרך המקור שנבחר או המקור שממנו התקבלה הודעה, לפי המאוחר מביניהם.','Replies use your latest choice or the last incoming message, whichever is newer.')));
  for(const t of room.members){
   const id=channel(t),blocked=t.feed&&!t.canSend||replyTarget&&!t.wa;
   const key=option(body,id,labels[id],destination(t)+(blocked?' · '+l('קריאה בלבד','Read only'):''),!blocked&&(()=>{
    if(room!==owner||!t.wa&&!t.canSend)return;
    choices.set(room.key,{id:t.id,at:Math.max(Date.now(),...room.members.map(inbound)),feed:id});
    closeChatInfo();route();room.review=false;
    if(!draft.value)draft.value=initialDraft(room.t);
    updateDraft();draft.focus({preventScroll:true})
   }));
   key.setAttribute('aria-pressed',room.route===t)
  }
  for(const t of room.members)if(t.feed&&t.feed!=='sms'&&t.address){
   const linked=links.has(t.id);
   option(body,null,linked?l('הפרדת השיחה','Separate chat'):l('קישור לאיש קשר','Link to contact'),labels[t.feed]+' · '+t.address,()=>linked?changeLink(t,null):chooseLink(t))
  }
 }
 let hold,suppress=false;
 function cancel(){clearTimeout(hold);hold=null}
 send.addEventListener('pointerdown',e=>{
  cancel();suppress=false;
  if(!room||!e.isPrimary||e.button!==0)return;
  const owner=room;
  hold=setTimeout(()=>{if(owner===room){suppress=true;choose()}},480)
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])send.addEventListener(type,cancel);
 send.addEventListener('contextmenu',e=>{
  if(!room)return;
  e.preventDefault();cancel();suppress=true;if(chatInfo.hidden)choose()
 });
 send.addEventListener('click',e=>{
  if(suppress){suppress=false;e.preventDefault();e.stopImmediatePropagation()}
 },true);
 function submit(t,text,reply){
  if(!room||room.t!==t)return !!t.feed;
  if(!chatInfo.hidden||room.submission)return true;
  const target=room.route;
  if(!target||room.review||reply&&!target.wa){choose();return true}
  if(target.wa)return false;
  if(!target.canSend){notice(l('יעד לקריאה בלבד','Read-only destination'));return true}
  if(!text||dictate?.on||previewURL)return true;
  if(target.feed==='sms'){
   if(text.length>1600)notice(l('ניתן לשלוח עד 1,600 תווים','SMS supports up to 1,600 characters'));
   else dispatch(room,target,text);
   return true
  }
  if(text.length>4096){notice(l('ניתן לשלוח עד 4,096 תווים','Messages can contain up to 4,096 characters'));return true}
  const owner=room,body=panel(l('אישור שליחה','Review message'));
  body.append(node('p','',labels[target.feed]+' · '+target.address),node('p','feedReview',text));
  option(body,target.feed,l('שליחה','Send'),target.address,()=>{
   closeChatInfo();
   if(owner===room&&target===room.route&&!room.review&&target.canSend&&text===draft.value.trim())dispatch(owner,target,text)
  });
  return true
 }
 async function dispatch(owner,t,text){
  if(sending.has(t.id)||!providers.get(t.feed)?.rows.some(row=>row.id===t.id&&row.canSend))return unavailable();
  const attempt=owner.submission={value:draft.value};
  sending.add(t.id);
  const result=await ask(t.feed,'send',t.feed==='sms'?{jid:t.sourceID,phone:t.address,text}:{jid:t.sourceID,address:t.address,text,confirmed:true});
  sending.delete(t.id);owner.submission=null;
  if(!result.sent||result.error){
   if(owner===room&&result.error!=='cancelled')notice(['partial','uncertain','unknown','connection','send_unconfirmed'].includes(result.error)?
    l('לא ברור אם ההודעה נשלחה. יש לבדוק לפני ניסיון נוסף.','Delivery uncertain. Check before retrying.'):
    l('ההודעה לא נשלחה. הטיוטה נשמרה.','Message not sent. Draft kept.'));
   return
  }
  if(room===owner&&room.route===t&&!attempt.edited&&draft.value===attempt.value){
   draft.value='';updateDraft();hideEmojis()
  }
  changed(t.feed)
 }
 return {get standalone(){return started&&!window.waChat?.live},get available(){return ids.some(driver)},start,reset,rows,decorate,changed,icon,sources,choose,bind,sync,mixed,external,initialDraft,keepDraft,submit}
})();
