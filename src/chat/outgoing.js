// Transient UI only. A clock never enters provider history, a read cursor,
// search or an action target. Only a confirmed provider ID can replace it.
window.outgoingUI=(()=>{
 const live=new Set();
 function status(state){
  const mark=window.waReceipts.mark({receipt:{status:state==='pending'?1:state==='sent'?2:0}});
  mark.dataset.outgoingState=state;
  if(state==='uncertain')mark.setAttribute('aria-label',inboxLabel('אין אישור שליחה','Sending unconfirmed'));
  mark.title=mark.getAttribute('aria-label');
  return mark
 }
 function pop(row){
  if(reduced.matches)return;
  row.classList.add('sendPop');
  setTimeout(()=>row.classList.remove('sendPop'),230)
 }
 function same(item,t){
  return !!t&&item.room===t.id&&item.account===(t.archiveOwner||t.account)&&item.scope===window.waChat.draftScope
 }
 function remove(item){
  clearTimeout(item.timer);live.delete(item);
  const day=item.row.previousElementSibling;
  if(day?.matches('.day:not(.waUnread)')&&!item.row.nextElementSibling)day.remove();
  item.row.remove()
 }
 function update(item,state){
  item.row.querySelector('.sendFailure')?.remove();
  item.row.querySelector('.stamp .waReceipt')?.replaceWith(status(state));
  item.row.dataset.outgoingState=state;
  if(state==='failed'||state==='uncertain'){
   const hint=node('small','sendFailure',state==='failed'?inboxLabel('לא נשלחה','Not sent'):inboxLabel('אין אישור שליחה','Sending unconfirmed'));
   item.row.append(hint)
  }
 }
 function echo(item){
  if(!item.id||!same(item,active))return;
  if(item.source==='whatsapp')return active.posts.some(p=>p.mine&&p.id===item.id);
  for(const row of stream.querySelectorAll('.post[data-feed]')){
   const p=row.chatPost;
   if(p?.mine&&p.feed===item.source&&String(p.key)===String(item.id))return true
  }
 }
 // A sync may render the real message before the send request returns.
 // Suppress only the extra clock, one per new matching row. This is never
 // evidence of success. Only a provider ID resolves a submission.
 function matches(p,local){
  return p.id&&p.mine&&p.kind==='text'&&p.text===local.text&&
   (p.replyId||'')===(local.replyId||'')&&p.at>=local.at-2000&&p.at<=local.at+120000
 }
 function tail(){
  const claimed=new Set();
  for(const item of live){
   if(!same(item,active))continue;
   if(echo(item)){remove(item);continue}
   if(!item.known||item.done||active.historical)continue;
   const match=active.posts.find(p=>matches(p,item.row.chatPost)&&!item.known.has(p.id)&&!claimed.has(p.id));
   if(match){
    claimed.add(match.id);item.shadowed=true;item.row.remove()
   }else if(item.shadowed){
    item.shadowed=false;stream.append(item.row)
   }
  }
 }
 function bind(t){
  for(const item of live){
   if(!same(item,t)||t.historical)continue;
   if(echo(item)){remove(item);continue}
   if(item.row.parentNode!==stream)stream.append(item.row)
  }
  tail()
 }
 function start(t,{source='whatsapp',text='',media,reply}){
  if(!t||active!==t)return {settle(){},commit(){}};
  const at=Date.now(),post={mine:true,text,at,outgoingState:'pending',kind:'text'};
  let row;
  if(media){
   row=node('div','post mine');row.dataset.outgoingMedia='';row.dataset.date=dayLabel(at);row.chatPost=post;
   const bubble=node('div','bubble'),stamp=node('span','stamp');
   bubble.append(typeof media==='function'?media():media);
   if(text){const body=node('div','caption',text);body.dir='auto';bubble.append(body)}
   if(source!=='whatsapp'||window.chatFeeds.mixed())stamp.append(window.chatFeeds.icon(source));
   stamp.append(node('time','',displayTime(at)),status('pending'));
   bubble.append(stamp);row.append(bubble);stream.append(row)
  }else{
   Object.assign(post,{wa:true,jid:t.jid,reply:reply?.text,replyId:reply?.id,replyMine:reply?.mine,replyAuthor:reply?.sender,
    replyKind:reply?.kind,replySeconds:reply?.seconds,replyFileAudio:reply?.fileAudio});
   row=addPost(post);
   row.removeAttribute('data-wa-id')
  }
  row.inert=true;row.dataset.outgoingSource=source;row.dataset.outgoingState='pending';
  const item={room:t.id,account:t.archiveOwner||t.account,scope:window.waChat.draftScope,row,source,media:!!media};
  if(!media){
   item.known=new Set(t.posts.filter(p=>matches(p,post)).map(p=>p.id));
   for(const previous of live)if(same(previous,t)&&previous.row.dataset.outgoingState==='failed'&&
     previous.row.chatPost.text===text&&previous.row.chatPost.replyId===post.replyId)remove(previous)
  }
  stream.querySelector('.tgEmpty')?.remove();
  live.add(item);pop(row);stream.scrollTop=stream.scrollHeight;
  function settle(state,id){
   if(!live.has(item)||item.done)return;
   item.done=true;item.id=id;
   if(state==='cancelled'||echo(item)||media&&state!=='sent'){remove(item);return}
   if(item.shadowed&&same(item,active)&&!active.historical)stream.append(row);
   update(item,state);
   // Retain a confirmed upload only until its original arrives. Failure
   // details and recovery remain in the originating draft or review sheet.
   item.timer=setTimeout(()=>remove(item),state==='sent'?30000:15000)
  }
  function commit(result){
   if(!live.has(item)||!result.id)return;
   if(!same(item,active)){remove(item);return}
   for(const other of live)if(other!==item&&other.known&&same(other,active)&&other.row.chatPost.text===text)other.known.add(result.id);
   if(active.posts.some(p=>p.id===result.id)){remove(item);tail();return}
   live.delete(item);
   delete post.outgoingState;
   Object.assign(post,{id:result.id,text:result.text||text,mentions:result.mentions,at:result.at||at,receipt:result.receipt});
   // Keep the local send order even if the second reply won the race.
   let next=row.nextElementSibling;
   while(next&&!next.dataset.waId)next=next.nextElementSibling;
   const index=next?active.posts.indexOf(next.chatPost):-1;
   if(index<0)active.posts.push(post);else active.posts.splice(index,0,post);
   delete row.dataset.outgoingSource;delete row.dataset.outgoingState;
   row.inert=false;row.dataset.waId=post.id;row.dataset.date=dayLabel(post.at);
   if(result.mentions||post.text!==text){
    const fresh=addPost(post,document.createDocumentFragment(),true);
    row.replaceChildren(...fresh.childNodes);
    if(typeof WeakRef==='function')mountedWhatsAppRows.set(post,new WeakRef(row))
   }else{
    row.querySelector('.stamp time').textContent=displayTime(post.at);
    row.querySelector('.stamp .waReceipt').replaceWith(window.waReceipts.mark(post))
   }
   if(row.parentNode!==stream)stream.append(row);
   tail()
  }
  return {row,settle,commit}
 }
 // Keep a native-confirmed action's editor available for correction on
 // cancellation, but show the actual conversation during the transaction.
 async function preview(t,route,media,run,sheet){
  const source=route==='whatsapp'?route:route.startsWith('telegram:')?'telegram':'genie';
  const ticket=start(t,{source,media});
  sheet?.classList.add('sendingPreview');
  let result;
  try{result=await run();return result}
  finally{
   sheet?.classList.remove('sendingPreview');
   ticket.settle(result?.id&&!result.error?'sent':'cancelled',result?.id)
  }
 }
 function sticker(t,route,image,run,sheet){
  const tile=node('canvas','outSticker');tile.width=tile.height=192;
  try{tile.getContext('2d').drawImage(image,0,0,192,192)}catch{return run()}
  return preview(t,route,tile,run,sheet)
 }
 function clear(){for(const item of live)remove(item)}
 return {start,status,update,pop,bind,tail,preview,sticker,clear}
})();
