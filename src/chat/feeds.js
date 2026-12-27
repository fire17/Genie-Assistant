// Private to the bundled chat. Only the Android Telegram adapter installs
// the reservation function. No grant travels on a public provider request.
let beginTelegramUpload,reserveTelegramMedia;
// Additional sources never enter the WhatsApp or demo stores. A presentation
// row refers to its original room. Only an exact international number or
// an explicit session link can associate accounts. Never route by name.
window.chatFeeds=(()=>{
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 const labels={agents:'Agents',whatsapp:'WhatsApp',genie:'Genie',sms:'SMS',telegram:'Telegram',gmail:'Gmail',github:'GitHub',messenger:'Messenger',instagram:'Instagram'};
 const metaIDs=['messenger','instagram'],isMeta=id=>metaIDs.includes(id);
 const ids=['sms','telegram','gmail',...metaIDs],providers=new Map(),pending=new Map();
 FEED_HISTORY
 const recent=createFeedHistory();
 GITHUB_PM
 const github=(!window.GenieHost||window.GenieHost.chatTask?.()===true)?githubPM(()=>changed('github')):null;
 ids.push('github');
 const choices=new Map(),links=new Map(),drafts=new Map();
 // Memory only. Never mix local IDs into provider pages, cursors, reply
 // targets or receipt lookups. An entry holds no DOM or room references.
 const outbox=new Set();
 const sending=id=>[...outbox].some(r=>r.id===id&&r.post.outgoingState==='pending');
 function retire(item){
  clearTimeout(item.timer);
  return outbox.delete(item)
 }
 function forgetOutgoing(feed,id){
  for(const r of outbox)if((!feed||r.post.feed===feed)&&(!id||r.id===id))retire(r)
 }
 function inRoom(item){
  return room?.scope===item.scope&&room?.members.some(t=>t.id===item.id&&t.account===item.account)
 }
 function expire(item){
  if(retire(item)&&inRoom(item))merge()
 }
 // A draft awaiting a destination belongs to the room, never to the latest
 // inbound channel. Retain only text and identities, never a room or its DOM.
 const reviews=new Map();
 // The token rotates with the linked account. Standalone sources have no
 // WhatsApp session and still require the exact provider account and ID.
 const scope=()=>window.waChat.live?window.waChat.draftScope:true;
 const revision=r=>({value:draft.value,at:Date.now(),scope:r.scope,feed:r.route?.feed,account:r.route?.account});
 const telegramDrafts=createTelegramDrafts({
  ask,scope,drafts,lookup:id=>providers.get('telegram')?.rows.find(t=>t.id===id),
  editor(t,previous,next){
   if(!room||room.scope!==scope()||room.review||room.submission||room.route?.id!==t.id||
      room.route.account!==t.account||room.route.identityPhone!==t.identityPhone||draft.value!==(previous?.value||'')||replyTarget)return;
   room.draft=next;draft.value=next?.value||'';
   sizeMessageDraft();chatControls.syncRoom()
  }
 });
 // Scope the projection just like the composer. Hidden routes and drafts
 // retained during handoff to another account never contribute a preview.
 function projectDraft(group,root){
  let draftAt=0,draftSentAt=0,draftFeed,preview='';
  for(const t of group){
   const local=t.feed&&drafts.get(t.id);
   const saved=local?.scope&&local.scope===scope()&&local.account===t.account?local:null;
   const text=t.wa?t.draft||t.draftPreview:saved?.value;
   const at=t.wa?t.draftAt:saved?.at;
   if(text&&(!preview||at>draftAt)){preview=text;draftAt=at||0;draftFeed=channel(t)}
   draftSentAt=Math.max(draftSentAt,t.draftSentAt||0)
  }
  const parked=reviews.get(root.id);
  if(parked?.scope===scope()&&parked?.draft?.value&&parked.members.length===group.length&&
     parked.members.every(m=>group.some(t=>m.id===t.id&&m.account===t.account))){
   preview=parked.draft.value;draftAt=parked.draft.at;draftFeed=undefined
  }
  return {draft:'',draftPreview:preview,draftAt,draftSentAt,draftFeed}
 }
 function forgetReviews(feed,id){
  for(const [key,r] of reviews)if(r.members.some(m=>m.feed===feed&&(!id||id===m.id)))reviews.delete(key)
 }
 function parkReview(r){
  if(!r?.draft?.value||r.needsChoice||!r.scope||r.scope!==scope())return;
  if(reviews.size>=24)reviews.delete(reviews.keys().next().value);
  const members=r.members.map(({id,feed,account})=>({id,feed,account}));
  reviews.set(r.t.id,{scope:r.scope,members,draft:r.draft})
 }
 const sms=window.GenieSms;
 let serial=0,room=null,started=false;
 window.smsReply=(id,json)=>{
  const done=pending.get(id);if(!done)return;
  pending.delete(id);
  try{done(JSON.parse(json))}catch{done({error:'invalid'})}
 };
 const driver=id=>id==='github'?github:id==='sms'?sms:isMeta(id)?meta?.drivers[id]:window.genieProviders?.[id];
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
 const unifiedKey='genie.inbox.unified.v1';
 let unified=localRead(unifiedKey,true)!==false;
 function setUnified(value){
  if(active||unified===value)return;
  unified=value;
  try{localStorage.setItem(unifiedKey,JSON.stringify(value))}catch{
   notice(l('הבחירה נשמרה להפעלה זו בלבד','Choice saved for this session only'))
  }
  makeList()
 }
 const phone=value=>typeof value==='string'&&/^\+[1-9]\d{6,14}$/.test(value)?value:'';
 function number(t){
  if(t.group||t.broadcast)return '';
  if(t.wa)return /^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(t.jid)?'+'+t.jid.split('@')[0]:
   /^\d+@lid$/.test(t.jid)?phone(t.identityPhone):'';
  if(t.feed==='sms')return phone(t.address);
  const link=links.get(t.id);
  if(link&&link.account===t.account)return link.phone;
  return t.feed==='telegram'?phone(t.identityPhone):''
 }
 // A local Android aggregate can connect several exact E.164 endpoints.
 // The compact index never holds profile fields or escapes this session.
 function compactCard(raw,n){
  if(!n||!Array.isArray(raw?.phones))return;
  const lines=new Map();
  for(const entry of raw.phones){
   const num=phone(entry?.number);
   if(!num||lines.has(num))continue;
   lines.set(num,{number:num,label:String(entry.label||'').slice(0,60),primary:entry.primary===true})
  }
  if(!lines.has(n))return;
  const phones=[...lines.values()].sort((a,b)=>Number(b.primary)-Number(a.primary)||a.number.localeCompare(b.number));
  return {name:String(raw.name||'').slice(0,180),phones,key:phones.map(line=>line.number).sort().join('|')}
 }
 function indexCards(rows){
  const index=new Map(),ambiguous=new Set();
  // Reject the whole overlap. Never infer A ↔ C via a shared number B.
  for(const t of rows){
   const card=t.contact;
   if(!card)continue;
   for(const line of card.phones){
    const previous=index.get(line.number);
    if(previous&&previous.key!==card.key){ambiguous.add(previous.key);ambiguous.add(card.key)}
    index.set(line.number,card)
   }
  }
  for(const [n,card] of index)if(ambiguous.has(card.key))index.delete(n);
  return index
 }
 const cardFor=t=>t&&providers.get('sms')?.cards?.get(number(t));
 const roomCard=()=>room&&(cardFor(room.t)||room.localCard);
 const routeKey=t=>unified&&(cardFor(t)?.key||number(t))||t.id;
 const lineFor=n=>roomCard()?.phones.find(line=>line.number===n);
 function lineLabel(n){
  const line=lineFor(n);
  if(!line)return '';
  return [line.label,line.primary?l('ראשי','Primary'):''].filter(Boolean).join(' · ')
 }
 function canDeviceCard(t){
  const state=providers.get('sms');
  return !!(t&&number(t)&&state?.contacts&&state.contactCards)
 }
 const destination=t=>t.wa?number(t)||t.name:t.feed==='genie'?t.name||'Genie':isMeta(t.feed)?t.name:t.address||t.name;
 const channel=t=>t.wa?'whatsapp':t.feed;
 const inbound=t=>t.lastInbound||0;
 const post=t=>t.wa?t.posts.at(-1):t.preview;
 // A Genie pair belongs to one exact WhatsApp thread. Its opaque pair ID
 // scopes the pin across launches, without persisting a name or phone number.
 const pinKey=t=>'genie.chat.route.v1.'+t.account+'.'+t.address;
 const waiting=new Map();
 function restorePin(peer){
  try{peer.pin=localStorage.getItem(pinKey(peer))}catch{}
  if(!['auto','genie'].includes(peer.pin))peer.pin='whatsapp';
  return peer
 }
 function pair(t){
  if(!t?.wa||t.group||!window.waChat?.live)return;
  const current=providers.get('genie')?.pairs?.get(t.jid);
  const adapter=driver('genie');
  if(!adapter?.lookup||current===null)return current;
  // Pair metadata is available before native history. A saved Genie route
  // must remain visibly unavailable rather than silently becoming WhatsApp.
  const link=adapter.lookup(t.jid);
  if(!link){waiting.delete(t.jid);return}
  const cached=current||waiting.get(t.jid);
  if(cached&&cached.account===link.account&&cached.address===link.address)return cached;
  const row=normalize('genie',{jid:t.jid,address:link.address},link.account);
  if(!row)return;
  row.pending=true;
  waiting.set(t.jid,restorePin(row));
  return row
 }
 function preferred(t){return pair(t)?.pin||'whatsapp'}
 function setPreferred(t,id){
  const peer=pair(t);
  if(!peer||!['whatsapp','genie','auto'].includes(id))return false;
  peer.pin=id;
  try{localStorage.setItem(pinKey(peer),id)}catch{
   notice(l('הבחירה נשמרה להפעלה זו בלבד','Choice saved for this session only'))
  }
  const key=routeKey(t),opened=room?.t.wa&&room.t.jid===t.jid;
  if(id!=='auto'){
   const at=Math.max(Date.now(),...(opened?room.members:[t,peer]).map(inbound));
   choices.set(key,{id:id==='genie'?peer.id:t.id,feed:id,at})
  }
  if(opened){
   room.composeTarget=null;
   room.needsChoice=false;
   route()
  }
  return true
 }
 function normalize(id,c,account){
  const address=id==='sms'?c.phone:isMeta(id)?c.address||c.name||labels[id]:c.address;
  if(!c.jid||typeof address!=='string'||!address&&c.canSend)return;
  if(id==='genie'&&(!/^[a-f0-9]{64}$/.test(address)||typeof c.jid!=='string'||!/@(?:lid|s\.whatsapp\.net)$/.test(c.jid)))return;
  const key=JSON.stringify(id==='genie'?[id,account,c.jid,address]:isMeta(id)?[id,account,c.jid]:[id,c.jid,address]);
  // Remote connectors have to attest to the current head's privacy.
  // Local inboxes with no upstream notification settings use our own policy.
  const alertAllowed=!c.muted&&!c.silent&&!c.archived&&!c.once&&!c.protected&&
   (c.alertAllowed===true||c.alertAllowed==null&&['sms','genie','github'].includes(id));
  return {id:key,feed:id,sourceID:c.jid,alertAllowed,name:id==='genie'?'':c.name||address,address,account,pending:false,unread:c.unread||0,canSend:c.canSend===true,
   ...(id==='telegram'?{pinned:!!c.pinned,pinRank:Number(c.pinRank)||0,group:!!c.group,broadcast:!!c.broadcast,portrait:c.portrait,identityPhone:phone(c.identityPhone)}:
       isMeta(id)?{group:!!c.group}:{}),
   lastInbound:c.lastInbound??(!c.mine?c.at:0),posts:[],feedLabels:labels[id],
   preview:{...(id==='telegram'?{entities:c.entities,receipt:c.receipt,sender:c.sender}:{}),
    ...(id==='telegram'||id==='genie'?{kind:c.kind,seconds:c.seconds,fileAudio:c.fileAudio,once:c.once}:{}),
    text:id==='genie'&&!c.kind?window.waChat.directPolls.preview(c.text):isMeta(id)?c.text||labels[id]:c.text,at:c.at,mine:c.mine,feed:id}}
 }
 function visibleSources(){return ids.flatMap(id=>providers.get(id)?.rows||[])}
 function groups(base,only){
  const groups=[],index=new Map(),all=[...base,...visibleSources()];
  // Two dialogs on the same service can share a number, e.g. an old
  // opaque WhatsApp ID and a phone ID. Never pick one by list order.
  const channels=new Set(),ambiguous=new Set();
  if(unified)for(const t of all){
   const n=number(t);
   if(!n)continue;
   const key=channel(t)+n;
   // Android can retain separate histories for the same handset number
   // (e.g. restored SMS and a newer SIM). Only join them on a verified
   // device card. Other providers still have separate account identities.
   if(channels.has(key)&&!(t.feed==='sms'&&cardFor(t)))ambiguous.add(key);
   channels.add(key)
  }
  for(const t of all){
   const n=unified&&number(t),key=n&&!ambiguous.has(channel(t)+n)&&routeKey(t);
   const group=key&&index.get(key);
   // Each WhatsApp history and Telegram channel needs its own native
   // account context. SMS threads retain independent pages per number.
   if(group&&channel(t)!=='sms'&&group.some(m=>channel(m)===channel(t)))groups.push([t]);
   else if(group)group.push(t);
   else{
    const one=[t];groups.push(one);
    if(key)index.set(key,one)
   }
  }
  // Never index Genie by phone or allow it to form a standalone inbox row.
  for(const group of groups){
   if(only&&!group.some(r=>r.id===only.id))continue;
   const peer=pair(group[0]);
   if(peer){peer.name=group[0].name;group.push(peer)}
  }
  return groups
 }
 function membersFor(t){
  // The OS picker may select the only number without an Android thread.
  // Keep its Send target, and mount the other verified SMS histories.
  if(t.smsTicket){
   const card=unified&&cardFor(t);
   if(!card)return [t];
   return [t,...providers.get('sms').rows.filter(row=>row.address!==t.address&&cardFor(row)===card)]
  }
  const base=t.wa?window.waChat.rows:[];
  const rows=t.wa?[t,...base.filter(row=>row.id!==t.id)]:base;
  return groups(rows,t).find(g=>g.some(r=>r.id===t.id))
 }
 function rows(wa,scope){
  const base=wa?.live?wa.rows:[];
  if(!providers.size)return scope?base.filter(scope.includes):base;
  const result=[];
  // Resolve verified identities on the whole roster so hiding one ambiguous
  // number cannot accidentally turn it into a verified match. Then derive
  // the preview, search terms and counters from the visible routes only.
  const roster=mode==='new'&&scope?.p==='sms'?smsRecipients():groups(base);
  for(const all of roster){
   const group=scope?all.filter(t=>scope.includes(t,t.feed==='genie'?all[0]:t)):all;
   if(!group.length)continue;
   const first=group[0],direct=first.feed==='genie';
   const t=direct?all[0]:first;
   if(group.length===1&&first.wa){result.push(t);continue}
   const latest=group.reduce((p,r)=>post(r)?.at>(p?.at||0)?post(r):p,null);
   const archiveMembers=group.filter(r=>r.feed!=='genie');
   // Direct always opens through its exact linked contact. Do not borrow
   // that contact's WhatsApp draft or last message for the Direct view.
   result.push({...t,root:t,archiveMembers:archiveMembers.length?archiveMembers:[t],mainMembers:group,
    ...projectDraft(group,t),...(direct?{pinned:false}:{}),
    friend:group.some(r=>r.feed==='genie'),posts:latest?[latest]:[],unread:group.reduce((n,r)=>n+(r.unread||0),0),
    feedLabels:group.map(r=>labels[channel(r)]).join(' · '),
    feedTerms:group.flatMap(r=>inboxMain.composeSource?[r.name,destination(r)]:[r.name,destination(r),post(r)?.text])})
  }
  return result
 }
 // A destination without SMS history exists only in the current room.
 // It never becomes an inbox row, a broadcast recipient or a made-up
 // Android thread. The real thread replaces it on an exact, unique match.
 function smsNumber(t){
  if(!providers.get('sms')?.compose||!t||t.feed==='sms'||t.group||t.broadcast)return '';
  return number(t)
 }
 const newSmsJid=n=>'new:'+n;
 // Keep every native thread for reading, but offer one route per number.
 // Only a verified card can resolve duplicate Android thread IDs for one
 // number. Retain the exact active thread, otherwise follow latest inbound.
 function smsRoutes(rows,selected){
  const map=new Map();
  for(const t of rows){
   if(t.feed!=='sms'||!phone(t.address))continue;
   const n=t.address,prior=map.get(n);
   if(!map.has(n)){map.set(n,t);continue}
   if(!prior||!cardFor(t)){map.set(n,null);continue}
   if(prior===selected)continue;
   if(t===selected||inbound(t)>inbound(prior)||
      inbound(t)===inbound(prior)&&post(t).at>post(prior).at)map.set(n,t)
  }
  return map
 }
 // Separate lines on a unified contact, keeping a single destination for
 // verified duplicate histories. Unverified rows stay independently selectable.
 function smsRecipients(){
  const rows=providers.get('sms')?.rows||[],routes=smsRoutes(rows);
  return rows.filter(t=>!routes.get(t.address)||routes.get(t.address)===t).map(t=>[t])
 }
 // Android can create the first thread while a different room is open.
 // Move only exact, unambiguous identities, including the pending ACK key.
 function adoptSmsThreads(rows){
  if(!drafts.size&&!outbox.size&&!choices.size)return;
  const byPhone=smsRoutes(rows),replacements=new Map();
  for(const [n,t] of byPhone){
   if(!t)continue;
   const id=JSON.stringify(['sms',newSmsJid(n),n]);
   replacements.set(id,t);
   const saved=drafts.get(id);
   if(saved&&saved.scope===scope()&&saved.account===t.account){
    if(!drafts.has(t.id))drafts.set(t.id,saved);
    drafts.delete(id)
   }
  }
  for(const item of outbox){
   const next=replacements.get(item.id);
   if(next&&item.scope===scope()&&item.account===next.account)item.id=next.id
  }
  for(const choice of choices.values()){
   const next=replacements.get(choice.id);
   if(next)choice.id=next.id
  }
 }
 function smsTarget(result,name){
  const n=phone(result.phone);
  if(!n||!result.ticket||!providers.get('sms')?.compose)return;
  const routes=smsRoutes(providers.get('sms').rows);
  if(routes.has(n))return routes.get(n);
  const t=normalize('sms',{jid:newSmsJid(n),phone:n,name:name||result.name||n,text:'',at:0,canSend:true});
  t.smsTicket=result.ticket;
  const state=providers.get('sms');
  if(state.contacts)t.contact=compactCard(result.contact,n);
  if(t.contact&&unified){
   const cards=indexCards([...state.rows,t]);
   if(cards.has(n))state.cards=cards;
   else delete t.contact
  }
  return t
 }
 function smsError(error){
  if(error==='cancelled')return;
  if(error==='unavailable')return notice(l('בחירת איש קשר אינה זמינה. אפשר להקליד מספר.','Contact picker unavailable. Enter a phone number.'));
  if(error==='busy')return notice(l('בחירת מספר כבר מתבצעת','A number selection is already in progress'));
  notice(error==='sim'?l('יש לבחור SIM ברירת מחדל להודעות בהגדרות Android','Choose a default SMS SIM in Android settings'):
   error==='permission'?l('יש לאפשר גישה ל־SMS בהגדרות Android','Allow SMS access in Android settings'):
   l('יש לבחור מספר טלפון מלא וייחודי עם קידומת מדינה','Choose a unique phone number with its country code'))
 }
 let pickingContact=false;
 async function pickSms(button,n){
  if(pickingContact||!button.isConnected||mode!=='new'||active||!inboxMain.allows('sms')||!providers.get('sms')?.compose)return;
  if(n&&(inboxMain.composeSource!=='sms'||n!==smsDigitsOf(search.value.trim())))return;
  const session=scope(),source=inboxMain.active,visit=composeVisit;
  pickingContact=true;
  button.setAttribute('aria-busy','true');
  const result=n?await ask('sms','selectNumber',{phone:n}):await ask('sms','pickContact');
  pickingContact=false;
  button.removeAttribute('aria-busy');
  if(mode!=='new'||active||source!==inboxMain.active||scope()!==session||visit!==composeVisit)return;
  if(result.error||!result.phone||phone(n)&&result.phone!==n)return smsError(result.error);
  const target=smsTarget(result);
  if(!target)return smsError(result.error);
  openRoom(target);
  if(room?.t===target&&room.route!==target){
   room.composeTarget=target;room.needsChoice=false;route();room.review=false;
   draft.value=initialDraft(target);updateDraft()
  }
 }
 function smsAction(n){
  const key=btn('','contact waStart',()=>pickSms(key,n));
  if(n)key.dataset.smsNumber='';else key.dataset.smsContact='';
  const info=node('div','about'),title=node('div','meta'),summary=node('div','summary');
  title.append(node('strong','',n?l('הודעת SMS למספר','New SMS to'):l('בחירה מאנשי הקשר','Choose a contact')));
  const detail=node('small','',n||l('בחירת מספר מהטלפון להודעת SMS','Text a number from your phone contacts'));
  if(n)detail.dir='ltr';
  summary.append(detail);info.append(title,summary);
  key.append(iconEl(n?'bubble':'people','face'),info);
  return key
 }
 function decorate(){
  if(chatKind==='agents')return;
  const value=search.value.trim(),smsOnly=inboxMain.composeSource==='sms';
  if(smsOnly&&sms&&!providers.has('sms')){
   const empty=chatRows.querySelector('.empty');
   empty?.replaceChildren(iconEl('bubble'),node('div','',l('כדי להתחיל שיחה יש לאפשר גישה ל־SMS','Allow SMS access to start a conversation')),
    btn(l('הגדרות SMS','SMS settings'),'',()=>ask('sms','settings')));
   return
  }
  if(mode==='new'&&providers.get('sms')?.compose&&inboxMain.allows('sms')&&(smsOnly||!value)){
   const n=smsOnly&&smsDigitsOf(value);
   chatRows.querySelector('.empty')?.remove();
   chatRows.prepend(smsAction());
   // Existing threads already have a selectable row with the exact number.
   if(n&&(phone(n)||/^\d{7,15}$/.test(n))&&!providers.get('sms').rows.some(t=>t.address===n))
    chatRows.prepend(smsAction(n))
  }
  for(const [id,state] of providers){
   if(state.before&&inboxMain.allows(id))chatRows.append(btn(l('שיחות נוספות','More chats')+' · '+labels[id],'waLoad',()=>changed(id,true)))
  }
 }
 // Telegram's small-size mark, from https://telegram.org/img/website_icon.svg?4
 // One bundled image keeps the gradient local and reusable by the native painter.
 const telegramLogo='data:image/svg+xml;base64,TELEGRAM_LOGO';
 META_PHONE
 function icon(id){
  const src=id==='telegram'?telegramLogo:metaLogos[id];
  const mark=src?node('span','feedMark'):
   iconEl(({sms:'bubble',whatsapp:'feedWhatsApp',genie:'agents',agents:'agentSource',gmail:'feedMail',github:'feedGitHub'})[id],'feedMark');
  if(src){
   const logo=node('img');logo.alt='';logo.draggable=false;logo.src=src;
   mark.append(logo)
  }
  mark.dataset.source=id;mark.title=labels[id];mark.setAttribute('role','img');mark.setAttribute('aria-label',labels[id]);return mark
 }
 lineArt.agentSource='M12 3v3M10.5 2.5h3M6 6h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3ZM8 11v2m8-2v2m-6 3h4M1 11v4m22-4v4';
 lineArt.feedGitHub='M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM6 8v8m12-8c0 7-8 2-12 8';
 lineArt.feedMail='M3 5h18v14H3ZM3 5l9 8 9-8';
 // One filled silhouette keeps the handset legible even in a 13px stamp.
 lineArt.feedWhatsApp='M12 1.2a10.7 10.7 0 1 1-5.1 20.1L1 22.9l1.55-5.7A10.7 10.7 0 0 1 12 1.2Zm0 1.9a8.8 8.8 0 0 0-7.52 13.4l.22.36-.95 3.36 3.47-.91.33.2A8.8 8.8 0 1 0 12 3.1ZM8.1 6.8c-.66.04-1.65 1.1-1.82 2.17-.2 1.32.36 2.43 1.36 3.79 1.77 2.43 4 4 6.57 4.54 1.51.32 2.92-.49 3.22-1.4l.16-.94q.04-.35-.33-.54l-2.41-1.15q-.43-.19-.7.2l-.97 1.17q-.24.29-.62.12a8.1 8.1 0 0 1-3.51-3.08q-.2-.32.05-.6l.74-.94q.22-.3.09-.62L8.96 7.2Q8.8 6.8 8.5 6.8Z';
 function reset(){
  window.genieSourceAlerts?.clear();
  recent.forget();
  glass.removeAttribute('data-standalone');
  window.telegramPortrait?.clear();
  telegramDrafts.reset();forgetOutgoing();providers.clear();waiting.clear();links.clear();choices.clear();drafts.clear();started=false;bind(null);reviews.clear()
 }
 function start(){
  glass.toggleAttribute('data-standalone',!window.waChat.live);
  if(!started&&sms)ask('sms','prepare');
  started=true;
  if(window.waChat.live&&driver('genie'))changed('genie');
  for(const id of ids)if(driver(id))changed(id)
 }
 function drop(id){
  window.genieSourceAlerts?.clear(id);
  recent.forget(id);
  if(id==='telegram'){window.telegramPortrait?.clear();telegramDrafts.reset()}
  if(id==='sms'&&room){
   room.localCard=null;
   stream.querySelectorAll('[data-contact-number]').forEach(row=>delete row.dataset.contactNumber);
   stream.querySelectorAll('.contactLine').forEach(line=>line.remove());
   if(room.picker?.isConnected||chatInfo.querySelector('.linkLookup'))closeChatInfo();
   if(room.cardPanel?.isConnected)closeChatInfo()
  }
  if(id==='gmail'&&chatInfo.querySelector('[data-gmail-search]'))closeChatInfo();
  const state=providers.get(id);
  if(!state)return;
  providers.delete(id);
  if(id==='genie')refreshPair();
  else if(room?.members.some(t=>t.feed===id)){closeChatInfo();leaveRoom();stream.replaceChildren();draft.value=''}
  forgetReviews(id);forgetOutgoing(id);
  for(const t of state.rows){links.delete(t.id);drafts.delete(t.id)}
  for(const [key,d] of drafts)if(d.feed===id)drafts.delete(key)
  for(const [key,c] of choices)if(c.feed===id)choices.delete(key);
  if(id==='sms'&&room){
   if(room.t.wa&&room.members.length===1&&!room.needsChoice)unmix();
   else{room.key=routeKey(room.t);route()}
  }
  if(!active&&(state.rows.length||id==='sms'&&state.compose))makeList()
 }
 let sourcePanel,smsProblem=false;
 function renderSms(){
  const view=sourcePanel;
  if(!view?.body.isConnected)return;
  const state=view.status;
  const locked=!state.enabled||!state.contacts;
  const detail=!state.enabled?l('הרשאות Android','Android permissions'):
   smsProblem?l('לא ניתן לקרוא הודעות · ניסיון נוסף','Couldn’t load messages · Retry'):
   state.contacts?l('מחובר עם שמות אנשי קשר','Connected with contact names'):l('מחובר · הרשאת אנשי קשר','Connected · Contact permission');
  view.button.querySelector('bdi:last-child').textContent=detail;
  view.button.disabled=!locked&&!smsProblem
 }
 // SMS and combined-provider notifications often arrive in a burst.
 // Keep one refresh in flight, then read once more for the trailing edge.
 let smsRefreshing=false,smsAgain=false;
 async function refreshSms(){
  if(smsRefreshing){smsAgain=true;return}
  smsRefreshing=true;
  try{
   do{smsAgain=false;await changed('sms')}while(smsAgain&&started)
  }finally{smsRefreshing=false}
 }
 window.smsChanged=(enabled,contacts)=>{
  if(sourcePanel?.body.isConnected){
   sourcePanel.status={enabled,contacts};renderSms()
  }
  if(enabled===false||contacts===false&&providers.get('sms')?.contacts)drop('sms');
  if(enabled!==false)return refreshSms();
  smsAgain=false
 };
 async function changed(id,append=false){
  if(!started||(id==='genie'?!window.waChat.live:!ids.includes(id)))return;
  if(!driver(id)){if(id==='genie')drop(id);return}
  const requested=Date.now();
  const previous=providers.get(id),state={...previous,rows:previous?.rows||[]};
  providers.set(id,state);
  const current=()=>providers.get(id)===state;
  const status=await ask(id,'state');
  if(!current())return;
  if(status.error==='cancelled')return;
  if(id==='telegram'&&status.error==='connection'&&driver(id)?.paired?.()){state.disconnected=true;return}
  state.disconnected=false;
  state.viaComputer=status.viaComputer===true;
  state.alias=directoryService({id,state:'active',account:status.alias})?.account;
  state.loaded=!!status.enabled;
  if(!status.enabled){
   // Android pauses idle connections in the background. Keep an open
   // conversation and draft only while the same saved account reconnects.
   if(isMeta(id)&&status.saved&&status.account&&['connecting','offline'].includes(status.phase)&&
      state.rows.length&&state.rows.every(t=>t.account===status.account)){
    for(const t of state.rows)t.pending=true;
    const item=room?.members.find(t=>t.feed===id);
    if(item){item.pending=true;route()}
    return
   }
   if(!isMeta(id)&&status.error&&state.rows.length)unavailable();
   drop(id);return
  }
  if(id==='sms'){
   state.compose=status.compose===true;
   state.contactCards=status.contactCards===true;
   if(!status.contacts&&state.contacts){drop(id);return changed(id)}
  }
  if((isMeta(id)||id==='telegram')&&state.rows.some(t=>t.account!==status.account)){
   // Retire old drafts, selections and cached history before switching accounts.
   drop(id);return changed(id)
  }
  const draftSnapshot=telegramDrafts.snapshot();
  const list=append?state.rows.slice():[];
  const seen=id==='sms'||isMeta(id)?new Set(list.map(t=>t.id)):null;
  let pages=0;
  let before=append?state.before:null;
  const contactPhone=id==='sms'&&unified&&!append&&status.contacts&&state.contactCards&&active&&number(active);
  let foundCard;
  do{
   const keepJid=id==='telegram'&&status.telegramMedia&&room?.members.find(t=>t.feed===id&&t.account===status.account)?.sourceID;
   const readPage=()=>ask(id,'list',isMeta(id)?{account:status.account,...(before?{before}:{})}:before?{before}:contactPhone?{contactPhone}:keepJid?{keepJid}:{});
   let data=await readPage();
   if(id==='sms'&&current()&&['connection','unavailable'].includes(data.error)){
    await new Promise(r=>setTimeout(r,350));
    if(!current())return;
    data=await readPage()
   }
   pages++;
   if(!current())return;
   if(data.error==='cancelled')return;
   if(!Array.isArray(data.chats)){
    state.disconnected=true;
    if(id==='sms'){
     if(data.error==='permission'){drop(id);window.smsChanged(false,false);return}
     smsProblem=true;renderSms();return
    }
    if(isMeta(id)){meta.listed(id,data.error||'connection');if(!state.rows.length)drop(id);return}
    if(id==='telegram'&&data.error==='connection'&&state.rows.length&&state.rows.every(t=>t.account===status.account))return;
    drop(id);unavailable();return
   }
   if(id==='sms'){
    smsProblem=false;renderSms();
    if(contactPhone&&!before&&Object.hasOwn(data,'contact'))foundCard=compactCard(data.contact,contactPhone)||null
   }
   for(const c of data.chats){
    const t=normalize(id,c,status.account);
    if(t&&id==='sms'&&status.contacts)t.contact=compactCard(c.contact,phone(t.address));
    if(t&&id==='telegram'){
     t.telegramMedia=status.telegramMedia===true;
     t.telegramDrafts=status.telegramDrafts===true;
     if(t.telegramDrafts)t.savedDraft=c.savedDraft
    }
    if(t&&!seen?.has(t.id)){seen?.add(t.id);list.push(t)}
   }
   if(before===data.before||!data.chats.length){before=null;break}
   before=data.before
  }while(before&&list.length<state.rows.length&&(!seen||pages<(state.pages||1)));
  if(seen)state.pages=append?(state.pages||1)+pages:pages;
  Object.assign(state,{before,contacts:status.contacts,rows:[...new Map(list.map(t=>[t.id,t])).values()]});
  if(previous?.rows?.length){
   const sent=new Map(previous.rows.filter(t=>t.draftSentAt).map(t=>[t.id,t]));
   if(sent.size)for(const t of state.rows){
    const prior=sent.get(t.id);
    if(prior&&prior.account===t.account)t.draftSentAt=prior.draftSentAt
   }
  }
  if(id==='sms'){
   // The selected contact is looked up separately from the inbox page.
   // Some SMS summaries have no card, especially on older pages. Reuse
   // only a current lookup, checking it for conflicts with every row.
   if(foundCard&&(!active||number(active)!==contactPhone))foundCard=undefined;
   state.cards=indexCards(foundCard?[...state.rows,{contact:foundCard}]:state.rows);
   if(foundCard&&!state.cards.has(contactPhone))foundCard=null;
   adoptSmsThreads(state.rows)
  }
  if(id==='telegram')for(const t of state.rows)if(t.telegramDrafts)telegramDrafts.receive(t,draftSnapshot);
  if(isMeta(id))meta.listed(id,null,state.rows.length);
  if(state.rows.length)inboxMain.standalone(id);
  if(id==='genie'){
   state.pairs=new Map();
   for(const row of state.rows){
    // Reject ambiguous routes rather than guessing between distinct pairings.
    const old=previous?.pairs?.get(row.sourceID)||waiting.get(row.sourceID);
    if(old?.id===row.id)row.pin=old.pin;
    else restorePin(row);
    waiting.delete(row.sourceID);
    state.pairs.set(row.sourceID,state.pairs.has(row.sourceID)?null:row)
   }
   for(const row of previous?.rows||[])if(state.pairs.get(row.sourceID)?.id!==row.id&&driver('genie')?.lookup?.(row.sourceID)?.address!==row.address){
    recent.forget(id,row.sourceID);drafts.delete(row.id);
    forgetReviews(id,row.id);forgetOutgoing(id,row.id);
    try{localStorage.removeItem(pinKey(row))}catch{}
   }
   for(const [key,c] of choices)if(c.feed==='genie'&&!state.rows.some(t=>t.id===c.id))choices.delete(key);
   refreshPair()
  }
  if(!append&&window.genieSourceAlerts){
   if(status.account===previous?.alertAccount){
    window.genieSourceAlerts.list(id,labels[id],previous,state.rows,
     item=>window.waChat.rows.find(t=>t.jid===item.sourceID&&pair(t)===item))
   }else window.genieSourceAlerts.clear(id);
   state.alertAccount=status.account;state.alertBaseline=requested
  }
  if(!active)makeList();
  else if(id==='genie')return;
  else if(id==='sms')refreshNumbers(state,contactPhone,foundCard);
  else if(room?.members.some(t=>t.feed===id)){
   const item=room.members.find(t=>t.feed===id);
   let next=state.rows.find(t=>t.id===item.id);
   const invalidLink=unified&&room.members.length>1&&
    (number(item)!==number(next||item)||state.rows.some(r=>r.id!==next?.id&&number(r)===number(item)));
   if(!next||next.account!==item.account||invalidLink){
    if(!chatInfo.hidden)closeChatInfo();
    leaveRoom();forgetReviews(id,item.id);forgetOutgoing(id,item.id);unavailable();return
   }
   next.lastInbound=Math.max(inbound(item),inbound(next));
   const newPortrait=id==='telegram'&&item.portrait?.rev!==next.portrait?.rev;
   Object.assign(item,next);
   if(room.t===item)room.key=routeKey(item);
   if(newPortrait&&active===item)who.querySelector('.face')?.replaceWith(avatar(item));
   if(active===item)who.querySelector('strong').textContent=item.name;
   route();load(item)
  }else if(unified&&(active.wa||active.feed)&&number(active)){
   const group=membersFor(active);
   const item=group?.find(t=>t.feed===id);
   if(!item)return;
   if(!room)bind(active,true);
   else{room.members.push(item);route();load(item)}
  }
 }
 // Reconcile each endpoint independently. A fresh inbox snapshot can
 // contain several SMS threads and a first message ahead of its callback.
 function refreshNumbers(state,contactPhone,foundCard){
  if(!room){
   if(active&&smsNumber(active))bind(active,true);
   return
  }
  const owner=room,root=owner.t,old=owner.members.filter(t=>t.feed==='sms');
  const savedNumber=owner.localCard;
  const checked=contactPhone===number(root)&&foundCard!==undefined;
  owner.localCard=checked?foundCard:null;
  if(checked&&owner.cardPanel?.isConnected&&savedNumber?.key!==foundCard?.key)closeChatInfo();
  const routes=old.some(t=>t.smsTicket)&&smsRoutes(state.rows);
  const eligible=new Map((membersFor(root)||[]).filter(t=>t.feed==='sms').map(t=>[t.id,t]));
  let added=false;
  for(const item of old){
   const next=item.smsTicket?routes.get(item.address):eligible.get(item.id);
   if(item.smsTicket&&!routes.has(item.address)&&state.compose&&
      (item===root||smsNumber(root)===item.address||lineFor(item.address)||
       !checked&&savedNumber?.phones.some(line=>line.number===item.address)&&state.contacts&&!cardFor(root))){
    if(!checked&&!cardFor(root))owner.localCard=savedNumber;
    continue
   }
   // A contact was split, permission was lost, or the thread now names
   // another destination. Never reassign an editor or a page by position.
   if(!next||next.account!==item.account||item.address!==next.address||
       item!==root&&!eligible.has(next.id)&&!(item.smsTicket&&smsNumber(root)===item.address)){
    if(!chatInfo.hidden)closeChatInfo();
    leaveRoom();forgetReviews('sms',item.id);forgetOutgoing('sms',item.id);unavailable();return
   }
   eligible.delete(next.id);
   next.lastInbound=Math.max(inbound(item),inbound(next));
   if(item.smsTicket){delete item.smsTicket;added=true}
   Object.assign(item,next);
   if(item===root)who.querySelector('strong').textContent=item.name
  }
  for(const item of eligible.values()){
   if(owner.members.some(t=>t.id===item.id))continue;
   owner.members.push(item);added=true
  }
  const previous=owner.key;
  owner.key=routeKey(root);
  if(previous!==owner.key&&owner.route&&choices.get(previous)?.id===owner.route.id){
   choices.set(owner.key,choices.get(previous));choices.delete(previous)
  }
  if(!old.length&&!added&&!smsNumber(root))return;
  route();
  const different=previous!==owner.key||savedNumber?.key!==owner.localCard?.key;
  if(owner.picker?.isConnected&&(added||different))choose();
  for(const member of owner.members)if(member.feed==='sms')load(member);
  if(different)merge();
  if(!old.length&&!added&&!checked)loadCompact(owner)
 }
 function checkIdentity(){
  if(!unified)return;
  // WhatsApp can resolve an opaque personal ID after the thread opened.
  if(!room&&active?.wa&&smsNumber(active)){bind(active,true);return}
  if(!room?.t.wa)return;
  const root=room.t,key=routeKey(root);
  if(!room.members.some(t=>t.feed&&t.feed!=='genie')){room.key=key;return}
  if(room.key!==key||window.waChat.rows.some(t=>t.id!==root.id&&number(t)===number(root))){
   if(!chatInfo.hidden)closeChatInfo();
   leaveRoom();unavailable()
  }
 }
 function unmix(){
  bind(null);chatControls.syncRoom();
  window.waChat.callHeader(active);
  send.setAttribute('aria-label',l('שליחה ב־WhatsApp','Send via WhatsApp'));
  stream.querySelectorAll('.stamp .feedMark').forEach(el=>el.remove())
 }
 function refreshPair(){
  if(!active?.wa)return;
  const next=pair(active);
  if(!room){if(next)bind(active,true);return}
  const old=room.members.find(t=>t.feed==='genie');
  if(!next&&!old)return;
  if(next)next.name=active.name;
  if(old&&old.id===next?.id){
   const changedAccess=old.canSend!==next.canSend||old.pending!==next.pending;
   // A late list snapshot can predate messages already painted in this room.
   // Keep the newer inbound timestamp until the pair itself is replaced.
   next.lastInbound=Math.max(inbound(old),inbound(next));
   Object.assign(old,next);
   route();if(changedAccess&&room.picker?.isConnected)choose();
   load(old);return
  }
  if(old){
   if(choices.get(room.key)?.id===old.id)choices.delete(room.key);
   // Never reroute an open Genie composer to WhatsApp on disconnect.
   if(room.route===old||room.review||room.submission)room.needsChoice=true;
   room.pages.delete(old);
   room.members=room.members.filter(t=>t!==old);
   if(room.picker?.isConnected)closeChatInfo()
  }
  if(next)room.members.push(next);
  if(old){updateStrip();merge()}
  if(room.members.length===1&&!room.needsChoice&&!smsNumber(room.t))return unmix();
  route();
  if(room.picker?.isConnected)choose();
  if(next)load(next)
 }

 // Keep provider IDs and content out of WhatsApp actions, quote references,
 // receipt lookups, privacy checks and history cursors. Interleave DOM nodes
 // only, preserving mounted media and the reader's scroll anchor.
 function mixed(){return !!room?.t.wa&&room.members.length>1}
 function external(){return !!active?.feed||!!room&&!room.route?.wa}
 // Capture the actual endpoint before a picker, recording or review opens.
 // A new inbound message or a revoked pairing must never reroute a file.
 async function telegramAvatar(t,signal){
  const {account,sourceID:jid,portrait}=t,rev=portrait?.rev;
  const valid=()=>rev&&!signal?.aborted&&providers.get('telegram')?.rows.some(r=>
   r.telegramMedia&&r.sourceID===jid&&r.account===account&&r.portrait?.rev===rev);
  if(!valid())return {error:'cancelled'};
  const result=await ask('telegram','avatar',{jid,rev,signal});
  return valid()?result:{error:'cancelled'}
 }
 function telegramRoom(t){
  return !!t?.telegramMedia&&t.feed==='telegram'&&room?.t===active&&room?.scope===scope()&&
   providers.get('telegram')?.rows.some(r=>r.id===t.id&&r.account===t.account&&r.telegramMedia)
 }
 // Search only the selected Telegram chat. The library is tied to this
 // room incarnation, including when Telegram shares a contact with SMS.
 function telegramLibrary(person){
  const owner=room,t=owner?.route;
  if(!person||person!==owner?.t||!telegramRoom(t))return;
  const current=()=>owner===room&&telegramRoom(t);
  const page=()=>current()&&owner.pages.get(t);
  return {
   current,
   target(key){
    const p=page()?.items?.find(item=>item.key===key);
    const row=p&&owner.rendered.get(p);
    return row?.isConnected?row:null
   },
   get items(){return page()?.items||[]},
   get more(){return !!(page()?.before||page()?.error)},
   get busy(){return !!page()?.busy},
   async earlier(){
    const snapshot=page();
    if(!snapshot||snapshot.busy)return;
    await load(t,snapshot.error?snapshot.retryOlder:true)
   }
  }
 }
 function telegramSource(p){
  if(!room||p?.feed!=='telegram')return;
  const t=room.members.find(r=>r.feed==='telegram'&&r.sourceID===p.sourceID);
  return telegramRoom(t)&&room.pages.get(t)?.items.includes(p)?t:undefined
 }
 function telegramEligible(p){return !!telegramSource(p)}
 async function telegramDownload(p,{signal,onProgress,thumbnail=false}={}){
  const owner=room,t=telegramSource(p);
  if(!t||!p.media||signal?.aborted)return {error:'cancelled'};
  const r=await ask('telegram','download',{jid:t.sourceID,id:p.key,token:p.media.token,signal,onProgress,thumbnail});
  return owner===room&&telegramSource(p)===t&&!signal?.aborted?r:{error:'cancelled'}
 }
 async function telegramReact(p,emoji){
  const owner=room,t=telegramSource(p);
  if(!t?.canSend)return false;
  const r=await ask('telegram','react',{jid:t.sourceID,id:p.key,emoji,confirmed:true});
  if(!r.sent){if(owner===room)notice(l('לא ניתן להגיב להודעה הזו','Couldn’t react to this message'));return false}
  changed('telegram');return true
 }
 function telegramReply(p){
  const t=telegramSource(p);
  if(!t?.canSend||room.submission||voiceNote)return false;
  if(room.review||room.needsChoice||room.route!==t&&draft.value){choose();return false}
  room.composeTarget=null;
  choices.set(room.key,{id:t.id,at:Math.max(Date.now(),...room.members.map(inbound)),feed:t.feed});
  route();return room.route===t
 }
 function acceptsReply(p,t){
  if(!p)return true;
  return p.feed==='telegram'?t?.telegramMedia&&t.sourceID===p.sourceID&&room.pages.get(t)?.items.some(item=>item.key===p.key):!!t?.wa
 }
 // The recorder, camera and editor can take longer than a native tap lasts.
 // An AbortSignal identifies exactly one upload through all three paths.
 function revokeUpload(){room?.upload?.controller.abort()}
 window.addEventListener('pagehide',revokeUpload);
 window.addEventListener('blur',revokeUpload);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)revokeUpload()});
 beginTelegramUpload=(event,control,contact,destination,kind,reply)=>{
  if(!reserveTelegramMedia||!destination?.startsWith('telegram:')||
     !(event instanceof Event)||!event.isTrusted||event.currentTarget!==control||
     event.type!==(control===composer?'pointerup':'click'))return;
  const owner=room,t=owner?.route;
  if(!telegramRoom(t))return;
  const {account,sourceID:jid,address}=t;
  const current=()=>owner===room&&owner.route===t&&account===t.account&&jid===t.sourceID&&address===t.address&&
   !document.hidden&&attachmentRoute(contact)===destination&&acceptsReply(reply,t);
  if(!current())return;
  revokeUpload();
  const controller=new AbortController(),{signal}=controller;
  const submit=reserveTelegramMedia(account,jid,address,kind,reply?.key,signal);
  if(!submit)return;
  const upload=owner.upload={controller,current,submit};
  const expire=setTimeout(()=>controller.abort(),15*60_000);
  upload.clear=()=>{
   clearTimeout(expire);signal.removeEventListener('abort',upload.clear);
   if(owner.upload===upload)owner.upload=null
  };
  signal.addEventListener('abort',upload.clear);
  return controller
 };
 async function telegramSendAttachment(contact,destination,blob,meta,{signal,onProgress,reply}={}){
  const t=room?.route,owner=room;
  if(!telegramRoom(t)||attachmentRoute(contact)!==destination||signal?.aborted||!acceptsReply(reply,t))return {error:'cancelled'};
  const q={...meta,blob,signal,onProgress,jid:t.sourceID,address:t.address,confirmed:true,
   text:meta.text||'',filename:meta.filename||meta.name,replyTo:reply?.key};
  const release=replyRead(t);
  let r;
  if(reserveTelegramMedia&&meta.kind!=='sticker'){
   const upload=owner.upload;
   if(!upload?.submit||signal!==upload.controller.signal||!upload.current())return {error:'cancelled'};
   const submit=upload.submit;upload.submit=null;
   try{r=await submit(q)}finally{upload.clear()}
  }else r=await ask('telegram','send',q);
  if(r.sent&&r.id){
   if(!r.error)release?.();
   if(owner===room&&reply&&reply===replyTarget)setReply();
   changed('telegram')
  }
  return r
 }
 function typingRoute(t){
  return (!room||room.scope===scope()&&room.route===t)&&attachmentRoute(t)==='whatsapp'
 }
 function attachmentRoute(t){
  if(room?.route&&!shows(channel(room.route)))return null;
  if(active===t&&telegramRoom(room?.route)&&room.route.canSend&&!room.route.pending&&!room.needsChoice&&!room.review&&acceptsReply(replyTarget,room.route))
   return 'telegram:'+room.route.id;
  if(replyTarget?.feed==='telegram')return null;
  if(!t?.wa||active!==t||!window.waChat?.live)return null;
  if(!room)return pair(t)?null:'whatsapp';
  const target=room.route;
  if(room.t!==t||!target||room.needsChoice||room.review||target.pending)return null;
  if(target.wa)return 'whatsapp';
  return target.feed==='genie'&&target.canSend&&pair(t)?.id===target.id?target.address:null
 }
 // Keep the controls of every conversation mounted. The selected route
 // is authoritative, including during a choice or while a peer reconnects.
 function controls(t){
  if(!t||!t.wa&&!t.feed)return;
  const r=room?.t===t?room:null,target=r?r.route:t;
  const readOnly=target?.feed&&!target.canSend&&!target.pending;
  const text=readOnly?l('השיחה לקריאה בלבד','This chat is read-only.'):'';
  if(!text&&attachmentRoute(t))return;
  const reason=text||(!target||r?.review||r?.needsChoice||!shows(channel(target))?
   l('יש לבחור ערוץ שליחה בראש השיחה','Choose a sending platform at the top of this chat.'):
   target.pending||!target.feed||target.telegramMedia||target.feed==='genie'?
   l('צירוף קבצים והקלטה אינם זמינים כרגע','Attachments and recording are currently unavailable.'):
   l('בשיחה זו אפשר לשלוח טקסט בלבד','Only text messages are supported in this chat.'));
  return {text,files:reason,camera:reason,voice:reason}
 }
 function shows(id){return !room||room.filter==='all'||room.filter===id}
 function updateStrip(){
  const names=[...new Set(room.members.map(channel))];
  if(names.length<2||!names.includes(room.filter))room.filter='all';
  if(room.filter==='all')glass.removeAttribute('data-room-channel');
  else if(glass.dataset.roomChannel!==room.filter)glass.dataset.roomChannel=room.filter;
  if(unified)window.roomFilters.show(names,room.filter,changeFilter);
  else window.roomFilters.hide()
 }
 async function changeFilter(id){
  const owner=room;
  if(!owner||!unified||id===owner.filter||id!=='all'&&!owner.members.some(t=>channel(t)===id))return;
  if(owner.t.historical){
   await window.waChat.open(owner.t);
   if(owner!==room||owner.t.historical)return
  }
  window.chatSelection?.close();window.waPlayback.stop();
  window.waChat.dates.hide();
  const gap=stream.scrollHeight-stream.clientHeight-stream.scrollTop;
  owner.positions.set(owner.filter,gap<36?0:gap);
  owner.filter=id;updateStrip();window.waChat?.activity?.changed();merge();chatControls.syncRoom();
  stream.scrollTop=stream.scrollHeight-stream.clientHeight-(owner.positions.get(id)||0);
  scheduleRead();
  const peer=owner.members.find(t=>t.feed==='genie');
  if(peer?.unread&&shows('genie'))load(peer)
 }
 function firstVisible(){
  const rows=stream.querySelectorAll(shows('whatsapp')?':scope > .post,:scope > .mediaAlbum':':scope > .post[data-feed],:scope > .mediaAlbum[data-telegram-album]'),top=stream.getBoundingClientRect().top;
  let low=0,high=rows.length;
  while(low<high){
   const mid=(low+high)>>>1;
   if(rows[mid].getBoundingClientRect().bottom>top)high=mid;else low=mid+1
  }
  return rows[low]
 }
 function overlay(t,posts){
  if(!outbox.size)return posts;
  const taken=new Set(),hidden=new Set(),local=[];
  // Resolve exact IDs first. Identical rapid sends can complete out of order.
  const rows=[...outbox].filter(r=>r.id===t.id&&r.account===t.account&&r.scope===room.scope);
  for(const r of rows.sort((a,b)=>Number(!!b.remote)-Number(!!a.remote))){
   const p=r.post;
   if(p.outgoingState==='failed'){local.push(p);continue}
   // A list notification can beat the send callback. Hold a likely echo
   // behind the clock until acknowledgement. Prefer the returned message
   // ID, falling back to one new matching self row for id-less bridges.
   const echo=posts.find(m=>m.mine&&!taken.has(m)&&(r.remote?String(m.key)===r.remote:
    !m.media&&m.text===p.text&&!r.before.has(m.key)&&m.at>=p.at-2000&&m.at<=p.at+120000));
   if(!echo){local.push(p);continue}
   taken.add(echo);
   if(p.outgoingState==='pending'){hidden.add(echo);local.push(p);continue}
   // A later refresh must not let a sibling pending send claim this ID.
   for(const other of rows)if(other!==r&&!other.remote&&other.post.text===echo.text)other.before.add(echo.key);
   retire(r);
   const row=room.rendered.get(p);
   if(row){
    // Keep the same outer bubble and its single entrance animation.
    // Bind actions only after a real provider ID exists.
    const actual=addPost(echo,document.createDocumentFragment(),true);
    row.chatPost=echo;row.inert=false;delete row.dataset.outgoingState;row.dataset.date=actual.dataset.date;
    row.replaceChildren(...actual.childNodes);room.rendered.set(echo,row)
   }
  }
  return hidden.size?[...posts.filter(p=>!hidden.has(p)),...local]:posts.concat(local)
 }
 // Label a run once, including after changing filters or inserting older
 // messages. Keep the underlying post and delivery state untouched.
 function showNumber(row,n,previous){
  const card=roomCard();
  const old=row.querySelector(':scope > .contactLine');
  if(!n||!card||card.phones.length<2){
   old?.remove();delete row.dataset.contactNumber;return ''
  }
  row.dataset.contactNumber=n;
  if(n===previous||row.closest('.mediaAlbum')){old?.remove();return n}
  const label=lineLabel(n)||l('טלפון','Phone');
  if(old&&old.lastChild.textContent===n&&old.firstChild.textContent===label)return n;
  const line=node('div','contactLine'),value=node('bdi','',n);
  value.dir='ltr';
  line.append(node('bdi','',label),value);
  if(old)old.replaceWith(line);else row.prepend(line);
  return n
 }
 function merge(update){
  if(!room||room.t.historical)return;
  const pinned=stream.scrollHeight-stream.scrollTop-stream.clientHeight<36;
  let anchor=pinned?null:firstVisible();
  const offset=()=>anchor.getBoundingClientRect().top-stream.getBoundingClientRect().top;
  const top=anchor&&offset();
  const showWA=shows('whatsapp'),wa=showWA?[...stream.querySelectorAll('.post[data-wa-id],.post[data-outgoing-source=whatsapp]:not([data-outgoing-media])')]:[];
  const arrivals=[];
  const extra=[...room.pages].flatMap(([t,page])=>{
   if(!shows(t.feed))return [];
   const posts=t.feed==='genie'?window.waChat.directPolls.fold(page.items,t.address):page.items;
   // Compare only this source's live tail. History paging, edits and ballots
   // folded into an existing poll must not become new arrival notifications.
   if(!pinned&&page===update?.page)for(const p of posts)
    if(!p.mine&&p.at>=update.after&&!update.cached.has(p.key))arrivals.push(p);
   const visible=overlay(t,posts);
   if(t.feed==='sms')for(const p of visible)if(!p.phone)p.phone=phone(t.address);
   return visible
  });
  const items=extra.sort((a,b)=>a.at-b.at);
  stream.querySelectorAll('.feedEarlier').forEach(el=>el.remove());
  // Keep existing nodes in place. Detaching every feed post on append
  // interrupts focus, selection and media even if the data is unchanged.
  const stale=new Set(stream.querySelectorAll('.post[data-feed]')),positions=[];
  let i=0;
  for(const item of items){
   while(i<wa.length&&wa[i].chatPost.at<=item.at)i++;
   let row=room.rendered.get(item);
   if(!row){
    row=addPost(item,document.createDocumentFragment(),true);
    room.rendered.set(item,row);
    if(item.outgoingState)row.inert=true
   }
   // An edit can replace the visible row while the local page refreshes.
   if(anchor?.chatPost&&anchor.chatPost.feed===item.feed&&anchor.chatPost.key===item.key)anchor=row;
   if(item.outgoingState&&row.dataset.outgoingState!==item.outgoingState)
    window.outgoingUI.update({row},item.outgoingState)
   const unit=wa[i]?.closest('.mediaAlbum')||wa[i];
   const next=unit?.previousElementSibling?.matches('.waUnread')?unit.previousElementSibling:unit;
   stale.delete(row);positions.push({row,next})
  }
  for(const row of stale)row.remove();
  stream.querySelectorAll('.day:not(.waUnread)').forEach(el=>el.remove());
  // Work backwards within a run of posts before the same WhatsApp row.
  // Inserting a new tail then leaves every previous neighbour intact.
  for(let k=positions.length-1;k>=0;k--){
   const {row,next}=positions[k],following=positions[k+1];
   const anchor=following&&following.next===next?following.row:next||null;
   if(row.parentNode!==stream||row.nextElementSibling!==anchor)stream.insertBefore(row,anchor)
  }
  if(room.members.some(t=>t.telegramMedia))window.groupTelegramAlbums?.(stream);
  let date,lastNumber='';
  for(const row of stream.querySelectorAll('.post')){
   if(!showWA&&!row.dataset.feed)continue;
   if(row.dataset.date!==date){
    date=row.dataset.date;lastNumber='';
    const unit=row.closest('.mediaAlbum')||row;
    const anchor=unit.previousElementSibling?.matches('.waUnread')?unit.previousElementSibling:unit;
    anchor.before(node('div','day',date))
   }
   if(row.chatPost.wa||row.chatPost.feed==='sms'){
    lastNumber=showNumber(row,row.chatPost.wa?number(room.t):phone(row.chatPost.phone),lastNumber)
   }else lastNumber='';
   if(row.chatPost.wa){
    const stamp=row.querySelector('.stamp');
    if(stamp&&!stamp.querySelector('.feedMark'))stamp.prepend(icon('whatsapp'))
   }
  }
  stream.querySelector('.tgEmpty')?.remove();
  const visiblePages=[...room.pages].filter(([t])=>shows(t.feed));
  if(!wa.length&&!items.length&&!stream.querySelector('.post[data-outgoing-media]')&&visiblePages.length&&visiblePages.every(([,page])=>page.loaded&&!page.error))
   stream.append(node('div','tgEmpty',l('אין הודעות עדיין','No messages yet')));
  for(const [t,page] of visiblePages)if(page.before||page.error){
   const title=(page.error?l('ניסיון נוסף','Retry'):l('הודעות קודמות','Earlier messages'))+' · '+labels[t.feed];
   const more=btn(title,'feedEarlier',()=>{more.disabled=true;load(t,page.error?page.retryOlder:true)});
   const control=stream.querySelector('.waLoad');if(control)control.after(more);else stream.prepend(more)
  }
  window.outgoingUI?.tail();
  if(pinned)stream.scrollTop=stream.scrollHeight;
  else if(anchor?.isConnected){
   // The desktop phone preview is scaled. Convert the remaining pixel shift
   // after native scroll anchoring back into the scroller's layout units.
   const height=stream.getBoundingClientRect().height;
   if(height)stream.scrollTop+=(offset()-top)*stream.clientHeight/height
  }
  stream.dispatchEvent(new CustomEvent('feedmerge',{detail:arrivals.map(p=>room.rendered.get(p))}))
 }
 // A Telegram row can be above the viewport even at the end of the
 // scroller, e.g. after outgoing messages or another linked source.
 function visibleTelegram(owner,t,read){
  const bounds=stream.getBoundingClientRect();
  const top=Math.max(0,bounds.top),bottom=Math.min(innerHeight,bounds.bottom);
  let latest;
  function consider(row){
   const p=row.chatPost;
   if(!p||p.mine||p.feed!=='telegram'||p.sourceID!==t.sourceID||owner.rendered.get(p)!==row||Number(p.key)<=read)return;
   const rect=row.getBoundingClientRect();
   const start=Math.max(top,rect.top),end=Math.min(bottom,rect.bottom);
   if(!rect.height||end-start<Math.min(24,rect.height/2))return;
   const x=(Math.max(0,rect.left)+Math.min(innerWidth,rect.right))/2;
   if(row.contains(document.elementFromPoint(x,(start+end)/2)))latest=p
  }
  for(let unit=firstVisible();unit&&unit.getBoundingClientRect().top<bottom;unit=unit.nextElementSibling){
   if(unit.classList.contains('mediaAlbum'))unit.querySelectorAll('.post').forEach(consider);
   else consider(unit)
  }
  return latest
 }
 async function readTelegram(){
  const owner=room;
  if(window.geniePrivacy?.incognito()||!owner||!shows('telegram')||owner.t.historical||document.hidden||glass.inert||by('room').inert||!chatInfo.hidden||!stream.clientHeight)return;
  const t=owner.members.find(t=>t.feed==='telegram');
  if(!t?.unread||!telegramRoom(t))return;
  const page=owner.pages.get(t);
  if(!page?.loaded||page.error||page.dirty||page.busy||page.reading)return;
  const latest=visibleTelegram(owner,t,page.read||0);
  if(!latest)return;
  if(window.geniePrivacy?.protectedMode()){
   if(!page.deferred||Number(latest.key)>Number(page.deferred.key))page.deferred=latest;
   return
  }
  return markTelegram(owner,t,page,latest)
 }
 function replyRead(t){
  if(!window.geniePrivacy?.protectedMode()||window.geniePrivacy.incognito()||!room||!telegramRoom(t))return;
  const owner=room,page=owner.pages.get(t);
  if(!page?.loaded||page.error||page.dirty||owner.t.historical)return;
  const current=shows('telegram')&&chatInfo.hidden?visibleTelegram(owner,t,page.read||0):null;
  const latest=current&&(!page.deferred||Number(current.key)>Number(page.deferred.key))?current:page.deferred;
  if(latest)return window.geniePrivacy.onReply(()=>markTelegram(owner,t,page,latest))
 }
 async function markTelegram(owner,t,page,latest){
  if(owner!==room||!telegramRoom(t)||document.hidden||page!==owner.pages.get(t)||Number(latest.key)<=(page.read||0))return;
  page.reading=true;
  const result=await ask('telegram','read',{jid:t.sourceID,maxId:latest.key});
  page.reading=false;
  if(!result.read||owner!==room||!telegramRoom(t))return;
  page.read=Math.max(page.read||0,Number(latest.key));
  if(page.items.findLast(p=>!p.mine)?.key!==latest.key){scheduleRead();return}
  if(t.lastInbound>latest.at)return;
  const peer=providers.get('telegram').rows.find(r=>r.id===t.id&&r.account===t.account);
  peer.unread=t.unread=0
 }
 let readFrame;
 function scheduleRead(){
  if(!readFrame&&room?.members.some(r=>r.telegramMedia&&r.unread))
   readFrame=requestAnimationFrame(()=>{readFrame=0;readTelegram()})
 }
 stream.addEventListener('scroll',scheduleRead,{passive:true});
 by('room').addEventListener('transitionend',e=>{if(e.target===by('room'))scheduleRead()});
 const readVisibility=new MutationObserver(scheduleRead);
 readVisibility.observe(by('room'),{attributes:true,attributeFilter:['inert']});
 readVisibility.observe(by('chatInfo'),{attributes:true,attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',scheduleRead);
 // Retain only affected IDs from the mounted dialog. A resumed app may
 // have missed updates entirely, so recheck its loaded window once.
 function invalidateTelegram(account,peer,ids,readThrough){
  // Discard edits/deletions even when the affected conversation is closed.
  // A bare resume signal only requests reconciliation of the current page.
  if(ids?.length)recent.forget('telegram',peer==null?null:'tg.'+account+'.'+peer);
  const t=room?.members.find(t=>t.telegramMedia&&t.account===account);
  if(!t||peer!=null&&t.sourceID!=='tg.'+account+'.'+peer)return;
  const page=room.pages.get(t);
  if(!page?.items.length)return;
  const changed=ids&&new Set(ids.map(String));
  const affected=page.items.filter(p=>!changed||changed.has(p.key)||p.mine&&p.receipt?.status!==4&&Number(p.key)<=readThrough);
  if(affected.length)page.dirty=new Set([...(page.dirty||[]),...affected.map(p=>p.key)])
 }
 function telegramPost(t,p){
  const {at,mine,text,media,card,sender,receipt,entities,linkPreview,edited,replyTo,reactions,ownReaction}=p;
  return {at,mine,text,media,card,sender,receipt,entities,linkPreview,edited,replyTo,reactions,ownReaction,
   feed:'telegram',key:p.id,sourceID:t.sourceID,kind:media?.kind||card?.kind||'text',readOnly:!t.canSend}
 }
 function telegramQuotes(t,items,cached){
  const lookup=new Map(items.map(p=>[p.key,p]));
  return items.map(p=>{
   const old=cached.get(p.key);
   if(p.replyTo){
    const original=lookup.get(p.replyTo);
    const reply=original?.entities?.some(r=>r.type==='spoiler')?l('טקסט מוסתר','Hidden text'):
     original?.text?.slice(0,180)||(original?.media?.kind==='audio'&&!original.media.fileAudio?voiceMessageLabel(original.media.seconds):
      original?.media||original?.card?l('קובץ מצורף','Attachment'):l('ההודעה המקורית','Original message'));
    const replySender=original?.mine?l('אני','You'):original?.sender||(!t.group&&t.name)||'';
    if(p.reply!==reply||p.replySender!==replySender)p={...p,reply,replySender}
   }
   if(!old||old===p)return p;
   if(JSON.stringify(old)===JSON.stringify(p))return old;
   return window.telegramMedia.updateStatus?.(old,p,room.rendered.get(old))?old:p
  })
 }
 async function load(t,older=false){
  const owner=room;
  if(!owner?.members.includes(t))return;
  if(t.smsTicket){
   owner.pages.set(t,{items:[],loaded:true});return
  }
  let page=owner.pages.get(t),loading,timer;
  if(!page){
   page={items:[],privateVisit:recent.privateVisit()};
   owner.pages.set(t,page);
   // Reuse only display data for this exact provider and identity. A room
   // becomes eligible for read receipts only after an authoritative page.
   if((!t.pending||isMeta(t.feed))&&owner.scope&&owner.scope===scope())recent.restore(t,items=>{
    if(room!==owner||owner.pages.get(t)!==page||owner.scope!==scope()||page.loaded||page.revoked||page.dirty)return false;
    page.items=items;loading?.remove();merge();return true
   })
  }
  if(!t.telegramMedia&&!isMeta(t.feed)&&t.feed!=='sms')return fetchPage(t,older);
  // Collapse invalidations into one trailing refresh per open room.
  if(page.busy){if(older)page.more=true;else page.refresh=true;return}
  page.busy=true;
  if(!page.loaded&&!page.error&&!page.items.length&&owner.t===t){
   timer=setTimeout(()=>{
    if(room!==owner||owner.pages.get(t)!==page||page.items.length||!shows(t.feed))return;
    loading=node('div','tgLoading',l('טוען הודעות…','Loading messages…'));
    loading.setAttribute('role','status');stream.append(loading)
   },200)
  }
  try{await fetchPage(t,older)}
  finally{
   clearTimeout(timer);loading?.remove();page.busy=false;
   if(owner===room&&owner.pages.get(t)===page){
    if(page.more&&page.before){page.more=false;load(t,true)}
    else if(page.refresh){page.refresh=false;load(t)}
    else scheduleRead()
   }
  }
 }
 async function fetchPage(t,older){
  const owner=room,page=owner.pages.get(t)||{items:[]},ticket=++serial;
  const dirty=page.dirty;
  page.ticket=ticket;owner.pages.set(t,page);
  if(t.pending){
   if(isMeta(t.feed)){page.error=true;page.retryOlder=older;merge()}
   return
  }
  let before=older?page.before:null,cacheable,headSize;
  let items=older?page.items:[];
  const request={jid:t.sourceID,...(t.feed==='genie'?{address:t.address}:isMeta(t.feed)?{account:t.account}:{})};
  const cached=new Map(page.items.map(p=>[p.key,p]));
  do{
   const r=await ask(t.feed,'thread',{...request,...(before?{before}:{})});
   if(room!==owner||owner.pages.get(t)!==page||page.ticket!==ticket)return;
   if(!Array.isArray(r.messages)){
    if(['scope','permission','auth','revoked','changed','destination_changed','forbidden'].includes(r.error)){
     page.revoked=true;page.items=[];page.before=null;recent.forget(t.feed,t.sourceID)
    }
    page.error=true;page.retryOlder=older;merge();
    if(!page.items.length&&t.feed!=='telegram'&&!isMeta(t.feed)&&r.error!=='cancelled')unavailable();
    return
   }
   if(!before){
    cacheable=r.cacheable;headSize=r.messages.length;
    // An encrypted snapshot may have arrived during the request. Reuse
    // matching nodes so selection, scroll and playing media survive.
    if(!page.loaded&&!cached.size)for(const p of page.items)cached.set(p.key,p)
   }
   const block=r.messages.map(p=>{
    if(t.telegramMedia)return telegramPost(t,p);
    const old=cached.get(p.id);
    if(isMeta(t.feed)){
     const sender=t.group&&!p.mine?p.sender:undefined;
     if(old&&old.at===p.at&&old.text===p.text&&old.mine===p.mine&&old.sender===sender)return old;
     return {at:p.at,text:p.text,mine:p.mine,sender,feed:t.feed,key:p.id}
    }
    const media=t.feed==='genie'&&/^[a-f0-9]{64}$/.test(p.media?.token)&&
     ['photo','video','audio','file','sticker'].includes(p.media.kind)?p.media:null;
    const origin=t.feed==='sms'?phone(p.phone)||phone(t.address):undefined;
    if(old&&old.at===p.at&&old.text===p.text&&old.mine===p.mine&&old.phone===origin&&old.media?.token===media?.token&&old.media?.played===media?.played)return old;
    return {at:p.at,text:p.text,mine:p.mine,feed:t.feed,key:p.id,phone:origin,...(media?{media:{...media,peer:t.address},kind:media.kind}:{})}
   });
   items=block.concat(items);
   if(t.telegramMedia&&page.loaded&&!older&&block.length&&r.before&&cached.has(block[0].key)){
    // The fresh edge overlaps our mounted history. Reuse the older
    // prefix and its cursor without downloading every deep page again.
    const index=page.items.indexOf(cached.get(block[0].key));
    const prefix=page.items.slice(0,index);
    if(index>0&&!prefix.some(p=>dirty?.has(p.key))){items=prefix.concat(items);before=page.before;break}
   }
   if(before===r.before||!block.length){before=null;break}
   before=r.before
  }while(before&&page.loaded&&items.length<page.items.length);
  let unique=[...new Map(items.map(p=>[p.key,p])).values()];
  if(t.telegramMedia){
   if(!older&&page.dirty===dirty)page.dirty=null;
   // Live traffic must not grow a pinned room indefinitely. Retain two
   // pages plus the depth explicitly requested with Earlier messages.
   if(older)page.keep=Math.max(page.keep||80,unique.length);
   const limit=page.keep||80;
   if(!older&&unique.length>limit&&stream.scrollHeight-stream.scrollTop-stream.clientHeight<36){
    unique=unique.slice(-limit);before=unique[0].key
   }
   unique=telegramQuotes(t,unique,cached)
  }
  const repaint=(!page.loaded&&!page.items.length)||page.error||page.before!==before||unique.length!==page.items.length||unique.some((p,i)=>p!==page.items[i]);
  const update=repaint&&page.loaded&&!older?{page,cached,after:page.items.reduce((at,p)=>Math.max(at,p.at),0)}:null;
  // Never append a cached prefix to the first live page. Messages may
  // have been edited or removed since the previous visit.
  if(!older&&owner.scope&&owner.scope===scope()){
   if(cacheable===false||!headSize)recent.forget(t.feed,t.sourceID);
   else if(!page.privateVisit&&!page.dirty&&!page.refresh)recent.save(t,unique.slice(-headSize),cacheable)
  }
  page.loaded=true;page.error=false;page.before=before;page.items=unique;
  for(const p of page.items)if(!p.mine)t.lastInbound=Math.max(inbound(t),p.at);
  route();if(repaint)merge(update);
  if(!window.geniePrivacy?.incognito()&&!owner.t.historical&&t.feed==='github'&&t.unread&&shows('github')&&!document.hidden&&!glass.inert&&chatInfo.hidden&&page.items.length){
   // Only clear this device's exact snapshot. No remote read receipt.
   await ask('github','read',{jid:t.sourceID,id:page.items.at(-1).key})
  }
  if(!window.geniePrivacy?.incognito()&&t.feed==='genie'&&shows('genie')&&t.unread>0&&!document.hidden&&!glass.inert&&!owner.t.historical&&chatInfo.hidden&&page.items.length){
   const result=await ask('genie','read',request);
   const peer=pair(owner.t);
   if(!result.error&&page.ticket===ticket&&peer?.id===t.id)peer.unread=t.unread=0
  }
 }
 const send=by('send'),badge=btn('','feedRoute',choose);
 badge.hidden=true;badge.setAttribute('aria-live','polite');
 badge.setAttribute('aria-haspopup','dialog');badge.setAttribute('aria-controls','chatInfo');
 who.after(badge);
 const readOnlyLabel=node('div','telegramReadOnly'),sendHint=node('small','feedSendHint');
 sendHint.hidden=true;by('sendForm').before(sendHint);
 by('sendForm').after(readOnlyLabel);
 function bind(t,rebind=false){
  glass.toggleAttribute('data-friend',!!pair(t));
  if(t===room?.t){sync(t,t.posts,true);return}
  revokeUpload();
  if(!t&&room?.review){parkReview(room);draft.value=''}
  glass.removeAttribute('data-telegram-media');glass.removeAttribute('data-telegram-readonly');
  sendHint.hidden=true;sendHint.replaceChildren();
  window.roomFilters.hide();glass.removeAttribute('data-room-channel');
  room=null;badge.hidden=true;badge.replaceChildren();badge.removeAttribute('aria-busy');badge.removeAttribute('aria-label');badge.removeAttribute('title');glass.removeAttribute('data-feed-route');
  send.removeAttribute('aria-busy');
  by('star').hidden=!!t?.feed;
  if(!t||!t.feed&&!t.wa||!providers.size&&!pair(t))return;
  const members=membersFor(t);
  if(members&&window.genieSourceAlerts)for(const member of members)
   if(member.feed)window.genieSourceAlerts.clear(member.feed,member.sourceID);
  if(!members||members.length===1&&t.wa&&!smsNumber(t))return;
  members[members.findIndex(r=>r.id===t.id)]=t;
  const key=routeKey(t);
  room={t,key,members,localCard:t.smsTicket?t.contact:null,filter:'all',positions:new Map(),scope:scope(),pages:new Map(),rendered:new WeakMap(),route:rebind?t:null};
  // Opening New chat from a channel is a choice for this visit only.
  // Never rewrite a saved delivery preference for the unified conversation.
  if(!rebind&&inboxMain.composeSource){
   room.composeTarget=channel(t)===inboxMain.composeSource?t:members.find(m=>channel(m)===inboxMain.composeSource);
   if(!room.composeTarget)room.needsChoice=true
  }
  sync(t,t.posts);
  for(const item of members)if(item.feed)load(item);
  if(outbox.size)merge();
  // The newest inbox page can omit years-old lines for this contact.
  // Resolve just this open contact without walking every older SMS page.
  if(unified&&canDeviceCard(t)&&providers.get('sms').before)refreshSms();
  else loadCompact(room)
 }
 async function loadCompact(owner){
  if(!owner||!canDeviceCard(owner.t)||roomCard()||owner.lookingUp)return;
  const state=providers.get('sms'),n=number(owner.t);
  owner.lookingUp=true;
  const result=await ask('sms','contact',{phone:n});
  owner.lookingUp=false;
  if(room!==owner||owner.scope!==scope()||state!==providers.get('sms')||!canDeviceCard(owner.t)||number(owner.t)!==n)return;
  const contact=compactCard(result.contact,n);
  if(!contact)return;
  if(unified&&contact.phones.length>1){
   const cards=indexCards([...state.rows,{contact}]);
   if(!cards.has(n))return;
   state.cards=cards;
   refreshNumbers(state,n,contact);
   return
  }
  owner.localCard=contact;
  route();merge();
  if(owner.picker?.isConnected)choose()
 }
 function sync(t,batch,reorder=false){
  if(!room||room.t!==t)return;
  if(t.historical&&unified){
   room.beforeHistory??=room.filter;
   room.filter='whatsapp'
  }else if(room.beforeHistory){
   room.filter=room.beforeHistory;delete room.beforeHistory
  }
  for(const p of batch)if(p.wa&&!p.mine&&!['deleted','notice','unavailable'].includes(p.kind))t.lastInbound=Math.max(inbound(t),p.at);
  route();
  if(reorder&&room.pages.size)merge()
 }
 function route(){
  updateStrip();
  const {members,key}=room,choice=choices.get(key);
  const latest=members.reduce((a,b)=>{
   if(inbound(a)!==inbound(b))return inbound(a)>inbound(b)?a:b;
   if(!roomCard()||a.feed!=='sms'||b.feed!=='sms')return a;
   // Sent-only histories and tied provider timestamps have no unique
   // last sender. Prefer recent use, then the card's marked default.
   const recent=(post(a)?.at||0)-(post(b)?.at||0);
   return recent?recent>0?a:b:lineFor(number(b))?.primary?b:a
  });
  let target=choice&&choice.at>=inbound(latest)?members.find(t=>t.id===choice.id)||latest:latest;
  const peer=pair(room.t);
  glass.toggleAttribute('data-friend',!!peer);
  if(peer&&peer.pin!=='auto'&&(target?.wa||target?.feed==='genie')){
   target=peer.pin==='whatsapp'?room.t:members.find(t=>t.id===peer.id)
  }
  if(room.composeTarget)target=members.includes(room.composeTarget)?room.composeTarget:null;
  if(room.needsChoice)target=null;
  if(room.route&&room.route!==target){
   if(draft.value||room.submission)room.review=true;
   if(!target?.wa&&dictate)endDictation()
  }
  room.route=target;
  if(room.upload&&!room.upload.current())revokeUpload();
  badge.hidden=false;
  if(!target?.wa&&room.t.compose)delete room.t.compose;
  const id=target?channel(target):'';
  const busy=!!peer&&sending(peer.id);
  const detail=target?.pending?l('החיבור לא זמין','Unavailable'):busy&&id==='genie'?l('ממתינים לאישור מסירה…','Waiting for receipt…'):target&&destination(target);
  const label=target?labels[id]+' · '+detail:l('בחירת יעד','Choose destination');
  // Make the selected address visible before the send gesture, including
  // in a merged thread where the contact name alone can be ambiguous.
  const multiple=roomCard()?.phones.length>1;
  const address=target?.canSend&&!target.pending&&['sms','gmail'].includes(id)?target.address:
   multiple&&target?.wa?number(target):'';
  const cost=address&&id==='sms'?l(' · ייתכן חיוב על SMS',' · SMS rates may apply'):'';
  const title=multiple&&address&&id!=='gmail'?lineLabel(address)||labels[id]:'';
  if(sendHint.textContent!==title+address+cost||sendHint.hidden!==!address){
   sendHint.hidden=!address;
   const exact=node('bdi','',address);
   if(phone(address))exact.dir='ltr';
   sendHint.replaceChildren(...(title?[node('bdi','sendLine',title)]:[]),...(address?[exact,cost]:[]))
  }
  if(badge.getAttribute('aria-busy')!==String(busy)){
   badge.setAttribute('aria-busy',String(busy));
   send.setAttribute('aria-busy',String(busy))
  }
  // Keep the address in the chooser and the accessible name. Changing
  // networks must never resize the message field or move the Magic Line.
  const hint=l('בחירת ערוץ שליחה','Choose sending platform')+' · '+label;
  if(badge.getAttribute('aria-label')!==hint){
   const short=!target||target.pending?label:labels[id];
   badge.replaceChildren(...(id?[icon(id)]:[]),node('bdi','',short),iconEl('findDown'));
   badge.setAttribute('aria-label',hint);badge.title=hint;
  }
  glass.toggleAttribute('data-telegram-media',!!target?.telegramMedia&&target.canSend);
  const readOnly=(target?.feed==='telegram'||isMeta(target?.feed))&&!target.canSend;
  glass.toggleAttribute('data-telegram-readonly',readOnly);
  if(readOnly)readOnlyLabel.textContent=l('קריאה בלבד','Read only');
  const sendLabel=l('שליחה','Send')+' · '+label;
  if(send.getAttribute('aria-label')!==sendLabel)send.setAttribute('aria-label',sendLabel);
  if(glass.dataset.feedRoute!==id){
   if(by('emojis').hasAttribute('data-stickers'))hideEmojis();
   glass.dataset.feedRoute=id;
   window.waChat.callHeader(room.t)
  }
  if(room.picker?.isConnected)markChoice();
  if(target&&!acceptsReply(replyTarget,target))room.review=true;
  window.waChat?.activity?.changed();
  chatControls.syncRoom()
 }
 function initialDraft(t){
  if(!room||room.t!==t)return;
  const parked=reviews.get(t.id);
  if(parked){
   reviews.delete(t.id);
   if(parked.scope===scope()&&parked.members.length===room.members.length&&
      parked.members.every(m=>room.members.some(row=>m.id===row.id&&m.account===row.account))){
    room.review=true;room.draft=parked.draft;
    return room.draft.value
   }
  }
  const id=room.route?.id,saved=drafts.get(id);
  if(saved&&(!saved.scope||saved.scope!==scope()||saved.account!==room.route.account))drafts.delete(id);
  room.draft=drafts.get(id);
  return room.route?.wa?(window.waChat.pendingText(t)?'':t.draft||''):room.draft?.value||''
 }
 // Reopening a room can restore a still-pending submission. A fresh edit
 // owns a new revision even when the user types the same text again.
 draft.addEventListener('input',()=>{
  if(room?.review)room.draft={value:draft.value,at:Date.now()};
  else if(room&&room.scope===scope()){
   if(room.draft&&sending(room.route?.id))room.draft.edited=true;
   if(!room.needsChoice&&!draft.readOnly&&!replyTarget)telegramDrafts.update(room.route,draft.value)
  }
 });
 function keepDraft(t){
  if(!room||room.t!==t)return !!t.feed;
  if(room.scope!==scope())return true;
  // Select-all, delete and retype must neither authorize the suggested
  // route nor erase an unrelated draft already saved on that route.
  // The empty editor is ours until the next user edit. Keep the submitted
  // revision available for Back, cancellation and failure recovery.
  if(room.submission===room.draft&&room.submission&&!room.submission.edited&&!draft.value)return true;
  if(room.review){
   if(room.draft?.value!==draft.value)room.draft={value:draft.value,at:Date.now()};
   return true
  }
  if(room.submission&&draft.value!==room.submission.value)room.submission.edited=true;
  if(room.route?.wa)return false;
  if(room.route){
   const id=room.route.id;
   if(!draft.value){drafts.delete(id);room.draft=null}
   else if(room.draft?.value!==draft.value||room.draft!==drafts.get(id)){
    room.draft=revision(room);drafts.set(id,room.draft)
   }
  }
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
  const copy=node('bdi','',detail);
  const n=typeof detail==='string'&&detail.match(/^\+[1-9]\d{6,14}(?=$|\s)/)?.[0];
  if(n){
   // The line can contain an RTL price notice after a LTR number.
   // Isolate just the number, including its leading plus sign.
   const digits=node('bdi','deviceDigits',n);digits.dir='ltr';
   copy.replaceChildren(digits,detail.slice(n.length))
  }
  label.append(node('bdi','',title),copy);key.append(label);body.append(key);return key
 }
 CHANNEL_CENTER
 function sources(focus){
  if(!started&&ids.some(driver)){
   window.chatFeeds.start();defaultChatKind('people');setMode('inbox')
  }
  const body=panel(l('ערוצים וחיבורים','Channels and connections'));
  body.dataset.sourceList='';
  const wa=window.waChat;
  const missing=l('לא זמין במכשיר זה','Unavailable on this device');
  const offline=glass.dataset.wa==='offline',startWA=wa.live?null:wa.menuItems()[0]?.[2];
  option(body,'whatsapp','WhatsApp',wa.live?(offline?l('לא מקוון','Offline'):l('מחובר','Connected')):
   startWA?l('המשך עם WhatsApp','Continue with WhatsApp'):missing,wa.live?()=>{
    if(!wa.live)return sources();
    const page=panel('WhatsApp',()=>sources('whatsapp'));
    for(const [glyph,name,action] of wa.menuItems()){
     if(glyph!=='waPhone'&&glyph!=='waAlert')continue;
     option(page,null,name,'',()=>{closeChatInfo();action()})
    }
   }:startWA&&(()=>{closeChatInfo();startWA()}));
  option(body,'genie',l('ג׳יני ישיר','Genie Direct'),driver('genie')?
   l('חיבור דרך התפריט בשיחת WhatsApp פרטית','Connect from a private WhatsApp chat menu'):missing);

  if(typeof window.GenieHost?.manageMac==='function')option(body,null,'Genie · Mac',
   window.GenieHost.hasMacViewer()?l('ניהול הקישור למק','Manage linked Mac'):l('מזהה Genie וצימוד מק','Genie ID and Mac pairing'),()=>window.GenieHost.manageMac());
  const button=option(body,'sms','SMS',missing,sms&&(()=>{
   if(smsProblem&&sourcePanel.status.enabled)changed('sms');
   else ask('sms','settings')
  }));
  if(sms){
   const initial={};
   sourcePanel={button,body,status:initial};button.disabled=true;
   button.querySelector('bdi:last-child').textContent=l('בדיקת הרשאות…','Checking permissions…');
   ask('sms','state').then(status=>{
    if(!body.isConnected||sourcePanel?.status!==initial)return;
    sourcePanel.status=status;renderSms()
   })
  }
  for(const id of ids.slice(1)){
   const adapter=driver(id);
   if(id==='github'){
    githubRow(body);
    continue
   }
   if(isMeta(id)){
    option(body,id,labels[id],adapter?meta.detail(id):missing,adapter?.open);
    continue
   }
   const setup=id==='gmail'&&window.geniePhoneGmail?l('בחירת חשבון Google · קריאה בלבד','Choose Google account · Read only'):l('חיבור חשבון','Connect account');
   const connected=adapter?.paired?.()||providers.get(id)?.loaded;
   option(body,id,labels[id],!adapter?.open?missing:connected?l('ניהול החיבור','Manage connection'):setup,adapter?.open&&(()=>{
    closeChatInfo();adapter.open()
   }))
  }
  const gmail=window.geniePhoneGmail;
  if(gmail?.searchable())option(body,null,l('חיפוש בדואר הנכנס של Gmail','Search Gmail Inbox'),
   l('חיפוש לפי שולח, נושא או תוכן','Find mail by sender, subject or content'),()=>{
    gmail.find(panel('Gmail',sources),option,c=>{
     const state=providers.get('gmail'),t=normalize('gmail',c);
     if(!state||!t||!gmail.searchable())return unavailable();
     // One selected thread joins the regular feed with the usual reply checks.
     state.rows=state.rows.filter(r=>r.sourceID!==t.sourceID).concat(t);
     closeChatInfo();openRoom(t)
    })
   });
  option(body,'agents',l('סוכנים וספקי AI','Agents and AI providers'),
   l('ניהול ספקים','Manage providers'),window.agentPeer?.providers&&(()=>{
    closeChatInfo();window.agentPeer.providers()
   }));
  channelCenter(body,focus);
  const mesh=l('תכנון מסלול · Mesh ו־LoRa','Mesh & LoRa');
  const entry=option(body,null,mesh,l('הדגמת מסלולים והכנת הודעה קצרה','Explore routes and prepare a short text'),()=>{
   const page=panel(mesh,()=>{
    sources();chatInfo.querySelector('.meshEntry')?.focus()
   });
   const root=node('section','meshPlanner');page.append(root);
   mountMeshPlanner(root,stage.dir==='rtl')
  });
  entry.classList.add('meshEntry');
  entry.prepend(iconEl('meshRadio'));
 }
 // The session link is keyed by a full phone number. A name only filters
 // the choices. Keep each distinct, verified line of a multi-number card.
 function linkTargets(item){
  const targets=new Map();
  for(const group of groups(window.waChat.rows)){
   if(group.some(t=>t.feed===item.feed))continue;
   for(const person of group){
    if(!person.wa&&person.feed!=='sms')continue;
    const n=number(person);
    if(n&&!targets.has(n))targets.set(n,{person,group})
   }
  }
  return targets
 }
 function changeLink(item,numberToLink){
  const owner=room;
  const body=panel(numberToLink?l('קישור לאיש קשר','Link to contact'):l('הפרדת שיחות','Separate chats'),choose);
  body.append(node('p','',labels[item.feed]+' · '+item.address),node('p','',numberToLink||number(item)),
   node('p','',l('השינוי חל עד לסיום ההפעלה. הודעות לא יועברו בין החשבונות.','This change lasts for this session. Messages stay in their original accounts.')));
  option(body,null,numberToLink?l('זה אותו אדם · קישור','Same person · Link'):l('הפרדה','Separate'),'',()=>{
   if(room!==owner||scope()!==owner.scope||!owner.members.includes(item))return;
   // A provider may have disconnected or resolved a different identity
   // between the search result and the explicit confirmation.
   if(numberToLink&&!linkTargets(item).has(numberToLink)){chooseLink(item);return}
   choices.delete(owner.key);choices.delete(numberToLink);
   links.set(item.id,{account:item.account,phone:numberToLink||''});
   closeChatInfo();leaveRoom();forgetReviews(item.feed,item.id)
  })
 }
 function chooseLink(item){
  const body=panel(l('בחירת איש קשר','Choose a contact'),choose);
  const field=node('label','lookup linkLookup'),input=node('input');
  input.type='search';input.dir='auto';input.autocomplete='off';input.maxLength=96;
  input.placeholder=l('חיפוש לפי שם או מספר טלפון','Search by name or phone number');
  input.setAttribute('aria-label',input.placeholder);
  field.append(iconEl('search'),input);body.before(field);
  const fold=s=>String(s??'').trim().toLocaleLowerCase().replace(/[׳’']/g,'');
  const owner=room,wa=window.waChat;
  const current=()=>body.isConnected&&room===owner&&owner.scope===scope()&&owner.members.includes(item);
  let contacts,loading=false;
  function collect(){
   contacts=Array.from(linkTargets(item),([phone,{person,group}])=>({person,phone,names:group.map(t=>fold(t.name))}))
  }
  function render(){
   const q=fold(input.value),digits=smsDigitsOf(q).replace(/^\+/,'');
   body.replaceChildren();
   for(const {person,phone,names} of contacts){
    if(q&&!names.some(name=>name.includes(q))&&!(digits&&phone.includes(digits)))continue;
    option(body,channel(person),person.name,phone,()=>{if(current())changeLink(item,phone)})
   }
   if(!body.childElementCount)body.append(node('p','',q?l('לא נמצאו אנשי קשר','No matching contacts'):l('אין שיחות טלפון מתאימות','No eligible phone chats')));
   if(wa.loadMoreContacts||providers.get('sms')?.before){
    const more=btn(l('טעינת שיחות קודמות','Load older chats'),'waLoad',async()=>{
     if(loading||!current())return;
     loading=more.disabled=true;
     try{
      await Promise.all([wa.loadMoreContacts?.(),providers.get('sms')?.before&&changed('sms',true)])
     }finally{
      loading=false;
      if(current()){collect();render()}
     }
    });
    more.disabled=loading;body.append(more)
   }
  }
  input.oninput=()=>{render();body.scrollTop=0};
  collect();render()
 }
 function applyDestination(owner){
  if(owner!==room||owner.scope!==scope())return;
  const source=owner.route;
  closeChatInfo();owner.composeTarget=null;owner.needsChoice=false;route();owner.review=false;
  if(owner.route!==source)owner.smsOrigin=source?.wa&&owner.route?.feed==='sms'&&draft.value?
   window.waChat.transferDraft(source,draft.value):null;
  if(owner.route&&!shows(channel(owner.route)))changeFilter('all');
  if(!draft.value)draft.value=initialDraft(owner.t);
  if(owner.t.wa&&owner.members.length===1&&!smsNumber(owner.t))unmix();
  updateDraft();draft.focus({preventScroll:true})
 }
 async function selectSms(owner,n,button,apply){
  const valid=()=>owner===room&&owner.scope===scope()&&!replyTarget&&!owner.submission&&
   button.isConnected&&!chatInfo.hidden&&providers.get('sms')?.compose&&
   phone(n)&&(number(owner.t)===n||lineFor(n));
  if(!valid())return;
  const routes=smsRoutes(owner.members,owner.route);
  let t=routes.get(n);
  if(!t&&routes.has(n))return smsError('invalid');
  if(!t){
   button.disabled=true;
   const result=await ask('sms','selectNumber',{phone:n});
   button.disabled=false;
   if(!valid())return;
   const target=smsTarget(result,owner.t.name);
   if(!target||target.address!==n||!target.canSend){closeChatInfo();return smsError(result.error)}
   if(!unified||owner.t.smsTicket){
    const text=draft.value,origin=owner.route?.wa&&text?window.waChat.transferDraft(owner.route,text):null;
    closeChatInfo();openRoom(target);
    if(text&&!draft.value&&room?.route===target){room.smsOrigin=origin;draft.value=text;updateDraft()}
    return
   }
   t=owner.members.find(m=>m.id===target.id);
   if(!t){
    // The Android bridge issues one first-SMS ticket at a time.
    owner.members=owner.members.filter(m=>{
     if(!m.smsTicket)return true;
     owner.pages.delete(m);return false
    });
    t=target;owner.members.push(t);load(t)
   }
  }
  if(!t.canSend)return smsError('sim');
  choices.set(owner.key,{id:t.id,at:Math.max(Date.now(),...owner.members.map(inbound)),feed:'sms'});
  apply()
 }
 async function deviceCard(t,back){
  const owner=room,n=number(t);
  if(owner?.t!==t||!canDeviceCard(t)||owner.scope!==scope())return;
  const body=owner.cardPanel=panel(l('פרטי איש הקשר','Contact details'),back);
  body.setAttribute('aria-busy','true');
  const result=await ask('sms','contact',{phone:n,detail:true});
  if(!body.isConnected||room!==owner||owner.scope!==scope()||!canDeviceCard(t)||n!==number(t))return;
  body.removeAttribute('aria-busy');
  const card=compactCard(result.contact,n);
  if(!card||cardFor(t)&&cardFor(t).key!==card.key){
   body.append(node('p','',l('אין כרטיס תואם. יש לבדוק את אנשי הקשר במכשיר.','No matching card. Check the contact on this device.')));
   return
  }
  owner.localCard=card;
  deviceCardView(body,{...card,fields:result.contact.fields},
   providers.get('sms')?.compose&&!replyTarget&&!owner.submission&&!dictate&&!voiceNote?
    (address,button)=>selectSms(owner,address,button,()=>applyDestination(owner)):null)
 }
 function markChoice(){
  const id=room.route&&channel(room.route);
  const selected=!room.composeTarget&&(id==='genie'||id==='whatsapp')&&preferred(room.t)==='auto'?'auto':id;
  for(const key of room.picker.querySelectorAll('[data-route]')){
   const pressed=String(key.dataset.route===selected&&(key.destination===undefined||key.destination===room.route?.id));
   if(key.getAttribute('aria-pressed')!==pressed)key.setAttribute('aria-pressed',pressed)
  }
 }
 function busyNotice(){
  notice(l('ההודעה הקודמת עדיין נשלחת. הטיוטה נשמרה.','Previous message still sending. Draft kept.'))
 }
 function choose(){
  if(!room||voiceNote||dictate?.on)return;
  if(room.submission)return busyNotice();
  if(dictate)endDictation();
  const owner=room,body=panel(l('בחירת יעד','Choose destination')),peer=pair(room.t);
  room.picker=body;chatInfo.restoreTo=badge;
  body.append(node('p','',peer?
   l('הבחירה בין WhatsApp לג׳יני תישמר לאיש הקשר הזה.','Your choice between WhatsApp and Genie is saved for this contact.'):
   l('התשובה תישלח דרך המקור שנבחר או המקור שממנו התקבלה הודעה, לפי המאוחר מביניהם.','Replies use your latest choice or the last incoming message, whichever is newer.')));
  const apply=()=>applyDestination(owner);
  const routes=smsRoutes(room.members,owner.route);
  for(const t of room.members){
   if(t.feed==='sms'&&routes.get(t.address)&&routes.get(t.address)!==t)continue;
   const id=channel(t),blocked=t.feed&&!t.canSend||!acceptsReply(replyTarget,t);
   const subtitle=lineLabel(number(t));
   const key=option(body,id,labels[id]+(subtitle?' · '+subtitle:''),destination(t)+(blocked?' · '+l('קריאה בלבד','Read only'):''),!blocked&&(()=>{
    if(room!==owner||room.scope!==scope()||!room.members.includes(t)||!t.wa&&!t.canSend)return;
    if(peer&&(t.wa||t.feed==='genie'))setPreferred(room.t,id);
    else choices.set(room.key,{id:t.id,at:Math.max(Date.now(),...room.members.map(inbound)),feed:id});
    apply()
   }));
   key.dataset.route=id;key.destination=t.id;key.contactNumber=number(t)
  }
  const n=number(room.t);
  if(n&&providers.get('sms')?.compose&&!replyTarget){
   for(const {number:address} of roomCard()?.phones||[{number:n}]){
    if(owner.members.some(t=>t.feed==='sms'&&t.address===address))continue;
    const subtitle=lineLabel(address);
    const key=option(body,'sms','SMS'+(subtitle?' · '+subtitle:''),
     address+l(' · ייתכן חיוב על SMS',' · SMS rates may apply'),
     button=>selectSms(owner,address,button,apply));
    key.dataset.route='sms';key.destination='';key.contactNumber=address
   }
  }
  if(roomCard()?.phones.length>1)body.classList.add('numberRoutes');
  if(canDeviceCard(room.t)){
   const details=option(body,null,l('פרטי איש הקשר','Contact details'),
    l('מספרים ופרטים מהמכשיר','Numbers and details on this device'),()=>deviceCard(owner.t,choose));
   details.dataset.deviceCard='';details.prepend(iconEl('contactBook','feedMark'))
  }
  if(n&&window.waChat.live&&!replyTarget){
   for(const {number:address} of roomCard()?.phones||[{number:n}]){
    if(owner.members.some(m=>m.wa&&number(m)===address))continue;
    const subtitle=lineLabel(address);
    const key=option(body,'whatsapp','WhatsApp'+(subtitle?' · '+subtitle:''),address,async button=>{
     if(room!==owner||room.scope!==scope()||replyTarget||owner.submission||
        number(owner.t)!==address&&!lineFor(address))return;
     // Different WhatsApp numbers are distinct service accounts. Only
     // open a sibling after the user chooses its full destination.
     const next=await window.waChat.openPhone(button,address,owner.t);
     if(!next||room?.t!==next||number(next)!==address||owner.scope!==scope())return;
     if(room.route!==next){
      room.composeTarget=next;room.needsChoice=false;route();room.review=false;
      draft.value=initialDraft(next);updateDraft()
     }
    });
    key.dataset.route='whatsapp';key.destination='';key.contactNumber=address
   }
  }
  if(body.classList.contains('numberRoutes')){
   // Group buttons without changing the exact destination bound to each.
   const order=new Map(roomCard().phones.map(({number},i)=>[number,i]));
   for(const service of ['whatsapp','sms']){
    const routes=[...body.querySelectorAll('[data-route='+service+']')];
    routes.sort((a,b)=>order.get(a.contactNumber)-order.get(b.contactNumber));
    for(const button of routes)body.append(button)
   }
   const details=body.querySelector('[data-device-card]');
   if(details)body.append(details)
  }
  if(peer&&!room.review){
   const auto=option(body,null,l('אוטומטי','Automatic'),
    l('לפי ההודעה הנכנסת או הבחירה האחרונה','Use your latest choice or incoming message'),()=>{
     if(room===owner&&!room.review&&setPreferred(room.t,'auto'))apply()
    });
   auto.dataset.route='auto'
  }
  markChoice();
  if(unified)for(const t of room.members)if(t.feed&&t.feed!=='sms'&&t.feed!=='genie'&&!t.group&&!t.broadcast&&t.address){
   const linked=!!number(t)&&room.members.length>1;
   option(body,null,linked?l('הפרדת השיחה','Separate chat'):l('קישור לאיש קשר','Link to contact'),labels[t.feed]+' · '+destination(t),()=>linked?changeLink(t,null):chooseLink(t))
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
  if(room.scope!==scope()){unavailable();return true}
  if(!chatInfo.hidden)return true;
  const target=room.route;
  if(!target||room.review||!shows(channel(target))||!acceptsReply(reply,target)){choose();return true}
  if(target.wa)return false;
  if(target.pending){
   if(isMeta(target.feed))notice(labels[target.feed]+' · '+meta.detail(target.feed));
   else unavailable();
   return true
  }
  if(!target.canSend){notice(l('יעד לקריאה בלבד','Read-only destination'));return true}
  if(!text||dictate?.on||previewURL)return true;
  if(target.feed==='genie'){
   if(pair(t)?.id!==target.id)unavailable();
   else dispatch(room,target,text);
   return true
  }
  if(target.feed==='sms'){
   if(text.length>1600)notice(l('ניתן לשלוח עד 1,600 תווים','SMS supports up to 1,600 characters'));
   else dispatch(room,target,text);
   return true
  }
  if(text.length>4096){notice(l('ניתן לשלוח עד 4,096 תווים','Messages can contain up to 4,096 characters'));return true}
  if(telegramRoom(target)||isMeta(target.feed)||!reviewExplicitSend()){dispatch(room,target,text,reply);return true}
  const owner=room,body=panel(l('אישור שליחה','Review message'));
  const preview=node('div','mine'),bubble=node('div','bubble feedReview'),caption=node('div','caption',text);
  caption.dir='auto';
  if(formatLinkedPreview(caption,text))caption.classList.remove('waFormatPreview');
  bubble.append(caption);preview.append(bubble);
  body.append(node('p','',labels[target.feed]+' · '+target.address),preview);
  option(body,target.feed,l('שליחה','Send'),target.address,()=>{
   closeChatInfo();
   if(owner===room&&target===room.route&&!room.review&&target.canSend&&text===draft.value.trim())dispatch(owner,target,text)
  });
  return true
 }
 function sendText(t,text,reply){
  if(t.feed==='sms'&&t.smsTicket)return ask('sms','sendNumber',{phone:t.address,ticket:t.smsTicket,text});
  return ask(t.feed,'send',t.feed==='sms'?{jid:t.sourceID,phone:t.address,text}:
   {jid:t.sourceID,...(isMeta(t.feed)?{account:t.account}:{address:t.address}),text,confirmed:true,...(reply?{replyTo:reply.key}:{})})
 }
 broadcastFeed=async(t,text,approved)=>{
  if(!providers.get(t.feed)?.rows.includes(t)||t.pending||!t.canSend||sending(t.id)||active||document.hidden)return {error:'changed'};
  const r=approved?await approved():await sendText(t,text);
  if(r?.sent&&!r.error)changed(t.feed);
  return r
 };
 // SMS and Gmail need a fresh native gesture. Never queue approvals or
 // resend automatically. A pending Direct delivery owns its peer retry key.
 async function dispatch(owner,t,text,reply){
  const provider=providers.get(t.feed);
  const selected=t.feed==='sms'&&t.smsTicket&&provider?.compose&&owner===room&&owner.route===t&&
   owner.members.includes(t)&&phone(t.address)&&(owner.t===t||smsNumber(owner.t)===t.address||!!lineFor(t.address));
  if(owner.scope!==scope()||!selected&&!provider?.rows.some(row=>row.id===t.id&&row.account===t.account&&row.canSend))return unavailable();
  if(sending(t.id)&&(!telegramRoom(t)&&!isMeta(t.feed)||owner.draft?.pending&&!owner.draft.edited)){
   return busyNotice()
  }
  const attempt=owner.submission=owner.draft={...revision(owner),pending:true,privateSend:!!window.geniePrivacy?.incognito()};
  const origin=t.feed==='sms'?owner.smsOrigin:null;
  drafts.set(t.id,attempt);
  const post={at:Date.now(),mine:true,feed:t.feed,text,key:'local:'+ ++serial,outgoingState:'pending'};
  if(t.telegramMedia)Object.assign(post,{sourceID:t.sourceID,kind:'text',replyTo:reply?.key,reply:reply?quote:undefined});
  const before=new Set(owner.pages.get(t)?.items.filter(p=>p.mine&&p.text===text).map(p=>p.key));
  const item={id:t.id,account:t.account,scope:owner.scope,post,before};
  // A manual retry supersedes the failure indicator for this exact text.
  for(const prior of outbox)if(prior.id===item.id&&prior.account===t.account&&prior.post.text===text&&
   ['failed','uncertain'].includes(prior.post.outgoingState))retire(prior);
  outbox.add(item);
  draft.value='';hideEmojis();
  if(reply&&reply===replyTarget)setReply();else updateDraft();
  if(t.feed==='genie')route();
  merge();
  const row=owner.rendered.get(post);
  if(row){window.outgoingUI.pop(row);stream.scrollTop=stream.scrollHeight}
  if(!draft.hasAttribute('data-platform-paint'))draft.focus({preventScroll:true});
  const release=replyRead(t);
  const result=await sendText(t,text,reply);
  if(result.sent&&!result.error)release?.();
  attempt.pending=false;
  if(owner.submission===attempt)owner.submission=null;
  if(!outbox.has(item)||item.scope!==scope()){retire(item);return}
  const sent=!!result.sent&&!result.error,cancelled=result.error==='cancelled';
  const uncertain=['partial','uncertain','unknown','timeout','connection','send_unconfirmed'].includes(result.error);
  post.outgoingState=sent?'sent':uncertain?'uncertain':'failed';
  if(sent&&result.id)item.remote=String(result.id);
  if(cancelled)retire(item);
  if(inRoom(item)){
   if(t.feed==='genie')route();
   merge()
  }
  // Keep the temporary state only until the message arrives in history.
  // Older bridges may only acknowledge submission, without a message ID.
  if(outbox.has(item))item.timer=setTimeout(expire,sent?120000:15000,item);
  // The real SMS thread may have replaced the temporary key after Back.
  const ownDraft=!attempt.edited&&drafts.get(item.id)===attempt;
  const visible=ownDraft&&room?.draft===attempt&&(!draft.value||draft.value===attempt.value)&&(room.route?.id===item.id||room.review);
  if(!sent){
   if(visible){
    draft.value=attempt.value;
    if(owner===room&&reply&&!replyTarget)setReply(post.reply,reply);else updateDraft()
   }
   if(owner===room&&!cancelled){
    if(t.feed==='genie'&&result.error==='send_unconfirmed'){
     owner.unconfirmed=l('לא התקבל אישור מסירה. אפשר לבדוק כששניכם מחוברים.','Could not confirm receipt. Check when you’re both online.');
     notice(owner.unconfirmed)
    }else if(t.feed==='github'&&!uncertain){
     notice(result.error==='changed'?l('זהות GitHub השתנתה. השליחה נעצרה.','GitHub identity changed. Delivery stopped.'):
      result.error==='limited'?githubLimit():
      l('שני הצדדים צריכים להוסיף זה את זה ולהיות מחוברים.','Both people must add each other and have Genie open.'))
    }else if(t.feed==='sms'&&['sim','permission','invalid'].includes(result.error))smsError(result.error);
    else notice(uncertain?
     l('לא ברור אם ההודעה נשלחה. יש לבדוק לפני ניסיון נוסף.','Delivery uncertain. Check before retrying.'):
     l('ההודעה לא נשלחה.','Message not sent.'))
   }
   return
  }
  // Retire the exact submitted revision even if an inbound message moved
  // it into review. Any edit, including retyping the same text, survives.
  if(origin){origin(attempt.value);if(owner.smsOrigin===origin)owner.smsOrigin=null}
  const listed=providers.get(t.feed)?.rows.find(r=>r.id===item.id&&r.account===item.account);
  if(listed)listed.draftSentAt=post.at;
  if(ownDraft){
   if(t.telegramDrafts)telegramDrafts.update(t,'',attempt);
   drafts.delete(item.id);
   if(reviews.get(owner.t.id)?.draft===attempt)reviews.delete(owner.t.id);
   if(visible){
    if(room===owner&&t.feed==='genie'&&owner.unconfirmed===by('notice').textContent)by('notice').hidden=true;
    draft.value=room.review?initialDraft(room.t):'';
    room.review=false;updateDraft()
   }
  }
  changed(t.feed)
 }
 function autoTelegram(p){return mediaStorage.telegram(telegramSource(p),p)}
 function alertRow(source,jid,account,event){
  const row=providers.get(source)?.rows.find(t=>t.account===account&&t.sourceID===jid);
  if(!row?.unread||row.pending||row.preview.mine||inboxArchive.archived(row))return;
  if(source==='telegram')return row;
  if(!row.alertAllowed||row.preview.at!==event)return;
  if(source!=='genie')return row;
  return window.waChat.rows.find(t=>!t.muted&&!t.archived&&t.jid===jid&&pair(t)===row)
 }
 function mediaRooms(){return room&&room.t===active?room.members:active?.wa?[active]:[]}
 function mediaItems(t){return room?.pages.get(t)?.items||[]}
 return {alertRow,deviceCard,canDeviceCard,mediaPanel:panel,mediaRooms,mediaItems,autoTelegram,meta:meta?.entry,get telegramOwner(){const t=providers.get('telegram');return t?.loaded?t.rows[0]?.account:undefined},get unified(){return unified},setUnified,checkIdentity,shows,revealWhatsApp(){if(!shows('whatsapp'))changeFilter('whatsapp')},get standalone(){return started&&!window.waChat?.live},get available(){return ids.some(driver)},start,reset,rows,decorate,changed,invalidateTelegram,drop,icon,sources,refreshSources,choose,bind,sync,mixed,external,controls,typingRoute,attachmentRoute,telegramLibrary,telegramAvatar,telegramEligible,telegramDownload,telegramReact,telegramReply,telegramSendAttachment,initialDraft,keepDraft,submit,preferred,setPreferred}
})();
