// Loaded only by the bundled Android chat, on opt-in or session restore.
import {TelegramClient,WebCryptoProvider,MemoryStorage} from '@mtcute/web';
import wasm from '@mtcute/wasm/mtcute.wasm';
import {encodeQR} from 'qr';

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

// Only existing personal conversations. Exclude Telegram service accounts,
// bots, archived threads, groups and self, matching the original feed scope.
function personal(dialog){
 const p=dialog?.peer;
 return p?.type==='user'&&!p.isBot&&!p.isDeleted&&!p.isSelf&&
  p.id!==777000&&p.id!==42777&&!dialog.isArchived&&!!dialog.lastMessage
}
const address=p=>(p.username?'@'+p.username+' ':'')+'#'+p.id;
const page=40;
export function feed(client,account,current,attachment){
 // Peer objects contain access hashes. Resolve destinations here and keep
 // those objects out of the shared feed, drafts, storage and URLs.
 const peers=new Map();
 const message=m=>({id:String(m.id),at:m.date.getTime(),mine:m.isOutgoing,text:m.text||attachment});
 let next=null,revision=0;
 async function list(before){
  if(before&&before!==next?.cursor)return {error:'cancelled'};
  const ticket=++revision,chats=[],batch=new Map();
  let offset=before?next.offset:{},more=false;
  for await(const d of client.iterDialogs({...offset,archived:'exclude',pinned:before?'exclude':'include',chunkSize:50})){
   if(ticket!==revision||!current())return {error:'cancelled'};
   if(!personal(d))continue;
   if(chats.length===page){more=true;break}
   const p=d.peer,jid='tg.'+account+'.'+p.id,m=message(d.lastMessage);
   if(batch.has(jid)||before&&peers.has(jid))continue;
   batch.set(jid,p);
   chats.push({jid,address:address(p),name:p.displayName||address(p),text:m.text.slice(0,250),mine:m.mine,
    at:m.at,unread:d.unreadCount,lastInbound:m.mine?0:m.at,canSend:true});
   offset={offsetDate:d.lastMessage.date,offsetId:d.lastMessage.id,offsetPeer:p.inputPeer};
  }
  if(ticket!==revision||!current())return {error:'cancelled'};
  if(!before)peers.clear();
  for(const [id,p] of batch)peers.set(id,p);
  next=more?{offset,cursor:String(ticket)}:null;
  return {chats,before:next?.cursor}
 }
 return async function request(op,q={}){
  if(!current())return {error:'cancelled'};
  if(op==='state')return {enabled:true,account:String(account)};
  if(op==='list')return list(q.before);
  const target=peers.get(q.jid);
  if(!target||!['thread','send'].includes(op))return {error:'scope'};
  if(op==='send'&&(q.confirmed!==true||q.address!==address(target)||
   typeof q.text!=='string'||!q.text.trim()||q.text.length>4096))return {error:'scope'};
  // Recheck identity and membership against Telegram immediately before use.
  const [d]=await client.getPeerDialogs(target.inputPeer);
  if(!current()||!personal(d)||d.peer.id!==target.id||address(d.peer)!==address(target))return {error:'destination_changed'};
  if(op==='send'){
   const sent=await client.sendText(d.peer.inputPeer,q.text,{disableWebPreview:true});
   return sent?.id?{sent:true}:{error:'send_unconfirmed'}
  }
  const id=Number(q.before||0);
  if(!Number.isSafeInteger(id)||id<0||id>=2**31)return {error:'scope'};
  const history=await client.getHistory(d.peer.inputPeer,{limit:page+1,offset:{id}});
  if(!current())return {error:'cancelled'};
  return {messages:history.slice(0,page).reverse().map(message),
   before:history.length>page?String(history[page-1].id):undefined}
 }
}
