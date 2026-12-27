// Observe only dialogs the linked client already fetches. Keep no message
// text, Telegram peer objects, handles or notification state on disk.
function telegramAlerts(client,account,valid,local){
 const joined=Math.floor(Date.now()/1000)*1000,dialogs=new Map(),defaults=new Map();
 const prefix='tg.'+account+'.',inbox=()=>local||window.geniePush?.inbox;
 const enabled=()=>valid()&&inbox()?.status()==='enabled';
 const peerId=p=>p?.userId??(p?.chatId?-p.chatId:p?.channelId?-1e12-p.channelId:null);
 const fresh=at=>at>=joined&&at>=Date.now()-90000&&at<=Date.now()+30000;
 function clear(jid){inbox()?.clear('telegram',jid)}
 function room(peer){
  if(!Number.isSafeInteger(peer)||!peer||peer===account)return;
  const jid=prefix+peer;
  let r=dialogs.get(jid);
  if(!r){
   r={jid,read:0,last:0};
   if(dialogs.size>=1024)dialogs.delete(dialogs.keys().next().value)
  }
  dialogs.delete(jid);dialogs.set(jid,r);
  return r
 }
 function read(jid,id){
  if(!valid()||!Number.isSafeInteger(id)||id<=0)return;
  const r=dialogs.get(jid);
  if(!r)return;
  if(id<=r.read)return;
  r.read=id;
  if(r.last&&r.last<=r.read){r.pending=null;clear(jid)}
 }
 function muted(settings){
  if(!settings||settings.silent)return true;
  return settings.muteUntil!=null?settings.muteUntil>Date.now()/1000:null
 }
 // A peer with no mute override inherits its account's category. Only
 // request that setting on demand after permission, once per category/session.
 async function inherited(kind){
  if(!defaults.has(kind)||defaults.get(kind)?.retryAt<=Date.now()){
   const lookup=Promise.resolve().then(async()=>{
    if(!enabled()){if(defaults.get(kind)===lookup)defaults.delete(kind);return}
    const value=await client.call({_:'account.getNotifySettings',peer:{_:'inputNotify'+kind}});
    if(valid()&&defaults.get(kind)===lookup)defaults.set(kind,value)
   }).catch(()=>{
    if(valid()&&defaults.get(kind)===lookup)defaults.set(kind,{retryAt:Date.now()+60000})
   });
   defaults.set(kind,lookup)
  }
  await defaults.get(kind)
 }
 function visible(jid){
  return !document.hidden&&!glass.inert&&chatInfo.hidden&&glass.dataset.page==='chat'&&
   glass.classList.contains('thread')&&stage.classList.contains('in-chat')&&
   window.chatFeeds.shows('telegram')&&window.chatFeeds.mediaRooms().some(t=>t.feed==='telegram'&&t.sourceID===jid)
 }
 // Keep only a short local summary while resolving a new dialog. Never
 // retain the SDK peer (access hash), download media or expose spoilers.
 function preview(m){
  try{
   if(!(local||window.genieMessagePreviews)?.enabled()||m.isContentProtected||m.chat.hasContentProtection||
      m.ttlPeriod||m.raw?.ttlPeriod||m.media?.ttlSeconds||m.raw?.media?.ttlSeconds||
      m.raw?.media?.spoiler||m.raw?.entities?.some(e=>e._==='messageEntitySpoiler'))return;
   const type=m.media?.type,group=m.chat.type==='chat';
   const kind=({photo:'photo',video:'video',sticker:'sticker',document:'file',voice:'audio',audio:'audio',
    poll:'poll',contact:'contact',location:'location',venue:'location'})[type]||'text';
   return {group,name:m.chat.displayName,sender:group?m.sender?.displayName:undefined,
    kind,text:typeof m.text==='string'?m.text.slice(0,1280):'',fileAudio:type==='audio'}
  }catch{} // A missing optional field can only reduce detail.
 }
 function canPreview(r){
  if(r.protected||r.preview===false)return false;
  if(r.preview===true)return true;
  const setting=defaults.get(r.kind);
  return setting?._==='peerNotifySettings'&&setting.showPreviews!==false
 }
 async function deliver(r){
  const event=r.pending;
  if(!event||!r.listed)return;
  r.pending=null;
  const {id,at}=event,{jid}=r;
  const eligible=()=>enabled()&&dialogs.get(jid)===r&&r.listed&&!r.blocked&&r.mute!==true&&
   r.last===id&&r.read<id&&fresh(at)&&!visible(jid)&&
   !inboxArchive.archived({feed:'telegram',account:String(account),sourceID:jid});
  if(!eligible())return;
  if(r.mute===null||event.detail&&r.preview==null)await inherited(r.kind);
  const stillUnread=()=>eligible()&&(r.mute===false||
   r.mute===null&&defaults.get(r.kind)?._==='peerNotifySettings'&&muted(defaults.get(r.kind))!==true);
  if(stillUnread())await inbox().notify('telegram',jid,String(id),stillUnread,
   ()=>canPreview(r)?event.detail:null,at,account)
 }
 function observe(d,revision){
  try{
   if(!valid())return;
   const p=d.peer,r=room(p.id);
   if(!r)return;
   // A stale read can never rewind a newer receipt. A dialog snapshot
   // predating a live mute/archive change cannot override that change.
   const top=d.raw?.topMessage??d.lastMessage?.id;
   read(r.jid,d.unreadCount===0?top:d.lastReadIngoing);
   if(revision!==settingsRevision)return;
   r.kind=p.type==='user'?'Users':p.chatType==='channel'?'Broadcasts':'Chats';
   r.blocked=!!(d.isArchived||d.raw?.folderId===1||p.raw?.forum);
   r.protected=!!p.hasContentProtection;
   r.preview=d.raw?.notifySettings?.showPreviews;
   r.mute=d.raw?.notifySettings?muted(d.raw.notifySettings):d.isMuted;
   if(r.blocked||r.mute===true){r.pending=null;if(r.last)clear(r.jid)}
  }catch{} // Optional SDK fields must never interrupt the feed.
 }
 let settingsRevision=0;
 // Forward SDK methods with their original receiver, including methods
 // with private fields. Do not mutate the shared Android client.
 const reader=new Proxy(client,{get(target,key){
  const value=target[key];
  if(key==='iterDialogs')return async function*(opts){
   const revision=settingsRevision;
   for await(const d of target.iterDialogs(opts)){observe(d,revision);yield d}
  };
  if(key==='getPeerDialogs')return async(...args)=>{
   const revision=settingsRevision,list=await target.getPeerDialogs(...args);
   for(const d of list)observe(d,revision);
   return list
  };
  return typeof value==='function'?value.bind(target):value
 }});
 function result(op,q,res){
  if(!valid())return;
  if(op==='read'&&res?.read)read(q.jid,Number(q.maxId));
  if(op==='list')for(const c of res?.chats||[]){
   const r=dialogs.get(c.jid);
   if(r){r.listed=true;if(r.pending)deliver(r).catch(()=>{})}
  }
 }
 client.onNewMessage.add(m=>{
  try{
   if(!enabled()||m.isOutgoing!==false||m.isSilent||m.isService||m.editDate||m.raw?.editDate)return;
   const at=m.date.getTime(),id=m.id;
   if(!fresh(at)||!Number.isSafeInteger(id)||id<=0)return;
   const r=room(m.chat.id);
   if(!r||id<=r.read||id<=r.last||visible(r.jid))return;
   // New peers qualify only after the feed accepts their dialog. Regular
   // refreshes and history loads alone never manufacture an event.
   r.last=id;r.pending={at,id,detail:preview(m)};deliver(r).catch(()=>{})
  }catch{}
 });
 client.onEditMessage?.add(m=>{
  if(!valid())return;
  const r=dialogs.get(prefix+m.chat?.id);
  if(r&&r.last===m.id)read(r.jid,r.last)
 });
 client.onHistoryRead?.add(e=>{
  if(e?.isOutbox===false&&!e.isDiscussion&&!e.isMonoForum)read(prefix+e.chatId,e.maxReadId)
 });
 client.onDeleteMessage.add(e=>{
  if(!valid()||!e?.messageIds?.length)return;
  const ids=new Set(e.messageIds);
  for(const r of dialogs.values()){
   if((e.channelId?prefix+e.channelId===r.jid:Number(r.jid.slice(prefix.length))>-1e12)&&ids.has(r.last))read(r.jid,r.last)
  }
 });
 client.onRawUpdate?.add(({update:u})=>{
  if(!valid())return;
  if(u?._==='updateFolderPeers'){
   settingsRevision++;
   for(const item of u.folderPeers||[]){
    const r=dialogs.get(prefix+peerId(item.peer));
    if(r&&item.folderId===1){r.blocked=true;r.pending=null;clear(r.jid)}
   }
  }
  if(u?._!=='updateNotifySettings')return;
  settingsRevision++;
  const kind={notifyUsers:'Users',notifyChats:'Chats',notifyBroadcasts:'Broadcasts'}[u.peer?._];
  if(kind){
   defaults.set(kind,u.notifySettings);
   for(const r of dialogs.values())if(r.kind===kind&&(r.mute===null&&muted(u.notifySettings)||
    r.preview==null&&u.notifySettings?.showPreviews===false))clear(r.jid)
  }else if(u.peer?._==='notifyPeer'){
   const r=dialogs.get(prefix+peerId(u.peer.peer));
   if(r){
    r.mute=muted(u.notifySettings);r.preview=u.notifySettings?.showPreviews;
    if(r.mute||!canPreview(r)){r.pending=null;clear(r.jid)}
   }
  }
 });
 return {reader,result}
}
