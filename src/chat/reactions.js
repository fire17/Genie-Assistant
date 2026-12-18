// A tap on a reaction badge opens a read-only breakdown. Changing or
// removing a reaction uses exactly the same approval flow as the toolbar.
async function reactionDetails(bubble){
 const s=find(bubble);
 if(!s?.post||!valid(s)||protectedPost(s.post)||!bar.hidden)return;
 const p=s.post;
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 selected=s;
 const {list}=frame(s,l('תגובות','Reactions'),s.chat.name);
 const loading=node('div','selText',l('טוען…','Loading…'));list.append(loading);
 const rows=[];
 if(s.chat.wa){
  const res=await window.waChat.action(s.chat,'reactionPeople',{id:p.id});
  if(!list.isConnected||selected!==s)return;
  if(!valid(s)||res.error||!Array.isArray(res.people)){
   loading.textContent=l('התגובות אינן זמינות כעת','Reactions are unavailable');return
  }
  for(const person of res.people)rows.push(person)
 }else if(p.ownReaction)rows.push({mine:true,emoji:p.ownReaction});
 loading.remove();
 const tabs=node('div','reactionFilter'),roster=node('div','reactionRoster');
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label',l('סינון לפי תגובה','Filter by reaction'));
 const grouped=new Map();
 for(const person of rows){
  const label=window.genieEmoji.canonical(person.emoji)||person.emoji;
  person.glyph=label;grouped.set(label,(grouped.get(label)||0)+1)
 }
 const format=new Intl.DateTimeFormat(stage.dir==='ltr'?'en':'he-IL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 function show(glyph){
  for(const b of tabs.children)b.setAttribute('aria-pressed',b.dataset.choice===glyph);
  const batch=document.createDocumentFragment();
  for(const person of rows){
   if(glyph&&person.glyph!==glyph)continue;
   const mine=person.mine,desc=node('div');
   const label=mine?l('אני','You'):person.label||(s.chat.group?l('חבר/ת קבוצה','Group member'):s.chat.name);
   desc.append(node('bdi','',label));
   const canRemove=mine&&person.emoji===p.ownReaction&&p.hasPeer!==false;
   if(canRemove)desc.append(node('small','',l('לחיצה להסרת התגובה','Tap to remove')));
   const row=canRemove?btn('','reactionPerson',()=>{
    if(valid(s)&&s.post.ownReaction===person.emoji)reaction(s,person.emoji);
    else{close();notice(l('התגובה השתנתה','This reaction changed'))}
   }):node('div','reactionPerson');
   if(canRemove)row.dataset.act='removeReaction';
   row.append(node('bdi','reactionIcon',person.glyph),desc);
   if(person.at)row.append(node('bdi','reactionAt',format.format(person.at)));
   batch.append(row)
  }
  roster.replaceChildren(batch);roster.scrollTop=0
 }
 function tab(glyph,count){
  const key=btn('','',()=>show(glyph));key.dataset.choice=glyph;
  key.append(node('bdi',glyph?'reactionIcon':'',glyph||l('הכול','All')),node('small','',String(count)));
  tabs.append(key)
 }
 if(rows.length){tab('',rows.length);for(const [g,n] of grouped)tab(g,n);list.append(tabs,roster);show('')}
 else list.append(node('div','selText',l('אין תגובות כרגע','No reactions yet')));
 if(p.hasPeer!==false)list.append(action('changeReaction',p.ownReaction?l('החלפת תגובה','Change reaction'):l('הוספת תגובה','Add reaction'),'smile',()=>{
  close();window.genieEmoji.open(e=>reaction(s,e))
 }));
 list.querySelector('button')?.focus({preventScroll:true})
}
