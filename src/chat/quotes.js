// Keep only message identifiers and visible offsets in this thread's return
// stack. The host checks both ends of each jump against current local data.
const quotes=(()=>{
 const stack=[],back=button('',()=>restore(),'waQuoteBack');
 let serial=0,clear,focusToken=0,pendingKey;
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 const unavailable=()=>l('ההודעה המקורית אינה זמינה','Original message unavailable');
 back.hidden=true;back.id='waQuoteBack';by('composeArea').append(back);
 const find=id=>[...stream.querySelectorAll('.post')].find(el=>el.chatPost?.id===id);
 function offset(el){
  const box=stream.getBoundingClientRect();
  return box.height?(el.getBoundingClientRect().top-box.top)*stream.clientHeight/box.height:0
 }
 function update(){
  back.hidden=!stack.length;
  // Historical windows already own a navigation row. Keep both actions
  // there, clear of the bottom pagination control and its hit target.
  if(!back.hidden&&!latest.hidden){
   if(back.parentNode!==historyNav)historyNav.prepend(back)
  }else if(back.parentNode===historyNav)by('composeArea').append(back);
  back.textContent=stack.at(-1)?.calendar?l('חזרה למיקום הקודם','Back to position'):l('חזרה לתגובה','Back to reply')
 }
 back.addEventListener('pointerdown',e=>{if(document.activeElement===draft)e.preventDefault()});
 function reset(){
  pendingKey?.removeAttribute('aria-busy');pendingKey=null;
  serial++;focusToken++;stack.length=0;clearTimeout(clear);update();
  stream.querySelector('[data-quote-focus]')?.removeAttribute('data-quote-focus')
 }
 function unavailableRow(p,bubble){
  const el=bubble?.querySelector('.waQuote');
  if(el)el.replaceWith(node('div','snippet',unavailable()));
  p.reply='';p.replyBlocked=true;delete p.replyId;delete p.replyAuthor;delete p.replyMine;delete p.replyKind;delete p.replySeconds;delete p.replyFileAudio
 }
 function invalidate(t,id){
  if(t!==active)return;
  for(const p of t.posts)if(p.replyId===id)unavailableRow(p,find(p.id))
 }
 function render(p,bubble){
  if(p.replyBlocked){bubble.append(node('div','snippet',unavailable()));return}
  const text=node('span','snippet',p.reply);text.dir='auto';
  if(p.replyKind==='audio'&&!p.replyFileAudio&&p.reply!=='🎵 Audio'){
   text.replaceChildren();
   text.append(voicePreview(text,{seconds:p.replySeconds}))
  }else formatLinkedPreview(text,p.reply);
  if(!p.replyId){bubble.append(text);return}
  const name=p.replyMine?l('אני','You'):p.replyAuthor||(!active.group&&active.name)||l('הודעה קודמת','Previous message');
  const el=button('',e=>{e.stopPropagation();navigate(p,false,el)},'waQuote');
  const who=node('bdi','',name);
  el.setAttribute('aria-label',l('מעבר להודעה המקורית של ','Go to the original message from ')+name);
  el.append(who,text);bubble.append(el)
 }
 function highlight(row,top,exact){
  clearTimeout(clear);
  stream.querySelector('[data-quote-focus]')?.removeAttribute('data-quote-focus');
  const token=++focusToken;
  row.dataset.quoteFocus='';
  const dy=offset(row)-top;
  // A new history window can change viewport height. Position before
  // ResizeObserver runs so its normal pinned-to-bottom rule cannot cancel
  // this jump. Calendar steps and history returns need an exact offset.
  // A queued compositor delta from a smooth date jump can otherwise land
  // after Back has already restored a different page.
  const smooth=!exact&&Math.abs(dy)<stream.clientHeight*1.4&&!reduced.matches;
  stream.scrollTo({top:stream.scrollTop+dy,behavior:smooth?'smooth':'instant'});
  if(document.activeElement!==draft)row.querySelector('.bubble')?.focus({preventScroll:true});
  clear=setTimeout(()=>{if(token===focusToken)row.removeAttribute('data-quote-focus')},2300)
 }
 function restore(){
  if(!stack.length||!active?.wa)return false;
  navigate(stack.at(-1),true,back);return true
 }
 async function navigate(p,returning,key,dateID=null,pinValid=null){
  if(!live||!active?.wa||key.hasAttribute('aria-busy'))return;
  // Stop any nearby smooth jump on the tap, before the asynchronous
  // lookup. Otherwise its last frame can displace the restored position.
  if(returning)stream.scrollTo({top:stream.scrollTop,behavior:'instant'});
  const t=active,origin=returning||dateID?p:{id:p.id,top:offset(key.closest('.post'))};
  const target=dateID||(returning?p.id:p.replyId);
  const ticket=++serial,room=opening;
  pendingKey?.removeAttribute('aria-busy');pendingKey=key;
  key.setAttribute('aria-busy','true');
  const result=await readWindow('quoteWindow',{jid:t.jid,id:dateID||p.id,before:target,flag:returning||!!dateID});
  if(ticket!==serial)return;
  key.removeAttribute('aria-busy');pendingKey=null;
  if(!live||active!==t||room!==opening||!key.isConnected||pinValid&&!pinValid())return;
  const calendar=!!dateID&&!pinValid;
  if(document.hidden||glass.dataset.picking||voiceNote||(!calendar&&(!chatInfo.hidden||!menu.hidden)))return;
  // Only a definitive lookup can invalidate a target. Preserve the
  // return point and revalidate on a fresh tap after a transport error.
  if(['timeout','connection','offline','busy','unavailable'].includes(result.error)){
   if(!calendar)notice(l('לא ניתן לטעון כרגע. נסו שוב.','Couldn’t load messages. Try again.'));
   return
  }
  const batch=(result.messages||[]).filter(v=>!t.hiddenHere?.has(v.id)).reverse().map(v=>({...v,wa:true,jid:t.jid}));
  const anchor=batch.find(v=>v.id===target&&v.id===result.anchor);
  if(!anchor||['deleted','ephemeral','masked','once','unavailable'].includes(anchor.kind)){
   if(dateID)return false;
   if(returning){stack.pop();update()}
   else if(result.error==='quoteWindow'||anchor)unavailableRow(p,key.parentElement);
   notice(unavailable());return
  }
  if(calendar)closeChatInfo();
  dates.hide();
  window.chatFeeds.revealWhatsApp();
  let row=find(target),switched=false;
  if(!row||row.chatPost?.kind!==anchor.kind||row.chatPost?.text!==anchor.text){
   switched=true;++opening;window.waPlayback.stop();
   t.posts=batch;t.more=!!result.more;t.historical=!!result.historical;
   const fragment=document.createDocumentFragment();
   for(const item of batch)addPost(item,fragment);
   window.groupAlbums(fragment);stream.replaceChildren(fragment);
   latest.hidden=!t.historical;older(t);window.chatFeeds?.sync(t,batch,true);row=find(target)
  }
  if(!row)return;
  window.revealAlbumItem(row);
  if(returning)stack.pop();else if(origin){stack.push(origin);if(stack.length>16)stack.shift()}
  update();
  highlight(row,returning?origin.top:Math.max(12,(stream.clientHeight-row.offsetHeight)*.36),switched||returning||!!origin?.calendar);return true
 }
 return {render,reset,restore,invalidate,offset,jumpDate:(origin,key,id)=>navigate(origin,false,key,id),
  jumpPin:(origin,key,id,valid)=>navigate(origin,false,key,id,valid)}
})();
