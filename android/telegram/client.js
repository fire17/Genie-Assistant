// Loaded only by the bundled Android chat, on opt-in or session restore.
import {TelegramClient,WebCryptoProvider,MemoryStorage} from '@mtcute/web';
import wasm from '@mtcute/wasm/mtcute.wasm';
import {encodeQR} from 'qr';
import {describePortrait,downloadPortrait} from './portraits.js';
import {describeCard} from './cards.js';
import {describeMedia,downloadMedia,sendAttachment} from './media.js';

export const app=TELEGRAM_APP;
let module;
export async function create({apiId,apiHash}){
 module??=WebAssembly.compile(wasm);
 const crypto=new WebCryptoProvider({wasmInput:await module});
 const client=new TelegramClient({
  apiId,apiHash,crypto,storage:new MemoryStorage(),logLevel:-1,
  network:{floodSleepThreshold:0},initConnectionOptions:{deviceModel:'Genie Chat · Android'}
 });
 await client.prepare();
 return client
}
export function draw(canvas,url){
 const cells=encodeQR(url,'raw',{border:4,ecc:'medium'});
 const k=8,n=cells.length*k;
 canvas.width=canvas.height=n;
 const c=canvas.getContext('2d');
 c.fillStyle='white';c.fillRect(0,0,n,n);c.fillStyle='#061025';
 cells.forEach((row,y)=>row.forEach((on,x)=>{if(on)c.fillRect(x*k,y*k,k,k)}))
}

