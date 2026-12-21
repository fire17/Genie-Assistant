// Polls share the linked chat's existing profile surface, never the draft.
 const pollLabel=(he,en)=>stage.dir==='ltr'?en:he;
 // Both devices store the same random message ID. It identifies a poll
 // even when two questions have identical wording. Keep the envelope readable
 // on older clients, and only consume exact ballots for this peer's own page.
 const directPolls=(()=>{
  const prompts=[
   ['ענו במספר אחד','Reply with one number'],
   ['ענו במספר אחד או יותר','Reply with one or more numbers']
  ];
  const voted=['ההצבעה שלי','My vote'],withdrawn=['ההצבעה בוטלה','Vote withdrawn'];
  const mark='📊 ',ballot='🗳️ ',suffix=' · Genie',footer='Genie · ';
  const ids=/^[0-9a-f]{32}$/,cache=new WeakMap();
  const field=(s,max)=>s&&s.length<=max&&s.trim()===s&&!/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(s);
  function create(question,options,multi){
   return [mark+question,...options.map((answer,i)=>(i+1)+'. '+answer),pollLabel(...prompts[+multi])+suffix].join('\n')
  }
  function parsePoll(text){
   if(text.length>1600||!text.startsWith(mark))return;
   const lines=text.split('\n');
   if(lines.length<4||lines.length>14)return;
   const question=lines.shift().slice(mark.length),last=lines.pop();
   const multi=prompts.findIndex(labels=>labels.some(s=>last===s+suffix));
   if(multi<0||!field(question,255))return;
   const options=lines.map((line,i)=>{
    const prefix=(i+1)+'. ';
    return line.startsWith(prefix)?line.slice(prefix.length):''
   });
   if(options.some(s=>!field(s,100))||new Set(options.map(s=>s.toLowerCase())).size!==options.length)return;
   return {question,options,max:multi?0:1}
  }
  function voteText(post,choices){
   const numbers=choices.flatMap((on,i)=>on?[i+1]:[]);
   const change=numbers.length?pollLabel(...voted)+' · '+numbers.join(', '):pollLabel(...withdrawn);
   return [ballot+post.text,change,footer+post.key].join('\n')
  }
  function readVote(text,polls){
   if(text.length>400||!text.startsWith(ballot))return;
   const lines=text.split('\n');
   if(lines.length!==3||!lines[2].startsWith(footer))return;
   const record=polls.get(lines[2].slice(footer.length));
   if(!record||lines[0]!==ballot+record.view.text)return;
   if(withdrawn.includes(lines[1]))return {record,bits:0};
   const label=voted.find(s=>lines[1].startsWith(s+' · '));
   if(!label)return;
   const numbers=lines[1].slice(label.length+3).split(', '),{max,options}=record.view.poll;
   if(numbers.length>options.length||max&&numbers.length>max)return;
   let bits=0,previous=0;
   for(const n of numbers){
    const i=Number(n);
    if(!Number.isInteger(i)||String(i)!==n||i<=previous||i>options.length)return;
    bits|=1<<(i-1);previous=i
   }
   return {record,bits}
  }
  function fold(items,peer){
   if(!/^[0-9a-f]{64}$/.test(peer))return items;
   const polls=new Map(),visible=[];
   // Native pages arrive in append order. Each side replaces only its own
   // ballot, selected by the transport's direction, never by a text field.
   for(const item of items){
    const text=item.text;
    if(item.feed==='genie'&&!item.media&&ids.test(item.key)&&typeof item.mine==='boolean'&&typeof text==='string'){
     if(text.startsWith(mark)){
      let view=cache.get(item);
      if(!view||view.poll.peer!==peer){
       const parsed=parsePoll(text);
       if(parsed){
        view={...item,text:parsed.question,kind:'poll',poll:{...parsed,peer}};
        cache.set(item,view)
       }
      }
      if(view){
       polls.set(item.key,{view,own:0,other:0});
       visible.push(view);continue
      }
     }else if(text.startsWith(ballot)){
      const vote=readVote(text,polls);
      if(vote){
       vote.record[item.mine?'own':'other']=vote.bits;
       continue
      }
     }
    }
    visible.push(item)
   }
   for(const {view,own,other} of polls.values()){
    const p=view.poll;
    if(p.own===own&&p.other===other)continue;
    p.own=own;p.other=other;
    p.mine=p.options.map((_,i)=>!!(own&(1<<i)));
    p.counts=p.mine.map((v,i)=>Number(v)+Number(!!(other&(1<<i))));
    p.voters=Number(!!own)+Number(!!other);
    p.repaint?.()
   }
   return visible
  }
  function preview(text){
   return typeof text==='string'&&(text.startsWith(mark)||text.startsWith(ballot))?text.split('\n',1)[0]:text
  }
  return {create,parsePoll,voteText,fold,preview}
 })();
 function pollError(r){
  return ['uncertain','send_unconfirmed'].includes(r.error)?pollLabel('לא ברור אם נשלח. כדאי לבדוק לפני ניסיון נוסף','Delivery uncertain. Check the chat before retrying.'):
   r.error==='missing_poll'?pollLabel('הסקר המקורי לא הסתנכרן במלואו','The original poll is missing from synced history'):
   pollLabel('השינוי לא נשלח','Change not sent')
 }
 function createPoll(t){
  if(!live||!t?.wa||t!==active||voiceNote||!chatInfo.hidden)return;
  const destination=window.waUpload.route(t),direct=destination!=='whatsapp';
  if(!window.waUpload.matches(t,destination))return;
  hideMenu();hideEmojis();stopNotePlayback();draft.blur();
  const label=pollLabel,title=label('סקר חדש','New poll');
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
  const status=node('div','pollStatus');status.setAttribute('role','status');
  const fields=()=>Array.from(list.querySelectorAll('input'));
  const answers=()=>fields().map(el=>el.value.trim()).filter(Boolean);
  if(!direct)bindWhatsAppTap?.(submit,()=>valid()&&{op:'createPoll',jid:t.jid,text:question.value.trim(),options:answers(),flag:multi.checked});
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
  body.append(question,node('strong','',label('תשובות','Answers')),list,add,rule,status);
  option(false);option(false);
  chatInfo.restoreTo=by('roomMore');chatInfo.back=close;chatInfo.replaceChildren(head,body);
  chatInfo.hidden=false;chatInfo.setAttribute('aria-label',title);by('room').inert=by('inbox').inert=true;
  question.focus({preventScroll:true});
  async function submitPoll(){
   if(!valid()||busy||submit.disabled||!window.waUpload.matches(t,destination))return;
   const text=direct&&directPolls.create(question.value.trim(),answers(),multi.checked);
   if(direct&&!directPolls.parsePoll(text)){
    status.textContent=label('בדקו את נוסח השאלה והתשובות','Check the question and answer text');return
   }
   busy=true;submit.disabled=true;body.inert=true;
   const preview=node('div','outPoll');
   preview.append(node('strong','',question.value.trim()),...answers().map(answer=>node('div','',answer)));
   if(direct){
    const result=await window.outgoingUI.preview(t,destination,preview,()=>window.waUpload.directText(t,destination,text),body);
    if(!valid())return;
    busy=false;body.inert=false;
    if(!result.sent){validate();status.textContent=pollError(result);return}
    closeChatInfo();stream.scrollTop=stream.scrollHeight;return
   }
   const r=await window.outgoingUI.preview(t,destination,preview,()=>ask('createPoll',{jid:t.jid,name:t.name,text:question.value.trim(),options:answers(),flag:multi.checked}),body);
   if(!valid())return;
   busy=false;body.inert=false;
   if(!r.id||r.error){validate();status.textContent=pollError(r);return}
   closeChatInfo();await messages(t,t.historical?'open':'sync');
   if(active===t)stream.scrollTop=stream.scrollHeight
  }
 }
 function renderPoll(post,bubble){
  const t=active,p=post.poll,label=pollLabel,direct=post.feed==='genie';
  if(!p?.options?.length||!t?.wa)return;
  const wrap=node('div','waPoll'),options=p.options;
  if(direct)wrap.dataset.directPoll=post.key;
  let mine=options.map((_,i)=>!!p.mine?.[i]),chosen=mine.slice();
  const hint=p.max===1?label('תשובה אחת','Choose one'):p.max>1?label('עד ','Up to ')+p.max:label('אפשר לבחור כמה תשובות','Select one or more');
  wrap.append(node('small','',direct?hint+' · Genie':hint));
  let busy=false;
  const rows=options.map((option,i)=>{
   const row=button('',()=>{
    if(busy)return;
    if(!chosen[i]){
     if(p.max===1)chosen.fill(false);
     else if(p.max&&chosen.filter(Boolean).length>=p.max){notice(hint);return}
    }
    chosen[i]=!chosen[i];refresh()
   },'pollChoice');
   const text=node('bdi','',option),bar=node('span','pollBar');
   row.append(node('span','pollCheck'),text,node('b'),bar);
   wrap.append(row);return row
  });
  const count=node('small','pollTally');
  if(direct)count.setAttribute('aria-live','polite');
  const apply=button('',vote,'pollSubmit');
  if(!direct)bindWhatsAppTap?.(apply,()=>t===active&&{op:'votePoll',jid:post.jid,id:post.id,text:post.text,options:options.filter((_,i)=>chosen[i])});
  function refresh(){
   rows.forEach((el,i)=>{el.setAttribute('aria-pressed',String(chosen[i]));el.disabled=busy});
   apply.disabled=busy;apply.hidden=chosen.every((v,i)=>mine[i]===v);
   apply.textContent=!chosen.some(Boolean)?label('ביטול הצבעה','Withdraw vote'):mine.some(Boolean)?label('עדכון','Update vote'):label('הצבעה','Vote');
   if(direct)apply.setAttribute('aria-label',apply.textContent+label(' בג׳יני',' via Genie'))
  }
  function repaint(){
   const baseline=mine;
   mine=options.map((_,i)=>!!p.mine?.[i]);
   // A remote voter may change their mind while this user is choosing.
   if(mine.some((v,i)=>v!==baseline[i]))chosen=mine.slice();
   rows.forEach((row,i)=>{
    const n=p.counts?.[i]||0;
    row.querySelector('b').textContent=String(n);
    row.style.setProperty('--votes',Math.min(100,n*100/(p.voters||1))+'%')
   });
   count.textContent=(direct?label('מצביעים','Voters'):label('הצבעות שסונכרנו','Synced voters'))+' · '+(p.voters||0);
   refresh()
  }
  if(direct)p.repaint=repaint;
  const foot=node('div','pollFoot');foot.append(count,apply);wrap.append(foot);bubble.append(wrap);repaint();
  async function vote(){
   if(!live||busy||active!==t||!wrap.isConnected||apply.hidden)return;
   if(direct){
    busy=true;refresh();
    let result;
    try{result=await window.genieFriends.sendPollVote(t,p.peer,directPolls.voteText(post,chosen))}
    catch{result={error:'uncertain'}}
    if(!live||active!==t||!wrap.isConnected)return;
    busy=false;
    if(result?.sent)mine=chosen.slice();
    refresh();
    if(!result?.sent)notice(pollError(result||{}));
    return
   }
   if(t.jid!==post.jid)return;
   busy=true;refresh();
   const r=await ask('votePoll',{jid:post.jid,name:t.name,id:post.id,text:post.text,options:options.filter((_,i)=>chosen[i])});
   if(!live||active!==t)return;
   busy=false;refresh();
   if(r.error||!r.id)return notice(pollError(r));
   if(t.historical){notice(label('ההצבעה נשלחה','Vote submitted'));await messages(t,'open');return}
   await messages(t,'sync')
  }
 }
