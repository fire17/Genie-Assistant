// Discovery is private to an existing 1:1 conversation. WhatsApp transports
// two user-approved introductions. Messages and files then travel directly.
window.genieFriends=(()=>{
 const host=window.GenieHost;
 if(typeof host?.friendRequest!=='function'||!window.crypto?.subtle)return;
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
 const random=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
 const digest=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
 const identity=jid=>digest('genie.chat.v1|'+jid);
 const keyOK=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
 const validJid=j=>typeof j==='string'&&/^[1-9]\d{0,19}@(lid|s\.whatsapp\.net)$/.test(j);
 const lifetime=7*86400000;
 const pending=new Map();
 let session,ticket=0,panel;
 window.friendReply=(id,json)=>{
  const done=pending.get(id);if(!done)return;
  try{done(JSON.parse(json))}catch{done({error:'invalid'})}
 };
 function native(s,op,data={}){
  return new Promise(resolve=>{
   const id=++ticket;
   // The native transfer has a per-operation idle timeout. Large, progressing
   // files and a user choosing a save location have no total time limit.
   const timeout=['mediaSend','mediaSave'].includes(op)?null:setTimeout(()=>done({error:'timeout'}),op==='send'?21000:15000);
   function done(value){clearTimeout(timeout);pending.delete(id);resolve(s===session?value:{error:'cancelled'})}
   pending.set(id,done);
   try{
    if(op==='mediaSave'&&data.open&&typeof host.friendOpen==='function')host.friendOpen(id,data.token);
    else if(op==='mediaSave')host.friendSave(id,data.token);
    else host.friendRequest(id,JSON.stringify({...data,op,account:s.account}))
   }catch{done({error:'unavailable'})}
  })
 }
 const refresh=()=>window.chatFeeds.changed('genie');
 const retries=new WeakMap();
 function matches(t,peer){
  return eligible(t)&&keyOK(peer)&&session.records.get(t.jid)?.peer===peer&&window.chatFeeds.attachmentRoute(t)===peer
 }
 async function sendPollVote(t,peer,text){
  if(t!==active||!eligible(t)||!keyOK(peer)||session.records.get(t.jid)?.peer!==peer)return {error:'cancelled'};
  const r=await api.genie.request('send',{jid:t.jid,address:peer,text,confirmed:true});
  if(r.sent)refresh();
  return r
 }
 async function sendText(t,peer,text){
  if(!matches(t,peer))return {error:'cancelled'};
  return sendPollVote(t,peer,text)
 }
 async function playOnce(peer,token){
  const s=session;
  if(!eligible(active)||!keyOK(peer)||!keyOK(token)||s.records.get(active.jid)?.peer!==peer)return {error:'cancelled'};
  const r=await native(s,'mediaPlay',{peer,token});
  if(!r.ok||!keyOK(r.token))return {error:r.error||'unavailable'};
  return {src:'/genie-direct/'+r.token,end:()=>native(s,'mediaEnd',{peer,token:r.token})}
 }
 function chunk(blob){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result.split(',')[1]);
   reader.onerror=reader.onabort=reject;
   reader.readAsDataURL(blob)
  })
 }
 async function sendAttachment(t,peer,blob,meta,{signal,onProgress,retrySource=blob}={}){
  const s=session;
  return transfer(s,peer,blob,meta,{signal,onProgress,retrySource},()=>session===s&&matches(t,peer))
 }
 // A report is bound to the approved recipient and account even while the
 // owner browses a different thread. Never consult the composer route here.
 function labContacts(){
  if(!session||!live)return [];
  return [...session.records].filter(([,v])=>keyOK(v.peer)).map(([jid,v])=>({
   key:v.peer,name:rows.find(t=>t.jid===jid)?.name||'Genie · '+v.peer.slice(0,8)
  }))
 }
 async function labRequest(account,peer,options){
  const s=session;
  const valid=()=>s&&session===s&&s.account===account&&keyOK(peer)&&live&&(!options.id||options.current?.())&&
    [...s.records.values()].some(v=>v.peer===peer);
  if(!valid()||!await start(s)||!valid())return {error:'cancelled'};
  const {id,after,report,blob,text,seconds}=options;
  if(!id)return native(s,'labReports',{peer,after,report});
  if(!/^[a-f0-9]{32}$/.test(id)||(!/^Genie Lab v1 (Bug|Change|Idea)\n/.test(text)&&!window.genieBeta?.validEnvelope(text))||text.length>2400)return {error:'invalid'};
  if(!blob)return native(s,'send',{peer,id,text});
  return transfer(s,peer,blob,{kind:'video',filename:'genie-lab.webm',seconds,text,mime:'video/webm'},
    {retrySource:blob},valid,id)
 }
 async function transfer(s,peer,blob,meta,{signal,onProgress,retrySource},allowed,reportId){
  const valid=()=>!signal?.aborted&&allowed();
  if(!valid())return {error:'cancelled'};
  if(!Number.isSafeInteger(blob?.size)||blob.size<=0||meta.once&&meta.kind!=='audio'||meta.flag)return {error:'invalid'};
  const {kind,filename,seconds,width,height,fileAudio,waveform}=meta;
  const fields={kind,filename,seconds,width,height,fileAudio,waveform,mime:meta.mime||blob.type,size:blob.size,caption:meta.text||''};
  if(meta.once)fields.once=true;
  // Retrying an unconfirmed send reuses the receiver's deduplication key.
  // The weak key releases the draft as soon as the review is discarded.
  const fingerprint=JSON.stringify([s.account,peer,fields]),previous=retries.get(retrySource);
  const id=reportId||(previous?.fingerprint===fingerprint?previous.id:random());
  retries.set(retrySource,{id,fingerprint});
  const request=(op,data)=>native(s,op,{peer,id,...data});
  let cancelled,delivered=false;
  const cancel=()=>cancelled??=request('mediaCancel');
  signal?.addEventListener('abort',cancel,{once:true});
  try{
   const started=await request('mediaStart',fields);
   if(!started.ok)return {error:started.error||'connection'};
   for(let offset=0;offset<blob.size;){
    if(!valid())return {error:'cancelled'};
    const end=Math.min(offset+192*1024,blob.size);
    const bytes=await chunk(blob.slice(offset,end));
    if(!valid())return {error:'cancelled'};
    const part=await request('mediaPart',{offset,bytes});
    if(!part.ok||part.offset!==end)return {error:part.error||'invalid'};
    offset=end;onProgress?.(offset)
   }
   if(!valid())return {error:'cancelled'};
   const sent=await request('mediaSend');
   if(!sent.ok)return {error:sent.error||'connection'};
   delivered=true;retries.delete(retrySource);refresh();
   return {id,cached:true}
  }catch{return {error:'connection'}}
  finally{
   signal?.removeEventListener('abort',cancel);
   if(!delivered)await cancel()
  }
 }
 async function saveAttachment(token,open=false){
  if(!session||!keyOK(token))return;
  const r=await native(session,'mediaSave',{token,open});
  if(r.opened)return;
  if(open&&r.error==='noViewer'){notice(l('אין יישום מתאים. אפשר לשמור את הקובץ','No viewer available. Use Save to keep this file.'));return}
  if(r.ok)notice(l('הקובץ נשמר','File saved'));
  else if(r.error!=='cancelled')notice(l('לא ניתן לשמור את הקובץ','Couldn’t save this file'))
 }
 window.friendChanged=()=>{
  window.genieLab?.refresh();window.genieBeta?.refresh();
  const s=session;
  if(!s||s.update)return;
  s.update=setTimeout(()=>{s.update=null;if(s===session)refresh()},60)
 };
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&session?.records.size){
   window.friendChanged();
   session.scans.clear();
   check(rows)
  }
 });
 function stop(){
  const old=session;
  if(old){session=panel=null;window.genieLab?.account('');clearTimeout(old.update);native(old,'stop')}
 }
 const eligible=t=>!!(session&&live&&t?.wa&&!t.group&&validJid(t.jid));
 function save(s,jid,next){
  if(s!==session)return false;
  const records=new Map(s.records);
  if(next)records.set(jid,next);else records.delete(jid);
  // No message, draft, contact name or private transport key in web storage.
  try{localStorage.setItem(s.path,JSON.stringify([...records]))}catch{return false}
  s.records=records;
  if(active?.jid===jid)syncCards();
  return true
 }
 function start(s){
  if(!s.starting){
   const peers=[...s.records.values()].map(v=>v.peer).filter(keyOK);
   s.starting=native(s,'start',{peers}).then(r=>{
    if(!keyOK(r.key)){s.starting=null;return false}
    s.key=r.key;syncCards();return true
   })
  }
  return s.starting
 }
 function bind(state){
  if(!keyOK(state.account)){stop();return}
  if(session?.account===state.account){
   if(keyOK(state.accountLid))session.lid=state.accountLid;
   return
  }
  stop();
  const path='genie.friends.v1.'+state.account;
  const s=session={account:state.account,lid:state.accountLid,path,records:new Map(),busy:new Set(),scans:new Map(),retries:new Map()};
  try{
   const taken=new Set();
   for(const [jid,v] of JSON.parse(localStorage.getItem(path)||'[]')){
    if(!validJid(jid)||s.records.has(jid))continue;
    if(v.ignoreUntil>Date.now()&&v.ignoreUntil<=Date.now()+lifetime){
     s.records.set(jid,{ignoreUntil:v.ignoreUntil})
    }else if(keyOK(v.peer)&&!taken.has(v.peer)){
     taken.add(v.peer);
     const approved=/^[a-f0-9]{32}$/.test(v.approved)?v.approved:undefined;
     s.records.set(jid,{peer:v.peer,approved})
    }else if(/^[a-f0-9]{32}$/.test(v.nonce)&&v.until>Date.now()&&v.until<=Date.now()+lifetime){
     s.records.set(jid,{nonce:v.nonce,until:v.until})
    }
   }
  }catch{s.records.clear()}
  window.genieLab?.account(s.account);
  if(s.records.size)start(s).then(ok=>{if(ok&&s===session)refresh()});
 }
 // Both identifiers are salted with the random challenge. They are only
 // checked against the local WA sender and recipient, never looked up online.
 const header=k=>'✦ Genie Chat · '+(k==='I'?'Invite':'Accept')+'\nGCF1.'+k+'.';
 const tag=async (prefix,who)=>(await digest(prefix+'|'+who)).slice(0,24);
 const encode=value=>btoa(String.fromCharCode(...value.match(/../g).map(h=>parseInt(h,16)))).replaceAll('+','-').replaceAll('/','_');
 function parse(text){
  if(typeof text!=='string'||text.length>160||!text.startsWith('✦ Genie Chat · '))return;
  const kind=text.startsWith(header('I'))?'I':'A',head=header(kind);
  if(!text.startsWith(head))return;
  const data=text.slice(head.length);
  if(!/^[a-zA-Z0-9_-]{112}$/.test(data))return;
  const v=hex(Uint8Array.from(atob(data.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)));
  return {kind,peer:v.slice(0,64),nonce:v.slice(64,96),to:v.slice(96,120),from:[v.slice(120,144),v.slice(144)]}
 }
 function preview(text){
  const p=parse(text);if(p)return summary(p)
 }
 function summary(p){
  return p.kind==='I'?l('הזמנה לשיחה ישירה בג׳יני','Genie direct chat invitation'):l('אישור חיבור בג׳יני','Genie connection reply')
 }
 async function introText(s,jid,offer){
  const nonce=offer?.nonce||random(),kind=offer?'A':'I',base=header(kind)+s.key+nonce+(offer?.peer||'');
  const to=await identity(jid);
  if(to===s.account||to===s.lid)return;
  const tags=await Promise.all([to,s.account,s.lid||s.account].map(who=>tag(base,who)));
  return {text:header(kind)+encode(s.key+nonce+tags.join('')),nonce}
 }
 // An inbox snippet alone cannot authorize anything. Always read the original
 // unedited, inbound WA text, even if a newer message replaced its preview.
 async function signals(s,jid){
  const from=await identity(jid),result={};
  if(from===s.account||from===s.lid)return {self:true};
  if(session!==s)return {error:true};
  const data=await ask('friendSignals',{jid,revision:s.account});
  if(session!==s||!Array.isArray(data.messages))return {error:true};
  for(const msg of data.messages){
   if(msg.mine!==false||msg.kind!=='text'||msg.edited||!msg.id||!Number.isFinite(msg.at)||
      msg.at<Date.now()-lifetime||msg.at>Date.now()+300000)continue;
   const p=parse(msg.text);
   if(!p||p.peer===s.key)continue;
   const record=s.records.get(jid),ack=p.kind==='A';
   if(ack&&(!s.key||record?.nonce!==p.nonce||record.until<=Date.now()))continue;
   const base=header(p.kind)+p.peer+p.nonce+(ack?s.key:'');
   if(!p.from.includes(await tag(base,from)))continue;
   if(p.to!==await tag(base,s.account)&&(!s.lid||p.to!==await tag(base,s.lid)))continue;
   if(ack)return {ack:p};
   result.offer??={...p,id:msg.id,until:msg.at+lifetime}
  }
  return result
 }
 async function grant(s,jid,{peer,nonce}){
  if(session!==s||peer===s.key||[...s.records].some(([j,v])=>v.peer===peer&&j!==jid))return false;
  const r=await native(s,'allow',{peer});
  if(!r.ok||s!==session)return false;
  if(!save(s,jid,{peer,approved:nonce})){await native(s,'revoke',{peer});return false}
  await refresh();
  return session===s
 }
 function check(rows){
  const s=session;if(!s?.records.size)return;
  // At most one lookup per changed, pending conversation. No scanning of
  // the address book, history or profiles of unrelated people.
  for(const t of rows){
   const jid=t.jid,record=s.records.get(jid);
   if(!record?.nonce||!eligible(t)||s.busy.has(jid))continue;
   if(record.until<=Date.now()){save(s,jid);continue}
   const rev=t.inboxPreview?.at+'|'+(parse(t.inboxPreview?.text)?.nonce||'');
   if(s.scans.get(jid)===rev)continue;
   s.scans.set(jid,rev);
   complete(s,t).catch(()=>s.scans.delete(jid))
  }
 }
 async function complete(s,t){
  const jid=t.jid;
  if(s.busy.has(jid)||!await start(s)||session!==s||s.busy.has(jid)){s.scans.delete(jid);return}
  s.busy.add(jid);
  try{
   const data=await signals(s,jid);
   if(data.error){s.scans.delete(jid);return}
   if(data.ack){
    if(s.records.get(jid)?.nonce!==data.ack.nonce||!await grant(s,jid,data.ack)){s.scans.delete(jid);return}
    if(panel?.t===t&&panel.body.isConnected)draw(panel);
    else if(active===t)notice(l('ג׳יני מחובר · אפשר לבחור ערוץ שליחה','Genie connected · Choose your delivery channel'))
   }
  }finally{s.busy.delete(jid)}
 }
 const api=window.genieProviders??={};
 api.genie={async request(op,data={}){
  const s=session;
  if(op==='state')return {enabled:!!s,account:s?.account};
  if(!s||!live)return {error:'cancelled'};
  if(op==='list'){
   const index=new Map();
   for(const [jid,v] of s.records)if(v.peer)index.set(v.peer,jid);
   if(!index.size)return {chats:[]};
   if(!await start(s))return {error:'unavailable'};
   const r=await native(s,'list');
   if(!Array.isArray(r.peers))return {error:r.error||'connection'};
   return {chats:r.peers.filter(p=>index.has(p.peer)&&s.records.get(index.get(p.peer))?.peer===p.peer)
    .map(p=>({jid:index.get(p.peer),address:p.peer,canSend:true,at:p.at,text:window.genieBeta?.preview(p.text)||p.text,mine:p.mine,lastInbound:p.lastInbound,unread:p.unread,
     kind:p.kind,seconds:p.seconds,fileAudio:p.fileAudio,once:p.once}))}
  }
  const {jid,address:peer}=data;
  if(!keyOK(peer)||s.records.get(jid)?.peer!==peer)return {error:'cancelled'};
  // The direct read operation only updates this device's inbox.
  if(op==='read'&&window.geniePrivacy?.incognito())return {error:'privacy'};
  if(op==='thread'||op==='read'){
   const r=await native(s,op,{peer,before:data.before});
   if(op==='thread'&&window.genieBeta&&Array.isArray(r.messages))for(const m of r.messages)m.text=window.genieBeta.preview(m.text)||m.text;
   return r
  }
  if(op!=='send'||!data.confirmed||!data.text?.trim())return {error:'invalid'};
  // An ACK can be lost after durable receipt. Retry the identical draft with
  // the identical ID, never send it again on a different transport.
  const fingerprint=await digest(data.text);
  if(s!==session||s.records.get(jid)?.peer!==peer)return {error:'cancelled'};
  const prior=s.retries.get(peer),id=prior?.fingerprint===fingerprint?prior.id:random();
  s.retries.set(peer,{id,fingerprint});
  const r=await native(s,op,{peer,id,text:data.text});
  if(r.ok){s.retries.delete(peer);return {sent:true,id}}
  return {error:['offline','timeout'].includes(r.error)?'send_unconfirmed':r.error||'connection'}
 }};
 api.genie.lookup=jid=>{
  const peer=session?.records.get(jid)?.peer;
  return peer?{address:peer,account:session.account}:null
 };
 const title=()=>l('ג׳יני ישיר','Genie Direct');
 // Recognize only the compact, readable contact and map formats we send.
 // Shared cards build their actions locally. No URL from a message is opened.
 function shared(text){
  if(typeof text!=='string'||text.length>640)return;
  const lines=text.split('\n');
  if(lines.length===2&&lines[0].trim()&&/^\+[1-9]\d{6,14}$/.test(lines[1])){
   return {contacts:[{name:lines[0],phone:lines[1]}]}
  }
  if(lines.length>3)return;
  const coords=/^https:\/\/maps\.google\.com\/\?q=(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(lines.pop());
  if(coords&&Math.abs(+coords[1])<=90&&Math.abs(+coords[2])<=180){
   return {place:{name:lines[0],address:lines[1],lat:+coords[1],lon:+coords[2]}}
  }
 }
 function label(t){
  const v=session?.records.get(t.jid);
  return v?.peer?l('מחובר · בחירת ערוץ שליחה','Connected · Choose a channel'):
   v?.until>Date.now()?l('ממתינים לאישור','Waiting for acceptance'):l('חיבור ישיר באותה שיחה','Connect in this chat')
 }
 // Keep the original WA rows and their IDs for pagination, receipts and
 // redaction. Only fold their presentation, including after a history replay.
 const cardChanges=new MutationObserver(syncCards);
 function syncCards(){
  const keys=stream.querySelectorAll('.friendIntro');
  if(!keys.length){cardChanges.disconnect();return}
  if(!eligible(active))return;
  const record=session.records.get(active.jid),offers=new Map(),pairs=[];
  const cards=Array.from(keys,(key,index)=>{
   const row=key.closest('.post'),{mine,at}=row.chatPost;
   return {key,row,mine,at,index,...key.intro}
  });
  for(const card of cards){
   if(card.kind==='I'){offers.set(card.nonce,card);continue}
   const invite=offers.get(card.nonce);
   if(!invite||invite.mine===card.mine||invite.peer===card.peer||card.at-invite.at>lifetime)continue;
   offers.delete(card.nonce);
   invite.matched=true;card.folded=true;
   pairs.push({invite,reply:card})
  }
  let connectedCard;
  for(const {invite,reply} of pairs){
   // Simultaneous invitations have independent challenges. Fold an adjacent
   // counter-invite only from the replying device, never another exchange.
   const i=invite.index;
   const other=[cards[i+1],cards[i-1]].find(c=>c?.kind==='I'&&!c.matched&&!c.folded&&
    c.mine===reply.mine&&c.peer===reply.peer&&c.index<reply.index&&reply.at-c.at<=lifetime&&
    (adjacent(c.row,invite.row)||adjacent(invite.row,c.row)));
   const first=other?.index<i?other:invite;
   if(other){
    other.folded=first===invite;
    invite.folded=first===other
   }
   const [local,remote]=invite.mine?[invite,reply]:[reply,invite];
   // Only the locally granted device gets a check. For older grants without
   // a saved challenge use the last matching exchange between these keys.
   if(remote.peer===record?.peer&&local.peer===session.key&&(!record.approved||record.approved===invite.nonce))
    connectedCard=first
  }
  for(const c of cards){
   c.row.hidden=!!c.folded;
   c.key.classList.toggle('friendCard',!c.folded);
   paintCard(c.key,c===connectedCard)
  }
 }
 function adjacent(a,b){
  let next=a.nextElementSibling;
  while(next?.classList.contains('day'))next=next.nextElementSibling;
  return next===b
 }
 function paintCard(key,ok){
  if(key.checked===ok)return;
  key.checked=ok;
  const text=node('span');
  text.append(node('b','',ok?l('מחוברים בג׳יני','Connected on Genie'):summary(key.intro)),
   node('small','',l('פרטי החיבור','Connection details')));
  key.replaceChildren(ok?iconEl('local','friendCheck'):iconEl('agents'),text,iconEl('next'))
 }
 function render(post,bubble){
  if(!eligible(active)||active.jid!==post.jid||post.kind!=='text'||post.edited||post.reply||post.replyId||post.replyBlocked)return false;
  const intro=parse(post.text);if(!intro)return false;
  const owner=active,key=btn(null,'friendIntro friendCard',e=>{
   e.stopPropagation();
   if(owner===active&&!glass.dataset.picking)open(owner)
  });
  key.intro=intro;paintCard(key,false);
  cardChanges.observe(stream,{childList:true});
  bubble.append(key);return true
 }
 function open(t){
  if(!eligible(t)||active!==t||voiceNote||dictate?.on)return;
  hideMenu();hideEmojis();document.activeElement?.blur();
  const body=node('div','infoBody scroll friendPanel'),bar=node('div','infoBar');
  const back=dockBtn('next',l('חזרה לשיחה','Back to chat'),closeChatInfo,'next');
  bar.append(back,node('h2','',title()));
  chatInfo.back=closeChatInfo;chatInfo.setAttribute('aria-label',title());chatInfo.restoreTo=who;
  by('room').inert=by('inbox').inert=true;
  chatInfo.replaceChildren(bar,body);chatInfo.hidden=false;
  const view=panel={s:session,t,body};
  const art=node('div','friendArt');art.setAttribute('aria-hidden','true');
  art.append(avatar(t),iconEl('agents','friendStar'));
  const name=node('h2','',t.name);name.dir='auto';
  view.area=node('div','friendArea');
  body.append(art,name,view.area);
  back.focus({preventScroll:true});
  draw(view)
 }
 const current=v=>v===panel&&session===v.s&&active===v.t&&v.body.isConnected;
 const problem=()=>l('לא ניתן להשלים את החיבור כרגע. השיחה ב־WhatsApp נשארת זמינה.','Couldn’t connect right now. You can still use WhatsApp.');
 function option(v,text,action,cls='friendPrimary'){
  const key=btn(text,cls,async e=>{
   if(!e.isTrusted||!current(v)||!key.isConnected||key.disabled)return;
   key.disabled=true;
   try{await action()}catch{if(current(v))notice(problem())}
   finally{key.disabled=false}
  });
  v.area.append(key);return key
 }
 function describe(v,heading,text){
  const status=node('div','friendStatus',heading);
  status.setAttribute('role','status');
  v.area.replaceChildren(status,node('p','',text))
 }
 function connected(v){
  const {t,area}=v;
  describe(v,l('מחוברים בג׳יני','Connected on Genie'),
   l('הודעות משני הערוצים יופיעו כאן. בכל שליחה נשתמש בערוץ אחד בלבד.',
     'Both channels share this conversation. Each message goes through just one.'));
  const choices=node('div','friendRoutes');
  choices.setAttribute('role','group');choices.setAttribute('aria-label',l('ברירת מחדל לשליחה','Default delivery'));
  area.append(choices);
  for(const [id,text,sub] of [
   ['whatsapp','WhatsApp',l('שליחה דרך WhatsApp כרגיל','Keep sending through WhatsApp')],
   ['genie','Genie',l('הודעות וקבצים כששניכם מחוברים','Messages and files when you’re both online')],
   ['auto',l('אוטומטי','Automatic'),l('לפי ההודעה הנכנסת או הבחירה האחרונה','Latest incoming channel or your last choice')]
  ]){
   const key=option(v,null,()=>{
    if(!window.chatFeeds.setPreferred(t,id))return notice(problem());
    for(const b of choices.children)b.setAttribute('aria-pressed',b===key)
   },'friendChoice');
   const caption=node('span');caption.append(node('b','',text),node('small','',sub));
   key.dataset.route=id;key.append(iconEl(id==='genie'?'agents':id==='auto'?'bubble':'waPhone'),caption,iconEl('local'));
   key.setAttribute('aria-pressed',window.chatFeeds.preferred(t)===id);choices.append(key)
  }
  option(v,l('ניתוק החיבור הישיר','Disconnect Genie Direct'),()=>{
   describe(v,l('לנתק את ג׳יני?','Disconnect Genie?'),
    l('הודעות ישירות יוסתרו ויישמרו במכשיר. שיחת WhatsApp תישאר כמו שהיא.',
      'Direct messages will be hidden and kept on this device. Your WhatsApp history stays here.'));
   option(v,l('ניתוק','Disconnect'),()=>unlink(v),'friendPrimary friendDanger');
   option(v,l('ביטול','Cancel'),()=>connected(v),'friendQuiet')
  },'friendQuiet')
 }
 async function unlink(v){
  const {s,t:{jid}}=v,peer=s.records.get(jid)?.peer;
  if(!peer||s.busy.has(jid))return;
  s.busy.add(jid);
  try{
   if(!(await native(s,'revoke',{peer})).ok)return notice(problem());
   s.retries.delete(peer);s.scans.delete(jid);
   // A cancelled offer or revoked grant must never reactivate itself.
   if(!save(s,jid,{ignoreUntil:Date.now()+lifetime}))s.records.delete(jid);
   await refresh();
   if(current(v))closeChatInfo()
  }finally{s.busy.delete(jid)}
 }
 async function exchange(v,offer){
  const {s,t}=v,jid=t.jid;
  if(s.busy.has(jid)||s.records.get(jid)?.peer)return;
  s.busy.add(jid);
  try{
   if(!await start(s)||!current(v))return notice(problem());
   if(offer){
    const fresh=(await signals(s,jid)).offer;
    if(!fresh||fresh.id!==offer.id||fresh.peer!==offer.peer||fresh.nonce!==offer.nonce||fresh.until<=Date.now()||
       [...s.records].some(([j,r])=>j!==jid&&r.peer===fresh.peer)){
     if(current(v))notice(problem());return
    }
   }
   const intro=await introText(s,jid,offer);
   if(!intro||!current(v))return;
   // Use the explicit invite or accept tap, without touching
   // the user's editor or changing the channel of their next message.
   const r=await window.waChat.action(t,'send',{text:intro.text});
   if(s!==session)return;
   if(r.error||!r.id){if(current(v)&&r.error!=='cancelled')notice(problem());return}
   s.scans.delete(jid);
   const ok=offer?await grant(s,jid,offer):save(s,jid,{nonce:intro.nonce,until:Date.now()+lifetime});
   if(!ok){notice(problem());return}
  }finally{s.busy.delete(jid)}
  if(current(v))draw(v)
 }
 async function draw(v){
  if(!current(v))return;
  const {s,t,area}=v,jid=t.jid;
  if(s.records.get(jid)?.peer)return connected(v);
  describe(v,l('בדיקת הזמנות…','Checking invitations…'),'');
  const data=await signals(s,jid);
  if(!current(v))return;
  const record=s.records.get(jid);
  if(record?.peer)return connected(v);
  if(data.error||data.self){
   describe(v,title(),data.self?l('יש לבחור שיחה עם אדם אחר','Choose a chat with someone else'):problem());
   if(data.error)option(v,l('ניסיון נוסף','Try again'),()=>draw(v));
   return
  }
  if(data.ack&&!s.busy.has(jid)){
   await complete(s,t);
   if(!current(v)||s.records.get(jid)?.peer)return
  }
  if(data.offer&&!(record?.ignoreUntil>Date.now()&&data.offer.until<=record.ignoreUntil)){
   describe(v,l('התקבלה הזמנה','Invitation received'),
    l('אישור יישלח ב־WhatsApp. לאחר מכן תוכלו לשלוח הודעות וקבצים ישירות בין המכשירים באותה שיחה.',
      'Send an acceptance on WhatsApp. You can then exchange messages and files here when both devices are online.'));
   const accept=option(v,l('אישור דרך WhatsApp','Accept via WhatsApp'),()=>exchange(v,data.offer));
   bindWhatsAppTap?.(accept,()=>current(v)&&{op:'invite',jid,header:header('A')});
   option(v,l('דחיית ההזמנה','Decline'),()=>{
    if(save(s,jid,{ignoreUntil:data.offer.until}))closeChatInfo();else notice(problem())
   },'friendQuiet');
  }else if(record?.until>Date.now()){
   describe(v,l('ההזמנה נשלחה','Invitation sent'),
    l('אחרי האישור בג׳יני תוכלו לבחור איך לשלוח. בינתיים אפשר להמשיך ב־WhatsApp.',
      'Once your friend accepts in Genie, choose where to send. You can use WhatsApp in the meantime.'));
   option(v,l('חזרה לשיחה','Back to chat'),closeChatInfo);
   option(v,l('ביטול ההזמנה במכשיר הזה','Cancel invitation on this device'),()=>{
    if(s.busy.has(jid)||s.records.get(jid)!==record)return;
    if(save(s,jid)){s.scans.delete(jid);draw(v)}else notice(problem())
   },'friendQuiet')
  }else{
   describe(v,l('חיבור ישיר','Connect directly'),
    l('שלחו הזמנה ב־WhatsApp. אם לחבר יש ג׳יני, הוא יוכל לאשר כאן. ההיסטוריה נשארת באותה שיחה.',
      'Send an invitation on WhatsApp. Friends with Genie can accept in this chat. Your history stays together.'));
   const invite=option(v,l('שליחת הזמנה ב־WhatsApp','Invite via WhatsApp'),()=>exchange(v));
   bindWhatsAppTap?.(invite,()=>current(v)&&{op:'invite',jid,header:header('I')});
  }
  area.append(node('small','friendNote',l('ההזמנה תקפה לשבעה ימים. היא כוללת מפתח ציבורי לחיבור בין המכשירים.',
   'Invitations last seven days and include a public key for the device connection.')))
 }
 return {labContacts,labRequest,bind,stop,check,eligible,render,preview,open,title,label,shared,sendAttachment,sendText,sendPollVote,saveAttachment,playOnce}
})();