// Never create a dialog through a name or a number. Only non-archived
// private peers and existing memberships can become feed destinations.
export const feedCapabilities={telegramMedia:true,telegramDrafts:true};
// Never flatten someone’s formatted, quoted or media draft into plain text.
// An absent property means this slot is read-only for draft mirroring.
function plainDraft(d){
 const raw=d.raw?.draft;
 if(!raw||raw._==='draftMessageEmpty'&&!raw.aiStyle)return {text:'',at:0};
 if(raw._!=='draftMessage'||raw.replyTo||raw.entities?.length||raw.media||raw.effect||
    raw.suggestedPost||raw.richMessage||raw.aiStyle||typeof raw.message!=='string'||raw.message.length>4096)return;
 return {text:raw.message,at:Math.max(0,Number(raw.date)||0)*1000}
}
function allowed(d){
 // mtcute throws for an incomplete access hash or an unknown chat type.
 // Skip just that dialog, keeping the rest of the inbox usable.
 try{
  const p=d?.peer;
  if(!p||d.isArchived||!d.lastMessage||p.isRestricted||p.isMin||!p.inputPeer)return false;
  if(p.type==='user')return !p.isBot&&!p.isDeleted&&!p.isSelf&&p.id!==777000&&p.id!==42777;
  return p.type==='chat'&&p.isMember===true&&!p.raw?.deactivated&&!p.raw?.migratedTo&&
   p.permissions?.canViewMessages!==false&&['group','supergroup','channel'].includes(p.chatType)
 }catch{return false}
}
function writable(p,q={},react=false){
 if(p.raw?.sendPaidMessagesStars)return false;
 if(p.type==='user')return true;
 // Do not accidentally publish to a channel or the wrong forum topic.
 if(p.chatType==='channel'||p.raw?.forum)return false;
 const rights=[p.permissions];
 if(!p.isCreator&&!p.isAdmin)rights.push(p.defaultPermissions);
 const can=key=>rights.every(r=>r?.[key]!==false);
 if(!can('canSendMessages')||!can('canSendText'))return false;
 if(react)return can('canSendReactions');
 if(!q.blob)return true;
 const capability={photo:'canSendPhotos',file:'canSendFiles',sticker:'canSendStickers',
  video:q.round?'canSendRoundVideos':q.gif?'canSendGifs':'canSendVideos',
  audio:q.fileAudio?'canSendAudios':'canSendVoices'}[q.kind];
 return !!capability&&can('canSendMedia')&&can(capability)
}
const address=p=>(p.username?'@'+p.username+' ':'')+'#'+p.id;
// Use only the international number Telegram already revealed on the full
// user profile. A username, display name, contact card or ID is not proof
// of a phone number. Keep this out of the delivery address and session.
function identityPhone(p){
 if(p.type!=='user')return;
 try{
  const number=p.raw?.phone;
  if(typeof number==='string'&&/^\+?[1-9]\d{6,14}$/.test(number))return '+'+number.replace(/^\+/,'')
 }catch{} // A missing optional profile field leaves the chat separate.
}
const page=40;
const isId=id=>(typeof id==='string'||typeof id==='number')&&/^[1-9]\d{0,9}$/.test(String(id))&&Number(id)<2**31;
const styles=new Set(['bold','italic','underline','strike','spoiler','code','pre']);
function formatting(m,text,preview=false){
 const entities=[];
 for(const {kind,offset,length} of m.entities||[]){
  const type=kind==='strikethrough'?'strike':kind;
  // A hidden caption stays hidden even if its spoiler is beyond the cutoff.
  if(preview&&type==='spoiler')return null;
  if(!styles.has(type)||!Number.isInteger(offset)||!Number.isInteger(length)||
     offset<0||length<=0||offset>=text.length||offset+length>text.length&&!preview)continue;
  if(!preview||entities.length<64)entities.push({type,offset,length:Math.min(length,text.length-offset)})
 }
 return entities
}
function details(post,m){
 const quote=m.replyToMessage;
 if(quote?.origin==='same_chat'&&!quote.raw?.replyToPeerId&&isId(quote.id))post.replyTo=String(quote.id);
 if(m.editDate&&!m.raw?.editHide)post.edited=true;
 const entities=formatting(m,post.text);
 if(entities.length)post.entities=entities;
 const web=m.raw?.media?.webpage;
 if(web?._==='webPage'&&/^https?:\/\//i.test(web.url)&&post.text.includes(web.url)&&!entities.some(e=>e.type==='spoiler')){
  post.linkPreview={matched:web.url,title:web.title||web.siteName||'',description:web.description||''}
 }
 const reactions=[];
 for(const r of m.reactions?.reactions||[]){
  if(r.isPaid||typeof r.emoji!=='string'||r.count<1)continue;
  reactions.push({emoji:r.emoji,count:r.count});
  if(r.order!=null)post.ownReaction=r.emoji
 }
 if(reactions.length)post.reactions=reactions
}
export function feed(client,account,current,attachment){
 // Peer objects contain access hashes. Resolve destinations here and keep
 // those objects out of the shared feed, drafts, storage and URLs.
 let peers=new Map(),previous=null;
 const lookup=jid=>peers.get(jid)||previous?.get(jid);
 // Snapshot the projected identity. SDK caches may refresh a peer in place.
 const samePeer=(entry,p)=>entry.peer.id===p.id&&entry.peer.type===p.type&&
  entry.address===address(p)&&entry.identityPhone===identityPhone(p);
 // A malformed wrapper can throw even for ordinary getters. Keep the
 // message boundary separate from optional media, formatting and cards.
 function safeMessage(m,d,preview=false){
  try{
   const post=message(m,d,preview);
   if(isId(post.id)&&Number.isFinite(post.at))return post
  }catch{}
  try{
   const id=m?.raw?.id??m?.id;
   const at=m?.raw?.date!=null?m.raw.date*1000:m?.date?.getTime();
   if(!isId(id)||!Number.isFinite(at))return null;
   return {id:String(id),at,mine:!!(m.raw?.out??m.isOutgoing),text:attachment}
  }catch{return null}
 }
 function message(m,d,preview=false){
  const p=d.peer,media=!p.hasContentProtection&&describeMedia(m,preview);
  const text=m.text;
  const post={id:String(m.id),at:m.date.getTime(),mine:!!m.isOutgoing,text:typeof text==='string'&&text?text:media?'':attachment};
  if(preview){
   post.text=post.text.slice(0,250);
   if(m.raw?.entities?.some(e=>e._==='messageEntitySpoiler'))post.text='••••';
   else try{
    const entities=formatting(m,post.text,true);
    if(!entities)post.text='••••';
    else if(entities.length)post.entities=entities
   }catch{} // Unsupported optional formatting cannot erase the preview.
  }
  if(post.mine)post.receipt={status:p.type==='user'&&d.lastReadOutgoing>=m.id?4:2};
  if(media){
   post.kind=media.kind;
   if(!preview)post.media=media;
   else if(media.kind==='audio'){post.fileAudio=media.fileAudio;post.seconds=media.seconds}
  }
  else if(!p.hasContentProtection)try{
   const card=describeCard(m);
   if(card){
    post.kind=card.kind;
    if(!text)post.text='';
    if(!preview)post.card=card
   }
  }catch{}
  if(!post.mine&&p.type==='chat'){
   post.sender=p.displayName;
   try{post.sender=m.sender?.displayName||post.sender}catch{} // Some service actions omit the sender.
  }
  // An unsupported optional attribute must never erase the message text.
  if(!preview)try{details(post,m)}catch{}
  return post
 }
 let next=null,revision=0;
 async function list(before,keepJid){
  if(before&&before!==next?.cursor)return {error:'cancelled'};
  const ticket=++revision,chats=[],batch=new Map();
  let offset=before?next.offset:{},more=false;
  function add(d,jid){
   const p=d.peer,m=safeMessage(d.lastMessage,d,true);
   if(!m)return;
   const existing=lookup(jid),identity={address:address(p),identityPhone:identityPhone(p)};
   batch.set(jid,{peer:p,...identity,reads:existing&&samePeer(existing,p)?existing.reads:{shown:0,read:0}});
   chats.push({jid,portrait:describePortrait(p),...identity,name:p.displayName||identity.address,text:m.text.slice(0,250),mine:m.mine,
    at:m.at,unread:d.unreadCount,lastInbound:m.mine?0:m.at,canSend:writable(p),
    pinned:!!d.raw?.pinned,pinRank:d.raw?.pinned?page-chats.length:0,
    savedDraft:writable(p)?plainDraft(d):undefined,
    group:p.type==='chat',broadcast:p.chatType==='channel',kind:m.kind,receipt:m.receipt,sender:m.sender,
    entities:m.entities,seconds:m.seconds,fileAudio:m.fileAudio});
   return {offsetDate:new Date(m.at),offsetId:Number(m.id),offsetPeer:p.inputPeer}
  }
  for await(const d of client.iterDialogs({...offset,archived:'exclude',pinned:before?'exclude':'include',chunkSize:50})){
   if(ticket!==revision||!current())return {error:'cancelled'};
   if(!allowed(d))continue;
   const jid='tg.'+account+'.'+d.peer.id;
   if(batch.has(jid)||before&&peers.has(jid))continue;
   if(chats.length===page){more=true;break}
   offset=add(d,jid)||offset
  }
  // Incoming messages elsewhere can push the open dialog past a page
  // boundary. Include it once, without moving the normal page cursor.
  const keep=!before&&more&&!batch.has(keepJid)&&lookup(keepJid);
  if(keep&&ticket===revision&&current()){
   const [d]=await client.getPeerDialogs(keep.peer.inputPeer);
   if(allowed(d)&&samePeer(keep,d.peer))add(d,keepJid)
  }
  if(ticket!==revision||!current())return {error:'cancelled'};
  // The UI retains its previous snapshot until all replacement pages
  // arrive. Continue to revalidate those destinations during the overlap.
  if(!before){
   previous=peers;peers=new Map();
   if(keep&&!batch.has(keepJid))previous.delete(keepJid)
  }
  for(const [id,p] of batch)peers.set(id,p);
  if(!more||previous&&peers.size>=previous.size)previous=null;
  next=more?{offset,cursor:String(ticket)}:null;
  return {chats,before:next?.cursor}
 }
 return async function request(op,q={}){
  if(!current())return {error:'cancelled'};
  if(op==='state')return {enabled:true,account:String(account),...feedCapabilities};
  if(op==='list')return list(q.before,q.keepJid);
  const target=lookup(q.jid);
  if(!target||!['thread','send','download','read','react','avatar','draft'].includes(op))return {error:'scope'};
  const {peer,reads}=target;
  if(op==='avatar')return downloadPortrait(client,peer,{...q,account},()=>current()&&lookup(q.jid)?.reads===reads);
  if(op==='draft'&&(q.account!==String(account)||q.address!==address(peer)||!writable(peer)||
    typeof q.expected!=='string'||typeof q.text!=='string'||q.text.length>4096||
    typeof q.current!=='function'||!q.current()))return {error:'scope'};
  const write=op==='send'||op==='react';
  if(write&&(q.confirmed!==true||!writable(peer,q,op==='react')))return {error:'scope'};
  if(op==='send'&&(q.address!==address(peer)||typeof q.text!=='string'||!q.blob&&!q.text.trim()||
   q.text.length>4096||q.replyTo!=null&&!isId(q.replyTo)))return {error:'scope'};
  // mtcute maps 'paid' to a paid reaction. Only allow ordinary emoji or explicit removal.
  if(op==='react'&&(!isId(q.id)||typeof q.emoji!=='string'||q.emoji&&(!/\p{Extended_Pictographic}/u.test(q.emoji)||q.emoji.length>32)))return {error:'scope'};
  if(op==='read'){
   if(!isId(q.maxId)||Number(q.maxId)>reads.shown)return {error:'scope'};
   if(Number(q.maxId)<=reads.read)return {read:true}
  }
  if(op==='thread'&&q.before!=null&&!isId(q.before))return {error:'scope'};
  // Collapse only identical concurrent reads. A fresh load after completion
  // must still see edits and deletions. Never retry or deduplicate writes.
  if(op==='thread'||op==='read'){
   const key=op+':'+(op==='read'?q.maxId:q.before||0);
   const pending=reads.pending??=new Map();
   if(pending.has(key))return pending.get(key);
   const result=run(op,{...q},target);
   pending.set(key,result);
   try{return await result}finally{pending.delete(key)}
  }
  return run(op,{...q},target)
 }
 async function run(op,q,target){
  const {peer,reads}=target;
  const valid=()=>current()&&lookup(q.jid)?.reads===reads;
  // Recheck identity, membership and permissions against Telegram before use.
  const [d]=await client.getPeerDialogs(peer.inputPeer);
  if(!valid()||!allowed(d)||!samePeer(target,d.peer))return {error:'destination_changed'};
  const input=d.peer.inputPeer;
  if(op==='draft'){
   if(!writable(d.peer)||!q.current()||document.hidden)return {error:'cancelled'};
   const saved=plainDraft(d);
   if(!saved||saved.text!==q.expected&&saved.text!==q.text)return {error:'draft_changed'};
   // Telegram has no conditional write. Recheck the destination and remote
   // value immediately before the RPC, including when clearing after Send.
   if(saved.text!==q.text)await client.saveDraft(input,{message:q.text,noWebpage:true});
   return valid()?{saved:true}:{error:'cancelled'}
  }
  if(op==='download')return d.peer.hasContentProtection?{error:'scope'}:downloadMedia(client,input,d.peer.id,q,valid);
  if(op==='read'){
   const maxId=Number(q.maxId);
   if(document.hidden||globalThis.geniePrivacy?.incognito())return {error:'cancelled'};
   if(!(d.lastReadIngoing>=maxId))await client.readHistory(input,{maxId});
   if(!valid())return {error:'cancelled'};
   reads.read=Math.max(reads.read,maxId);
   return {read:true}
  }
  if(op==='send'||op==='react'){
   if(!writable(d.peer,q,op==='react'))return {error:'destination_changed'};
   const id=Number(op==='react'?q.id:q.replyTo);
   if(id){
    // Telegram can address personal messages by ID alone. getMessages
    // checks that the selected message still belongs to this exact peer.
    const [targetMessage]=await client.getMessages(input,id);
    if(!valid()||targetMessage?.id!==id||targetMessage.chat?.id!==peer.id)return {error:'destination_changed'}
   }
   if(document.hidden)return {error:'cancelled'};
   if(op==='react'){
    await client.sendReaction({chatId:input,message:id,emoji:q.emoji||[]});
    return current()?{sent:true}:{error:'cancelled'}
   }
   if(q.blob)return sendAttachment(client,input,q,valid);
   const sent=await client.sendText(input,q.text,{disableWebPreview:true,...(id?{replyTo:id}:{})});
   if(!current())return {error:'cancelled'};
   return sent?.id?{sent:true,id:String(sent.id)}:{error:'send_unconfirmed'}
  }
  // mtcute defaults the whole offset, not its individual members.
  // Omitting date rejects messages.getHistory before it reaches Telegram.
  const history=await client.getHistory(input,{limit:page+1,offset:{id:Number(q.before||0),date:0}});
  if(!valid())return {error:'cancelled'};
  const messages=history.slice(0,page).reverse().map(m=>safeMessage(m,d)).filter(Boolean);
  for(const m of messages)if(!m.mine)reads.shown=Math.max(reads.shown,Number(m.id));
  // Only a normal, non-expiring recent page can survive a room change.
  // Do not persist protected content, even when it has a text caption.
  let cacheable=false;
  try{
   cacheable=!peer.hasContentProtection&&!d.peer.hasContentProtection&&history.slice(0,page).every(m=>
    !m.isContentProtected&&!m.ttlPeriod&&!m.raw?.ttlPeriod&&!m.raw?.media?.ttlSeconds&&!m.media?.ttlSeconds)
  }catch{} // Unknown or unsupported wrappers stay in the open view.
  return {messages,cacheable,before:history.length>page?messages[0]?.id:undefined}
 }
}
