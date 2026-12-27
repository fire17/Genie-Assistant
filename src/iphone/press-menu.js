// Inside chatSelection. Keep one source of selection, receipts and mutations.
const iosMenu=(()=>{
 const enabled=()=>stage.hasAttribute('data-liquid');
 const motion=()=>!matchMedia('(prefers-reduced-motion:reduce)').matches;
 const {guard,canForward,eligible:shareable,restricted,tray,stale}=webShares;
 let mode='',finger=null,resize=null,roomState=null;
 const dock=node('div','ipShelf');
 dock.hidden=true;by('history').before(dock);
 const titleOf=p=>p.mine?l('אני','You'):p.sender||active?.name||'';
 function thumb(s){
  const img=s?.element?.querySelector('.waPreview .waThumb,.picture img,.waPreview img');
  if(!img||!img.complete||!img.naturalWidth||! /^(blob:|data:image\/)/.test(img.src))return;
  const pic=new Image();pic.alt='';pic.src=img.src;pic.className='ipThumb';return pic
 }
 function quote(target,label){
  const box=label.parentNode;
  box.querySelector('.ipThumb')?.remove();delete box.dataset.ipAuthor;
  if(!enabled()||!target||restricted(target))return;
  box.dataset.ipAuthor=titleOf(target);
  if(['photo','video','sticker'].includes(target.kind)){
   const row=[...stream.querySelectorAll('.post')].find(r=>r.chatPost===target);
   const pic=thumb({element:row});if(pic)box.append(pic);
   label.textContent=(target.kind==='video'?'▶  ':'')+(target.caption||mediaLabel(target)||label.textContent)
  }
 }
 function spring(d,commit){
  if(!enabled()||!motion()||!d.offset)return;
  d.element.animate([{transform:'translateX('+d.offset+'px)'},{transform:'translateX(0)'}],
   {duration:commit?310:210,easing:'cubic-bezier(.18,.88,.2,1.13)'})
 }
 function reset(){
  mode='';finger=null;delete glass.dataset.ipPick;
  stream.style.removeProperty('--ip-history-width');
  resize?.disconnect();resize=null
 }
 function start(items,kind){
  close();if(!items.every(valid))return;
  mode=kind;
  for(const s of items){chosen.set(keyOf(s),s);mark(s,true)}
  drawBatch();focusBar()
 }
 function accept(s){
  if(!mode||chosen.has(keyOf(s)))return true;
  if(mode==='delete')return !s.post.feed;
  if(!shareable(s.post)){
   notice(l('לא ניתן לשתף את ההודעה הזאת','This message can’t be shared'));return false
  }
  return true
 }
 function batch(items,cancel){
  if(!mode)return false;
  const del=mode==='delete',s=items[0],n=items.length,check=guard(items);
  glass.dataset.ipPick=mode;
  if(!resize){
   const align=()=>{
    const css=getComputedStyle(stream);
    stream.style.setProperty('--ip-history-width',stream.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)+'px')
   };
   resize=new ResizeObserver(align);resize.observe(stream);align()
  }
  const name=node('bdi','',s.chat.name);
  bar.replaceChildren(avatar(s.chat),name,cancel);
  const label=node('strong','',l('נבחרו '+n,n+' selected'));label.setAttribute('aria-live','polite');
  const control=(op,title,icon,fn)=>action(op,title,icon,e=>{
   if(!e.isTrusted)return;
   if(!ensure(items)||!check())return stale();
   fn(e)
  },'selClose');
  const first=del?control('delete',l('מחיקה','Delete'),'selDelete',()=>confirmDelete(items)):
   control('forward',l('העברה','Forward'),'selForward',()=>{
    if(!canForward(items))return;
    resetBatch();selected=s;dialogItems=items;
    forward(s,items.map(x=>content(x.post)).join('\n'),items)
   });
  first.disabled=!del&&!canForward(items);
  const last=del?node('i'):control('share',l('שיתוף','Share'),'webExport',e=>webShares.share(items,e));
  tray.replaceChildren(first,label,last);tray.hidden=false;
  return true
 }
 function confirmDelete(items){
  const s=items[0],n=items.length,check=guard(items);
  selected=s;dialogItems=items;
  const heading=n===1?l('למחוק את ההודעה?','Delete message?'):l('למחוק '+n+' הודעות?','Delete '+n+' messages?');
  const {list,pane,header}=frame(s,heading,'');
  pane.classList.add('ipDelete');webShares.sheet(list);
  const back=returnStep=()=>start(items,'delete');
  header.lastChild.onclick=back;
  list.append(action('confirmHide',l('מחיקה אצלי בג׳יני','Delete for me in Genie'),'selDelete',e=>{
   if(!e.isTrusted)return;
   if(!check())return stale();
   close();processBatch(items,'hide',true)
  },'selDanger'));
  if(n===1&&s.post.wa&&s.post.mine&&!restricted(s.post)){
   list.append(action('revoke',l('מחיקה אצל כולם','Delete for everyone'),'selDelete',e=>{
   if(!e.isTrusted||!check())return;
    // Use the provider's separate explicit confirmation and invalidation.
    resetBatch();remove(s);returnStep=back
   },'selDanger'))
  }
 }
 // Source-scoped shortcuts. Persist only message references, never a
 // second copy of text or attachments. A revoked item cannot be reused.
 function room(t){
  dock.hidden=true;dock.replaceChildren();roomState=null;
  if(!enabled()||!t?.wa||!t.jid||!window.waChat?.archiveOwner)return;
  const state=roomState={t,account:window.waChat.archiveOwner,pin:null,quick:[]};
  const key=state.account+'|'+t.jid;
  state.ready=crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)).then(hash=>{
   if(roomState!==state)return;
   state.key='genie.iphone.shortcuts.'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
   try{
    const stored=JSON.parse(localStorage.getItem(state.key));
    if(typeof stored?.pin==='string')state.pin=stored.pin;
    if(Array.isArray(stored?.quick))state.quick=stored.quick.filter(id=>typeof id==='string').slice(0,20)
   }catch{}
   paintShelf()
  }).catch(()=>{})
 }
 function saveShelf(state){
  try{
   if(state.pin||state.quick.length)localStorage.setItem(state.key,JSON.stringify({pin:state.pin,quick:state.quick}));
   else localStorage.removeItem(state.key)
  }catch{notice(l('לא ניתן לשמור במכשיר הזה','Couldn’t save on this device'))}
  paintShelf()
 }
 function lookup(id){
  const state=roomState;
  if(!state||active!==state.t||state.account!==window.waChat.archiveOwner)return;
  const row=[...stream.querySelectorAll('.post')].find(r=>r.chatPost?.wa&&r.chatPost.id===id);
  if(!row||restricted(row.chatPost)||active.hiddenHere?.has(id))return;
  const s={chat:active,post:row.chatPost,element:row.querySelector('.bubble')};
  if(valid(s))return s
 }
 function paintShelf(){
  const state=roomState;
  dock.replaceChildren();dock.hidden=true;
  if(!state||active!==state.t||state.account!==window.waChat.archiveOwner)return;
  const {pin,quick}=state;
  if(pin){
   const s=lookup(pin);
   const jump=action('pinHere',l('מוצמד אצלי','Pinned for me'),'selPin',()=>{
    const current=lookup(pin);
    if(current){
     const row=current.element.closest('.post');window.revealAlbumItem(row,true);
     row.scrollIntoView({block:'center',behavior:motion()?'smooth':'instant'});
     if(motion())row.animate([{opacity:.42},{opacity:1}],{duration:520})
    }else if(roomState===state&&state.pin===pin&&window.waChat.archiveOwner===state.account)
     window.waChat.quotes.jumpPin(window.waChat.dates.origin(),jump,pin,()=>state===roomState&&state.pin===pin)
   });
   if(s)jump.append(node('bdi','',summary(s.post)));
   dock.append(jump,action('unpinHere',l('ביטול הצמדה','Unpin'),'x',()=>{state.pin=null;saveShelf(state)},'selClose'))
  }
  if(quick.length)dock.append(action('savedReplies',l('תשובות מהירות','Quick replies'),'selReply',()=>{
   if(state!==roomState)return;
   const {list}=frame({chat:state.t},l('תשובות מהירות','Quick replies'),l('בשיחה הזו · במכשיר הזה','In this conversation · on this device'));
   for(const id of quick){
    const s=lookup(id),row=node('div','ipQuickRow');
    const use=action('useQuick',s?summary(s.post):l('הודעה לא זמינה','Message unavailable'),null,()=>{
     const fresh=lookup(id);if(!fresh)return stale();
     close();
     if(fresh.post.kind==='text'){
      const str=content(fresh.post);
      if(draft.value.length+str.length>draft.maxLength&&draft.maxLength>0)return notice(l('אין מספיק מקום בטיוטה','Not enough space in this draft'));
      draft.setRangeText(str,draft.selectionEnd,draft.selectionEnd,'end');updateDraft();draft.focus({preventScroll:true})
     }else{selected=fresh;dialogItems=[fresh];forward(fresh)}
    });
    use.disabled=!s;
    row.append(use,action('forgetQuick',l('הסרה','Remove'),'x',()=>{
     state.quick=state.quick.filter(x=>x!==id);saveShelf(state);close()
    },'selClose'));list.append(row)
   }
  }));
  dock.hidden=!dock.childElementCount
 }
 new MutationObserver(()=>{if(roomState?.pin||roomState?.quick.length)paintShelf()}).observe(stream,{childList:true});
 async function shortcut(s,pin){
  const state=roomState;if(!state)return;
  await state.ready;
  if(!state.key||state!==roomState||!valid(s)||!lookup(s.post.id))return stale();
  const id=s.post.id;
  if(pin)state.pin=state.pin===id?null:id;
  else if(state.quick.includes(id))state.quick=state.quick.filter(x=>x!==id);
  else if(state.quick.length<20)state.quick.push(id);
  else return notice(l('ניתן לשמור עד 20 תשובות','Save up to 20 quick replies'));
  close();saveShelf(state)
 }
 // The lifted bubble is a non-interactive snapshot. Leave the real row
 // in its original scroll position, with its player and event handlers.
 function lifted(s){
  const bubble=s.element.cloneNode(true);
  bubble.removeAttribute('id');bubble.inert=true;
  for(const el of bubble.querySelectorAll('audio,video,iframe,source,input,.waPlayBar,canvas'))el.remove();
  for(const el of bubble.querySelectorAll('[id]'))el.removeAttribute('id');
  for(const img of bubble.querySelectorAll('img'))if(!/^(data:image\/|blob:)/.test(img.src))img.remove();
  const clone=node('div','ipLift post '+(s.post.mine?'mine':'received'));
  clone.setAttribute('aria-hidden','true');clone.append(bubble);return clone
 }
 function show(s,press){
  if(!enabled()||voiceNote||s.post.direct||!s.element.isConnected)return false;
  const {post:p,element}=s,check=guard([s]),anchor=element.getBoundingClientRect();
  const react=!restricted(p)&&!p.readOnly&&p.hasPeer!==false;
  stopPress();finishDrag(false);hideMenu();hideEmojis();
  document.activeElement?.blur();selected=s;dialogItems=[s];returnStep=null;page=0;
  const wrap=node('div','ipFocus'),rail=node('div','ipReactions'),menu=node('div','ipActions');
  const clone=lifted(s),side=p.mine?'end':'start';
  wrap.style.alignItems=side;
  wrap.append(rail,clone,menu);
  shade.replaceChildren(wrap);shade.hidden=false;
  shade.setAttribute('aria-label',l('פעולות על הודעה','Message actions'));
  const run=(fn,e)=>{
   if(!e.isTrusted||!wrap.isConnected)return;
   if(!check())return stale();
   fn(e)
  };
  const add=(id,title,icon,fn)=>{
   const b=action(id,title,icon,e=>run(fn,e));
   b.pressAction=e=>run(fn,e);menu.append(b);return b
  };
  rail.hidden=!react;
  if(react){
   const picker=window.genieEmoji,mine=picker.canonical(p.ownReaction);
   bindWhatsAppTap?.(rail,dragReaction,'pointerup');
   for(const char of new Set([...picker.quick(),'👍','❤️','😂','😮','😢','🙏','🎉'])){
    if(rail.childElementCount>=7)break;
    const b=btn(char,'',e=>run(()=>reaction(s,char),e));
    b.dataset.emoji=char;b.setAttribute('aria-pressed',mine===char);
    b.pressAction=e=>run(()=>reaction(s,char),e);
    bindWhatsAppTap?.(b,()=>check()&&reactionIntent(s,char));
    rail.append(b)
   }
   const plus=action('allEmoji',l('כל האימוג׳ים','All emoji'),'plus',e=>run(()=>quickReactions.choose(s),e),'selClose');
   plus.pressAction=plus.onclick;rail.append(plus);
   add('reply',l('תשובה','Reply'),'selReply',()=>{close();replyTo(s)})
  }
  const forwardable=canForward([s]);
  if(forwardable||shareable(p))add('forward',forwardable?l('העברה','Forward'):l('שיתוף','Share'),'selForward',()=>start([s],'forward'));
  if(!restricted(p)&&content(p).trim()&&(!p.kind||p.kind==='text'||p.caption))
   add('copy',l('העתקה','Copy'),'selCopy',()=>copy(s));
  if(!p.feed){
   add('info',l('פרטים','Info'),'selInfo',()=>{info(s);returnStep=()=>{close();if(valid(s))show(s)}});
   if(react){
    add('star',p.star?l('הסרת כוכב','Unstar'):l('סימון בכוכב','Star'),'star',()=>{close();processBatch([s],'star',!p.star)});
    if(p.wa&&p.id&&roomState?.t===s.chat){
     const pinned=roomState.pin===p.id;
     add('pinHere',pinned?l('ביטול הצמדה אצלי','Unpin for me'):l('הצמדה אצלי','Pin for me'),'selPin',()=>shortcut(s,true));
     if(forwardable)add('quickReply',roomState.quick.includes(p.id)?l('הסרת תשובה מהירה','Remove quick reply'):l('הוספת תשובה מהירה','Add quick reply'),'quickPlus',()=>shortcut(s,false))
    }
    if(p.mine&&content(p)&&(!p.wa||p.kind==='text'&&Date.now()-p.at<900000))
     add('edit',l('עריכה','Edit'),'write',()=>edit(s))
   }
   add('delete',l('מחיקה','Delete'),'selDelete',()=>start([s],'delete'))
  }
  if(!menu.children.length){close();return true}
  function layout(){
   const area=shade.getBoundingClientRect(),scale=area.width/shade.offsetWidth||1;
   const h=shade.clientHeight-parseFloat(getComputedStyle(shade).paddingTop)-parseFloat(getComputedStyle(shade).paddingBottom);
   const width=anchor.width/scale,height=anchor.height/scale;
   const wide=matchMedia('(max-height:480px) and (min-width:540px)').matches;
   const room=Math.max(72,h-(rail.hidden?0:61)-(wide?0:Math.min(h*.52,menu.scrollHeight))-14);
   const space=wide?wrap.clientWidth-267:wrap.clientWidth;
   const ratio=Math.min(1,room/Math.max(height,1),space/Math.max(width,1));
   const fit=ratio<1&&!!element.querySelector('.waPreview,.picture')&&(wide||height>220);
   const preview=clone.firstChild;
   clone.style.width=Math.min(space,fit?Math.max(105,width*ratio):width)+'px';
   clone.style.height=Math.min(room,fit?height*ratio:height)+'px';
   if(fit){
    const zoom=Math.min(room/height,clone.clientWidth/width);
    preview.style.width=width+'px';preview.style.transform='scale('+zoom+')';
    preview.style.transformOrigin='top '+((stage.dir==='ltr')===!!p.mine?'right':'left')
   }else preview.style.cssText='width:100%';
   const start=(anchor.top-area.top)/scale-parseFloat(getComputedStyle(shade).paddingTop)-(rail.hidden?0:61);
   wrap.style.marginTop=(wide?0:Math.max(0,Math.min(start,h-wrap.offsetHeight)))+'px'
  }
  layout();
  resize=new ResizeObserver(layout);resize.observe(shade);
  if(motion()){
   const dest=clone.getBoundingClientRect(),scale=dest.width/clone.offsetWidth||1;
   const x=(anchor.left+anchor.width/2-dest.left-dest.width/2)/scale;
   const y=(anchor.top+anchor.height/2-dest.top-dest.height/2)/scale;
   clone.animate([{transform:'translate('+x+'px,'+y+'px) scale('+Math.min(2.3,anchor.width/dest.width)+')'},{transform:'none'}],
    {duration:290,easing:'cubic-bezier(.2,.84,.23,1.08)'})
  }
  if(press)finger={id:press.id,x:press.x,y:press.y,s,wrap};
  menu.firstChild.focus({preventScroll:true});
  return true
 }
 lineArt.quickPlus='M20 14a4 4 0 0 1-4 4H9l-5 3v-5a4 4 0 0 1-2-4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z M11 7v7M7.5 10.5h7';
 function hover(e){
  const h=finger;
  if(!h||h.id!==e.pointerId||!h.wrap.isConnected)return;
  if(Math.hypot(e.clientX-h.x,e.clientY-h.y)<12&&!h.moved)return;
  h.moved=true;
  const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('button');
  const b=h.wrap.contains(el)&&el?.pressAction?el:null;
  if(h.over!==b){h.over?.classList.remove('ipOver');h.over=b;b?.classList.add('ipOver')}
  return b
 }
 // A release over a reaction is an explicit gesture. Never synthesize a
 // click for an approval. The same binder checks both the press and tap.
 function dragReaction(e){
  if(!finger)return;
  const char=hover(e)?.dataset.emoji;
  if(char)return reactionIntent(finger.s,char)
 }
 bindWhatsAppTap?.(stream,dragReaction,'pointerup');
 document.addEventListener('pointermove',hover,true);
 document.addEventListener('pointerup',e=>{
  if(!finger||finger.id!==e.pointerId)return;
  const b=hover(e);finger=null;
  if(b&&e.isTrusted){e.preventDefault();b.pressAction(e)}
 });
 document.addEventListener('pointercancel',()=>{finger?.over?.classList.remove('ipOver');finger=null},true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&shade.querySelector('.ipFocus'))close()});
 stream.addEventListener('touchmove',e=>{
  if(finger&&e.touches.length===1&&e.cancelable)e.preventDefault()
 },{passive:false,capture:true});
 shade.addEventListener('click',e=>{
  if(e.target.closest('.ipFocus')&&!e.target.closest('button'))close()
 });
 return {enabled,quote,show,room,thumb,reset,accept,batch,spring,start}
})();
