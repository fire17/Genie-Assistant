// One selection surface for native long clicks, touch, mouse and keyboards.
window.chatSelection=(()=>{
 Object.assign(lineArt,{
  selPin:'M15 3l6 6-2 1-4 4-1 5-9-9 5-1 4-4zM9 15l-6 6',
  selMute:'M3 3l18 18M5 5c-1 2-1 4-1 6l-2 5h14M9 20q3 3 6 0M9 4q10-3 10 7l2 4',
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
 let selected=null,dialogItems=null,press=null,suppress=null,page=0;
 function stopPress(){if(press)clearTimeout(press.timer);press=null}
 function close(){
  resetBatch();finishDrag(false);
  stopPress();if(shade.hidden)return;
  const old=selected;selected=dialogItems=null;page=0;shade.hidden=true;shade.replaceChildren();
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
  if(quickReactions.editing)return window.genieEmoji.back();
  if(inboxSwipe.clear())return true;
  if(!bar.hidden){if(section&&!preparing){section='';drawBatch()}else resetBatch();return true}
  if(shade.hidden)return false;
  if(page&&valid(selected))main(selected);else close();
  return true
 }
 function valid(s){
  if(!s||s.chat.wa&&!window.waChat.live)return false;
  // A reaction or read-state sync may replace a row while a menu is open.
  // Rebind only to the same item and author, never to a row at its old index.
  if(!s.element.isConnected){
   if(!s.post)s.element=[...chatRows.children].find(row=>row.chatPerson===s.chat)||s.element;
   else if(active===s.chat&&s.post.wa){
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
 const summary=p=>content(p)||p.text||(p.note?'הודעה קולית':'תמונה');
 function frame(s,title,info,sub=false){
  page=+sub;
  const pane=node('div','selPane'),list=node('div','selList'),header=node('div','selHead');
  shade.setAttribute('aria-label',title);
  const description=node('div','selDescription');
  const small=node('small','',info);small.dir='auto';
  description.append(node('strong','',title),small);
  header.append(avatar(s.chat),description,action('cancel','סגירה','x',close,'selClose'));
  pane.append(header,list);shade.replaceChildren(pane);shade.hidden=false;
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
  if(!valid(s)){notice('הפריט השתנה. יש לבחור אותו שוב');return false}
  if(!s.chat.wa)return true;
  const result=await window.waChat.action(s.chat,op,{...params,...(s.post?{id:s.post.id}:{})});
  if(result.error){
   if(result.error!=='cancelled')notice(result.error==='offline'?'אין כרגע חיבור ל־WhatsApp':'הפעולה לא הושלמה ב־WhatsApp');
   return false
  }
  if(result.cached===false)notice('הפעולה הושלמה. העדכון המקומי ממתין לסנכרון');
  return true
 }
 async function reaction(s,emoji){
  close();if(!emoji||!valid(s))return;
  const p=s.post,old=p.ownReaction,next=old===emoji||emoji===window.genieEmoji.canonical(old)?'':emoji;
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
  try{await navigator.clipboard.writeText(text);notice('הטקסט הועתק')}
  catch{
   const input=node('textarea');input.value=text;input.style.cssText='position:fixed;opacity:0;top:0';
   glass.append(input);input.select();let ok=false;try{ok=document.execCommand('copy')}catch{}
   input.remove();notice(ok?'הטקסט הועתק':'לא ניתן להעתיק כרגע')
  }
 }
 function edit(s){
  const {list}=frame(s,'עריכת הודעה',s.chat.name,true);
  const field=node('textarea','selEdit');field.maxLength=draft.maxLength;field.dir='auto';field.value=content(s.post);
  const save=action('save','שמירה','selSave',async()=>{
   const text=field.value.trim();if(!text||text===content(s.post)||!valid(s))return;
   save.disabled=true;
   if(!await apply(s,'revise',{text})){save.disabled=false;return}
   if(selected===s)close();s.post.text=text;s.post.edited=true;repaint(s)
  },'selPrimary');
  save.disabled=true;
  field.oninput=()=>save.disabled=!field.value.trim()||field.value.trim()===content(s.post);
  list.append(field,save);field.focus({preventScroll:true});field.setSelectionRange(field.value.length,field.value.length)
 }
 function remove(s){
  const {list}=frame(s,'מחיקת הודעה',summary(s.post),true);
  list.append(action('hide','הסרה אצלי בג׳יני','selDelete',async()=>{
   close();await processBatch([s],'hide',true)
  },'selDanger'));
  if(s.chat.wa&&s.post.mine&&!['deleted','once','masked','ephemeral','unavailable'].includes(s.post.kind)){
   list.append(action('revoke','מחיקה אצל כולם','selDelete',async()=>{
    close();if(!await apply(s,'revoke'))return;
    Object.assign(s.post,{text:'הודעה זו נמחקה',kind:'deleted',caption:null,edited:false,reactions:[],star:false,reply:''});repaint(s)
   },'selDanger'))
  }
  list.append(action('return','ביטול','x',()=>main(s)))
 }
 function mediaLabel(p){
  if(!p.wa||!p.thumbRev||protectedPost(p))return '';
  return ({photo:'תמונה',video:'סרטון',audio:p.fileAudio?'קובץ שמע':'הודעה קולית',sticker:'מדבקה',file:p.canSave&&p.canForward!==false?'מסמך':''})[p.kind]||''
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
  const headline=known?'הועברו '+count+' מתוך '+rows.length:uncertain?'מצב ההעברה לא ידוע':'ההודעות לא הועברו';
  const info=uncertain?'יש לבדוק את השיחה לפני ניסיון נוסף':result.error==='changed'?'הבחירה השתנתה':result.error==='reviewSize'?'יש לבחור פחות הודעות בכל העברה':'לא בוצע ניסיון חוזר';
  if(selected!==s||shade.hidden)return notice(headline+' · '+info);
  const {list}=frame(s,headline,info);
  if(known){
   for(const [i,row] of rows.entries()){
    const failed=i+1===result.failed;
    const status=i<count?'נשלח':failed?(uncertain?'אישור המסירה לא התקבל':'ההעברה נכשלה'):'לא נשלח';
    const el=node('div','selText',(i+1)+'. '+row+' · '+status);
    el.dataset.forwardState=i<count?'sent':failed?(uncertain?'uncertain':'failed'):'skipped';
    list.append(el)
   }
  }
  list.append(action('done','סיום','x',close,'selPrimary'))
 }
 function forward(s,text=content(s.post),items=[s]){
  const values=items.map(x=>x.post),mixed=mixedItems(values);
  const labels=values.map(p=>mediaLabel(p)||'טקסט');
  const label=mixed?items.length+' הודעות':items.length===1&&mediaLabel(s.post);
  const original=mixed?{before:s.chat.jid,forwardItems:values.map(p=>({id:p.id,revision:p.textRev||p.thumbRev}))}:
   label&&{before:s.chat.jid,id:s.post.id,revision:s.post.thumbRev};
  const {list}=frame(s,label?'העברת '+label:'העברת טקסט',summary(s.post),true);
  const field=node('input','selQuery');field.placeholder='חיפוש שיחה';field.type='search';field.dir='auto';
  const choices=node('div','selChoices');list.append(field,choices);
  const source=s.chat.wa?window.waChat.rows:chats;
  field.oninput=()=>{
   choices.replaceChildren();
   for(const recipient of source.filter(t=>t.name.toLowerCase().includes(field.value.trim().toLowerCase()))){
    const option=btn('','selPerson',()=>{
     const {list}=frame(s,'העברה אל '+recipient.name,label||'הטקסט בלבד',true);
     const preview=node('div','selText',mixed?values.map((p,i)=>{
      const detail=p.kind==='text'?p.text:[p.filename,p.caption].filter(Boolean).join(' · ');
      return (i+1)+'. '+labels[i]+(detail?' · '+detail:'')
     }).join('\n'):label?[s.post.filename,s.post.caption].filter(Boolean).join(' · ')||s.post.text||label:text);
     preview.dir='auto';
     const confirm=action('submit','העברה','selForward',async()=>{
      if(!items.every(valid)||label&&(!recipient.wa||(mixed?items.some(({post},i)=>{
       const ref=original.forwardItems[i];
       return post.id!==ref.id||(post.textRev||post.thumbRev)!==ref.revision||post.text!==values[i].text
      }):s.post.thumbRev!==original.revision))){close();return notice('הבחירה השתנתה')}
      if(label&&forwardPending)return notice('העברה כבר מתבצעת');
      confirm.disabled=true;
      if(label){
       confirm.querySelector('span:last-child').textContent='ממתין לאישור ולהעברה…';
       forwardPending=true;
       let result;
       try{result=await window.waChat.action(recipient,'forwardMedia',original)}
       finally{forwardPending=false}
       if(mixed&&result.error&&result.error!=='cancelled')return forwardResult(s,labels,result);
       if(selected===s&&confirm.isConnected)close();
       if(!result.error)return notice(result.cached===false?'הועבר, העותק המקומי לא נשמר':mixed?'הועברו '+items.length+' הודעות':'ההודעה הועברה');
       if(result.error==='cancelled')return;
       if(['uncertain','connection','timeout'].includes(result.error))return notice('מצב ההעברה לא ידוע. יש לבדוק את השיחה לפני ניסיון נוסף');
       if(result.error==='changed')return notice('הבחירה השתנתה. יש לבחור שוב');
       if(result.error==='expired')return notice('תוקף המדיה פג. אפשר לבקש אותה מחדש');
       return notice('לא ניתן להעביר את המדיה כעת')
      }
      if(recipient.wa){
       const result=await window.waChat.action(recipient,'send',{text,flag:true});
       if(result.error){confirm.disabled=false;if(result.error!=='cancelled')notice('ההעברה נכשלה');return}
      }else{
       const p={text,at:Date.now(),mine:true,local:true};recipient.posts.push(p);
       if(active===recipient)addPost(p);
       saveChat()
      }
      close();notice('הטקסט הועבר')
     },'selPrimary');
     list.append(preview,confirm,action('return','חזרה',null,()=>forward(s,text,items)))
    });
    option.append(avatar(recipient),node('span','',recipient.name));choices.append(option)
   }
   if(!choices.children.length)choices.append(node('div','selText','לא נמצאו שיחות ברשימה'))
  };
  field.oninput()
 }
 REACTION_ROSTER
 function info(s){
  const p=s.post;
  const {list}=frame(s,'פרטי הודעה',s.chat.name,true);
  const details=[p.mine?'נשלחה על ידך':p.sender||s.chat.name,new Date(p.at).toLocaleString('he-IL')];
  if(p.edited)details.push('נערכה');
  if(p.star)details.push('מסומנת בכוכב');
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
  list.append(action('return','חזרה',null,()=>main(s)))
 }
 // The normal header stays in layout. Selection only replaces its contents visually.
 const bar=node('div');bar.id='pickBar';bar.hidden=true;bar.setAttribute('role','toolbar');
 const chosen=new Map();
 const token=p=>p.wa?p.id:p;
 const keyOf=s=>s.post?token(s.post):s.chat;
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
 function main(s){close();if(s&&valid(s))pick(s)}
 function ensure(items){
  if(items.length&&items.length===chosen.size&&items.every(valid))return true;
  resetBatch();notice('הבחירה השתנתה');return false
 }
 QUICK_REACTIONS
 function drawBatch(){
  if(!chosen.size){resetBatch();return}
  const items=active?active.posts.filter(p=>chosen.has(token(p))).map(p=>chosen.get(token(p))):[...chosen.values()];
  if(!ensure(items))return;
  const s=items[0],single=items.length===1,p=s.post,values=items.map(s=>s.post);
  const next=glass.querySelector(p?'#room .roomHead':'#inbox .titlebar');
  if(head!==next){head?.classList.remove('picking');head=next;head.append(bar)}
  bar.hidden=false;head.classList.add('picking');glass.dataset.picking=p?'posts':'chats';
  const count=node('strong','',String(chosen.size));count.setAttribute('aria-live','polite');
  count.setAttribute('aria-label',chosen.size+(p?' הודעות נבחרו':' שיחות נבחרו'));
  bar.setAttribute('aria-label',p?'פעולות על הודעות':'פעולות על שיחות');
  function tool(op,title,icon,fn,checked=false){
   const b=action(op,title,icon,()=>{if(ensure(items))fn()},'selClose');
   b.title=title;if(checked)b.setAttribute('aria-pressed','true');bar.append(b)
  }
  const cancel=action('cancel','ביטול בחירה','x',resetBatch,'selClose');
  afterSwipeTap(cancel,resetBatch);
  bar.replaceChildren(cancel,count);
  if(preparing){
   quickReactions.stop();
   const status=node('span','',inboxLabel('הכנת טיוטה לסוכן…','Preparing agent draft…'));
   status.setAttribute('role','status');bar.append(status);return
  }
  if(!p){
   const batch=(op,title,undo,icon,cmd,prop)=>{
    const on=items.every(x=>!!x.chat[prop]);
    tool(op,(on?undo:title)+(cmd==='archive'&&items.some(x=>x.chat.wa)?' ב־WhatsApp':''),icon,()=>changeChats(items,cmd,prop,!on),on)
   };
   batch('pin','הצמדה','ביטול הצמדה','selPin','pin','pinned');
   batch('mute','השתקה','ביטול השתקה','selMute','chatmute','muted');
   batch('archive','העברה לארכיון','הוצאה מהארכיון','archive','archive','archived');
   batch('seen','סימון כלא נקרא','סימון כנקרא','seen','seen','unread');
   batch('fav','הוספה למועדפים','הסרה מהמועדפים','star','fav','fav');
   return
  }
  const canReact=single&&!protectedPost(p)&&p.hasPeer!==false;
  const canText=values.every(x=>content(x)&&!protectedPost(x));
  const combined=canText?values.map(content).join('\n'):'';
  function enter(fn){resetBatch();selected=s;dialogItems=items;fn()}
  if(canReact&&section==='react'){quickReactions.draw(s,count);return}
  if(!canReact||section||!quickReactions.containsSelection(s))quickReactions.stop();
  if((!single||section==='more')&&window.GenieProviders?.request&&window.agentPeer?.openWork&&values.every(workAllowed)){
   const title=inboxLabel('עבודה עם סוכן','Work on this');
   tool('work',title,'agents',()=>startWork(items));
   bar.lastChild.append(node('span','',title))
  }
  if(single&&section==='more'){
   if(canReact)tool('react','תגובה באימוג׳י','smile',()=>{section='react';drawBatch()});
   if(p.mine&&canText&&(!p.wa||p.kind==='text'&&Date.now()-p.at<900000))
    tool('edit','עריכה','write',()=>enter(()=>edit(s)));
   tool('info','פרטי הודעה','selInfo',()=>enter(()=>info(s)));
   tool('less','חזרה לפעולות','next',()=>{section='';drawBatch()});return
  }
  if(canReact)tool('quick','תגובה מהירה','smile',()=>{section='react';drawBatch()});
  if(canReact)tool('reply','תשובה','selReply',()=>{resetBatch();replyTo(s)});
  if(values.every(x=>!protectedPost(x)&&x.hasPeer!==false)){
   const star=values.every(x=>x.star);
   tool('star',star?'הסרת כוכב':'סימון בכוכב','star',()=>processBatch(items,'star',!star),star)
  }
  tool('delete','מחיקה','selDelete',()=>enter(()=>{
   if(single)return remove(s);
   const {list}=frame(s,'הסרה אצלי בג׳יני',items.length+' הודעות יוסרו רק מהתצוגה שלך');
   list.append(action('confirmHide','הסרה אצלי','selDelete',()=>{close();processBatch(items,'hide',true)},'selDanger'),
    action('cancelHide','ביטול','x',close))
  }));
  if(canText)tool('copy','העתקה','selCopy',()=>{resetBatch();copy(s,combined)});
  const media=single?mediaLabel(p):mixedItems(values)&&'הודעות';
  if(media||canText&&!values.some(x=>mediaLabel(x)))tool('forward',media?'העברת '+media:single?'העברת טקסט':'העברת טקסט כהודעה אחת','selForward',()=>enter(()=>forward(s,combined,items)));
  if(single)tool('more','פעולות נוספות','more',()=>{section='more';drawBatch()})
 }
 async function changeChats(items,op,prop,flag){
  resetBatch();
  let done=0;
  for(const s of items){
   if(!valid(s)||!await apply(s,op,{flag}))break;
   s.chat[prop]=prop==='unread'?Number(flag):flag;
   if(op==='archive'&&flag&&s.chat.wa)s.chat.pinned=false;
   done++
  }
  if(!items[0].chat.wa||items.some(x=>!x.chat.wa))saveChat();
  makeList();
  if(done!==items.length)notice('עודכנו '+done+' מתוך '+items.length)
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
  for(const [k,s] of chosen){
   if(!valid(s)){mark(s,false);chosen.delete(k)}
   else mark(s,true)
  }
  drawBatch()
 });
 for(const list of [stream,chatRows])track.observe(list,{childList:true});
 // Local-only hides. Keep linked IDs, never snapshots of hidden WhatsApp text
 // or media. A restore comes directly from the account's current thread.
 const undoBar=node('div','selUndo'),undoText=node('span');
 const undoButton=btn('ביטול','',restoreHidden);
 undoButton.dataset.act='undoHide';undoButton.setAttribute('aria-label','ביטול ההסרה');
 undoBar.id='localHideUndo';undoBar.hidden=true;undoText.setAttribute('role','status');
 undoBar.append(undoText,undoButton,action('dismissUndo','סגירה','x',clearUndo,'selClose'));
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
  undoText.textContent=failed?'השחזור לא הושלם':partial?'הוסרו חלק מההודעות בג׳יני':rows.length===1?'ההודעה הוסרה מג׳יני':rows.length+' הודעות הוסרו מג׳יני';
  undoButton.textContent=failed?'לנסות שוב':'ביטול';
  undoButton.disabled=undoBar.lastElementChild.disabled=false;undoBar.hidden=false;expireUndo()
 }
 function restoreRow(chat,post,index){
  const list=chat.posts;
  if(list.some(p=>token(p)===token(post)))return;
  if(chat.wa){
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
  else stream.insertBefore(row,anchor||null);
  const prev=row.previousElementSibling;
  if(!prev?.classList.contains('day')&&prev?.dataset.date!==row.dataset.date)row.before(node('div','day',row.dataset.date));
  window.groupAlbums(stream)
 }
 async function restoreHidden(){
  const job=undo;if(!job||job.pending||active!==job.chat)return;
  job.pending=true;clearTimeout(undoTimer);undoButton.disabled=undoBar.lastElementChild.disabled=true;
  undoText.textContent='השחזור מתבצע…';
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
  if(op==='hide'&&undo?.pending){notice('יש להמתין לסיום השחזור');return}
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
  notice(done===items.length?(flag?'סומנו בכוכב':'הכוכבים הוסרו'):'עודכנו '+done+' מתוך '+items.length)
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
  return !!s?.post&&!protectedPost(s.post)&&s.post.hasPeer!==false&&bar.hidden&&!voiceNote
 }
 function replyTo(s){
  if(!eligible(s)||!valid(s))return;
  setReply(summary(s.post),s.post);draft.focus({preventScroll:true})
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
  if(chat&&!chat.peer&&!chat.feed&&!post?.feed)return {element,post,chat}
 }
 INBOX_SWIPE
 function show(s){
  inboxSwipe.clear();
  if(!valid(s)||!shade.hidden)return;
  finishDrag(false);
  stopPress();hideMenu();hideEmojis();document.activeElement?.blur();
  pick(s);
  if(chosen.size===1&&s.post&&!protectedPost(s.post)&&s.post.hasPeer!==false)quickReactions.float(s)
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
  if(e.key==='Escape'&&!bar.hidden){back();e.stopImmediatePropagation();return}
  if(!shade.hidden){
   if(e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault();back()}
   else if(e.key==='Tab'){
    const all=[...shade.querySelectorAll('button:enabled,input,textarea')];
    if(e.shiftKey&&e.target===all[0]){e.preventDefault();all.at(-1).focus()}
    else if(!e.shiftKey&&e.target===all.at(-1)){e.preventDefault();all[0].focus()}
   }
  }else if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey){
   const s=find(e.target);if(s){e.preventDefault();show(s)}
  }
 },true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden){stopPress();finishDrag(false);if(preparing)resetBatch()}});
 return {bindReplySwipe,invalidate,nativeHold,workAllowed,isWorkSelection,canSwipe:el=>eligible(find(el)),revealChat:inboxSwipe.reveal,resetSwipe:inboxSwipe.reset,close(){inboxSwipe.reset();close();roomGeneration++;clearUndo()},back,swipe,reactionDetails}
})();

