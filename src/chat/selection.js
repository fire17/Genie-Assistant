// One selection surface for native long clicks, touch, mouse and keyboards.
window.chatSelection=(()=>{
 Object.assign(lineArt,{
  selPin:'M15 3l6 6-2 1-4 4-1 5-9-9 5-1 4-4zM9 15l-6 6',
  selMute:'M3 3l18 18M5 5c-1 2-1 4-1 6l-2 5h14M9 20q3 3 6 0M9 4q10-3 10 7l2 4',
  selMain:'M3 10l9-7 9 7v9q0 2-2 2h-4v-7H9v7H5q-2 0-2-2Z',
  selAddMain:'M12 21H5q-2 0-2-2v-9l9-7 9 7v2M18 14v8m-4-4h8',
  selHideMain:'M12 21H5q-2 0-2-2v-9l9-7 9 7v3M14 18h8',
  selInherit:'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  selReply:'M10 5l-7 7 7 7v-5q7-1 11 5-1-11-11-10z',
  selForward:'M14 5l7 7-7 7v-5q-7-1-11 5 1-11 11-10z',
  selCopy:'M9 8h10q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V10q0-2 2-2ZM4 16q-2 0-2-2V4q0-2 2-2h10q2 0 2 2v1',
  selDelete:'M3 6h18M9 6V3h6v3M5 6l1 14q0 1 2 1h8q2 0 2-1l1-14M10 10v7m4-7v7',
  selInfo:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 11v6m0-10v.5',
  selSave:'M5 12l5 5L20 6'
 });
 const shade=node('div');shade.id='chatActions';shade.hidden=true;
 shade.setAttribute('role','dialog');shade.setAttribute('aria-modal','true');
 glass.querySelector('.glass-content').append(shade);
 const l=inboxLabel;
 let selected=null,dialogItems=null,returnStep=null,press=null,suppress=null,page=0;
 function stopPress(){if(press)clearTimeout(press.timer);press=null}
 function close(){
  inboxLayout.cancel();resetBatch();finishDrag(false);
  stopPress();if(shade.hidden)return;
  const old=selected;selected=dialogItems=returnStep=null;page=0;shade.hidden=true;shade.replaceChildren();
  old?.element.classList.remove('held');
  if(old?.element.isConnected)old.element.focus({preventScroll:true})
 }
 // Forward/delete dialogs can contain secondary selections after the bar closes.
 function invalidate(chat,ids){
  const affected=s=>s?.chat===chat&&s.post&&ids.has(s.post.id);
  if(affected(selected)||dialogItems?.some(affected)||[...chosen.values()].some(affected))close();
  if(affected(press))stopPress();
  if(affected(drag))finishDrag(false)
 }
 function back(){
  if(inboxLayout.back())return true;
  if(quickReactions.editing)return window.genieEmoji.back();
  if(inboxSwipe.clear())return true;
  if(!bar.hidden){if(section&&!preparing){section='';drawBatch();focusBar()}else cancelBatch();return true}
  if(shade.hidden)return false;
  if(returnStep)returnStep();else if(page&&valid(selected))main(selected);else close();
  return true
 }
 function valid(s){
  if(!s||s.chat.wa&&!window.waChat.live)return false;
  if(!s.post){
   if(active||!s.archive)return false;
   // Feeds and agents publish immutable snapshots. Follow the exact account
   // and member set through a refresh, never a recycled row or list index.
   if(!s.element.isConnected)s.element=[...chatRows.children].find(row=>row.chatArchive?.target===s.archive.target)||s.element;
   const a=s.element.chatArchive;
   if(!s.element.isConnected||a?.target!==s.archive.target||a.here!==s.archive.here||a.source!==s.archive.source||
     s.chat.wa&&(s.element.chatPerson!==s.chat||s.chat.archiveOwner!==window.waChat.archiveOwner))return false;
   s.chat=s.element.chatPerson;
   return true
  }
  if(s.post?.feed==='telegram')return active===s.chat&&s.element.isConnected&&window.chatFeeds.telegramEligible(s.post);
  // A reaction or read-state sync may replace a row while a menu is open.
  // Rebind only to the same item and author, never to a row at its old index.
  if(!s.element.isConnected){
   if(active===s.chat&&s.post.wa){
    const row=[...stream.querySelectorAll('.post')].find(r=>r.chatPost?.id===s.post.id);
    const current=row?.chatPost;
    if(!current||current.mine!==s.post.mine||current.kind!==s.post.kind||current.text!==s.post.text)return false;
    s.post=current;s.element=row.querySelector('.bubble')
   }
  }
  return s.element.isConnected&&(s.post?active===s.chat&&active.posts.includes(s.post):!active)
 }
 function action(id,label,icon,fn,cls=''){
  const el=btn('',cls,fn);el.dataset.act=id;el.setAttribute('aria-label',label);
  if(icon)el.append(iconEl(icon));if(cls!=='selClose')el.append(node('span','',label));
  return el
 }
 const content=p=>p.caption??p.text??'';
 const summary=p=>isVoiceMessage(p)?voiceMessageLabel((p.media||p).seconds,(p.media||p).once):content(p)||p.text||l('תמונה','photo');
 function frame(s,title,info,sub=false){
  page=+sub;returnStep=null;
  const pane=node('div','selPane'),list=node('div','selList'),header=node('div','selHead');
  shade.setAttribute('aria-label',title);
  const description=node('div','selDescription');
  const small=node('small','',info);small.dir='auto';
  description.append(node('strong','',title),small);
  const dismiss=action('cancel',l('סגירה','Close'),'x',close,'selClose');
  header.append(avatar(s.chat),description,dismiss);
  pane.append(header,list);shade.replaceChildren(pane);shade.hidden=false;
  // The first keyboard action must never delete or forward a message.
  dismiss.focus({preventScroll:true});
  return {pane,list,header}
 }
 function repaint(s){
  if(!s.chat.wa)saveChat();
  if(!s.post){makeList();return}
  if(active!==s.chat||!s.element.isConnected)return;
  const pinned=stream.scrollHeight-stream.scrollTop-stream.clientHeight<8;
  const row=s.element.closest('.post');
  if(row)row.replaceWith(addPost(s.post,document.createDocumentFragment(),true));
  if(s.post.album)window.groupAlbums(stream);
  if(pinned)stream.scrollTop=stream.scrollHeight
 }
 async function apply(s,op,params={}){
  if(!valid(s)){notice(l('הפריט השתנה. יש לבחור אותו שוב','The item changed. Select it again.'));return false}
  if(!s.chat.wa)return true;
  const result=await window.waChat.action(s.chat,op,{...params,...(s.post?{id:s.post.id}:{})});
  if(result.error){
   if(result.error!=='cancelled')notice(result.error==='offline'?l('אין כרגע חיבור ל־WhatsApp','WhatsApp is offline.'):l('הפעולה לא הושלמה ב־WhatsApp','WhatsApp couldn’t complete the action.'));
   return false
  }
  if(result.cached===false)notice(l('הפעולה הושלמה. העדכון המקומי ממתין לסנכרון','Done. Waiting for the local copy to sync.'));
  return true
 }
 function reactionIntent(s,emoji){
  if(!s?.chat?.wa||!valid(s)||!emoji)return;
  const old=s.post.ownReaction,text=old===emoji||emoji===window.genieEmoji.canonical(old)?'':emoji;
  return {op:'react',jid:s.chat.jid,id:s.post.id,text}
 }
 async function reaction(s,emoji){
  close();if(!emoji||!valid(s))return;
  const p=s.post,old=p.ownReaction,next=old===emoji||emoji===window.genieEmoji.canonical(old)?'':emoji;
  if(p.feed==='telegram'){
   if(await window.chatFeeds.telegramReact(p,next)&&next)window.genieEmoji.recordReaction(next);
   return
  }
  if(!await apply(s,'react',{text:next}))return;
  if(next&&active===s.chat&&(!s.chat.wa||window.waChat.live))window.genieEmoji.recordReaction(next);
  const reactions=(p.reactions||[]).map(r=>({...r}));
  const before=reactions.find(r=>r.emoji===old);if(before)before.count--;
  if(next){
   const item=reactions.find(r=>r.emoji===next);
   if(item)item.count++;else reactions.push({emoji:next,count:1})
  }
  p.ownReaction=next;p.reactions=reactions.filter(r=>r.count>0);repaint(s)
 }
 async function copy(s,text=content(s.post)){
  close();
  try{await navigator.clipboard.writeText(text);notice(l('הטקסט הועתק','Text copied'))}
  catch{
   const input=node('textarea');input.value=text;input.style.cssText='position:fixed;opacity:0;top:0';
   glass.append(input);input.select();let ok=false;try{ok=document.execCommand('copy')}catch{}
   input.remove();notice(ok?l('הטקסט הועתק','Text copied'):l('לא ניתן להעתיק כרגע','Couldn’t copy the text.'))
  }
 }
 function edit(s){
  const {list}=frame(s,l('עריכת הודעה','Edit message'),s.chat.name,true);
  const field=node('textarea','selEdit');field.setAttribute('aria-label',shade.getAttribute('aria-label'));field.maxLength=draft.maxLength;field.dir='auto';field.value=content(s.post);
  const save=action('save',l('שמירה','Save'),'selSave',async()=>{
   const text=field.value.trim();if(!text||text===content(s.post)||!valid(s))return;
   save.disabled=true;
   if(!await apply(s,'revise',{text})){save.disabled=false;return}
   if(selected===s)close();s.post.text=text;s.post.edited=true;repaint(s)
  },'selPrimary');
  if(s.chat.wa)bindWhatsAppTap?.(save,()=>valid(s)&&{op:'revise',jid:s.chat.jid,id:s.post.id,text:field.value.trim()});
  save.disabled=true;
  field.oninput=()=>save.disabled=!field.value.trim()||field.value.trim()===content(s.post);
  list.append(field,save);field.focus({preventScroll:true});field.setSelectionRange(field.value.length,field.value.length)
 }
 function remove(s){
  const {list}=frame(s,l('מחיקת הודעה','Delete message'),summary(s.post),true);
  list.append(action('hide',l('הסרה אצלי בג׳יני','Remove for me in Genie'),'selDelete',async()=>{
   close();await processBatch([s],'hide',true)
  },'selDanger'));
  if(s.chat.wa&&s.post.mine&&!['deleted','once','masked','ephemeral','unavailable'].includes(s.post.kind)){
   list.append(action('revoke',l('מחיקה אצל כולם','Delete for everyone'),'selDelete',async()=>{
    close();if(!await apply(s,'revoke'))return;
    Object.assign(s.post,{text:l('הודעה זו נמחקה','This message was deleted'),kind:'deleted',caption:null,edited:false,reactions:[],star:false,reply:''});repaint(s)
   },'selDanger'))
  }
  list.append(action('return',l('ביטול','Cancel'),'x',()=>main(s)))
 }
 function mediaLabel(p){
  if(!p.wa||!p.thumbRev||protectedPost(p))return '';
  return ({photo:l('תמונה','photo'),video:l('סרטון','video'),audio:p.fileAudio?l('קובץ שמע','audio file'):l('הודעה קולית','voice message'),sticker:l('מדבקה','sticker'),file:p.canSave&&p.canForward!==false?l('מסמך','document'):''})[p.kind]||''
 }
 let forwardPending=false;
 function mixedItems(values){
  return values.length>1&&values.some(p=>mediaLabel(p))&&values.every(p=>
   p.wa&&!protectedPost(p)&&(mediaLabel(p)||p.kind==='text'&&p.textRev&&p.text))
 }
 function forwardResult(s,rows,result){
  const uncertain=['uncertain','connection','timeout'].includes(result.error);
  const known=Number.isInteger(result.sent)&&Number.isInteger(result.failed);
  const count=known?result.sent:0;
  const headline=known?l('הועברו '+count+' מתוך '+rows.length,'Forwarded '+count+' of '+rows.length):uncertain?l('מצב ההעברה לא ידוע','Forwarding status unknown'):l('ההודעות לא הועברו','Messages weren’t forwarded');
  const info=uncertain?l('יש לבדוק את השיחה לפני ניסיון נוסף','Check the chat before trying again.'):result.error==='changed'?l('הבחירה השתנתה','Selection changed'):result.error==='reviewSize'?l('יש לבחור פחות הודעות בכל העברה','Select fewer messages at a time.'):l('לא בוצע ניסיון חוזר','No retry was attempted.');
  if(selected!==s||shade.hidden)return notice(headline+' · '+info);
  const {list}=frame(s,headline,info);
  if(known){
   for(const [i,row] of rows.entries()){
    const failed=i+1===result.failed;
    const status=i<count?l('נשלח','Sent'):failed?(uncertain?l('אישור המסירה לא התקבל','Delivery unconfirmed'):l('ההעברה נכשלה','Forwarding failed')):l('לא נשלח','Not sent');
    const el=node('div','selText',(i+1)+'. '+row+' · '+status);
    el.dataset.forwardState=i<count?'sent':failed?(uncertain?'uncertain':'failed'):'skipped';
    list.append(el)
   }
  }
  list.append(action('done',l('סיום','Done'),'x',close,'selPrimary'))
 }
 function forward(s,text=content(s.post),items=[s],resume){
  const values=items.map(x=>x.post),mixed=mixedItems(values);
  const labels=values.map(p=>mediaLabel(p)||l('טקסט','Text'));
  const label=mixed?l(items.length+' הודעות',items.length+' messages'):items.length===1&&mediaLabel(s.post);
  const original=mixed?{before:s.chat.jid,forwardItems:values.map(p=>({id:p.id,revision:p.textRev||p.thumbRev}))}:
   label&&{before:s.chat.jid,id:s.post.id,revision:s.post.thumbRev};
  const {list}=frame(s,label?l('העברת '+label,'Forward '+label):l('העברת טקסט','Forward text'),summary(s.post),true);
  const field=node('input','selQuery');field.placeholder=l('חיפוש שיחה','Search chats');field.type='search';field.dir='auto';
  field.setAttribute('aria-label',field.placeholder);field.value=resume?.query||'';
  const choices=node('div','selChoices');list.append(field,choices);
  const source=s.chat.wa?window.waChat.rows:chats;
  field.oninput=()=>{
   choices.replaceChildren();
   for(const recipient of source.filter(t=>t.name.toLowerCase().includes(field.value.trim().toLowerCase()))){
    const option=btn('','selPerson',()=>{
     const state={query:field.value,top:list.scrollTop,recipient};
     const {list:review}=frame(s,l('העברה אל ','Forward to ')+recipient.name,label||l('הטקסט בלבד','Text only'),true);
     const restore=()=>{
      if(!items.every(valid)){close();return notice(l('הבחירה השתנתה','Selection changed'))}
      forward(s,text,items,state)
     };
     const previous=action('return',l('חזרה','Back'),null,restore);
     returnStep=restore;
     const preview=node('div','selText',mixed?values.map((p,i)=>{
      const detail=p.kind==='text'?p.text:[p.filename,p.caption].filter(Boolean).join(' · ');
      return (i+1)+'. '+labels[i]+(detail?' · '+detail:'')
     }).join('\n'):label?[s.post.filename,s.post.caption].filter(Boolean).join(' · ')||s.post.text||label:text);
     preview.dir='auto';
     const confirm=action('submit',l('העברה','Forward'),'selForward',async()=>{
      if(!items.every(valid)||label&&(!recipient.wa||(mixed?items.some(({post},i)=>{
       const ref=original.forwardItems[i];
       return post.id!==ref.id||(post.textRev||post.thumbRev)!==ref.revision||post.text!==values[i].text
      }):s.post.thumbRev!==original.revision))){close();return notice(l('הבחירה השתנתה','Selection changed'))}
      if(label&&forwardPending)return notice(l('העברה כבר מתבצעת','Forwarding is in progress.'));
      confirm.disabled=previous.disabled=true;returnStep=null;page=0;
      if(label){
       confirm.querySelector('span:last-child').textContent=l('בהעברה…','Forwarding…');
       forwardPending=true;
       let result;
       try{result=await window.waChat.action(recipient,'forwardMedia',original)}
       finally{forwardPending=false}
       if(mixed&&result.error&&result.error!=='cancelled')return forwardResult(s,labels,result);
       if(selected===s&&confirm.isConnected)close();
       if(!result.error)return notice(result.cached===false?l('הועבר, העותק המקומי לא נשמר','Forwarded. Couldn’t save a local copy.'):mixed?l('הועברו '+items.length+' הודעות','Forwarded '+items.length+' messages'):l('ההודעה הועברה','Message forwarded'));
       if(result.error==='cancelled')return;
       if(['uncertain','connection','timeout'].includes(result.error))return notice(l('מצב ההעברה לא ידוע. יש לבדוק את השיחה לפני ניסיון נוסף','Forwarding status unknown. Check the chat before trying again.'));
       if(result.error==='changed')return notice(l('הבחירה השתנתה. יש לבחור שוב','Selection changed. Select again.'));
       if(result.error==='expired')return notice(l('תוקף המדיה פג. אפשר לבקש אותה מחדש','Media expired. Request it again.'));
       return notice(l('לא ניתן להעביר את המדיה כעת','Couldn’t forward the media.'))
      }
      if(recipient.wa){
       const result=await window.waChat.action(recipient,'send',{text,flag:true});
       if(!confirm.isConnected)return;
       if(result.error){
        confirm.disabled=previous.disabled=false;returnStep=restore;page=1;
        if(result.error!=='cancelled')notice(l('ההעברה נכשלה','Forwarding failed'));return
       }
      }else{
       const p={text,at:Date.now(),mine:true,local:true};recipient.posts.push(p);
       if(active===recipient)addPost(p);
       saveChat()
      }
      close();notice(l('הטקסט הועבר','Text forwarded'))
     },'selPrimary');
     if(recipient.wa)bindWhatsAppTap?.(confirm,()=>items.every(valid)&&
      (label?{op:'forwardMedia',jid:recipient.jid,...original}:{op:'send',jid:recipient.jid,text,flag:true}));
     review.append(preview,confirm,previous)
    });
    const name=node('span','',recipient.name);name.dir='auto';
    option.append(avatar(recipient),name);choices.append(option);
    if(resume?.recipient===recipient)option.focus({preventScroll:true})
   }
   if(!choices.children.length)choices.append(node('div','selText',l('לא נמצאו שיחות ברשימה','No chats found')))
  };
  field.oninput();
  if(resume){list.scrollTop=resume.top;resume=null}
 }
 REACTION_ROSTER
 function info(s){
  const p=s.post;
  const {list}=frame(s,l('פרטי הודעה','Message info'),s.chat.name,true);
  const details=[p.mine?l('נשלחה על ידך','Sent by you'):p.sender||s.chat.name,new Date(p.at).toLocaleString(l('he-IL','en-US'))];
  if(p.edited)details.push(l('נערכה','Edited'));
  if(p.star)details.push(l('מסומנת בכוכב','Starred'));
  if(p.reactions?.length)details.push(p.reactions.map(r=>r.emoji+' × '+r.count).join('   '));
  list.append(node('div','selText',details.join('\n')));window.waReceipts.describe(list,p,!!s.chat.group);
  if(!protectedPost(p))window.waReceipts.options(list,s,valid,action);
  if(p.wa&&!p.mine&&p.kind==='text'&&!p.quickReplies&&!p.edited&&!p.linkPreview&&!p.mentions&&p.hasPeer!==false){
   const reload=action('refreshButtons',inboxLabel('טעינה מחדש של כפתורי התשובה','Reload reply buttons'),'restore',async()=>{
    if(reload.disabled||!valid(s)||s.post.quickReplies||s.post.edited)return;
    reload.disabled=true;
    const result=await window.waChat.action(s.chat,'refreshButtons',{id:p.id});
    if(!reload.isConnected||active!==s.chat)return;
    if(result.requested){
     close();
     notice(inboxLabel('ההודעה המקורית התבקשה מ־WhatsApp','Requested the original message from WhatsApp.'))
    }else{
     reload.disabled=false;
     notice(inboxLabel('לא ניתן לרענן את ההודעה','Couldn’t refresh this message.'))
    }
   });
   reload.dataset.waRefresh=p.id;reload.dataset.waChat=s.chat.jid;
   list.append(reload)
  }
  list.append(action('return',l('חזרה','Back'),null,()=>main(s)))
 }
 // The normal header stays in layout. Selection only replaces its contents visually.
 const bar=node('div');bar.id='pickBar';bar.hidden=true;bar.setAttribute('role','toolbar');
 const chosen=new Map();
 const token=p=>p.wa?p.id:p;
 const keyOf=s=>s.post?token(s.post):s.archive.id;
 let head=null,section='';
 const mark=(s,on)=>{
  const el=s.post?s.element.closest('.post'):s.element;
  el?.classList.toggle('picked',on);
  if(on)s.element.setAttribute('aria-pressed','true');
  else s.element.removeAttribute('aria-pressed')
 };
 // A fast horizontal swipe can suppress Chrome's next compatibility
 // click. Claim only a separate stationary tap on the same control and
 // same action. Keyboard and mouse activation keep their native handlers.
 function afterSwipeTap(button,activate,token=()=>button){
  let start=null;
  button.addEventListener('touchstart',e=>{
   start=e.touches.length===1&&!button.disabled?{point:e.touches[0],token:token()}:null
  },{passive:true});
  button.addEventListener('touchcancel',()=>{start=null});
  const moved=(a,b)=>!b||a.identifier!==b.identifier||Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)>10;
  button.addEventListener('touchmove',e=>{
   if(start&&(e.touches.length!==1||moved(start.point,e.touches[0])))start=null
  },{passive:true});
  button.addEventListener('touchend',e=>{
   const a=start,b=e.changedTouches[0];start=null;
   if(!e.cancelable||!a||e.touches.length||!button.isConnected||button.disabled||moved(a.point,b))return;
   e.preventDefault();
   if(a.token===token()&&button.contains(document.elementFromPoint(b.clientX,b.clientY)))activate()
  },{passive:false})
 }
 let preparing=null;
 function stopWork(){
  preparing?.controller.abort();preparing=null
 }
 function workAllowed(p){
  if(!active?.wa||!p.wa||p.jid!==active.jid||!p.id||p.direct||p.once||p.viewOnce||p.ephemeral||
     p.expired||p.deleted||active.hiddenHere?.has(p.id))return false;
  if(p.kind==='text')return !!p.text?.trim();
  return !!p.thumbRev&&(p.kind==='photo'||p.kind==='video'||p.kind==='audio'&&p.fileAudio===true)
 }
 function isWorkSelection(posts,signal){
  if(!preparing||preparing.posts!==posts||preparing.controller.signal!==signal||posts.length!==chosen.size)return false;
  return posts.every(p=>{
   const s=chosen.get(p.id);
   return valid(s)&&workAllowed(s.post)&&s.post.kind===p.kind&&s.post.text===p.text&&
    s.post.caption===p.caption&&s.post.thumbRev===p.thumbRev&&s.post.textRev===p.textRev
  })
 }
 async function startWork(items){
  if(preparing)return;
  const posts=items.map(({post:{id,jid,kind,text,caption,textRev,thumbRev}})=>({id,jid,kind,text,caption,textRev,thumbRev}));
  const job=preparing={posts,controller:new AbortController()};
  drawBatch();
  let opened=false;
  try{opened=await window.waChat.workOn(active,posts,job.controller.signal)}catch{}
  if(preparing!==job)return;
  preparing=null;
  if(opened)return resetBatch();
  drawBatch();
  notice(inboxLabel('לא ניתן לפתוח את הבחירה. יש לבדוק שההודעות והקבצים זמינים.','Couldn’t open the selection. Check that the messages and files are available.'))
 }
 function resetBatch(){
  stopWork();
  quickReactions.stop();
  for(const s of chosen.values())mark(s,false);
  chosen.clear();bar.hidden=true;bar.replaceChildren();section='';
  head?.classList.remove('picking');head=null;
  glass.removeAttribute('data-picking')
 }
 function focusBar(){bar.querySelector('[data-act=cancel]')?.focus({preventScroll:true})}
 function cancelBatch(){
  const first=chosen.values().next().value;
  resetBatch();
  if(valid(first))first.element.focus({preventScroll:true})
 }
 function main(s){
  const items=dialogItems||[s];
  close();
  if(!items.every(valid))return;
  for(const item of items){chosen.set(keyOf(item),item);mark(item,true)}
  drawBatch();focusBar()
 }
 function ensure(items){
  if(items.length&&items.length===chosen.size&&items.every(valid))return true;
  resetBatch();notice(l('הבחירה השתנתה','Selection changed'));return false
 }
 QUICK_REACTIONS
 function drawBatch(keepFocus=false){
  const focused=bar.contains(document.activeElement)?document.activeElement:null;
  renderBatch();
  if(!focused||bar.hidden)return;
  // A sync may replace the selected row while a keyboard user is choosing
  // an action. A changed label, pressed state or emoji is a different action.
  const same=keepFocus&&[...bar.querySelectorAll('button')].find(b=>b.isEqualNode(focused));
  if(same)same.focus({preventScroll:true});else focusBar()
 }
 function renderBatch(){
  if(!chosen.size){resetBatch();return}
  const items=[...chosen.values()].some(s=>s.post?.feed==='telegram')?
   [...chosen.values()].sort((a,b)=>a.post.at-b.post.at):active?active.posts.filter(p=>chosen.has(token(p))).map(p=>chosen.get(token(p))):[...chosen.values()];
  if(!ensure(items))return;
  const s=items[0],single=items.length===1,p=s.post,values=items.map(s=>s.post);
  const next=glass.querySelector(p?'#room .roomHead':'#inbox .titlebar');
  if(head!==next){head?.classList.remove('picking');head=next;head.append(bar)}
  bar.hidden=false;head.classList.add('picking');glass.dataset.picking=p?'posts':'chats';
  const count=node('strong','',String(chosen.size));count.setAttribute('aria-live','polite');
  count.setAttribute('aria-label',chosen.size+(p?l(' הודעות נבחרו',single?' message selected':' messages selected'):l(' שיחות נבחרו',single?' chat selected':' chats selected')));
  bar.setAttribute('aria-label',p?l('פעולות על הודעות','Message actions'):l('פעולות על שיחות','Chat actions'));
  function tool(op,title,icon,fn,checked=false){
   const b=action(op,title,icon,()=>{if(ensure(items))fn()},'selClose');
   b.title=title;if(checked)b.setAttribute('aria-pressed','true');bar.append(b)
  }
  const cancel=action('cancel',l('ביטול בחירה','Cancel selection'),'x',cancelBatch,'selClose');
  afterSwipeTap(cancel,cancelBatch);
  bar.replaceChildren(cancel,count);
  if(preparing){
   quickReactions.stop();
   const status=node('span','',inboxLabel('הכנת טיוטה לסוכן…','Preparing agent draft…'));
   status.setAttribute('role','status');bar.append(status);return
  }
  if(!p){
   const batch=(op,title,undo,icon,cmd,prop)=>{
    const on=items.every(x=>!!x.chat[prop]);
    tool(op,on?undo:title,icon,()=>changeChats(items,cmd,prop,!on),on);
    if(!items.every(x=>x.chat.wa||chats.includes(x.chat))){
     bar.lastChild.disabled=true;
     bar.lastChild.title=l('לא זמין לכל השיחות שנבחרו','Unavailable for this selection')
    }
   };
   if(single)tool('incognito',l('פתיחה במצב פרטי','Open incognito'),'incognito',()=>{
    resetBatch();receiptPrivacy.open(s.chat)
   });
   batch('pin',l('הצמדה','Pin'),l('ביטול הצמדה','Unpin'),'selPin','pin','pinned');
   batch('mute',l('השתקה','Mute'),l('ביטול השתקה','Unmute'),'selMute','chatmute','muted');
   const flag=!s.archive.here,wa=items.every(item=>item.chat.wa);
   const options=()=>archiveOptions(items,flag,wa);
   if(flag){
    const routes=mainRoutes(items),merged=single&&routes.length>1;
    const show=routes.some(t=>!t.visible);
    tool('main',merged?l('הצגה בראשי לפי מקור','Main visibility by source'):mainLabel(show),
     merged?'selMain':show?'selAddMain':'selHideMain',
     merged?()=>archiveOptions(items,flag,wa,true):()=>setMain(items,routes,show))
   }
   tool('archive',wa?flag?l('אפשרויות העברה לארכיון','Archive options'):l('אפשרויות הוצאה מהארכיון','Unarchive options'):
    inboxArchive.localLabel(flag),flag?'archive':'restore',wa?options:()=>localArchive(items,flag),!flag);
   if(!receiptPrivacy.protectedMode())batch('seen',l('סימון כלא נקרא','Mark as unread'),l('סימון כנקרא','Mark as read'),'seen','seen','unread');
   batch('fav',l('הוספה למועדפים','Add to favorites'),l('הסרה מהמועדפים','Remove from favorites'),'star','fav','fav');
   tool('more',l('פעולות נוספות','More actions'),'more',()=>archiveOptions(items,flag,wa,true))
   return
  }
  const canReact=single&&!p.readOnly&&!protectedPost(p)&&p.hasPeer!==false;
  const canText=values.every(x=>content(x)&&!protectedPost(x));
  const combined=canText?values.map(content).join('\n'):'';
  function enter(fn){resetBatch();selected=s;dialogItems=items;fn()}
  if(canReact&&section==='react'){quickReactions.draw(s,count);return}
  if(!canReact||section||!quickReactions.containsSelection(s))quickReactions.stop();
  else quickReactions.rebind();
  if(values.some(v=>v.feed==='telegram')){
   if(canReact){
    tool('quick',l('תגובה מהירה','Quick reaction'),'smile',()=>{section='react';drawBatch()});
    tool('reply',l('תשובה','Reply'),'selReply',()=>{resetBatch();replyTo(s)})
   }
   if(canText)tool('copy',l('העתקה','Copy'),'selCopy',()=>{resetBatch();copy(s,combined)});
   return
  }
  if((!single||section==='more')&&window.GenieProviders?.request&&window.agentPeer?.openWork&&values.every(workAllowed)){
   const title=inboxLabel('עבודה עם סוכן','Work on this');
   tool('work',title,'agents',()=>startWork(items));
   bar.lastChild.append(node('span','',title))
  }
  if(single&&section==='more'){
   if(canReact)tool('react',l('תגובה באימוג׳י','React with emoji'),'smile',()=>{section='react';drawBatch()});
   if(p.mine&&canText&&(!p.wa||p.kind==='text'&&Date.now()-p.at<900000))
    tool('edit',l('עריכה','Edit'),'write',()=>enter(()=>edit(s)));
   tool('info',l('פרטי הודעה','Message info'),'selInfo',()=>enter(()=>info(s)));
   tool('less',l('חזרה לפעולות','Back to actions'),'next',()=>{section='';drawBatch()});return
  }
  if(canReact)tool('quick',l('תגובה מהירה','Quick reaction'),'smile',()=>{section='react';drawBatch()});
  if(canReact)tool('reply',l('תשובה','Reply'),'selReply',()=>{resetBatch();replyTo(s)});
  if(values.every(x=>!protectedPost(x)&&x.hasPeer!==false)){
   const star=values.every(x=>x.star);
   tool('star',star?l('הסרת כוכב','Unstar'):l('סימון בכוכב','Star'),'star',()=>processBatch(items,'star',!star),star)
  }
  tool('delete',l('מחיקה','Delete'),'selDelete',()=>enter(()=>{
   if(single)return remove(s);
   const {list}=frame(s,l('הסרה אצלי בג׳יני','Remove for me in Genie'),l(items.length+' הודעות יוסרו רק מהתצוגה שלך',items.length+' messages will be removed only from your view.'),true);
   list.append(action('confirmHide',l('הסרה אצלי','Remove for me'),'selDelete',()=>{close();processBatch(items,'hide',true)},'selDanger'),
    action('cancelHide',l('ביטול','Cancel'),'x',close))
  }));
  if(canText)tool('copy',l('העתקה','Copy'),'selCopy',()=>{resetBatch();copy(s,combined)});
  const media=single?mediaLabel(p):mixedItems(values)&&l('הודעות','messages');
  if(media||canText&&!values.some(x=>mediaLabel(x)))tool('forward',media?l('העברת '+media,'Forward '+media):single?l('העברת טקסט','Forward text'):l('העברת טקסט כהודעה אחת','Forward as one text message'),'selForward',()=>enter(()=>forward(s,combined,items)));
  if(single)tool('more',l('פעולות נוספות','More actions'),'more',()=>{section='more';drawBatch()})
 }
 function localArchive(items,flag){
  if(!items.every(valid)){close();return inboxArchive.changed()}
  if(!inboxArchive.write(items.map(item=>item.archive),flag))return;
  close();makeList();focusInbox();inboxArchive.report(flag)
 }
 const mainLabel=show=>show?l('הצגה בראשי','Show on Main'):l('הסתרה מהראשי','Hide from Main');
 // Use the exact visible routes selected in the inbox, never a contact name
 // or a fresh lookup that might silently add a newly linked conversation.
 function mainRoutes(items){
  return items.flatMap(({element})=>{
   const routes=element.chatArchive.mainMembers||[element.chatPerson];
   return routes.map(t=>({t,id:inboxMain.key(t),visible:inboxMain.visible(t),rule:inboxMain.override(t)}))
  })
 }
 function setMain(items,routes,flag){
  if(!items.every(valid)){close();return inboxArchive.changed()}
  const current=new Map(mainRoutes(items).map(r=>[r.id,r]));
  const targets=[];
  for(const route of routes){
   const now=current.get(route.id);
   if(!now||now.rule!==route.rule||now.visible!==route.visible){close();return inboxArchive.changed()}
   // A mixed selection should not pin already-visible inherited members.
   if(flag===undefined?now.rule!==undefined:now.visible!==flag)targets.push(now.t)
  }
  if(!targets.length||!inboxMain.setRows(targets,flag))return;
  close();makeList();focusInbox();
  notice(flag===undefined?l('הגדרת המקור הוחזרה','Source default restored'):
    flag?l('נוסף לראשי','Added to Main'):l('הוסתר מהראשי','Hidden from Main'))
 }
 function mainOptions(list,items){
  const routes=mainRoutes(items),single=items.length===1;
  function draw(targets){
   const show=targets.some(r=>!r.visible),id=show?'mainShow':'mainHide';
   const line=node('div','selMainRow'),first=targets[0],source=inboxMain.source(first.t);
   const toggle=action(id,mainLabel(show),show?'selAddMain':'selHideMain',()=>setMain(items,targets,show));
   let suffix='';
   if(single){
    toggle.dataset.source=source;
    if(routes.length>1){
     const mark=window.chatFeeds.icon(source);
     const title=mark.getAttribute('aria-label');
     const scope=node('div','selMainSource');scope.append(mark,node('bdi','',title));
     line.append(scope);
     suffix=' · '+title;
     toggle.setAttribute('aria-label',mainLabel(show)+suffix)
    }
   }
   line.append(toggle);
   if(targets.some(r=>r.rule!==undefined)){
    const reset=action('mainReset',l('חזרה להגדרת המקור','Use source default')+suffix,'selInherit',
     ()=>setMain(items,targets,undefined),'selClose');
    if(single)reset.dataset.source=source;
    reset.title=reset.getAttribute('aria-label');
    line.append(reset)
   }
   list.append(line)
  }
  if(single)for(const route of routes)draw([route]);
  else draw(routes);
  list.append(node('div','archiveNote mainNote',l('שיחות שמוסתרות מהראשי עדיין מופיעות בלשונית המקור. שיחות בארכיון מוסתרות משתי התצוגות בג׳יני.',
   'Chats hidden from Main stay in their source tab. Archived chats are hidden from both views in Genie.')))
 }
 function archiveOptions(items,flag,wa,more=false){
  const s=items[0],single=items.length===1,states=items.map(x=>x.archive);
  resetBatch();selected=s;dialogItems=items;
  const title=single?s.chat.name:l(items.length+' שיחות',items.length+' chats');
  const status=single&&s.archive.scope?{
   genie:l('בארכיון ג׳יני בלבד','Archived in Genie only'),
   both:l('בארכיון ג׳יני ו־WhatsApp','Archived in Genie and WhatsApp'),
   whatsapp:l('בארכיון WhatsApp','Archived in WhatsApp')
  }[s.archive.scope]:more?l('פעולות על שיחות','Chat actions'):l('אפשרויות ארכיון','Archive options');
  const {list,pane}=frame(s,title,status,true);
  pane.classList.add('archivePane');
  if(more&&single)list.append(action('incognito',l('פתיחה במצב פרטי','Open incognito'),'incognito',()=>{
   if(!valid(s))return close();
   close();receiptPrivacy.open(s.chat)
  }));
  if(more&&flag)mainOptions(list,items);
  if(more)inboxLayout.options(items,(id,label,icon,run)=>{
   list.append(action(id,label,icon,()=>{
    if(!items.every(valid)){close();return inboxArchive.changed()}
    close();run()
   }))
  });
  list.append(action('archiveLocal',inboxArchive.localLabel(flag),flag?'archive':'restore',()=>localArchive(items,flag),'selPrimary'));
  const note=wa?l('הבחירה בג׳יני בלבד לא תשנה את WhatsApp.','Genie only leaves WhatsApp unchanged.'):
   l('השינוי נשמר במכשיר הזה בלבד. אין שינוי במקור.','Saved on this device. Original conversations stay unchanged.');
  list.append(node('div','archiveNote',note));
  if(!wa)return;
  const update=(id,label,on)=>{
   const pinned=on&&items.some(item=>item.chat.pinned);
   const button=action(id,label,on?'archive':'restore',()=>{
    if(!items.every(valid)||on&&!pinned&&items.some(item=>item.chat.pinned)){close();return inboxArchive.changed()}
    close();inboxArchive.both(states,on)
   });
   list.append(button);
   if(pinned)list.append(node('div','archiveNote',l('העברה לארכיון ב־WhatsApp תסיר גם הצמדה.','Archiving in WhatsApp also unpins the chat.')))
  };
  if(states.some(a=>a.source!==flag)){
   update('archiveBoth',flag?l('העברה בג׳יני וב־WhatsApp','Archive in Genie and WhatsApp'):l('החזרה בג׳יני וב־WhatsApp','Restore in Genie and WhatsApp'),flag)
  }else{
   // Already in different places. Either change Genie alone (above),
   // or bring WhatsApp into agreement with the current Genie state.
   update('archiveBoth',flag?l('הוצאה גם מארכיון WhatsApp','Also unarchive in WhatsApp'):l('העברה גם לארכיון WhatsApp','Also archive in WhatsApp'),!flag)
  }
 }
 async function changeChats(items,op,prop,flag){
  resetBatch();
  let done=0;
  for(const s of items){
   if(!valid(s)||!await apply(s,op,{flag}))break;
   s.chat[prop]=prop==='unread'?Number(flag):flag;
   done++
  }
  if(!items[0].chat.wa||items.some(x=>!x.chat.wa))saveChat();
  makeList();
  if(done!==items.length)notice(l('עודכנו '+done+' מתוך '+items.length,'Updated '+done+' of '+items.length))
 }
 function pick(s){
  if(!valid(s))return;
  stopWork();
  quickReactions.stop();
  section='';
  const key=keyOf(s);
  if(chosen.has(key))chosen.delete(key);else chosen.set(key,s);
  mark(s,chosen.has(key));drawBatch()
 }
 const track=new MutationObserver(()=>{
  if(!chosen.size)return;
  const before=chosen.size;
  for(const [k,s] of chosen){
   if(!valid(s)){mark(s,false);chosen.delete(k)}
   else mark(s,true)
  }
  drawBatch(chosen.size===before)
 });
 for(const list of [stream,chatRows])track.observe(list,{childList:true});
 // Local-only hides. Keep linked IDs, never snapshots of hidden WhatsApp text
 // or media. A restore comes directly from the account's current thread.
 const undoBar=node('div','selUndo'),undoText=node('span');
 const undoButton=btn('','',restoreHidden);
 undoButton.dataset.act='undoHide';
 undoBar.id='localHideUndo';undoBar.hidden=true;undoText.setAttribute('role','status');
 undoBar.append(undoText,undoButton,action('dismissUndo',l('סגירה','Close'),'x',clearUndo,'selClose'));
 by('composeArea').append(undoBar);
 let undo=null,undoTimer,roomGeneration=0;
 function clearUndo(){
  clearTimeout(undoTimer);undo=null;undoBar.hidden=true
 }
 function expireUndo(){
  clearTimeout(undoTimer);
  if(undo&&!undo.pending&&!undoBar.contains(document.activeElement))undoTimer=setTimeout(clearUndo,8000)
 }
 undoBar.onfocusin=()=>clearTimeout(undoTimer);
 undoBar.onfocusout=()=>queueMicrotask(expireUndo);
 function offerUndo(chat,rows,total,failed=false){
  if(!rows.length||active!==chat)return;
  const partial=total!==rows.length;
  if(undo?.chat===chat&&!undo.pending)rows=undo.rows.concat(rows);
  undo={chat,rows};
  undoText.textContent=failed?l('השחזור לא הושלם','Couldn’t finish restoring messages'):partial?l('הוסרו חלק מההודעות בג׳יני','Some messages were removed from Genie'):rows.length===1?l('ההודעה הוסרה מג׳יני','Message removed from Genie'):l(rows.length+' הודעות הוסרו מג׳יני',rows.length+' messages removed from Genie');
  undoButton.textContent=failed?l('לנסות שוב','Retry'):l('ביטול','Undo');
  undoButton.setAttribute('aria-label',failed?l('לנסות שוב','Retry'):l('ביטול ההסרה','Undo removal'));
  undoBar.lastElementChild.setAttribute('aria-label',l('סגירה','Dismiss'));
  undoButton.disabled=undoBar.lastElementChild.disabled=false;undoBar.hidden=false;expireUndo()
 }
 function restoreRow(chat,post,index){
  let list=chat.posts;
  if(list.some(p=>token(p)===token(post)))return;
  if(chat.wa){
   list=chat.posts=list.slice();
   // SQL orders by (timestamp, id), including multiple rows in one second.
   index=list.findIndex(p=>p.at>post.at||p.at===post.at&&p.id>post.id);
   if(index<0)index=list.length
  }
  list.splice(index,0,post);
  const after=chat.wa?list:roomTimeline(chat);
  const next=after[after.indexOf(post)+1];
  for(const box of stream.querySelectorAll('.mediaAlbum'))box.replaceWith(...box.querySelectorAll('.post'));
  const anchor=next&&[...stream.children].find(el=>next.callEvent?el.dataset.event===String(next.index):el.chatPost===next);
  const row=addPost(post,document.createDocumentFragment(),true);
  const divider=anchor?.previousElementSibling;
  if(divider?.classList.contains('day')&&row.dataset.date!==anchor.dataset.date)stream.insertBefore(row,divider);
  else stream.insertBefore(row,anchor||stream.querySelector('.waNextPage'));
  const prev=row.previousElementSibling;
  if(!prev?.classList.contains('day')&&prev?.dataset.date!==row.dataset.date)row.before(node('div','day',row.dataset.date));
  window.groupAlbums(stream)
 }
 async function restoreHidden(){
  const job=undo;if(!job||job.pending||active!==job.chat)return;
  job.pending=true;clearTimeout(undoTimer);undoButton.disabled=undoBar.lastElementChild.disabled=true;
  undoText.textContent=l('השחזור מתבצע…','Restoring…');
  const {chat,rows}=job;
  const failed=[];
  // Local positions were captured as each item was removed, so invert the
  // order. Never leave this thread to reopen it and lose a live draft.
  for(const item of rows.slice().reverse()){
   if(job!==undo||active!==chat)break;
   let post=item.post;
   if(chat.wa){
    if(!window.waChat.live||!chat.hiddenHere?.has(item.id))continue;
    const r=await window.waChat.action(chat,'hide',{id:item.id,flag:false});
    if(job!==undo||active!==chat)return;
    if(r.error||r.restored?.id!==item.id){failed.unshift(item);continue}
    post={...r.restored,wa:true,jid:chat.jid}
   }
   const pinned=stream.scrollHeight-stream.scrollTop-stream.clientHeight<24;
   restoreRow(chat,post,item.index);
   if(pinned)stream.scrollTop=stream.scrollHeight
  }
  if(job!==undo)return;
  clearUndo();
  if(!chat.wa)saveChat();
  if(failed.length)offerUndo(chat,failed,rows.length,true)
 }
 async function processBatch(items,op,flag){
  resetBatch();
  if(op==='hide'&&undo?.pending){notice(l('יש להמתין לסיום השחזור','Wait for the restore to finish.'));return}
  const generation=roomGeneration,chat=items[0].chat,removed=[];
  let done=0;
  for(const s of items){
   if(generation!==roomGeneration||!valid(s)||!await apply(s,op,{flag}))break;
   done++;
   if(op==='star'){
    if(valid(s)){s.post.star=flag;repaint(s)}
   }else{
    removed.push(chat.wa?{id:s.post.id}:{post:s.post,index:chat.posts.indexOf(s.post)});
    hideRow(s)
   }
  }
  if(generation!==roomGeneration)return;
  if(op==='hide'){
   if(!chat.wa)saveChat();
   offerUndo(chat,removed,items.length);return
  }
  notice(done===items.length?(flag?l('סומנו בכוכב','Starred'):l('הכוכבים הוסרו','Unstarred')):l('עודכנו '+done+' מתוך '+items.length,'Updated '+done+' of '+items.length))
 }
 function hideRow(s){
  const {chat,post,element}=s;
  chat.posts=chat.posts.filter(m=>token(m)!==token(post));
  if(active!==chat)return;
  if(replyTarget&&token(replyTarget)===token(post))setReply();
  if(post.note)stopNotePlayback();
  const row=element.isConnected?element.closest('.post'):[...stream.querySelectorAll('.post')].find(r=>r.chatPost&&token(r.chatPost)===token(post));
  const day=row?.previousElementSibling;
  if(day?.classList.contains('day')&&row.nextElementSibling?.dataset.date!==row.dataset.date)day.remove();
  row?.querySelectorAll('audio,video').forEach(m=>m.pause());
  row?.remove();
  window.groupAlbums(stream)
 }
 function protectedPost(p){return ['deleted','once','ephemeral','unavailable','masked'].includes(p.kind)}
 function eligible(s){
  return !!s?.post&&!s.post.readOnly&&!protectedPost(s.post)&&s.post.hasPeer!==false&&bar.hidden&&!voiceNote
 }
 function replyTo(s){
  if(!eligible(s)||!valid(s))return;
  if(s.post.feed==='telegram'&&!window.chatFeeds.telegramReply(s.post))return;
  const title=s.post.feed==='telegram'&&!isVoiceMessage(s.post)&&(s.post.media||s.post.card)&&!s.post.text?l('קובץ מצורף','Attachment'):summary(s.post);
  setReply(title,s.post);draft.focus({preventScroll:true})
 }
 function swipe(el){
  const s=find(el);if(s)replyTo(s)
 }
 function moveReply(d,dx){
  // Track the finger exactly up to the trigger, then increase resistance.
  const x=d.distance=Math.abs(dx),progress=Math.min(1,x/48);
  const shift=x<=48?x:48+26*(1-Math.exp((48-x)/26));
  d.element.style.translate=Math.sign(dx)*shift+'px 0';
  d.cue.style.left=dx>=0?'8px':'calc(100% - 40px)';
  d.cue.style.opacity=progress;d.cue.style.scale=.55+.45*progress;
  d.cue.classList.toggle('ready',x>=48)
 }
 // Agent rows share the same threshold, curve and cue as linked conversations.
 function bindReplySwipe(row,reply,element){
  row.classList.add('replySwipe');
  let gesture=null,swiped=false;
  function finish(commit){
   const d=gesture;gesture=null;
   if(!d?.locked)return;
   d.cue.remove();element.style.removeProperty('translate');element.classList.remove('dragQuote');
   if(commit&&d.distance>=48&&row.isConnected)reply()
  }
  row.addEventListener('pointerdown',e=>{
   finish(false);swiped=false;
   if(!e.isPrimary||e.button!==0||e.target.closest('input,textarea,audio,video,button,summary,[role="slider"],.waTrack'))return;
   gesture={element,x:e.clientX,y:e.clientY,id:e.pointerId,scale:row.getBoundingClientRect().width/row.offsetWidth||1}
  });
  row.addEventListener('pointermove',e=>{
   const d=gesture;if(!d||d.id!==e.pointerId)return;
   const dx=(e.clientX-d.x)/d.scale,dy=Math.abs(e.clientY-d.y)/d.scale;
   if(!d.locked){
    if(dy>7&&dy>=Math.abs(dx))return finish(false);
    if(Math.abs(dx)<7||Math.abs(dx)<dy*1.5)return;
    if(!row.isConnected)return finish(false);
    d.locked=swiped=true;
    if(row.hasPointerCapture?.(e.pointerId)||e.buttons)try{row.setPointerCapture(e.pointerId)}catch{}
    element.classList.add('dragQuote');
    d.cue=iconEl('selReply','quoteCue');d.cue.setAttribute('aria-hidden','true');
    element.before(d.cue)
   }
   moveReply(d,dx)
  });
  row.addEventListener('pointerup',e=>{
   if(e.pointerId!==gesture?.id)return;
   gesture.distance=Math.abs(e.clientX-gesture.x)/gesture.scale;
   finish(true)
  });
  for(const event of ['pointercancel','lostpointercapture'])row.addEventListener(event,e=>{
   if(e.pointerId===gesture?.id&&(event==='pointercancel'||e.target===row))finish(false)
  });
  row.addEventListener('click',e=>{
   if(swiped&&e.detail){e.preventDefault();e.stopImmediatePropagation();swiped=false}
  },true)
 }
 let drag=null;
 function finishDrag(commit){
  const d=drag;drag=null;if(!d?.locked)return;
  d.cue.remove();
  d.element.style.removeProperty('translate');d.element.classList.remove('dragQuote');
  if(commit&&d.distance>=48)replyTo(d)
 }
 stream.addEventListener('pointerdown',e=>{
  finishDrag(false);
  const s=hit(e);
  if(!eligible(s)||!e.isPrimary||e.button!==0)return;
  drag={...s,x:e.clientX,y:e.clientY,id:e.pointerId,scale:stream.getBoundingClientRect().width/stream.offsetWidth}
 });
 stream.addEventListener('pointermove',e=>{
  const d=drag;if(!d||d.id!==e.pointerId)return;
  const dx=(e.clientX-d.x)/d.scale,dy=Math.abs(e.clientY-d.y)/d.scale;
  if(!d.locked){
   if(dy>7&&dy>=Math.abs(dx))return finishDrag(false);
   if(Math.abs(dx)<7||Math.abs(dx)<dy*1.5)return;
   if(!d.element.isConnected)return finishDrag(false);
   d.locked=true;suppress=d.element;stopPress();d.element.setPointerCapture?.(e.pointerId);
   d.element.classList.add('dragQuote');
   d.cue=iconEl('selReply','quoteCue');d.cue.setAttribute('aria-hidden','true');
   d.element.before(d.cue)
  }
  moveReply(d,dx)
 });
 stream.addEventListener('pointerup',e=>{
  if(e.pointerId!==drag?.id)return;
  drag.distance=Math.abs(e.clientX-drag.x)/drag.scale;
  finishDrag(true)
 });
 for(const event of ['pointercancel','scroll'])stream.addEventListener(event,()=>finishDrag(false));
 stream.addEventListener('lostpointercapture',e=>{if(e.target===drag?.element)finishDrag(false)});

 function hit(e){return find(e.target===stream?besideBubble(e.clientX,e.clientY)||stream:e.target)}
 function find(target){
  if(!shade.hidden||!stage.classList.contains('in-chat'))return;
  const element=target.matches?.('#history .post')?target.querySelector('.bubble'):target.closest?.('#chatRows .contact[data-contact],#history .post .bubble');
  if(!element||element.closest('[inert]')||target.closest('audio,video,input,textarea'))return;
  const post=element.closest('.post')?.chatPost,chat=post?active:element.chatPerson;
  if(!post&&chat&&element.chatArchive&&mode!=='new')return {element,chat,archive:element.chatArchive};
  if(post?.feed==='telegram'&&window.chatFeeds.telegramEligible(post))return {element,post,chat};
  if(post&&chat&&!chat.peer&&!chat.feed&&!post.feed)return {element,post,chat}
 }
 INBOX_SWIPE
 function show(s){
  inboxSwipe.clear();
  if(!valid(s)||!shade.hidden)return;
  if(!s.post)window.waChat?.cancelInboxOpen?.();
  finishDrag(false);
  stopPress();hideMenu();hideEmojis();document.activeElement?.blur();
  pick(s);
  if(!s.post&&chosen.size===1)inboxLayout.arm(s.element,resetBatch);
  if(chosen.size===1&&s.post&&!s.post.readOnly&&!protectedPost(s.post)&&s.post.hasPeer!==false)quickReactions.float(s)
 }
 function nativeHold(target){
  const s=find(target);if(s&&bar.hidden)show(s)
 }
 // Holds, horizontal drags and selection taps also target the surrounding row.
 // Use viewport coordinates so scaling, RTL and a scrolled thread agree.
 function besideBubble(x,y){
  const rows=stream.children;
  let lo=0,hi=rows.length;
  while(lo<hi){
   const i=(lo+hi)>>1,row=rows[i],rect=row.getBoundingClientRect();
   if(y<rect.top)hi=i;
   else if(y>=rect.bottom)lo=i+1;
   else if(row.matches('.mediaAlbum')){
    // The gutter follows the closest exposed tile on this line.
    let nearest,dist=Infinity;
    for(const tile of row.children){
     const r=tile.getBoundingClientRect();
     if(!r.height||y<r.top||y>=r.bottom)continue;
     const d=Math.max(r.left-x,x-r.right,0);
     if(d<=dist){nearest=tile.querySelector('.bubble');dist=d}
    }
    return nearest
   }else return row.querySelector('.bubble')
  }
 }
 glass.addEventListener('contextmenu',e=>{
  const s=hit(e);
  if(!s&&shade.hidden)return;
  e.preventDefault();e.stopPropagation();if(s&&suppress!==s.element){suppress=s.element;show(s)}
 },true);
 glass.addEventListener('pointerdown',e=>{
  stopPress();suppress=null;
  if(!bar.hidden&&!quickReactions.contains(e.target)&&!bar.contains(e.target)&&!stream.contains(e.target)&&!chatRows.contains(e.target)&&
    !(quickReactions.editing&&(by('emojis').contains(e.target)||by('happy').contains(e.target))))resetBatch();
  const s=hit(e);if(!s||e.button!==0||!e.isPrimary)return;
  press={...s,x:e.clientX,y:e.clientY,id:e.pointerId,timer:setTimeout(()=>{
   suppress=s.element;show(s)
  },435)}
 },true);
 glass.addEventListener('pointermove',e=>{
  if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)stopPress()
 },true);
 for(const type of ['pointerup','pointercancel','scroll','lostpointercapture'])document.addEventListener(type,stopPress,true);
 glass.addEventListener('click',e=>{
  if(!bar.hidden&&(stream.contains(e.target)||chatRows.contains(e.target))){
   const target=e.target===stream&&e.detail?besideBubble(e.clientX,e.clientY):e.target;
   const s=target&&find(target);
   e.preventDefault();e.stopImmediatePropagation();if(s&&(!suppress||!e.detail))pick(s);suppress=null;return
  }
  if((suppress&&e.detail)||(!shade.hidden&&!shade.contains(e.target))){
   e.preventDefault();e.stopImmediatePropagation();suppress=null
  }
 },true);
 shade.onclick=e=>{if(e.target===shade)close()};
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented)return;
  if(e.key==='Escape'&&!bar.hidden){e.preventDefault();back();e.stopImmediatePropagation();return}
  if(!shade.hidden){
   if(e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault();back()}
   else if(e.key==='Tab'){
    const all=[...shade.querySelectorAll('button:enabled,input:enabled,textarea:enabled,summary,[tabindex="0"]')].filter(el=>el.getClientRects().length);
    if(!all.length)return;
    if(!all.includes(e.target)||e.target===(e.shiftKey?all[0]:all.at(-1))){
     e.preventDefault();(e.shiftKey?all.at(-1):all[0]).focus()
    }
   }
  }else if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey){
   const s=find(e.target);if(s){e.preventDefault();show(s);focusBar()}
  }
 },true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden){stopPress();finishDrag(false);if(preparing)resetBatch()}});
 return {bindReplySwipe,invalidate,nativeHold,workAllowed,isWorkSelection,canSwipe:el=>eligible(find(el)),revealChat:inboxSwipe.reveal,resetSwipe:inboxSwipe.reset,close(){inboxSwipe.reset();close();roomGeneration++;clearUndo()},back,swipe,reactionDetails}
})();

