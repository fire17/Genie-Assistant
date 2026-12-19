// A private room never borrows the active WhatsApp destination or draft.
window.agentPeer=(()=>{
 const t=(he,en)=>stage.dir==='ltr'?en:he;
 const pane=node('section','');pane.id='agentPanel';pane.hidden=true;glass.append(pane);
 const source=s=>({telegram:'Telegram',gmail:'Gmail',assistants:t('ספקי AI','AI providers')}[s]);
 const glyph=agentImage('#355fa8','#85ffed','#e6bbff','<path d="M30 9Q31 31 53 32Q31 33 30 55Q29 33 7 32Q29 31 30 9Z" stroke="#fff"/><path d="M47 9v12m-6-6h12" stroke="#fff" stroke-width="2"/>');
 const link=createChatLink({changed,reading:p=>view==='chat'&&person===p&&!document.hidden,expired:()=>fail(true),failed:()=>fail(false)});
 let person=null,view='',scope,epoch=0,line='',recording,track,url,revision=0,preparing=false;
 const drafts=new Map(),pendingRefresh=new Map();
 function refresh(p){
  clearTimeout(pendingRefresh.get(p.scope));
  pendingRefresh.set(p.scope,setTimeout(()=>{
   if(!document.hidden&&link.proof(p.scope)===p&&link.online(p))window.chatFeeds.changed(p.scope)
  },320))
 }
 const identity=p=>[p.harness,p.device,p.session,p.user].filter(Boolean);
 const subtitle=p=>[...new Set(identity(p))].join(' · ');
 const row=p=>({peer:true,key:p.key,id:'agent-'+p.key,name:p.name,avatar:agentPortrait(p)||glyph,posts:p.posts,unread:p.unread,
  online:link.online(p),agent:true,feedLabels:subtitle(p),feedTerms:identity(p)});
 const providers=createProviderChats({t,pane,link,icon,connect,show,close,visible:()=>view==='providers',list:()=>{if(!active&&pane.hidden)makeList()}});
 const contacts=()=>[...link.peers.values()].filter(p=>p.scope==='agent').map(row).concat(providers.contacts());
 function icon(name,label,click,cls=''){
  const b=btn('','icon '+cls,click);b.setAttribute('aria-label',label);b.append(iconEl(name));return b
 }
 let detachJump;
 function show(v,p=null){
  if(v!=='providers')providers.dismissSetup();
  detachJump?.();detachJump=null;
  view=v;person=p;pane.dir=stage.dir||"rtl";pane.hidden=false;stage.dataset.peer=v;
  document.activeElement?.blur();glass.querySelector('.glass-content').inert=true;
  const head=node('div','gcHead');
  head.append(icon('next',t('חזרה','Back'),back,'gcBack'));
  pane.replaceChildren(head);return head
 }
 function close(){
  providers.leave();
  detachJump?.();detachJump=null;
  epoch++;line='';stop();link.cancel();view='';person=null;pane.hidden=true;
  delete stage.dataset.peer;glass.querySelector('.glass-content').inert=false;
  pane.replaceChildren();makeList()
 }
 function back(){
  if(pane.hidden)return false;
  if(view==='providers'){providers.back();return true}
  if(view==='pair'&&scope==='assistants'){epoch++;line='';link.cancel();providers.home();return true}
  if(preparing||recording||track){stop();return true}
  if(view==='profile'&&person?.scope==='agent')open(person);
  else close();
  return true
 }
 function changed(p,event){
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
  if(person&&person===p){
   if(view==='chat'){header();if(event!=='profile'&&event!=='presence')timeline(event==='sending')}
   else if(view==='profile'&&event!=='removed')profile(p)
  }else if(!active&&pane.hidden)makeList()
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
   t('מעתיקים את ההזמנה ומדביקים בשיחה עם הסוכן. כשהוא יתחבר, הצ׳אט ייפתח כאן.','Paste the invitation into your agent’s session. This chat opens as soon as it connects.'):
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
  body.append(pass,node('small','gcFine',agent?t('הגישה מוגבלת לשיחה הזאת. הסוכן לא מקבל גישה לשיחות אחרות או למכשיר.','Only this chat is shared. Your other chats and device stay private.'):t('החיבור אישי. אין להעביר את הקוד לסוכן.','For your own computer only. Never give this code to an agent.')));
  pane.append(body);
  try{
   const full=await link.create(id);
   if(action!==epoch)return;
   line=agent?full:full.split(' ').at(-1);
   statusText(t('בתוקף לחמש דקות','Valid for five minutes'));
   button.textContent=agent?t('העתקת הזמנה','Copy invitation'):t('העתקת קוד','Copy code');
   button.prepend(iconEl('gcCopy'));button.disabled=false
  }catch{if(action===epoch)fail(false)}
 }
 lineArt.gcCopy='M10 8h8q2 0 2 2v10q0 2-2 2h-8q-2 0-2-2V10q0-2 2-2ZM15 5V4q0-2-2-2H5Q3 2 3 4v10q0 2 2 2';
 function name(p){return p.scope==='agent'?p.name:source(p.scope)}
 function state(p){
  if(!link.online(p))return t('ממתינים לחיבור מחדש','Waiting to reconnect');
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
     try{await link.unlink(p);drafts.delete(p.key);if(person===p)close()}catch{notice(t('לא ניתן היה למחוק את החיבור','Couldn’t clear this connection'))}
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
  const send=pane.querySelector('.gcFile .gcSend');if(send)send.disabled=!link.online(p)
 }
 // Receipt text only describes the stage confirmed by this exact event.
 function delivery(status){
  switch(status){
   case 'sending':return link.online(person)?
    [t('בשליחה','Sending'),t('ממתינים לאישור מהמחשב.','Waiting for confirmation from the computer.')]:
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
 function receipt(b,status,reaction=false){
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
  detail.firstChild.textContent=caption;
  detail.lastChild.textContent=explanation
 }
 function timeline(jump=false){
  const stream=pane.querySelector('.gcStream');
  if(!stream)return;
  const near=stream.scrollHeight-stream.clientHeight-stream.scrollTop<55;
  const items=new Map([...stream.children].map(e=>[e.dataset.id,e]));
  for(const m of person.posts){
   let b=items.get(m.id);items.delete(m.id);
   if(!b){
    const to=person;
    b=node('article','gcBubble'+(m.mine?' gcMine':''));b.dataset.id=m.id;
    const text=node('div','gcText',m.text);text.dir='auto';
    const stamp=node('div','gcStamp');
    stamp.append(node('time','',displayTime(m.at)));
    const emoji=btn('','gcReact',()=>{
     const prev=stream.querySelector('.gcReactions'),same=prev?.parentElement===b;
     prev?.remove();if(same)return;
     const tray=node('div','gcReactions');
     for(const symbol of ['👍','❤️','✨','😂','🙏','👎'])tray.append(btn(symbol,'',()=>{
      tray.remove();send(to,{kind:'reaction',target:m.id,emoji:symbol})
     }));
     b.append(tray);b.scrollIntoView({block:'nearest'})
    });
    emoji.setAttribute('aria-label',t('תגובה','React'));b.append(text,stamp,emoji);stream.append(b)
   }
   receipt(b,m.mine&&m.status);
   receipt(b,m.mineReactionStatus,true);
   const emoji=b.querySelector('.gcReact'),s=[m.reaction,m.mineReaction].filter(Boolean).join(' ');
   if(s)emoji.textContent=s;else if(!emoji.firstChild)emoji.append(iconEl('smile'))
  }
  for(const e of items.values())e.remove();
  if(near||jump)stream.scrollTop=stream.scrollHeight
 }

 async function send(p,data,file){
  try{await link.send(p,data,file);return true}
  catch{if(p===person)notice(t('המסירה לא אושרה. כדאי לבדוק את החיבור.','Delivery unconfirmed. Check the connection.'));return false}
 }
 function stop(){
  preparing=false;revision++;
  if(recording){
   const rec=recording;recording=null;
   if(rec.state!=='inactive')rec.stop();
   rec.stream.getTracks().forEach(x=>x.stop())
  }
  if(url)URL.revokeObjectURL(url);url=null;track=null;
  pane.querySelector('.gcFile')?.remove();
  const edit=pane.querySelector('.gcEdit');if(edit)edit.hidden=false
 }
 function preview(file,voice=false){
  const p=person;
  track=file;
  const strip=node('div','gcFile');
  pane.querySelector('.gcEdit').hidden=true;
  const label=node('bdi','',file.name+' · '+new Intl.NumberFormat(undefined,{notation:'compact'}).format(file.size)+'B');
  strip.append(icon('trash',t('ביטול','Cancel'),stop));
  if(voice){
   const player=node('audio','');player.controls=true;
   player.src=url=URL.createObjectURL(file);strip.append(player)
  }else strip.append(label);
  const submit=icon('dispatch',t('שליחה','Send'),'','pearl gcSend');
  submit.disabled=!link.online(p);submit.onclick=()=>{if(track===file&&link.online(p)){stop();send(p,{voice},file)}};
  strip.append(submit);pane.append(strip)
 }
 async function record(){
  if(preparing||recording||track)return;
  preparing=true;
  const n=++revision,parts=[];
  let media;
  try{
   media=await navigator.mediaDevices.getUserMedia({audio:true});
   if(n===revision)preparing=false;
   if(n!==revision||view!=='chat'||document.hidden||track){media.getTracks().forEach(x=>x.stop());return}
   const rec=recording=new MediaRecorder(media),start=Date.now();
   const bar=node('div','gcFile'),timer=node('strong','','0:00');
   rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
   rec.onstop=()=>{
    clearInterval(rec.clock);
    if(n!==revision)return;
    const mime=rec.mimeType||parts[0]?.type||'audio/webm',ext=mime.includes('mp4')?'m4a':mime.includes('ogg')?'ogg':'webm';
    stop();
    if(parts.length)preview(new File(parts,['Voice.'+ext],{type:mime}),true)
   };
   rec.onerror=()=>{if(recording===rec)stop()};
   rec.start(1000);
   rec.clock=setInterval(()=>{const s=Math.floor((Date.now()-start)/1000);timer.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')},500);
   bar.append(icon('trash',t('ביטול','Discard'),stop),timer,btn(t('סיום הקלטה','Stop recording'),'gcFinish',()=>{if(rec.state==='recording')rec.stop()}));
   pane.querySelector('.gcEdit').hidden=true;pane.append(bar)
  }catch{media?.getTracks().forEach(x=>x.stop());if(n===revision){stop();notice(t('המיקרופון אינו זמין','Microphone unavailable'))}}
 }
 function open(ref){
  if(ref.providerRoom)return providers.openRoom(ref.providerRoom);
  const p=link.peers.get(ref.key);if(p?.scope!=='agent')return;
  const head=show('chat',p),who=btn('','gcWho',()=>{stop();profile(p)});
  head.append(who);
  const stream=node('div','gcStream');stream.setAttribute('role','log');
  const field=node('textarea',''),edit=node('div','gcEdit'),input=node('input','');
  input.type='file';input.hidden=true;input.accept='*/*';input.onchange=()=>{
   const file=input.files?.[0];input.value='';if(file&&person===p&&view==='chat')preview(file)
  };
  const attach=icon('clip',t('צירוף קובץ','Attach file'),()=>input.click());
  field.placeholder=t('הודעה','Message');field.setAttribute('aria-label',field.placeholder);
  field.rows=1;field.dir='auto';field.value=drafts.get(p.key)||'';
  const submit=icon('mic','','','pearl gcSend');
  keepTypingOnSend(submit,field);
  const update=()=>{
   const text=field.value.trim();
   if(field.value)drafts.set(p.key,field.value);else drafts.delete(p.key);
   submit.replaceChildren(iconEl(text?'dispatch':'mic'));
   submit.setAttribute('aria-label',text?t('שליחה','Send'):t('הקלטת הודעה','Record voice note'));
   field.style.height='auto';field.style.height=Math.min(136,field.scrollHeight)+'px'
  };
  submit.onclick=async()=>{
   const text=field.value.trim();
   if(!text)return record();
   const value=field.value;field.value='';update();
   if(!await send(p,{kind:'text',text})&&!drafts.has(p.key)){
    drafts.set(p.key,value);if(field.isConnected){field.value=value;update()}
   }
  };
  field.oninput=update;
  field.onkeydown=e=>{
   if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&field.value.trim()){e.preventDefault();submit.click()}
  };
  edit.append(attach,field,submit,input);
  const rule=node('div','gcRule'),latest=latestButton(stream,field);
  rule.append(latest.jump);pane.append(stream,rule,edit);
  let frame=0;
  const refreshJump=()=>{
   if(!frame)frame=requestAnimationFrame(()=>{
    frame=0;latest.update(stream.scrollHeight-stream.clientHeight-stream.scrollTop)
   })
  };
  const size=new ResizeObserver(refreshJump),rows=new MutationObserver(refreshJump);
  size.observe(stream);rows.observe(stream,{childList:true});
  stream.addEventListener('scroll',refreshJump,{passive:true});
  detachJump=()=>{
   size.disconnect();rows.disconnect();stream.removeEventListener('scroll',refreshJump);
   cancelAnimationFrame(frame)
  };
  if(p.unread)link.seen(p);header();update();timeline(true)
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&(recording||preparing))stop();
  if(!document.hidden&&view==='chat'&&person.unread)link.seen(person)
 });
 new MutationObserver(()=>{if(view&&!stage.classList.contains('in-chat'))close()}).observe(stage,{attributes:true,attributeFilter:['class']});
 window.genieProviders??={};
 for(const id of ['telegram','gmail'])window.genieProviders[id]??={
  open:()=>connect(id),paired:()=>!!link.proof(id),request:(op,data)=>link.feed(id,op,data)
 };
 return {contacts,connect,providers:providers.home,providerEntry:providers.entry,open,back,resume:link.resume,async hasSaved(){
  if(window.GenieProviders?.request&&localRead('genie.chat.phoneAI',0)===1)return true;
  try{return !!(await window.geniePeerStorage?.item('contacts'))?.length}catch{return false}
 }}
})();
