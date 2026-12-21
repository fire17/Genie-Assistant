// Telegram owns file identity and access. Only the existing player and the
// user's explicit Save As operation receive an original, never the inbox.
window.telegramMedia=(()=>{
 const tr=(en,he)=>stage.dir==='ltr'?en:he;
 const types=new Map([['bold','strong'],['italic','em'],['strike','s'],['underline','u'],['code','code'],['pre','code'],['spoiler','button']]);
 // Preserve the mounted player, transfer ticket, thumbnail and focus when
 // the only change was a read receipt or an emoji reaction.
 function updateStatus(old,next,row){
  if(!row?.isConnected||row.chatPost!==old)return false;
  const {receipt,reactions,ownReaction}=next;
  if(JSON.stringify({...old,receipt,reactions,ownReaction})!==JSON.stringify(next))return false;
  const bubble=row.querySelector('.bubble');
  if(old.mine&&receipt?.status!==old.receipt?.status){
   const stamp=bubble.querySelector('.stamp');
   stamp.querySelector('.waReceipt')?.remove();
   if(receipt)stamp.append(window.waReceipts.mark(next))
  }
  if(old.ownReaction!==ownReaction||JSON.stringify(old.reactions)!==JSON.stringify(reactions)){
   bubble.querySelector('.waReactions')?.remove();
   if(reactions?.length)messageReactions(bubble,next)
  }
  Object.assign(old,{receipt,reactions,ownReaction});
  return true
 }
 let clearQuote;
 function render(post,bubble){
  bubble.setAttribute('role','group');
  bubble.setAttribute('aria-label',post.readOnly?tr('Telegram message, read only','הודעת טלגרם, לקריאה בלבד'):
   tr('Telegram message','הודעת טלגרם'));
  if(post.sender){
   const sender=node('strong','waSender',post.sender);
   sender.dir='auto';bubble.append(sender)
  }
  if(post.replyTo){
   const quote=btn('','waQuote',e=>{
    e.stopPropagation();
    const target=[...stream.querySelectorAll('.post[data-feed=telegram]')].find(row=>
     row.chatPost.sourceID===post.sourceID&&row.chatPost.key===post.replyTo);
    if(!target)return notice(tr('Original message not loaded','ההודעה המקורית לא נטענה'));
    stream.querySelector('[data-quote-focus]')?.removeAttribute('data-quote-focus');
    clearTimeout(clearQuote);target.dataset.quoteFocus='';
    window.revealAlbumItem(target);
    target.scrollIntoView({block:'center',behavior:'instant'});
    if(document.activeElement!==draft)target.querySelector('.bubble')?.focus({preventScroll:true});
    clearQuote=setTimeout(()=>target.removeAttribute('data-quote-focus'),2300)
   });
   quote.setAttribute('aria-label',tr('Go to original message','מעבר להודעה המקורית'));
   if(post.replySender)quote.append(node('bdi','',post.replySender));
   const snippet=node('span','snippet',post.reply||tr('Original message','ההודעה המקורית'));
   snippet.dir='auto';quote.append(snippet);bubble.append(quote)
  }else if(post.reply)bubble.append(node('div','snippet',post.reply));
  if(post.card)window.telegramCards.render(post,bubble);
  if(!post.media)return;
  const media=post.media;
  const {token,kind,filename,width,height,seconds,size,sourceType,waveform,animated,gif,fileAudio,round,spoiler}=media;
  window.waChat.media({kind,filename,width,height,seconds,size,sourceType,waveform,animated,gif,fileAudio,round,spoiler,
   jid:post.sourceID,id:'telegram:'+post.sourceID+':'+post.key,at:post.at,mine:post.mine,
   telegram:post,thumbRev:token,streamMedia:true,canSave:true},bubble)
 }
 // Telegram ranges and JS string indexes both use UTF-16. Keep the actual
 // text literal, including punctuation that WhatsApp uses as markup.
 function text(post,caption,body,bubble){
  if(!post.entities?.length&&!/(?:https?:\/\/|www\.)/i.test(body))return;
  // Inbox rows are buttons themselves. Preserve lettering and offsets,
  // never turn links or spoiler text into nested interactive controls.
  if(!bubble&&post.entities?.some(r=>r.type==='spoiler')){caption.textContent='••••';return}
  let card;
  const append=(parent,str,plain=false)=>{
   if(!str)return;
   if(!bubble||plain||!/(?:https?:\/\/|www\.)/i.test(str))return parent.append(str);
   const part=node('span','',str);
   const link=formatLinkedText(part,str,null,post.linkPreview,true);
   if(link&&!card)card=link;
   parent.append(...part.childNodes)
  };
  const ranges=(post.entities||[]).filter(r=>types.has(r.type)&&Number.isInteger(r.offset)&&Number.isInteger(r.length)&&
   r.offset>=0&&r.length>0&&r.offset+r.length<=body.length).sort((a,b)=>a.offset-b.offset||b.length-a.length);
  if(!ranges.length&&!/(?:https?:\/\/|www\.)/i.test(body))return;
  caption.replaceChildren();caption.classList.add('waFormatted');
  if(!bubble)caption.classList.add('waFormatPreview');
  const stack=[{el:caption,end:body.length}];
  let pos=0;
  function until(index){
   while(stack.length){
    const {el,end,plain}=stack.at(-1);
    append(el,body.slice(pos,Math.min(index,end)),plain);
    pos=Math.min(index,end);
    if(end>index)return;
    stack.pop()
   }
  }
  for(const r of ranges){
   until(r.offset);
   const layer=stack.at(-1),end=r.offset+r.length;
   if(end>layer.end||layer.plain)continue;
   const tag=types.get(r.type),item=node(tag);
   let inner=item;
   if(r.type==='pre')item.classList.add('waCode');
   if(r.type==='spoiler'){
    item.type='button';item.className='tgSpoiler';
    item.setAttribute('aria-label',tr('Reveal hidden text','חשיפת הטקסט המוסתר'));
    inner=node('span');inner.style.visibility='hidden';item.append(inner);
    item.onclick=e=>{e.stopPropagation();item.replaceWith(...inner.childNodes)}
   }
   layer.el.append(item);stack.push({el:inner,end,plain:tag==='code'||tag==='button'})
  }
  until(body.length);
  if(card)bubble.append(card)
 }

 function poster(key,src,measure){
  const old=key.querySelector('.waThumb');
  const image=new Image();
  image.className='waThumb';image.alt='';image.loading='lazy';image.decoding='async';
  image.onload=()=>{
   if(key.contains(image)){
    measure(key,image);key.classList.add('waReady');
    old?.remove()
   }
  };
  image.onerror=()=>image.remove();
  key.prepend(image);image.src=src
 }
 // A stripped JPEG is free with the message. Otherwise fetch only a raster
 // thumbnail near the reader, at most two at a time. Retain twelve nearby
 // posters off-screen and release all of them when the thread is removed.
 const previews=new WeakMap(),waiting=new Set(),distant=new Set();
 let observer,busy=0;
 function release(key){
  const job=previews.get(key);if(!job)return;
  distant.delete(key);waiting.delete(key);job.controller?.abort();
  if(job.url)URL.revokeObjectURL(job.url);
  job.controller=job.url=null;
  job.sharp=false;
  key.querySelectorAll('.waThumb').forEach(img=>img.remove());
  key.classList.remove('waReady')
 }
 function sharpen(key,src,measure){
  const job=previews.get(key);
  if(job){
   waiting.delete(key);job.controller?.abort();
   job.sharp=true;
   if(job.url){URL.revokeObjectURL(job.url);job.url=null}
  }
  poster(key,src,measure)
 }
 function unwatch(key){
  if(!previews.has(key))return;
  observer.unobserve(key);release(key);previews.delete(key)
 }
 function pump(){
  while(!document.hidden&&busy<2&&waiting.size){
   const key=waiting.values().next().value,job=previews.get(key);
   waiting.delete(key);
   if(!job||!key.isConnected||!window.chatFeeds.autoTelegram(job.post))continue;
   const controller=job.controller=new AbortController();
   busy++;
   const {post,measure}=job;
   window.chatFeeds.telegramDownload(post,{signal:controller.signal,thumbnail:true})
    .then(({blob})=>{
     if(!blob?.size||blob.size>256*1024||controller.signal.aborted||!key.isConnected||!window.chatFeeds.telegramEligible(post))return;
     job.url=URL.createObjectURL(blob);poster(key,job.url,measure)
    }).catch(()=>{}).finally(()=>{busy--;pump()})
  }
 }
 document.addEventListener('visibilitychange',pump);
 function preview(key,post,measure){
  const media=post.media;
  if(media.round)key.classList.add('tgRound');
  if(media.spoiler){
   key.dataset.spoiler='';
   key.setAttribute('aria-label',tr('Reveal hidden media','חשיפת מדיה מוסתרת'));
   key.append(node('span','tgHidden',tr('Spoiler','ספוילר')));return
  }
  const embedded=media.preview&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(media.preview);
  observer??=new IntersectionObserver(entries=>{
   for(const {target,isIntersecting} of entries){
    const job=previews.get(target);if(!job)continue;
    if(!isIntersecting){
     waiting.delete(target);
     if(mediaStorage.short()){release(target);continue}
     if(job.controller||job.sharp)distant.add(target);
     if(distant.size>12)release(distant.values().next().value);
     continue
    }
    distant.delete(target);
    if(job.embedded){
     if(!target.querySelector('.waThumb'))poster(target,job.post.media.preview,job.measure)
    }else if(!job.controller&&!job.sharp)waiting.add(target)
   }
   pump()
  },{root:stream,rootMargin:'120px 0px'});
  previews.set(key,{post,measure,embedded});observer.observe(key)
 }

 // One independent ticket per explicit Save As gesture. A negative ticket
 // cannot collide with an in-progress outgoing image edit. Android chooses
 // the destination and acknowledges each bounded block before the next.
 let transfer=0,saving;
 function save(key,post,original,progress){
  const host=window.GenieHost,available=()=>key.isConnected&&window.chatFeeds.telegramEligible(post);
  if(!available())return;
  if(saving)return notice(tr('A file is already being saved','כבר מתבצעת שמירה'));
  if(!host?.saveTelegramCopy)return notice(tr('Update Genie to save this file','יש לעדכן את ג׳יני לשמירת הקובץ'));
  const ticket=--transfer,controller=new AbortController();
  const job=saving={key,cancel:()=>finish('cancelled')};
  const watch=new MutationObserver(()=>{if(!key.isConnected)job.cancel()});
  let blob=original,offset=0,busy=false,timeout,resolve;
  const done=new Promise(r=>resolve=r);
  function finish(result){
   if(saving!==job)return;
   saving=null;watch.disconnect();clearTimeout(timeout);
   controller.abort();window.removeEventListener('genieSaveCopy',ack);
   if(result!=='saved')host.cancelCopy(ticket);
   if(available()&&result!=='cancelled')notice(result==='saved'?tr('Saved','הקובץ נשמר'):tr('Could not save file','לא ניתן לשמור את הקובץ'));
   resolve()
  }
  async function ack({detail:d}){
   if(saving!==job||d?.ticket!==ticket)return;
   clearTimeout(timeout);
   if(d.error)return finish(d.error);
   if(!available())return finish('cancelled');
   if(d.saved&&offset===blob?.size)return finish('saved');
   if(!blob||busy||!d.ready||offset>=blob.size)return finish('failed');
   busy=true;
   try{
    const block=blob.slice(offset,offset+128*1024);
    const raw=await new Promise((ok,fail)=>{
     const reader=new FileReader();
     reader.onload=()=>ok(reader.result.split(',')[1]);
     reader.onabort=reader.onerror=fail;
     reader.readAsDataURL(block)
    });
    if(saving!==job)return;
    if(!available())return finish('cancelled');
    offset+=block.size;busy=false;
    timeout=setTimeout(()=>finish('failed'),30000);
    host.copyChunk(ticket,raw,offset===blob.size)
   }catch{finish('failed')}
  }
  async function begin(){
   try{
    watch.observe(stream,{childList:true,subtree:true});
    window.addEventListener('genieSaveCopy',ack);
    host.prepareCopy(ticket);
    if(!blob)({blob}=await window.chatFeeds.telegramDownload(post,{signal:controller.signal,onProgress:progress}));
    if(saving!==job)return;
    if(!blob?.size||!available())return finish('failed');
    const ext=({'image/jpeg':'jpg','image/png':'png','image/gif':'gif','video/mp4':'mp4','video/webm':'webm'})[blob.type]||'bin';
    host.saveTelegramCopy(ticket,post.media.filename||'Telegram.'+ext)
   }catch{finish('failed')}
  }
  begin();
  return done
 }
 function cancel(key){if(saving?.key===key)saving.cancel()}
 function clearDistant(){for(const key of distant)release(key)}
 function refreshMediaRules(){
  if(mediaStorage.short())clearDistant();
  for(const key of stream.querySelectorAll('.waPreview')){
   const job=previews.get(key);
   if(!job||job.embedded||job.sharp||job.url)continue;
   if(!window.chatFeeds.autoTelegram(job.post))release(key);
   else if(!job.controller){observer.unobserve(key);observer.observe(key)}
  }
 }
 return {render,text,preview,sharpen,unwatch,save,cancel,updateStatus,clearDistant,refreshMediaRules}
})();
