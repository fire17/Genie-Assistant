// The linked Status feed lives outside messages and local drafts. Its opaque
// media handles are short-lived and are discarded with the player on exit.
 lineArt.statusFeed='M12 2a10 10 0 0 1 8 4M22 11a10 10 0 0 1-4 9M13 22a10 10 0 0 1-9-4M2 13A10 10 0 0 1 7 3M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0';
 let statusScreen=null;
 function openStatus(){
  if(!live||voiceNote||!chatInfo.hidden)return;
  const tr=(he,en)=>stage.dir==='ltr'?en:he;
  hideMenu();hideEmojis();stopNotePlayback();
  const title=tr('סטטוס','Status'),head=node('div','infoBar'),list=node('div','infoBody scroll updateList');
  const back=dockBtn('next',tr('חזרה','Back'),leave,'infoBack'),heading=node('h2','',title);
  const count=node('small','updateCount'),bar=node('div','updateSegments');
  const screen=statusScreen={revision:-1,refresh};
  let groups=[],selected=null,seq=0,timeout,dispose=()=>{},previous=0;
  const valid=()=>live&&screen===statusScreen&&list.isConnected&&!chatInfo.hidden;
  const name=p=>p.mine?tr('הסטטוס שלי','My status'):p.name||tr('איש קשר','Contact');
  const kind=p=>({audio:tr('שמע','Audio'),photo:tr('תמונה','Photo'),video:tr('וידאו','Video'),text:tr('טקסט','Text')})[p.kind];
  const switcher=button(tr('ערוצים','Channels'),()=>{close();closeChatInfo();openChannels()},'updateSwitch');
  switcher.prepend(iconEl('waChannels'));
  head.append(back,heading,switcher,count);chatInfo.hidden=false;chatInfo.replaceChildren(head,bar,list);
  chatInfo.restoreTo=by('inboxMore');chatInfo.back=leave;chatInfo.setAttribute('aria-label',title);
  by('room').inert=by('inbox').inert=true;
  const observer=new MutationObserver(()=>{if(!valid())close()});
  observer.observe(chatInfo,{attributes:true,attributeFilter:['hidden'],childList:true});
  function close(){
   observer.disconnect();document.removeEventListener('visibilitychange',visibility);
   dispose();clearTimeout(timeout);groups=[];seq++;
   if(statusScreen===screen)statusScreen=null
  }
  function visibility(){if(document.hidden&&valid()){close();closeChatInfo()}}
  document.addEventListener('visibilitychange',visibility);
  function leave(){
   if(selected){selected=null;showList()}
   else{close();closeChatInfo()}
  }
  function showList(){
   dispose();dispose=()=>{};heading.textContent=title;switcher.hidden=false;count.hidden=true;count.textContent='';bar.replaceChildren();
   list.classList.remove('reading');list.replaceChildren();
   const intro=node('div','updateIntro');
   intro.append(iconEl('statusFeed'),node('span','',tr('עדכונים מהיממה האחרונה','Updates from the last 24 hours')));
   list.append(intro);
   if(!groups.length)list.append(node('p','updateEmpty',tr('כאן יופיעו עדכוני סטטוס שיסתנכרנו מהטלפון.','Status updates will appear here as they sync from your phone.')));
   groups.forEach(g=>{
    const latest=g.at(-1),info=node('span','updateSender'),label=node('strong','',name(latest));label.dir='auto';
    const enter=button('',()=>{previous=list.scrollTop;show(g,0)},'updatePerson');
    const badge=node('span','updateBadge',Array.from(name(latest))[0]);
    badge.style.setProperty('--parts',Math.min(g.length,12));
    info.append(label,node('small','',kind(latest)+'  ·  '+displayTime(latest.at)));
    enter.append(badge,info,node('span','updateNumber',String(g.length)),iconEl('next','updateGo'));
    list.append(enter)
   });
   list.scrollTop=previous
  }
  function show(g,i){
   if(!g[i]||g[i].expires<=Date.now()){refresh();return}
   dispose();dispose=()=>{};
   const p=g[i];switcher.hidden=true;count.hidden=false;
   list.classList.add('reading');list.replaceChildren();list.scrollTop=0;
   const panel=node('div','updateFrame'),body=node('div','scroll updateBody'),footer=node('div','updateFooter');
   const move=n=>{if(g[n])show(g,n);else leave()};
   const prev=button(tr('הקודם','Previous'),()=>move(i-1),'updateNav'),next=button('',()=>move(i+1),'updateNav');
   footer.append(prev,node('time','',displayTime(p.at)),next);
   // Keep the player and its transfer while neighbours change. Navigation
   // always uses the latest order, including expiry of an earlier item.
   function sync(items,index){
    g=items;i=index;
    heading.textContent=name(g[i]);
    const label=(i+1)+' / '+g.length;
    if(count.textContent===label)return;
    count.textContent=label;
    bar.replaceChildren(...g.map((o,k)=>node('i',k<=i?'lit':'')));
    prev.disabled=i===0;next.textContent=i+1<g.length?tr('הבא','Next'):tr('סיום','Done')
   }
   selected={item:p,sync};sync(g,i);
   const copy=node('p',p.kind==='text'?'updateText':'updateCaption',p.text);copy.dir='auto';
   if(p.kind!=='text'){
    const target=node('div','updateAsset'),feedback=node('div','updateHint',tr('בטעינה…','Loading…'));
    body.append(target,feedback);
    let token='',el,aborted=false,recheck;
    const stale=()=>aborted||!valid()||selected?.item!==p||Date.now()>=p.expires;
    function stop(){
     clearTimeout(recheck);
     if(el){el.onerror=null;el.pause?.();el.removeAttribute('src');el.load?.();el.remove();el=null}
     if(token)ask('closeAudio',{id:token});token=''
    }
    function failed(){
     if(stale())return;stop();
     feedback.hidden=false;feedback.textContent=tr('המדיה אינה זמינה כרגע','Media unavailable')
    }
    async function check(){
     if(stale())return;
     const meta=await ask('pollAudio',{id:token});
     if(stale())return;
     if(meta.status==='loading'){recheck=setTimeout(check,350);return}
     if(meta.status!=='ready'){failed();return}
     if(!el){
      el=node(({audio:'audio',video:'video',photo:'img'})[p.kind]);
      el.setAttribute('aria-label',kind(p));el.onerror=failed;
      if(p.kind!=='photo'){el.controls=true;el.playsInline=true;el.setAttribute('controlslist','nodownload noremoteplayback')}
      target.append(el);el.src='/genie-audio/'+token;feedback.hidden=true
     }
     recheck=setTimeout(check,20000)
    }
    dispose=()=>{aborted=true;stop()};
    window.waPlayback.stop();
    ask(p.kind==='audio'?'openAudio':'openVisual',{jid:'status@broadcast',id:p.id}).then(r=>{
     if(!/^[A-Z2-7]{26,64}$/.test(r.token||'')){failed();return}
     if(stale()){ask('closeAudio',{id:r.token});return}
     token=r.token;check()
    })
   }
   if(p.text)body.append(copy);
   panel.append(body,footer);list.append(panel)
  }
  async function refresh(){
   const generation=++seq,reply=await ask('statusUpdates');
   if(!valid()||generation!==seq)return;
   if(!Array.isArray(reply.updates)){
    clearTimeout(timeout);selected=null;groups=[];showList();list.lastChild.replaceWith(button(tr('ניסיון נוסף','Retry'),refresh,'waLoad'));return
   }
   screen.revision=reply.revision;apply(reply.updates)
  }
  function apply(updates){
   clearTimeout(timeout);
   const bySender=new Map(),now=Date.now();
   let next=Infinity;
   for(const item of updates){
    if(!(item.expires>now))continue;
    next=Math.min(next,item.expires);
    if(!bySender.has(item.jid))bySender.set(item.jid,[]);
    bySender.get(item.jid).push(item)
   }
   groups=[...bySender.values()].sort((a,b)=>Number(b[0].mine)-Number(a[0].mine)||b.at(-1).at-a.at(-1).at);
   if(next!==Infinity)timeout=setTimeout(()=>{if(valid())apply(groups.flat())},Math.max(1,next-Date.now()));
   if(selected){
    const p=selected.item,g=bySender.get(p.jid);
    const index=g?.findIndex(o=>o.id===p.id&&o.kind===p.kind&&o.mine===p.mine&&o.at===p.at&&o.expires===p.expires&&o.text===p.text);
    if(index>=0){selected.sync(g,index);return}
   }
   if(!selected)previous=list.scrollTop;selected=null;showList()
  }
  list.append(node('p','updateEmpty',tr('בטעינה…','Loading…')));refresh()
 }
