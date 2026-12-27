// A private room never borrows the active WhatsApp destination or draft.
window.agentPeer=(()=>{
 const t=(he,en)=>stage.dir==='ltr'?en:he;
 const pane=node('section','');pane.id='agentPanel';pane.hidden=true;glass.append(pane);
 const source=s=>({telegram:'Telegram',gmail:'Gmail',assistants:t('ספקי AI','AI providers')}[s]);
 const glyph=agentImage('#355fa8','#85ffed','#e6bbff','<path d="M30 9Q31 31 53 32Q31 33 30 55Q29 33 7 32Q29 31 30 9Z" stroke="#fff"/><path d="M47 9v12m-6-6h12" stroke="#fff" stroke-width="2"/>');
 const trees=createAgentTrees(t);
 // The room remains mounted while the live inbox covers it. Layout height
 // alone cannot establish that incoming messages were actually displayed.
 const exposed=()=>!glass.querySelector('.rtShade:is([data-peek],[data-conversation])');
 const link=createChatLink({changed,design:(p,m)=>realtime.receive(p,m),reading:p=>!window.geniePrivacy?.incognito()&&view==='chat'&&person===p&&pane.querySelector('.gcStream')?.latest?.following(),expired:()=>fail(true),failed:()=>fail(false)});
 const realtime=createRealtime(link,p=>open(row(p)),()=>pane.querySelector('.gcStream')?.latest?.refresh());
 window.genieRealtime={open:realtime.open,back:realtime.back,syncPage:realtime.syncPage,fieldOptions:realtime.fieldOptions,leaveField:realtime.leaveField,attachField:realtime.attachField};
 let person=null,view='',scope,epoch=0,line='',recording,track;
 const draftTimes=new WeakMap(),drafts=new Map(),pendingRefresh=new Map(),voiceDrafts=new WeakMap();
 function forgetVoice(p){
  clearTimeout(voiceDrafts.get(p)?.timer);voiceDrafts.delete(p)
 }
 function parkVoice(p){
  const draft=voiceDrafts.get(p);
  if(!draft)return;
  clearTimeout(draft.timer);
  // Only an inactive room expires, following the provider draft policy.
  draft.timer=setTimeout(()=>{forgetVoice(p);refreshInbox()},30*60*1000)
 }
 function refresh(p){
  clearTimeout(pendingRefresh.get(p.scope));
  pendingRefresh.set(p.scope,setTimeout(()=>{
   if(!document.hidden&&link.proof(p.scope)===p&&link.online(p))window.chatFeeds.changed(p.scope)
  },320))
 }
 const identity=p=>[p.harness,p.device,p.session,p.user].filter(Boolean);
 const subtitle=p=>[...new Set(identity(p))].join(' · ');
 const row=p=>({peer:true,key:p.key,id:'agent-'+p.key,name:p.name,avatar:agentPortrait(p)||glyph,posts:p.posts,unread:p.unread,
  draftPreview:drafts.get(p.key)||(voiceDrafts.has(p)?voiceMessageLabel(voiceDrafts.get(p).seconds):''),
  draftAt:drafts.has(p.key)?draftTimes.get(p):voiceDrafts.get(p)?.at,
  online:link.online(p),agent:true,harness:p.harness,feedLabels:subtitle(p),feedTerms:identity(p)});
 const providers=createProviderChats({t,pane,link,icon,voiceAvatar:glyph,connect,show,close,findButton,visible:()=>view==='providers',list:refreshInbox});
 const contacts=()=>[...link.peers.values()].filter(p=>p.scope==='agent').map(row).concat(providers.contacts());
 function markRead(refs){
  if(window.geniePrivacy?.protectedMode())return false;
  for(const ref of refs){
   if(ref.providerRoom)continue;
   const p=link.peers.get(ref.key);
   if(p?.scope==='agent'&&ref.id==='agent-'+p.key&&p.unread===ref.unread&&p.posts.at(-1)?.id===ref.tail)link.seen(p)
  }
  return providers.markRead(refs)
 }
 function icon(name,label,click,cls=''){
  const b=btn('','icon '+cls,click);b.setAttribute('aria-label',label);b.append(iconEl(name));return b
 }
 let detachJump,find,toast,toastTimer;
 // The ordinary notice lives under the inert inbox. Keep a fresh live
 // region per panel so errors completing after navigation stay there.
 function clearToast(){
  clearTimeout(toastTimer);
  if(toast)toast.textContent=''
 }
 function warn(target,message){
  if(!target||target!==toast||pane.hidden||document.hidden)return;
  // A picker may have disabled its siblings. Only this non-interactive
  // status should remain available above the picker.
  target.inert=false;
  if(target.textContent!==message)target.textContent=message;
  clearTimeout(toastTimer);toastTimer=setTimeout(clearToast,4000)
 }
 function blockedNotification(){
  warn(toast,t('יש לסיים את הפעולה הנוכחית לפני המעבר לשיחה','Finish the current action before opening the notification.'))
 }
 function messageFull(){
  warn(toast,t('ההודעה הגיעה לאורך המרבי','Your message is full'))
 }
 function show(v,p=null){
  realtime.bind(null);
  find?.leave(false);
  clearToast();
  clearPlayers();hideEmojis();
  if(v!=='providers')providers.dismissSetup();
  detachJump?.();detachJump=null;
  view=v;person=p;pane.dir=stage.dir||"rtl";pane.hidden=false;stage.dataset.peer=v;
  document.activeElement?.blur();glass.querySelector('.glass-content').inert=true;
  const head=node('div','gcHead');
  head.append(icon('next',t('חזרה','Back'),back,'gcBack'));
  window.geniePrivacy?.decorate(head.firstChild);
  toast=node('div','');toast.id='agentNotice';toast.setAttribute('role','status');toast.setAttribute('aria-atomic','true');
  pane.replaceChildren(head,toast);return head
 }
 function close(){
  realtime.bind(null);
  find?.leave(false);
  clearToast();toast=null;
  hideEmojis();clearPlayers();providers.leave();
  detachJump?.();detachJump=null;
  epoch++;line='';stop();link.cancel();view='';person=null;pane.hidden=true;
  window.geniePrivacy?.leaveAgent();
  delete stage.dataset.peer;glass.querySelector('.glass-content').inert=false;
  pendingList=pendingTimeline=pendingIdentity=false;
  pane.replaceChildren();makeList()
 }
 function back(){
  if(pane.hidden)return false;
  const viewer=pane.querySelector('.geniePicture[open]');
  if(viewer){viewer.close();return true}
  if(dismissReactions())return true;
  const attachments=pane.querySelector('.chatAttachMask');
  if(attachments){attachments.dismiss();return true}
  if(pane.querySelector('#emojis')&&window.genieEmoji.back())return true;
  if(find){find.leave();return true}
  if(view==='providers'){providers.back();return true}
  if(view==='pair'&&scope==='assistants'){epoch++;line='';link.cancel();providers.home();return true}
  if(recording){recording.back();return true}
  if(track&&voiceDrafts.get(person)?.file!==track){stop();return true}
  if(view==='chat'&&pane.querySelector('[data-search-hit]')){
   const id='agent-'+person.key;
   close();
   [...chatRows.children].find(el=>el.dataset.contact===id)?.focus({preventScroll:true});
   return true
  }
  if(view==='profile'&&person?.scope==='agent')open(person);
  else close();
  return true
 }
 // Keep accepting and persisting background messages. A hidden WebView
 // only needs to catch its visible surface up once, on return.
 let pendingList=false,pendingTimeline=false,pendingIdentity=false;
 const inbox=by('inbox');
 function refreshInbox(urgent=false){
  if(active||!pane.hidden)return;
  // Hold only a dirty flag, never a contact snapshot. Removal must
  // invalidate the hidden list immediately as well.
  pendingList=!urgent&&(document.hidden||inbox.hidden);
  if(!pendingList)makeList()
 }
 new MutationObserver(()=>{
  if(pendingList&&!inbox.hidden)refreshInbox()
 }).observe(inbox,{attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){clearToast();return}
  if(view==='chat'){
   if(person)changed(person,'incomingFile');
   if(pendingIdentity)header();
   if(pendingTimeline)timeline()
  }else if(view==='profile'&&pendingIdentity&&person?.scope==='agent')profile(person);
  else if(pendingList)refreshInbox();
  pendingTimeline=pendingIdentity=false
 });
 function changed(p,event,target){
  if(p&&['online','removed','offline'].includes(event))realtime.status(p,event);
  if(event==='incomingFile'){
   if(person===p&&view==='chat'&&!document.hidden){
    const rule=pane.querySelector('.gcRule');
    if(rule)window.GenieAgentFiles.receiving(rule,link.incomingFile(p),t)
   }
   return
  }
  if(event==='transfer'){
   if(person===p&&view==='chat'){
    const entry=timelineRows.get(pane.querySelector('.gcStream'))?.get(target.id);
    if(entry?.post===target)updatePost(entry,link.online(p))
   }
   return
  }
  if(event==='subagents'){
   trees.update(p,target);
   if(view==='profile'&&person===p&&!document.hidden){
    const status=pane.querySelector('.gcTreeStatus');
    if(status)status.textContent=trees.status(p)
   }
   return
  }
  if(event==='offline')trees.update(p,null);
  if(event==='removed')trees.remove(p);
  if(p?.scope==='agent'){
   window.genieLab?.refresh();
   if(['text','voice','media','removed'].includes(event))window.genieSourceAlerts?.agent(p,event,
    !document.hidden&&person===p&&view==='chat'&&!pane.hidden)
  }
  if(event==='removed')forgetVoice(p);
  if(p?.scope==='assistants'){
   if(event==='paired'&&view==='pair'&&scope===p.scope){
    epoch++;line='';setMode('inbox');if(chatKind==='people')defaultChatKind('both');providers.home();return
   }
   providers.changed(event);return
  }
  if(p&&p.scope!=='agent'){
   if(event==='paired'&&view==='pair'&&scope===p.scope){
    close();setMode('inbox');defaultChatKind('both');
    notice(t('החיבור הושלם','Connected')+' · '+source(p.scope))
   }
   if(event==='refresh')refresh(p);
   if(['paired','online','offline','removed'].includes(event)&&(!document.hidden||!link.online(p)))window.chatFeeds.changed(p.scope);
   if(person===p&&view==='profile'&&event!=='removed')profile(p);
   return
  }
  if(event==='paired'&&view==='pair'&&scope==='agent'){
   epoch++;line='';setMode('inbox');if(chatKind==='people')defaultChatKind('both');open(p);return
  }
  const identityChanged=['profile','presence','online','offline','removed'].includes(event);
  if(document.hidden&&event!=='removed'){
   if(person&&person===p){
    pendingIdentity||=identityChanged;
    if(view==='chat')pendingTimeline=true
   }else if(!active&&pane.hidden)pendingList=true;
   return
  }
  if(person&&person===p){
   if(view==='chat'){
    if(identityChanged)header();
    if(event==='profile'||event==='presence'||event==='refresh')return;
    // A receipt/reaction targets one committed post. Do no scroll measurement,
    // avatar work or reconciliation of unrelated rows on this hot path.
    if(target||event==='receipt'||event==='reaction'){
     const entry=timelineRows.get(pane.querySelector('.gcStream'))?.get(target?.id);
     if(target&&entry?.post===target)updatePost(entry,link.online(p));
     return
    }
    timeline()
   }
   else if(view==='profile'&&identityChanged&&event!=='removed')profile(p)
  }else refreshInbox(event==='removed')
 }
 function fail(expired){
  if(view!=='pair')return;
  epoch++;line='';link.cancel();
  const button=pane.querySelector('.gcPrimary');
  button.disabled=false;button.textContent=t('ניסיון נוסף','Try again');button.onclick=()=>connect(scope);
  statusText(expired?t('תוקף ההזמנה פג','Invitation expired'):t('החיבור לא זמין כרגע. כדאי לבדוק את הרשת.','Couldn’t reach the relay. Check your network.'))
 }
 function statusText(s){const n=pane.querySelector('.gcState');if(n)n.textContent=s}
 async function connect(id='agent'){
  scope=id;
  const existing=link.proof(id);
  if(id!=='agent'&&existing)return id==='assistants'?providers.home():profile(existing);
  const action=++epoch;
  line='';
  const head=show('pair'),agent=id==='agent';
  head.append(node('strong','',agent||id==='assistants'?t('שיחה חדשה','New chat'):t('מקורות הודעות','Message sources')));
  const body=node('div','gcPair'),art=node('div','gcArt'),orbit=node('div','gcOrbit');
  orbit.append(iconEl('agents'));art.append(orbit);
  const title=agent?t('חיבור לסוכן שלי','Connect with my agent'):t('חיבור ל־','Connect ')+source(id);
  body.append(art,node('h2','',title),node('p','gcLead',agent?
   t('שולחים את ההזמנה לסוכן וחוזרים מיד למסך הזה. השיחה תיפתח כאן אוטומטית.','Send the invitation to your agent, then switch back here right away. This chat opens automatically.'):
   id==='assistants'?t('במחשב שלך מכבים חיובים נוספים. במק פותחים את connect-providers.command ובוחרים 1, או מריצים את הפקודה בתיקיית הפרויקט.','Turn off extra spending first. On Mac, open connect-providers.command and choose 1, or run this from the project folder.'):
   t('אחרי התחברות לחשבון במחשב, מריצים את הפקודה בתיקיית הפרויקט ומדביקים את הקוד במסוף.','Sign in on your computer. Run this in the project folder, then paste the code into the terminal.')));
  if(!agent){
   const cmd=node('code','gcCmd',id==='assistants'?'uv run --script scripts/genie_providers.py pair':(id==='telegram'?"uv run --with 'Telethon>=1.40,<2' --script ":'uv run --script ')+'docs/genie-peer.py pair --scope '+id);
   cmd.dir='ltr';body.append(cmd)
  }
  const pass=node('div','gcPass'),badge=node('span','gcPulse'),label=node('strong','',agent?t('הזמנה חד־פעמית','One-time invitation'):t('קוד חיבור אישי','Private pairing code'));
  const state=node('span','gcState',t('מכינים חיבור מאובטח…','Preparing a private connection…'));state.setAttribute('role','status');
  const button=btn(t('רק רגע…','Just a moment…'),'gcPrimary',async()=>{
   const invite=line;if(!invite)return;
   try{
    if(window.GenieHost?.exportInvite){if(!GenieHost.exportInvite(invite,false))throw Error()}
    else await navigator.clipboard.writeText(invite);
    if(action!==epoch)return;
    button.replaceChildren(iconEl('seen'),node('span','',t('הועתק · העתקה חוזרת','Copied · Copy again')));
    statusText(agent?t('ממתינים לסוכן שלך…','Waiting for your agent…'):t('ממתינים לחיבור מהמחשב…','Waiting for your computer…'));
    art.classList.add('gcWaiting')
   }catch{
    if(action!==epoch)return;
    const box=node('textarea','gcManual');box.readOnly=true;box.value=invite;box.dir='ltr';
    pass.querySelector('textarea')?.remove();pass.append(box);box.focus();box.select();
    statusText(t('יש להעתיק את השורה המסומנת','Copy the selected line'))
   }
  });
  button.disabled=true;
  pass.append(badge,label,state,button);
  body.append(pass,node('small','gcFine',agent?t('קישור הדפדפן פותח שיחה חדשה בלבד. הוא לא מאמת את זהות הסוכן.','The browser link opens a new chat only. It does not verify the agent’s identity.'):t('החיבור אישי. אין להעביר את הקוד לסוכן.','For your own computer only. Never give this code to an agent.')));
  pane.append(body);
  try{
   const full=await link.create(id);
   if(action!==epoch)return;
   line=agent?full:full.split(' ').at(-1);
   const contact=agent&&link.browserAddress();
   if(contact)line+='\nBrowser chat: '+contact;
   statusText(t('בתוקף לחמש דקות','Valid for five minutes'));
   button.textContent=agent?t('העתקת הזמנה','Copy invitation'):t('העתקת קוד','Copy code');
   button.prepend(iconEl('gcCopy'));button.disabled=false
  }catch{if(action===epoch)fail(false)}
 }
 lineArt.gcCopy='M10 8h8q2 0 2 2v10q0 2-2 2h-8q-2 0-2-2V10q0-2 2-2ZM15 5V4q0-2-2-2H5Q3 2 3 4v10q0 2 2 2';
 function name(p){return p.scope==='agent'?p.name:source(p.scope)}
 function state(p){
  if(!link.online(p))return t('ממתינים לחיבור מחדש','Waiting to reconnect');
  if(p.browserContact)return t('צ׳אט דפדפן · זהות לא מאומתת','Browser chat · Unverified');
  if(link.listening(p)===false)return t('המחשב מחובר · ממתין לסוכן','Computer connected · Agent idle');
  if(link.listening(p)===true)return t('המאזין פעיל','Monitor active');
  return t('מחובר','Connected')
 }
 function profile(p){
  if(!p)return;
  const head=show('profile',p),body=node('div','gcProfile');
  head.append(node('strong','',p.scope==='agent'?t('פרטי הסוכן','Agent details'):t('פרטי החיבור','Connection details')));
  body.append(avatar(row(p)),node('h2','',name(p)),node('span','gcHealth',state(p)));
  if(p.about)body.append(node('p','gcLead',p.about));
  const table=node('dl','gcAttributes');
  const info=(k,v)=>{if(v)table.append(node('dt','',k),node('dd','',v))};
  if(p.scope==='agent'){
   info(t('סביבה','Harness'),p.harness);info(t('מודל','Model'),p.model);
   info(t('מכשיר','Device'),p.device);info(t('שיחה','Session'),p.session);info(t('משתמש','User'),p.user);
   info(t('ערוץ','Delivery'),({codex:'Codex queue',monitor:'Monitor',peer:'PeerBridge'})[p.via]);
   if(p.via==='codex'&&link.online(p)){
    info(t('סוכני משנה','Subagents'),link.supportsTree(p)?
     trees.status(p):t('יש לעדכן את המחבר במחשב','Update the computer connector'));
    table.lastElementChild.classList.add('gcTreeStatus')
   }
   info(t('אפשר לשלוח','You can send'),t('טקסט, תגובות, קול וקבצים','Text, reactions, voice and files'))
  }else body.append(btn(t('רענון הודעות','Refresh messages'),'gcPrimary',()=>{close();window.chatFeeds.changed(p.scope)}));
  info(t('מזהה חיבור','Connection ID'),p.key.slice(0,8)+'…'+p.key.slice(-6));
  body.append(table);
  const remove=btn(t('ניתוק','Disconnect'),'gcRemove',()=>{
   remove.hidden=true;
   const warning=node('div','gcWarn');
   warning.append(node('p','',t('לנתק ולמחוק את השיחה המקומית? הנתונים במחשב יישארו.','Disconnect and clear the local chat? Data on the computer will remain.')),
    btn(t('ביטול','Cancel'),'gcCancel',()=>{remove.hidden=false;warning.remove()}),
    btn(t('ניתוק','Disconnect'),'gcRemove',async()=>{
     const target=toast;
     try{await link.unlink(p);drafts.delete(p.key);if(person===p)close()}catch{warn(target,t('לא ניתן היה למחוק את החיבור','Couldn’t clear this connection'))}
    }));
   body.append(warning)
  });
  body.append(remove);pane.append(body)
 }
 function header(){
  const h=pane.querySelector('.gcWho'),p=person;
  if(!h)return;
  const title=node('div',''),detail=subtitle(p);
  title.append(node('strong','',p.name));
  if(detail)title.append(node('small','gcIdentity',detail));
  title.append(node('span','gcHealth',state(p)));
  h.replaceChildren(avatar(row(p)),title);
  const send=pane.querySelector('.gcFile .gcSend');if(send)previewState(p,send)
 }
 // Receipt text only describes the stage confirmed by this exact event.
 function delivery(status){
  switch(status){
   case 'sending':return link.online(person)?
    [t('בשליחה','Sending'),t('ממתינים למסירה למחשב.','Waiting for delivery to the computer.')]:
    [t('ממתין לחיבור','Waiting to send'),t('נשמר בטלפון ויישלח כשהמחשב יתחבר.','Saved on this phone. Will send when the computer reconnects.')];
   case 'stored':return [t('נשמר במחשב','Saved on computer'),t('המחשב שמר את הפריט. עדיין אין אישור מסירה לסוכן.','The computer saved this item. Delivery to the agent is unconfirmed.')];
   case 'monitor':return [t('המאזין פעיל','Monitor active'),t('המאזין במחשב פעיל. עדיין אין אישור מסירה לסוכן.','A listener is active on the computer. Delivery to the agent is unconfirmed.')];
   case 'queued':return [t('בתור של Codex','Queued in Codex'),t('הפריט נוסף לתור של Codex. עדיין אין אישור קריאה.','Codex queued this item. Reading is unconfirmed.')];
   case 'accepted':return [t('הגשר אישר','Bridge accepted'),t('הגשר קיבל את הפריט להעברה. עדיין אין אישור מסירה לסוכן.','The bridge accepted this item for forwarding. Delivery to the agent is unconfirmed.')];
   case 'delivered':return [t('נמסר לשיחה','Delivered to session'),t('ההודעה הגיעה לשיחה עם הסוכן. עדיין אין אישור קריאה.','The agent’s session confirmed delivery. Reading is unconfirmed.')];
   case 'read':return [t('נקרא','Read'),t('הסוכן אישר שקרא את הפריט.','The agent confirmed reading this item.')];
   case 'no-space':return [t('אין מקום במחשב','Computer full'),t('אין מספיק מקום במחשב. יש לפנות מקום ולשלוח שוב.','Free up space on the computer and send again.')];
   default:return [t('המסירה לא אושרה','Unconfirmed'),t('אין אישור מסירה. שליחה נוספת עלולה ליצור עותק כפול.','Delivery could not be confirmed. Sending again may create a duplicate.')]
  }
 }
 function receipt(b,status,reaction=false,message){
  const cls=reaction?'gcReactionReceipt':'gcMessageReceipt';
  let detail=b.querySelector('.'+cls);
  if(!status){detail?.remove();return}
  if(!detail){
   detail=node('details','gcReceipt '+cls);
   detail.append(node('summary'),node('p'));
   detail.ontoggle=()=>{if(detail.open)detail.scrollIntoView({block:'nearest'})};
   b.querySelector('.gcStamp').append(detail)
  }
  const [label,explanation]=delivery(status);
  const caption=(reaction?t('תגובה · ','Reaction · '):'')+label;
  if(detail.firstChild.textContent===caption)return;
  detail.dataset.status=status;
  const n=({sending:1,stored:2,queued:2,accepted:2,monitor:2,delivered:3,read:4})[status]??0;
  const mark=window.waReceipts.mark({receipt:{status:n}});
  mark.setAttribute('aria-hidden','true');
  detail.firstChild.setAttribute('aria-label',caption);
  detail.firstChild.replaceChildren(node('span','gcReceiptLabel',caption),mark);
  detail.lastChild.replaceChildren(document.createTextNode(explanation));
  if(['unknown','no-space'].includes(status)&&(message?.audio instanceof Blob||message?.attachment instanceof Blob)&&link.canQueueVoice()){
   const p=person,retry=btn(t('ניסיון נוסף','Retry'),'gcRetryVoice',async()=>{
    if(person!==p||view!=='chat'||document.hidden||retry.disabled||!b.isConnected)return;
    retry.disabled=true;
    try{await link.retryVoice(p,message)}
    catch{
     retry.disabled=false;
     if(person===p)warn(toast,t('לא ניתן לשמור את הקובץ לשליחה','Could not save the file for delivery.'))
    }
   });
   detail.lastChild.append(retry)
  }
 }
 const players=new Map(),replyNotes=new WeakMap(),pendingReplies=new WeakMap();
 function quoteTitle(voice,text,seconds){
  return voice?'↪ 🎙 '+window.peerBubble.voiceTitle(text,seconds):'↪ '+text
 }
 function quotation(m,stream){
  const quote=btn(quoteTitle(m.replyVoice!==false,m.replyTitle,m.replySeconds),'gcNoteTitle waQuote',()=>{
   const original=[...stream.children].find(row=>row.dataset.id===m.replyTo);
   if(!original)return;
   original.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   const b=original.querySelector('.gcBubble');
   b.focus({preventScroll:true});
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches)b.animate([{filter:'brightness(1.4)'},{filter:'none'}],{duration:700})
  });
  formatLinkedPreview(quote,quote.textContent);
  quote.dir='auto';return quote
 }
 function replyNote(p,note){
  pendingReplies.delete(p);
  if(note)replyNotes.set(p,note);else replyNotes.delete(p);
  showReply(p)
 }
 function showReply(p){
  if(p!==person||view!=='chat')return;
  pane.querySelector('.gcQuotedNote')?.remove();
  const note=replyNotes.get(p);
  if(!note)return;
  const banner=node('div','gcQuotedNote'),title=node('bdi','',quoteTitle(note.voice,note.text,note.seconds));
  formatLinkedPreview(title,title.textContent);
  banner.append(title,btn('×','gcUnquote',()=>replyNote(p,null)));
  banner.lastChild.setAttribute('aria-label',t('ביטול תגובה','Cancel reply'));
  pane.querySelector('.gcRule').after(banner)
 }
 async function respond(p,data,file,value){
  const note=replyNotes.get(p);
  if(note){data.replyTo=note.id;replyNote(p,null)}
  // This send owns both the text and its quote until the next edit or send.
  // Reopening the room replaces the editor but does not count as an edit.
  pendingReplies.set(p,data);
  const ok=await send(p,data,file);
  if(pendingReplies.get(p)!==data)return;
  pendingReplies.delete(p);
  if(ok||link.peers.get(p.key)!==p)return;
  if(data.voice&&!voiceDrafts.has(p)){
   // A local write can fail before the message reaches the outbox.
   // Restore only the recording that the user sent to this exact peer.
   voiceDrafts.set(p,{file,seconds:data.seconds,at:Date.now()});
   if(person===p&&view==='chat'&&!recording&&!track&&!find)preview(file,true,data.seconds);
   else{parkVoice(p);refreshInbox()}
  }
  if(file&&!data.voice&&person===p&&view==='chat'&&!recording&&!track&&!find)preview(file);
  if(value){
   drafts.set(p.key,value);draftTimes.set(p,Date.now());refreshInbox();
   if(person===p&&view==='chat'){
    const field=pane.querySelector('.gcEdit .chatDraft');
    field.value=value;field.oninput()
   }
  }
  if(note)replyNote(p,note)
 }
 function clearPlayer(b){
  const entry=players.get(b);if(!entry)return;
  entry.dispose();players.delete(b)
 }
 function clearPlayers(){for(const b of players.keys())clearPlayer(b)}
 function addReply(row,b,m,to){
  const voice=m.audio instanceof Blob||m.voice;
  const reply=()=>{
   const editor=pane.querySelector('textarea');
   if(find||track||recording||!editor||!b.isConnected||person!==to||view!=='chat'||!to.posts.includes(m))return;
   replyNote(to,{id:m.id,text:m.text.slice(0,160),voice,seconds:m.seconds});
   editor.focus({preventScroll:true})
  };
  window.chatSelection.bindReplySwipe(row,reply,b);
  b.append(btn(voice?t('תגובה להקלטה','Reply to voice note'):t('תגובה להודעה','Reply to message'),'gcReplyNote',reply))
 }
 const timelineRows=new WeakMap();
 function dismissReactions(){
  const pop=pane.querySelector('.gcReactions');
  if(!pop)return false;
  pop.remove();return true
 }
 pane.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.gcReactions,.gcReact'))dismissReactions()
 },true);
 function reactionControl(b,to,m,stream){
  let hold,touch,shown=false;
  const button=btn('','gcReact',open);
  button.setAttribute('aria-label',t('תגובה','React'));
  function open(){
   if(!b.isConnected||person!==to||!to.posts.includes(m))return;
   const same=pane.querySelector('.gcReactions')?.owner===b;
   dismissReactions();if(same)return;
   const tray=node('div','reactionFloat gcReactions'),rail=node('div','reactionRail');
   const picker=window.genieEmoji;
   tray.owner=b;
   for(const char of new Set([...picker.quick(),...picker.frequent(),...'💪💜✨🔥😍😇🤩🥳🤗😻😅😘🤔😎'])){
    if(rail.childElementCount===14)break;
    const item=btn(char,'',async()=>{
     tray.remove();
     if(!b.isConnected||person!==to||!to.posts.includes(m))return;
     const next=picker.canonical(m.mineReaction||'')===char?'':char;
     if(await send(to,{kind:'reaction',target:m.id,emoji:next})&&next)picker.recordReaction(next)
    });
    item.setAttribute('aria-pressed',String(picker.canonical(m.mineReaction||'')===char));
    rail.append(item)
   }
   const box=b.getBoundingClientRect(),parent=pane.getBoundingClientRect(),clip=stream.getBoundingClientRect();
   const scale=parent.width/pane.offsetWidth||1;
   const y=box.top-59*scale>=clip.top?box.top-59*scale:Math.min(clip.bottom-58*scale,box.bottom+5*scale);
   tray.style.top=Math.max(0,(y-parent.top)/scale)+'px';
   tray.append(rail);pane.append(tray)
  }
  function stopHold(){clearTimeout(hold);touch=null}
  b.addEventListener('pointerdown',e=>{
   stopHold();shown=false;
   if(!e.isPrimary||e.button!==0||e.target.closest('a,summary,audio,video,.gcReact,.waPlayer,.gcReplyNote'))return;
   touch={x:e.clientX,y:e.clientY};
   hold=setTimeout(()=>{shown=true;open()},460)
  });
  b.addEventListener('pointermove',e=>{
   if(touch&&Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>8)stopHold()
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(name,stopHold);
  b.addEventListener('contextmenu',e=>{
   if(e.target.closest('a,audio,video,.waPlayer'))return;
   e.preventDefault();stopHold();if(!shown)open();shown=true
  });
  b.addEventListener('click',e=>{
   if(shown&&e.detail){shown=false;e.preventDefault();e.stopImmediatePropagation()}
  },true);
  return button
 }
 function updatePost(entry,online){
  const {post:m,b,emoji}=entry;
  if(m.mine&&(m.status!==entry.status||m.status==='sending'&&online!==entry.online)){
   receipt(b,m.status,false,m);entry.status=m.status
  }
  if(m.mineReactionStatus!==entry.reactionStatus||m.mineReactionStatus==='sending'&&online!==entry.online){
   receipt(b,m.mineReactionStatus,true);entry.reactionStatus=m.mineReactionStatus
  }
  if(m.mine&&m.attachment){
   let label=b.querySelector('.gcTransfer');
   if(m.status!=='sending')label?.remove();
   else{
    if(!label){label=node('span','gcTransfer');entry.stamp.prepend(label)}
    const percent=link.transfer(m);
    label.textContent=!online?t('ממתין לחיבור','Waiting for connection'):percent===100?
     t('ממתין לאישור','Confirming…'):percent>0?percent+'%':t('בשליחה…','Sending…')
   }
  }
  entry.online=online;
  if(entry.iconReady&&entry.received===m.reaction&&entry.sent===m.mineReaction)return;
  entry.iconReady=true;entry.received=m.reaction;entry.sent=m.mineReaction;
  const reactions=[m.reaction,m.mineReaction].filter(Boolean).join(' ');
  emoji.toggleAttribute('data-reacted',!!reactions);
  emoji.textContent=reactions||t('תגובה','React')
 }
 const fold=s=>s.toLocaleLowerCase().replace(/[׳’']/g,'');
 function highlight(body,needle){
  // Match literally and translate folded offsets back to original punctuation.
  const text=body?.textContent;
  if(!text||!needle)return;
  const index=fold(text).indexOf(needle);
  if(index<0||text.toLocaleLowerCase().length!==text.length)return;
  let first=-1,last=0,n=0;
  for(;last<text.length&&n<index+needle.length;last++){
   if("׳’'".includes(text[last]))continue;
   if(n===index)first=last;
   n++
  }
  if(first<0)return;
  const mark=node('mark','waHit',text.slice(first,last));
  body.replaceChildren(text.slice(0,first),mark,text.slice(last));
  return mark
 }
 function revealSearch(stream,b,term){
  b.dataset.searchHit='';
  b.setAttribute('aria-description',t('תוצאת חיפוש','Search result'));
  const target=highlight(b.querySelector('.gcText'),fold(term||''))||b;
  b.focus({preventScroll:true});
  stream.latest.openAt(target,person.unread)
 }
 function findButton(stream,ready){
  const label=t('חיפוש בהודעות שנטענו','Find in loaded messages');
  const button=icon('search',label,()=>button.openFind(button),'gcFind');
  button.setAttribute('aria-keyshortcuts','Control+F Meta+F');
  button.openFind=origin=>{
   if(!ready()||button.disabled||document.hidden||!document.hasFocus()||!stream.isConnected||!stream.clientHeight||
      stream.closest('[hidden],[inert]')||pane.querySelector('.gcFile,.chatAttachMask,#emojis:not([hidden])'))return false;
   if(find){find.field.focus();find.field.select();return true}
   openFind(stream,button,origin,label);return true
  };
  return button
 }
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||e.ctrlKey===e.metaKey||
     e.key.toLowerCase()!=='f'&&e.code!=='KeyF'||
     pane.hidden||!stage.classList.contains('in-chat')||e.target!==document.body&&!pane.contains(e.target))return;
  if(pane.querySelector('.gcFind')?.openFind(e.target))e.preventDefault()
 });
 function openFind(stream,button,origin,label){
  const head=button.parentNode,bar=node('div','gcFindBar'),field=node('input'),count=node('bdi');
  const older=icon('findUp',t('תוצאה ישנה יותר','Older match'),()=>step(1));
  const newer=icon('findDown',t('תוצאה חדשה יותר','Newer match'),()=>step(-1));
  const done=icon('x',t('סיום החיפוש','Close search'),()=>leave());
  bar.setAttribute('role','search');bar.setAttribute('aria-label',label);
  field.type='search';field.maxLength=160;field.autocomplete='off';field.spellcheck=false;
  field.setAttribute('aria-label',label);field.placeholder=t('הודעות שנטענו','Loaded messages');field.dir=pane.dir;
  count.dir='ltr';count.setAttribute('role','status');
  const nav=node('div','gcFindNav'),stamp=node('bdi'),days=node('select');
  const go=btn('','gcFindGo',commit);
  const format=new Intl.DateTimeFormat(pane.dir==='rtl'?'he-IL':'en',{year:'numeric',month:'short',day:'numeric'});
  const dayLabel=t('ימים שנטענו','Loaded days');
  days.setAttribute('aria-label',dayLabel);go.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');
  days.onchange=()=>go.disabled=!days.selectedIndex;
  nav.append(days,stamp,go);bar.append(field,count,older,newer,done,nav);
  const siblings=[...pane.children].filter(el=>el!==stream&&el!==head&&!el.inert);
  stream.latest.beginFind(recenter);
  for(const el of siblings)el.inert=true;
  head.hidden=true;head.before(bar);
  // Only retain the matching DOM nodes while the field is open. Exclude
  // quotes, history controls, attachments, activity logs and shared briefs.
  let frame=0,needle='',hits=[],index=0,restoreMark,currentMark;
  // Only day keys from this room's visible render window. Never page the
  // timeline or inspect other conversations to populate the picker.
  let dates=new Map();
  function loadedDays(){
   const next=new Map();
   for(const row of stream.children)if(Number.isFinite(row.gcDay)&&!next.has(row.gcDay))next.set(row.gcDay,row);
   const selected=days.value;
   if(next.size!==dates.size||[...next.keys()].some(day=>!dates.has(day))){
    const options=[new Option(dayLabel,'')];
    for(const day of [...next.keys()].sort((a,b)=>b-a))options.push(new Option(format.format(day),String(day)));
    days.replaceChildren(...options);
    if(selected&&next.has(Number(selected)))days.value=selected
   }
   dates=next
  }
  function navigation(){
   const hit=hits[index],blank=!field.value.trim();
   if(blank)loadedDays();
   nav.hidden=!hit&&(!blank||dates.size<2);
   days.hidden=!blank;stamp.hidden=blank;
   const date=hit?.closest('.gcPeerRow,.post')?.gcDay;
   stamp.textContent=Number.isFinite(date)?format.format(date):'';
   go.textContent=blank?t('מעבר ליום','Go to day'):t('מעבר להודעה','Go to message');
   go.disabled=blank?!days.selectedIndex:!hit
  }
  function commit(){
   if(find?.field!==field||document.hidden||stream.closest('[hidden],[inert]')||!stream.isConnected||button.disabled)return;
   const hit=hits[index],day=dates.get(Number(days.value));
   if(frame){cancelAnimationFrame(frame);collect()}
   if(go.disabled||nav.hidden)return;
   if(!days.hidden){
    if(day&&day===dates.get(Number(days.value))&&day.parentNode===stream){
     const marker=day.previousElementSibling;
     leave(true,marker?.classList.contains('day')?marker:day,day.querySelector('article'))
    }
   }else if(hit&&hit===hits[index]&&stream.contains(hit)){
    leave(true,currentMark||hit,hit.closest('article'))
   }
  }
  function paint(){
   const n=hits.length;
   navigation();
   count.textContent=needle?(n?(index+1)+' / '+n:'0 / 0'):'';
   if(needle&&!n)count.setAttribute('aria-label',t('לא נמצאו תוצאות בהודעות שנטענו','No matches in loaded messages'));
   else count.removeAttribute('aria-label');
   const focused=document.activeElement;
   older.disabled=index+1>=n;newer.disabled=!index;
   if(focused===older&&older.disabled||focused===newer&&newer.disabled)
    (n>1?(focused===older?newer:older):field).focus({preventScroll:true})
  }
  function reveal(){
   restoreMark?.();restoreMark=currentMark=null;
   const body=hits[index];
   if(!body?.isConnected)return;
   const original=[...body.childNodes],mark=highlight(body,needle);
   currentMark=mark;body.dataset.findHit='';
   restoreMark=()=>{
    delete body.dataset.findHit;
    if(mark&&body.contains(mark))body.replaceChildren(...original)
   };
   recenter()
  }
  function recenter(){
   const target=currentMark||hits[index];
   if(target?.isConnected&&!document.hidden&&stream.clientHeight&&!stream.closest('[hidden],[inert]'))
    target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
  }
  function collect(){
   frame=0;
   if(find?.field!==field)return;
   const previous=hits[index],next=fold(field.value.trim()),same=next===needle;
   needle=next;hits=[];
   if(needle){
    const captions=stream.querySelectorAll(':scope > .gcPeerRow > .gcBubble > .gcText,:scope > .post > .prBubble > .prContent');
    for(let i=captions.length-1;i>=0;i--)if(fold(captions[i].textContent).includes(needle))hits.push(captions[i])
   }
   index=same?Math.max(0,hits.indexOf(previous)):0;
   paint();
   if(!same||hits[index]!==previous)reveal()
  }
  function refresh(){if(!frame)frame=requestAnimationFrame(collect)}
  function step(delta){
   if(find?.field!==field)return;
   if(frame){
    const changed=needle!==fold(field.value.trim());
    cancelAnimationFrame(frame);collect();
    if(changed)return
   }
   if(index+delta<0||index+delta>=hits.length)return;
   index+=delta;paint();reveal()
  }
  function leave(restore=true,target,bubble){
   if(find?.field!==field)return;
   observer.disconnect();cancelAnimationFrame(frame);
   find=null;bar.remove();head.hidden=false;
   for(const el of siblings)el.inert=false;
   if(restore)stream.latest.endFind(target,!days.hidden?'start':'center');
   restoreMark?.();
   if(!restore)return;
   if(bubble){
    bubble.tabIndex=-1;bubble.focus({preventScroll:true})
   }else (origin.isConnected&&pane.contains(origin)?origin:button).focus({preventScroll:true})
  }
  const observer=new MutationObserver(refresh);
  observer.observe(stream,{childList:true});
  field.oninput=()=>{field.dir=field.value?'auto':pane.dir;refresh()};
  field.onkeydown=e=>{
   if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(e.ctrlKey||e.metaKey)commit();else step(e.shiftKey?-1:1)}
  };
  find={field,leave};paint();field.focus({preventScroll:true})
 }
 // The transport owns publication and receipts. Until it catches up, show
 // the same event objects in this peer's room only. A storage rollback drops
 // these previews and restores the unsent text or recording.
 const previews=new WeakMap();
 function timeline(jump=false,hit=null,started=null){
  const stream=pane.querySelector('.gcStream');
  if(!stream)return;
  const view=stream.latest.before();
  const items=timelineRows.get(stream)||new Map(),online=link.online(person);
  timelineRows.set(stream,items);
  let posts=person.posts;
  const waiting=previews.get(person);
  if(waiting?.size){
   const committed=new Set(posts);
   posts=posts.concat([...waiting].filter(m=>!committed.has(m)))
  }
  const present=new Set(posts.map(m=>m.id));
  const today=new Date().setHours(0,0,0,0),fragment=document.createDocumentFragment();
  let previousDay;
  for(const m of posts){
   let entry=items.get(m.id);
   if(!entry){
    const to=person;
    const row=node('div','gcPeerRow '+(m.mine?'mine':'received'));row.dataset.id=m.id;
    const b=node('article','gcBubble bubble'+(m.mine?' gcMine':''));b.dataset.id=m.id;b.tabIndex=-1;
    const text=node('div','gcText',m.text);text.dir='auto';
    const stamp=node('div','gcStamp');
    stamp.append(node('time','',displayTime(m.at)));
    const emoji=reactionControl(b,to,m,stream);
    const quote=m.replyTitle&&quotation(m,stream);
    if(quote)b.append(quote);
    if(m.attachment instanceof Blob){
     const files=globalThis.GenieAgentFiles;
     if(/^(image|video)\//.test(files.describe(m.text,m.attachment.type).type))b.classList.add('waVisual');
     players.set(b,files.render(b,m.attachment,m.text,t))
    }else if(m.audio instanceof Blob){
     if(!m.mine&&window.peerBubble.voiceCaption(m.text)){
      if(formatLinkedPreview(text,m.text))text.classList.remove('waFormatPreview');
      b.append(text)
     }
     players.set(b,window.peerBubble.voice(b,m,{avatar:m.mine?glyph:agentPortrait(to)||glyph}))
    }else if(m.voice||m.mine&&/^Voice\.(webm|ogg|m4a)$/.test(m.text)){
     const unavailable=node('span','gcVoiceUnavailable',t('ההקלטה לא נשמרה במכשיר','Recording unavailable on this device'));
     unavailable.prepend(iconEl('voiceMic'));b.append(unavailable)
    }else{
     text.classList.add('caption');stamp.classList.add('stamp');
     const count=window.genieEmoji?.emojiCount(m.text);
     if(count)text.classList.add('onlyEmoji'+count);
     else{
      if(formatLinkedPreview(text,m.text))text.classList.remove('waFormatPreview');
      b.classList.add('inlineStamp')
     }
     b.append(text)
    }
    b.append(stamp,emoji);row.append(b);addReply(row,b,m,to);fragment.append(row);
    entry={post:m,row,b,emoji,quote,stamp};items.set(m.id,entry)
   }else if(fragment.firstChild)entry.row.before(fragment);
   if(entry.today!==today||entry.zone!==zoneRevision||entry.dir!==stage.dir){
    if(entry.zone!=null&&entry.zone!==zoneRevision)entry.stamp.firstChild.textContent=displayTime(m.at);
    entry.day=dayLabel(m.at,t('היום','Today'),t('אתמול','Yesterday'));
    entry.row.gcDay=new Date(m.at).setHours(0,0,0,0);
    entry.today=today;entry.zone=zoneRevision;entry.dir=stage.dir
   }
   const label=previousDay!==entry.day?entry.day:undefined;
   if(entry.label!==label){
    if(label)entry.row.dataset.day=label;else delete entry.row.dataset.day;
    entry.label=label
   }
   previousDay=entry.day;
   if(entry.quote&&entry.quote.disabled===present.has(m.replyTo))entry.quote.disabled=!entry.quote.disabled;
   updatePost(entry,online)
  }
  for(const [id,e] of items)if(!present.has(id)){clearPlayer(e.b);e.row.remove();items.delete(id)}
  if(fragment.childNodes.length)stream.append(fragment);
  if(started)window.outgoingUI.pop(items.get(started.id).row);
  if(hit)revealSearch(stream,items.get(hit.id).b,hit.term);
  else stream.latest.after(view,jump)
 }

 async function send(p,data,file){
  const target=toast;
  let started;
  const preview=m=>{
   started=m;
   if(!previews.has(p))previews.set(p,new Set());
   previews.get(p).add(m);
   if(person===p&&view==='chat'&&!document.hidden)timeline(true,null,m)
  };
  let rollback=false;
  try{
   await link.send(p,data,file,preview);return true
  }catch(error){
   rollback=true;
   if(p===person)warn(target,error?.message==='media-size'?
    t('יש לבחור קובץ עד 64 מ״ב','Choose a file up to 64 MB.'):error?.message==='media-full'?
    t('קבצים קודמים ממתינים למסירה','Earlier files are waiting for delivery.'):error?.message==='voice-queue-full'?
    t('הקלטות קודמות ממתינות למסירה. אפשר לנסות שוב כשהחיבור יחזור.','Earlier recordings are waiting for delivery. Try again after reconnecting.'):
    t('המסירה לא אושרה. כדאי לבדוק את החיבור.','Delivery unconfirmed. Check the connection.'));
   // An unconfirmed one-shot transfer already owns a timeline row. Don't
   // also offer to send it again as a new event with a different ID.
   return !!error?.published
  }finally{
   if(started)previews.get(p).delete(started);
   // A reopened room or inbox may have rendered the pending row before rollback.
   if(rollback&&link.peers.get(p.key)===p)changed(p,'rollback')
  }
 }
 let previewPlayer;
 function stop(){
  if(track&&voiceDrafts.get(person)?.file===track)parkVoice(person);
  previewPlayer?.dispose();previewPlayer=null;
  recording?.();recording=null;
  track=null;
  pane.querySelector('.gcFile')?.remove();
  const edit=pane.querySelector('.gcEdit');if(edit)edit.hidden=false
 }
 function previewState(p,button){
  const online=link.online(p),queued=(button.hasAttribute('data-voice')||p.media)&&link.canQueueVoice();
  button.disabled=!online&&!queued;
  button.setAttribute('aria-label',online?t('שליחה','Send'):queued?
   t('שליחה בחיבור מחדש','Send when reconnected'):t('ממתינים לחיבור מחדש','Waiting to reconnect'))
 }
 function preview(file,voice=false,seconds){
  const p=person;
  track=file;
  const strip=node('div','gcFile');
  pane.querySelector('.gcEdit').hidden=true;
  const label=node('bdi','',file.name+' · '+new Intl.NumberFormat(undefined,{notation:'compact'}).format(file.size)+'B');
  strip.append(icon('trash',t('ביטול','Cancel'),()=>{
   if(person!==p||track!==file)return;
   if(voiceDrafts.get(p)?.file===file)forgetVoice(p);
   stop()
  }));
  if(voice){
   previewPlayer=window.peerBubble.voice(strip,{audio:file,mine:true,seconds},{avatar:glyph})
  }else{
   const files=globalThis.GenieAgentFiles;
   if(/^(image|video)\//.test(files.describe(file.name,file.type).type)){
    strip.classList.add('gcVisualDraft');
    previewPlayer=files.render(strip,file,file.name,t);
    label.textContent=t('תצוגה מקדימה','Preview')
   }
   strip.append(label)
  }
  const submit=icon('dispatch',t('שליחה','Send'),'','pearl gcSend');
  submit.toggleAttribute('data-voice',voice);previewState(p,submit);
  submit.onclick=()=>{
   if(person!==p||track!==file||document.hidden||!strip.isConnected)return;
   previewState(p,submit);if(submit.disabled)return;
   if(voiceDrafts.get(p)?.file===file)forgetVoice(p);
   stop();respond(p,{voice,seconds},file)
  };
  strip.append(submit);pane.append(strip)
 }
 function record(){
  if(recording||track)return;
  const p=person,target=toast,reply=replyNotes.get(p);
  window.peerBubble.pause();
  recording=chatVoiceRecorder({pane,t,icon,
   done(file,seconds,review){
    recording=null;
    if(!file||link.peers.get(p.key)!==p)return;
    const here=person===p&&view==='chat'&&!pane.hidden;
    if(here&&!review&&!reviewExplicitSend()&&!document.hidden&&link.online(p)&&replyNotes.get(p)===reply){
     respond(p,{voice:true,seconds},file);return
    }
    voiceDrafts.set(p,{file,seconds,at:Date.now()});
    if(here)preview(file,true,seconds);else{parkVoice(p);refreshInbox()}
   },
   error:()=>warn(target,t('המיקרופון אינו זמין','Microphone unavailable'))
  })
 }
 function open(ref,hit=null){
  if(ref.providerRoom)return providers.openRoom(ref.providerRoom);
  const p=link.peers.get(ref.key);if(p?.scope!=='agent')return;
  if(hit){
   if(document.hidden||!pane.hidden||inbox.hidden||inbox.inert)return;
   // The bounded peer window may have advanced between render and tap.
   // A stale result must not fall through to a read of the latest messages.
   if(!p.posts.some(m=>m.id===hit.id)){
    refreshInbox();notice(t('ההודעה כבר אינה זמינה','Message unavailable'));return
   }
  }
  window.genieSourceAlerts?.clear('agents',p.key);
  const head=show('chat',p),who=btn('','gcWho',()=>{if(recording)return recording.back();stop();profile(p)});
  const stream=node('div','gcStream');stream.setAttribute('role','log');
  stream.addEventListener('scroll',dismissReactions,{passive:true});
  head.append(who,...chatControls.agentCalls(),findButton(stream,()=>person===p&&!recording&&!track));
  const ui=createMessageBar({pane,t,voice:record,submit:sendText,files:([file])=>{
   if(person===p&&view==='chat'&&!recording&&!track)preview(file)
  }});
  const {field,bar:edit,send:submit}=ui;
  field.value=drafts.get(p.key)||'';
  const update=()=>{
   if(field.value){
    if(drafts.get(p.key)!==field.value)draftTimes.set(p,Date.now());
    drafts.set(p.key,field.value)
   }else drafts.delete(p.key);
   ui.update();ui.resize()
  };
  function sendText(){
   const text=field.value.trim();
   if(!text)return;
   const value=field.value;field.value='';update();
   if(!replyNotes.has(p)&&realtime.quick(p,text)){refreshInbox();return}
   respond(p,{kind:'text',text},null,value)
  };
  field.oninput=()=>{pendingReplies.delete(p);update()};
  field.onkeydown=e=>{
   if(e.key!=='Enter'||e.shiftKey||e.isComposing||e.keyCode===229)return;
   e.preventDefault();
   if(!e.repeat&&field.value.trim())submit.click()
  };
  const rule=node('div','gcRule'),latest=latestTracker(stream,field,remaining=>{
   if(!window.geniePrivacy?.incognito()&&view==='chat'&&person===p&&p.unread>remaining)link.seen(p,remaining)
  },null,null,exposed);
  stream.latest=latest;
  rule.append(latest.jump);pane.append(stream,rule,edit);realtime.attachField(edit);showReply(p);
  const saved=voiceDrafts.get(p);
  if(saved){clearTimeout(saved.timer);preview(saved.file,true,saved.seconds)}
  detachJump=latest.dispose;
  header();update();timeline(true,hit);
  window.GenieAgentFiles.receiving(rule,link.incomingFile(p),t);
  if(p.via==='codex')realtime.bind(p,head)
 }
 new MutationObserver(()=>{if(view&&!stage.classList.contains('in-chat'))close()}).observe(stage,{attributes:true,attributeFilter:['class']});
 window.genieProviders??={};
 for(const id of ['telegram','gmail'])window.genieProviders[id]??={
  open:()=>connect(id),paired:()=>!!link.proof(id),request:(op,data)=>{
   const answer=link.feed(id,op,data);
   return op==='state'?answer.then(value=>({...value,viaComputer:true})):answer
  }
 };
 let approvedWork=null;
 async function readWork(result){
  const id=epoch;
  const file=await workFile(result);
  if(view!=='providers'||pane.hidden||id!==epoch)throw Error('changed');
  approvedWork={result,epoch:id};
  return file
 }
 function closeWork(result){
  if(!approvedWork||approvedWork.result!==result||approvedWork.epoch!==epoch||view!=='providers'||pane.hidden)return false;
  approvedWork=null;close();return true
 }
 function labAgent(key){
  const p=link.peers.get(key);
  if(p?.scope!=='agent')return;
  return {online:link.online(p),status:id=>p.posts.find(m=>m.mine&&m.id===id)?.status,
   submit:(file,onRow,current)=>link.send(p,{current},file,onRow)}
 }
 function connectionState(){
  let state;
  for(const p of link.peers.values())if(p.scope==='agent'){
   if(link.online(p))return 'active';
   state='offline'
  }
  return state
 }
 return {connectionState,agentTrees:rows=>trees.attach(rows,link.peers),labAgent,workRuns:providers.workRuns,resumeWork:providers.resumeWork,openWork:request=>providers.openWork(request),workFile:readWork,closeWork,
  contacts,markRead,connect,blockedNotification,messageFull,messageBlocked:reason=>warn(toast,reason),providers:providers.home,providerEntry:providers.entry,open,back,resume:link.resume,async hasSaved(){
  if(window.GenieProviders?.request&&localRead('genie.chat.phoneAI',0)===1)return true;
  try{return !!(await window.geniePeerStorage?.item('contacts'))?.length}catch{return false}
 }}
})();
