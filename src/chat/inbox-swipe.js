 // A swipe only reveals a button. No state change or bridge write is
 // possible on release, even after a full-width swipe.
 const inboxSwipe=(()=>{
  const l=(he,en)=>stage.dir==='ltr'?en:he;
  const button=btn(null,'',()=>commit(open)),toast=node('div'),label=node('span');
  const undo=btn(null,'',()=>commit(restore,true));
  const dismiss=btn(null,'',forget);
  button.id='quickChatAction';toast.id='quickChatUndo';toast.hidden=button.hidden=true;
  label.setAttribute('role','status');dismiss.append(iconEl('x'));
  box.append(button);toast.append(label,undo,dismiss);by('inbox').append(toast);
  let drag=null,open=null,restore=null,timer,busy=false,epoch=0;
  afterSwipeTap(button,()=>commit(open),()=>open);
  afterSwipeTap(undo,()=>commit(restore,true),()=>restore);
  afterSwipeTap(dismiss,forget,()=>restore);
  const canSwipe=()=>!active&&!busy&&mode!=='new'&&glass.dataset.page==='chat'&&stage.classList.contains('in-chat')&&
   bar.hidden&&shade.hidden&&by('chatInfo').hidden&&menu.hidden&&!document.hidden;
  const stamp=t=>t.posts.at(-1)?.at||0;
  const current=t=>t.wa?window.waChat.live&&window.waChat.rows.includes(t):chats.includes(t);
  function snapshot(element,direction){
   const t=element.chatPerson;
   const archive=direction===(stage.dir==='ltr'?-1:1);
   const state=element.chatArchive;
   // Never extend WhatsApp's actions to a merged row or overwrite a
   // deliberate local override. Preserve the labelled source swipe for
   // ordinary linked chats, including its remote undo and pin restoration.
   const local=archive&&(!t.wa||state.local||state.merged);
   if(!archive&&(t.peer||t.feed||window.geniePrivacy?.protectedMode()))return;
   return {element,t,direction,archive,state,local,from:archive?state.here:t.unread||0,
    to:archive?!state.here:t.unread?0:1,pinned:!!t.pinned,at:stamp(t)}
  }
  function fresh(s,undo=false){
   if(s.local)return !!inboxArchive.current(s.state,undo);
   if(s.archive&&inboxArchive.current(s.state,undo)!==s.t)return false;
   return current(s.t)&&stamp(s.t)===s.at&&(s.archive?!!s.t.archived===s.from&&s.pinned===!!s.t.pinned:(s.t.unread||0)===s.from)
  }
  function clear(){
   drag=null;
   if(!open)return false;
   open.element.classList.remove('chatShifting','chatRevealed');
   open.element.style.removeProperty('--pull');
   open=null;button.hidden=true;button.replaceChildren();return true
  }
  function forget(){clearTimeout(timer);toast.hidden=true;restore=null}
  function expire(){
   clearTimeout(timer);
   if(restore&&!toast.contains(document.activeElement))timer=setTimeout(forget,7000)
  }
  toast.onfocusin=()=>clearTimeout(timer);toast.onfocusout=()=>queueMicrotask(expire);
  function reset(){++epoch;clear();forget()}
  function offer(s){
   const pinned=s.archive&&!s.local&&s.t.wa&&s.to&&s.pinned;
   const state=s.archive?{...s.state,here:s.to,source:s.local?s.state.source:!!s.t.archived}:s.state;
   restore={...s,state,from:s.to,to:s.from,pinned:!!s.t.pinned,repin:pinned};
   label.textContent=s.archive?s.to?l('השיחה הועברה לארכיון','Chat archived'):l('השיחה הוצאה מהארכיון','Chat unarchived'):
    s.to?l('השיחה סומנה כלא נקראה','Marked unread'):l('השיחה סומנה כנקראה','Marked read');
   if(s.local)label.textContent+=l(' · בג׳יני בלבד',' · Genie only');
   undo.textContent=pinned?l('ביטול והצמדה','Undo and pin'):l('ביטול','Undo');
   dismiss.setAttribute('aria-label',l('סגירה','Dismiss'));
   toast.hidden=false;expire()
  }
  async function commit(s,reverting=false){
   if(!s||!canSwipe()||!reverting&&(!s.element.isConnected||button.disabled))return;
   const {t,archive,from,to,at}=s,ticket=epoch;
   clear();forget();
   if(!archive&&window.geniePrivacy?.protectedMode())return notice(window.geniePrivacy.description());
   if(!fresh(s,reverting))return notice(l('השיחה השתנתה. אפשר לנסות שוב','Chat changed. Try again.'));
   busy=true;
   try{
    if(s.local){
     if(!inboxArchive.write([s.state],to,reverting))return;
     makeList();
     if(!reverting&&ticket===epoch)offer(s);
     return
    }
    if(t.wa){
     const result=await window.waChat.action(t,archive?'archive':'seen',archive?{flag:to}:{flag:!!to,swipe:{at,was:from,to}});
     if(!current(t))return;
     if(result.error){
      if(ticket===epoch&&result.error!=='cancelled')notice(result.error==='changed'?l('השיחה השתנתה','Chat changed'):l('העדכון נכשל. אפשר לנסות שוב','Could not update. Try again.'));
      return
     }
     if(result.cached===false){notice(l('ממתינים לסנכרון','Waiting for sync'));return}
     if(stamp(t)!==at||active===t)return
    }
    if(archive){
     t.archived=to;
     if(t.wa&&to)t.pinned=false;
     if(s.repin){
      const result=await window.waChat.action(t,'pin',{flag:true});
      if(!current(t))return;
      if(!result.error&&result.cached!==false)t.pinned=true;
      else notice(l('השיחה הוחזרה ללא הצמדה','Restored without pinning'))
     }
    }else t.unread=to;
    if(!t.wa)saveChat();
    makeList();
    if(!reverting&&ticket===epoch&&!active&&bar.hidden&&glass.dataset.page==='chat')offer(s)
   }finally{busy=false}
  }
  function show(element,direction,amount=102,locked=false){
   if(!element?.isConnected||!element.chatPerson||!canSwipe())return clear();
   if(!open||open.element!==element||open.direction!==direction){
    window.waChat?.cancelInboxOpen?.();
    if(open&&open.element!==element)clear();
    const next=snapshot(element,direction);
    if(!next)return clear();
    open=next;
    const {t,archive,to,local}=open;
    const text=archive?to?!local&&t.wa&&t.pinned?l('ארכיון והסרת הצמדה','Unpin & archive'):l('לארכיון','Archive'):l('מהארכיון','Unarchive'):
     to?l('לא נקרא','Mark unread'):l('סימון כנקרא','Mark read');
    button.className=archive?'quickArchive':'quickRead';
    button.replaceChildren(iconEl(archive?'archive':to?'bubble':'seen'),node('span','',text));
    if(local||t.wa)button.append(node('small','',archive&&!local?'WhatsApp':l('בג׳יני בלבד','Genie only')));
    button.setAttribute('aria-label',[text,button.querySelector('small')?.textContent,t.name].filter(Boolean).join(' · '));
    const frame=box.getBoundingClientRect(),row=element.getBoundingClientRect(),scale=frame.width/box.offsetWidth;
    button.style.top=((row.top-frame.top)/scale+box.scrollTop+3)+'px';
    button.style.height=(row.height/scale-6)+'px';
    button.style.left=direction>0?'4px':'auto';button.style.right=direction<0?'4px':'auto';
    button.hidden=false
   }
   button.disabled=locked;
   button.style.opacity=String(Math.min(1,amount/75));
   button.style.clipPath=direction>0?'inset(0 '+(102-amount)+'px 0 0)':'inset(0 0 0 '+(102-amount)+'px)';
   element.classList.toggle('chatShifting',locked);
   element.classList.toggle('chatRevealed',!locked);
   element.style.setProperty('--pull',direction*amount+'px')
  }
  function reveal(el,sign){
   if(!canSwipe()||Math.abs(sign)!==1)return;
   const s=find(el);if(!s||s.post)return;
   stopPress();clear();show(s.element,sign)
  }
  document.addEventListener('pointerdown',e=>{
   if(!e.isPrimary){clear();return}
   if(open&&!button.contains(e.target)){
    const el=e.target.closest?.('#chatRows .contact');
    clear();
    if(el){suppress=el;stopPress();e.stopPropagation();e.preventDefault()}
   }
  },true);
  chatRows.addEventListener('pointerdown',e=>{
   if(!canSwipe()||e.button!==0||!e.isPrimary)return;
   const s=find(e.target);if(!s||s.post)return;
   drag={...s,id:e.pointerId,x:e.clientX,y:e.clientY,scale:box.getBoundingClientRect().width/box.offsetWidth}
  });
  chatRows.addEventListener('pointermove',e=>{
   const d=drag;if(!d||e.pointerId!==d.id)return;
   const x=(e.clientX-d.x)/d.scale,dx=Math.abs(x),dy=Math.abs((e.clientY-d.y)/d.scale);
   if(!canSwipe()||!d.element.isConnected||dy>10&&dy>dx*.65)return clear();
   if(dx<12&&!d.locked)return;
   if(!d.locked){
    if((d.chat.feed||d.chat.peer)&&(x<0)!==(stage.dir==='ltr'))return clear();
    d.locked=true;suppress=d.element;stopPress();d.element.setPointerCapture?.(d.id)
   }
   show(d.element,x<0?-1:1,Math.min(102,dx),true)
  });
  chatRows.addEventListener('pointerup',e=>{
   const d=drag;if(!d||e.pointerId!==d.id)return;
   drag=null;
   const x=e.clientX-d.x;
   if(!d.locked||Math.abs(x)<50*d.scale||Math.abs(x)<Math.abs(e.clientY-d.y)*1.6||Math.sign(x)!==open?.direction)return clear();
   show(d.element,Math.sign(x))
  });
  chatRows.addEventListener('lostpointercapture',e=>{if(drag?.id===e.pointerId&&e.target===drag.element)clear()});
  chatRows.addEventListener('pointercancel',clear);
  box.addEventListener('scroll',clear,{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()});
  window.addEventListener('resize',clear);
  document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&open){clear();e.preventDefault();e.stopImmediatePropagation()}
  },true);
  new MutationObserver(()=>{if(open&&(!open.element.isConnected||!fresh(open)))clear()}).observe(chatRows,{childList:true});
  return {reset,clear,reveal}
 })();
