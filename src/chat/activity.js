 // Reuse the foreground state poll. Keep activity in memory only, bounded
 // to the open conversation or visible inbox rows, never in chat history.
 const chatActivity=(()=>{
  const visibleRows=new Set(),painted=new Set(),hints=new Map();
  let focus=null,expiry,outgoing,idle,urgent=false;
  const foreground=()=>live&&!document.hidden&&glass.dataset.page==='chat'&&stage.classList.contains('in-chat');
  const inRoom=()=>foreground()&&focus&&active===focus.t&&focus.node.isConnected&&glass.classList.contains('thread');
  const inList=()=>foreground()&&!active&&mode!=='new'&&!glass.classList.contains('thread');
  const owned=t=>t?.wa&&t.jid&&(!t.archiveOwner||t.archiveOwner===workStatus.account);
  const eligible=row=>row.parentNode===chatRows&&!row.chatMatch&&owned(row.chatPerson);
  // Native activity changes carry no chat data. Collapse a burst into one
  // state read, including when the first notification races a slow poll.
  function wake(){
   if(urgent||!foreground())return;
   urgent=true;schedule(40)
  }
  const observer=new IntersectionObserver(entries=>{
   const empty=!visibleRows.size;
   for(const {target:row,isIntersecting} of entries){
    if(isIntersecting&&eligible(row))visibleRows.add(row);
    else visibleRows.delete(row)
   }
   if(inList()){
    if(empty&&visibleRows.size)wake();
    paint()
   }
  });
  function rows(prior,keep){
   for(const row of prior)if(!keep.has(row)){
    observer.unobserve(row);visibleRows.delete(row);painted.delete(row)
   }
   for(const row of keep)if(eligible(row))observer.observe(row);
   if(inList())paint()
  }
  function watch(){
   urgent=false;
   const scope=inRoom()?focus:null,activityJids=[];
   if(inList())for(const row of visibleRows){
    if(eligible(row))activityJids.push(row.chatPerson.jid);
    if(activityJids.length===40)break
   }
   return {scope,account:workStatus.account,at:performance.now(),
    params:live?{phase:'chat',jid:scope?.t.jid||'',activityJids}:{}}
  }
  function paint(){
   clearTimeout(expiry);
   const now=performance.now(),list=inList();
   let next=Infinity;
   for(const row of painted)if(!list||!visibleRows.has(row)||!eligible(row)){
    typingIndicator.row(row,null);painted.delete(row)
   }
   function display(t,host,draw){
    const hint=owned(t)&&hints.get(t.jid);
    const typing=hint?.typing>now,recording=hint?.recording>now;
    if(!typing&&!recording){draw(host,null);return false}
    if(typing)next=Math.min(next,hint.typing);
    if(recording)next=Math.min(next,hint.recording);
    const names=t.jid.endsWith('@g.us')?[typing&&hint.typingName,recording&&hint.recordingName].filter(Boolean):[];
    draw(host,typing&&recording?'both':typing?'typing':'recording',names);
    return true
   }
   if(focus){
    if(inRoom()&&window.chatFeeds?.shows('whatsapp')!==false)display(focus.t,focus.node,typingIndicator.header);
    else typingIndicator.header(focus.node,null)
   }
   if(list&&(hints.size||painted.size))for(const row of visibleRows)if(eligible(row)){
    if(display(row.chatPerson,row,typingIndicator.row))painted.add(row);
    else painted.delete(row)
   }
   if(next<Infinity)expiry=setTimeout(paint,Math.ceil(next-now))
  }
  function bind(t){
   const node=who.querySelector('small');
   if(focus&&focus.t===t&&focus.node===node&&focus.account===workStatus.account&&!document.hidden)return;
   stop();
   if(focus)typingIndicator.header(focus.node,null);
   focus=t?.wa&&node?{t,node,account:workStatus.account,ready:false}:null;
   if(!live||document.hidden){urgent=false;hints.clear()}
   paint();
   if(focus||inList())wake()
  }
  function update(snapshot,state){
   if(snapshot.scope!==focus||snapshot.account!==workStatus.account)return;
   const {params,at}=snapshot;
   const online=state?.linked&&state.phase==='online'&&!state.error&&(!state.account||state.account===snapshot.account);
   hints.clear();
   const end=ms=>at+(Number.isFinite(ms)?Math.min(ms,6000):0);
   function remember(jid,value){
    if(value)hints.set(jid,{typing:end(value.typing),recording:end(value.recording),
     typingName:value.typingName,recordingName:value.recordingName})
   }
   if(online&&inRoom())remember(params.jid,state.activity);
   if(online&&inList())for(const jid of params.activityJids||[])remember(jid,state.activities?.[jid]);
   if(focus)focus.ready=!!online;
   if(!online)stop(false);
   else if(outgoing)flush();
   paint()
  }

  // Only user edits or a running WhatsApp recorder start a signal. Never
  // send the draft, announce availability, or retry after a private visit.
  const isPrivate=()=>window.geniePrivacy?.incognito()!==false;
  function allowed(){
   return inRoom()&&!isPrivate()&&focus.account&&focus.account===workStatus.account&&
    owned(active)&&glass.dataset.wa==='online'&&window.chatFeeds?.typingRoute(active)
  }
  function stop(notify=true){
   clearTimeout(idle);
   const old=outgoing;outgoing=null;
   if(notify&&old?.sent&&live&&!isPrivate()&&old.account===workStatus.account)
    ask('typing',{account:old.account,jid:old.jid,phase:'paused'})
  }
  function flush(){
   const item=outgoing;
   if(!item)return;
   if(!allowed()||item.scope!==focus||item.jid!==active.jid||
      (item.note?item.note!==voiceNote||item.note.rec?.state!=='recording':
       !draft.value.trim()||performance.now()>=item.until))return stop();
   if(!focus.ready||performance.now()-item.last<2800)return;
   item.last=performance.now();item.sent=true;
   ask('typing',{account:item.account,jid:item.jid,phase:item.note?'recording':'composing'}).then(result=>{
    if(outgoing!==item)return;
    if(result?.error==='focus'&&!item.retried){
     item.retried=true;item.sent=false;item.last=-Infinity;focus.ready=false;schedule(30)
    }else if(result?.error)stop(false)
   })
  }
  function start(note){
   if(!allowed())return stop();
   if(outgoing&&outgoing.note!==note)stop();
   if(!outgoing)outgoing={scope:focus,account:focus.account,jid:active.jid,note,last:-Infinity};
   if(!focus.ready)wake();
   if(!note){
    outgoing.until=performance.now()+2500;
    clearTimeout(idle);idle=setTimeout(stop,2500)
   }
   flush()
  }
  function recording(note,on){
   if(note.route!=='whatsapp'||note.contact!==active)return;
   if(!on){if(outgoing?.note===note)stop();return}
   if(note===voiceNote&&note.rec?.state==='recording')start(note)
  }
  function changed(){
   if(outgoing&&!allowed())stop();
   paint()
  }
  draft.addEventListener('input',event=>{
   if(!focus||outgoing?.note)return;
   if(!draft.value.trim())return stop();
   // Android's native editor forwards committed changes as InputEvents.
   // Draft hydration, selection and share previews use plain DOM events.
   if(event.isTrusted||event instanceof InputEvent&&event.inputType)start(null)
  });
  draft.addEventListener('blur',()=>{if(!outgoing?.note)stop()});
  window.addEventListener('blur',()=>stop());
  document.addEventListener('visibilitychange',()=>bind(document.hidden?null:active));
  window.addEventListener('pagehide',()=>bind(null));
  window.addEventListener('pageshow',e=>{if(e.persisted)bind(active)});
  return {bind,watch,update,rows,recording,changed,stop,wake,
   interval:()=>urgent?40:host?.desktop&&inRoom()?850:1750}
 })();
