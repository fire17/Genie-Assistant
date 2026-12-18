// Polls share the linked chat's existing profile surface, never the draft.
 const pollLabel=(he,en)=>stage.dir==='ltr'?en:he;
 function pollError(r){
  return r.error==='uncertain'?pollLabel('לא ברור אם נשלח. כדאי לבדוק לפני ניסיון נוסף','Delivery uncertain. Check the chat before retrying.'):
   r.error==='missing_poll'?pollLabel('הסקר המקורי לא הסתנכרן במלואו','The original poll is missing from synced history'):
   pollLabel('השינוי לא נשלח','Change not sent')
 }
 function createPoll(t){
  if(!live||!t?.wa||t!==active||voiceNote||!chatInfo.hidden)return;
  const destination=window.waUpload.route(t),direct=destination!=='whatsapp';
  if(!window.waUpload.matches(t,destination))return;
  hideMenu();hideEmojis();stopNotePlayback();draft.blur();
  const label=pollLabel,title=direct?label('סקר בטקסט','Text poll'):label('סקר חדש','New poll');
  const head=node('div','infoBar'),body=node('div','infoBody scroll pollEditor');
  const valid=()=>live&&active===t&&body.isConnected;
  let busy=false;
  const close=()=>{if(!busy)closeChatInfo()};
  const submit=button(direct?label('שליחה בג׳יני','Send via Genie'):label('שליחה','Send'),submitPoll,'pollSubmit');
  head.append(dockBtn('next',label('חזרה','Back'),close,'infoBack'),node('h2','',title),submit);
  function field(what,n){
   const el=node('input','pollInput');el.maxLength=n;el.dir='auto';el.placeholder=what;el.autocomplete='off';
   el.setAttribute('aria-label',what);return el
  }
  const question=field(label('מה השאלה?','Ask a question'),255);
  const list=node('div','pollOptions'),add=button(label('הוספת אפשרות','Add option'),()=>option(true),'pollAdd');
  add.prepend(iconEl('plus'));
  const multi=node('input');multi.type='checkbox';multi.checked=true;
  const rule=node('label','pollToggle');rule.append(multi,node('span','',label('אפשר לבחור כמה תשובות','Allow multiple answers')));
  const prompt=()=>multi.checked?label('ענו במספר אחד או יותר','Reply with one or more numbers'):label('ענו במספר אחד','Reply with one number');
  const status=node('div','pollStatus');status.setAttribute('role','status');
  const fields=()=>Array.from(list.querySelectorAll('input'));
  const answers=()=>fields().map(el=>el.value.trim()).filter(Boolean);
  function validate(){
   const values=answers(),repeated=values.length!==new Set(values.map(s=>s.toLowerCase())).size;
   status.textContent=repeated?label('כל תשובה צריכה להיות שונה','Answers must be different'):'';
   submit.disabled=busy||!question.value.trim()||values.length<2||repeated;
   add.hidden=fields().length>=12;
   for(const [i,el] of fields().entries()){
    el.placeholder=label('אפשרות ','Option ')+(i+1);el.setAttribute('aria-label',el.placeholder);
    el.nextElementSibling.hidden=fields().length<=2
   }
  }
  function option(focus){
   if(busy||fields().length>=12)return;
   const row=node('div','pollOption'),el=field('',100);
   const remove=button('',()=>{if(!busy){row.remove();validate()}},'pollRemove');
   remove.setAttribute('aria-label',label('הסרת אפשרות','Remove option'));remove.append(iconEl('x'));
   row.append(el,remove);list.append(row);validate();
   if(focus)el.focus()
  }
  body.addEventListener('input',validate);
  body.onkeydown=e=>{
   if(e.key!=='Enter'||e.isComposing||!e.target.matches('.pollInput'))return;
   e.preventDefault();const all=[question,...fields()],next=all[all.indexOf(e.target)+1];
   if(next)next.focus();else if(e.target.value.trim())option(true)
  };
  body.append(node('small','pollRecipient',t.name));
  if(direct)body.append(node('small','pollRecipient',label('יישלחו אפשרויות ממוספרות למענה בהודעה','Sends numbered options for replies by text')));
  body.append(question,node('strong','',label('תשובות','Answers')),list,add,rule,status);
  option(false);option(false);
  chatInfo.restoreTo=by('roomMore');chatInfo.back=close;chatInfo.replaceChildren(head,body);
  chatInfo.hidden=false;chatInfo.setAttribute('aria-label',title);by('room').inert=by('inbox').inert=true;
  question.focus({preventScroll:true});
  async function submitPoll(){
   if(!valid()||busy||submit.disabled||!window.waUpload.matches(t,destination))return;
   busy=true;submit.disabled=true;body.inert=true;
   if(direct){
    const text=[question.value.trim(),...answers().map((answer,i)=>(i+1)+'. '+answer),prompt()].join('\n');
    const result=await window.waUpload.directText(t,destination,text);
    if(!valid())return;
    busy=false;body.inert=false;
    if(!result.sent){validate();status.textContent=pollError(result);return}
    closeChatInfo();stream.scrollTop=stream.scrollHeight;return
   }
   const r=await ask('createPoll',{jid:t.jid,name:t.name,text:question.value.trim(),options:answers(),flag:multi.checked});
   if(!valid())return;
   busy=false;body.inert=false;
   if(!r.id||r.error){validate();status.textContent=pollError(r);return}
   closeChatInfo();await messages(t,t.historical?'open':'sync');
   if(active===t)stream.scrollTop=stream.scrollHeight
  }
 }
 function renderPoll(post,bubble){
  const t=active,p=post.poll,label=pollLabel;
  if(!p?.options?.length||!t?.wa)return;
  const wrap=node('div','waPoll'),options=p.options;
  const mine=options.map((_,i)=>!!p.mine?.[i]),chosen=mine.slice();
  const hint=p.max===1?label('תשובה אחת','Choose one'):p.max>1?label('עד ','Up to ')+p.max:label('אפשר לבחור כמה תשובות','Select one or more');
  wrap.append(node('small','',hint));
  let busy=false;
  const rows=options.map((option,i)=>{
   const count=p.counts?.[i]||0;
   const row=button('',()=>{
    if(busy)return;
    if(!chosen[i]){
     if(p.max===1)chosen.fill(false);
     else if(p.max&&chosen.filter(Boolean).length>=p.max){notice(hint);return}
    }
    chosen[i]=!chosen[i];refresh()
   },'pollChoice');
   const text=node('bdi','',option),bar=node('span','pollBar');
   row.style.setProperty('--votes',Math.min(100,count*100/(p.voters||1))+'%');
   row.append(node('span','pollCheck'),text,node('b','',String(count)),bar);
   wrap.append(row);return row
  });
  const count=node('small','pollTally',label('הצבעות שסונכרנו','Synced voters')+' · '+(p.voters||0));
  const apply=button('',vote,'pollSubmit');
  function refresh(){
   rows.forEach((el,i)=>{el.setAttribute('aria-pressed',String(chosen[i]));el.disabled=busy});
   apply.disabled=busy;apply.hidden=chosen.every((v,i)=>mine[i]===v);
   apply.textContent=!chosen.some(Boolean)?label('ביטול הצבעה','Withdraw vote'):mine.some(Boolean)?label('עדכון','Update vote'):label('הצבעה','Vote')
  }
  const foot=node('div','pollFoot');foot.append(count,apply);wrap.append(foot);bubble.append(wrap);refresh();
  async function vote(){
   if(!live||busy||active!==t||t.jid!==post.jid||!wrap.isConnected)return;
   busy=true;refresh();
   const r=await ask('votePoll',{jid:post.jid,name:t.name,id:post.id,text:post.text,options:options.filter((_,i)=>chosen[i])});
   if(!live||active!==t)return;
   busy=false;refresh();
   if(r.error||!r.id)return notice(pollError(r));
   if(t.historical){notice(label('ההצבעה נשלחה','Vote submitted'));await messages(t,'open');return}
   await messages(t,'sync')
  }
 }
