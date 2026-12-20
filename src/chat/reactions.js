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
 let rows=[];
 if(p.feed==='telegram'){
  loading.remove();
  for(const {emoji,count} of p.reactions||[]){
   const mine=p.ownReaction===emoji;
   const label=emoji+'  '+count+(mine?' · '+l('כולל אותי','including you'):'');
   if(mine&&!p.readOnly)list.append(action('remove',label+' · '+l('הסרה','Remove'),'x',()=>reaction(s,emoji)));
   else list.append(node('div','selText',label))
  }
  return
 }
 if(s.chat.wa){
  const res=await window.waChat.action(s.chat,'reactionPeople',{id:p.id});
  if(!list.isConnected||selected!==s)return;
  if(!valid(s)||res.error||!Array.isArray(res.people)){
   loading.textContent=l('התגובות אינן זמינות כעת','Reactions are unavailable');return
  }
  rows=res.people
 }else if(p.ownReaction)rows.push({mine:true,emoji:p.ownReaction});
 loading.remove();
 const tabs=node('div','reactionFilter'),roster=node('div','reactionRoster');
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label',l('סינון לפי תגובה','Filter by reaction'));
 // Only index displayed names from this one response. Closing the dialog
 // drops the input, search index and scroll handler together.
 const search=rows.length>8?node('input'):null;
 const fold=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
 let count;
 if(search){
  list.classList.add('reactionList');
  const field=node('label','reactionSearch');
  search.type='search';search.autocomplete='off';search.spellcheck=false;
  search.setAttribute('autocorrect','off');search.setAttribute('autocapitalize','off');
  search.placeholder=l('חיפוש לפי שם','Search by name');search.setAttribute('aria-label',search.placeholder);
  count=node('bdi');count.setAttribute('role','status');
  field.append(iconEl('search'),search,count);list.append(field);
  search.oninput=show;
  roster.tabIndex=0;roster.setAttribute('role','region');roster.setAttribute('aria-label',l('מי הגיבו','People who reacted'))
 }
 const grouped=new Map();
 for(const person of rows){
  const glyph=window.genieEmoji.canonical(person.emoji)||person.emoji;
  person.glyph=glyph;grouped.set(glyph,(grouped.get(glyph)||0)+1);
  person.label=person.mine?l('אני','You'):person.label||(s.chat.group?l('חבר/ת קבוצה','Group member'):s.chat.name);
  if(search)person.key=fold(person.label)
 }
 const format=new Intl.DateTimeFormat(stage.dir==='ltr'?'en':'he-IL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 let choice='',matches=[],shown=0;
 const more=btn(l('הצגת עוד','Show more'),'reactionMore',()=>{
  roster.focus({preventScroll:true});appendRows()
 });
 function appendRows(){
  if(!list.isConnected||selected!==s)return;
  if(!valid(s)||protectedPost(s.post))return close();
  const batch=document.createDocumentFragment();
  const end=Math.min(shown+24,matches.length);
  for(;shown<end;shown++){
   const person=matches[shown];
   const mine=person.mine,desc=node('div');
   desc.append(node('bdi','',person.label));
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
  if(shown<matches.length)batch.append(more);else more.remove();
  roster.append(batch)
 }
 roster.onscroll=()=>{
  if(shown<matches.length&&document.activeElement!==more&&roster.scrollTop+roster.clientHeight>=roster.scrollHeight-140)appendRows()
 };
 function show(){
  const query=search?fold(search.value):'';
  matches=rows.filter(person=>(!choice||person.glyph===choice)&&(!query||person.key.includes(query)));
  if(count)count.textContent=matches.length+' / '+rows.length;
  shown=0;roster.replaceChildren();roster.scrollTop=0;
  if(matches.length)appendRows();
  else roster.append(node('div','selText',l('לא נמצאו תוצאות','No matching people')))
 }
 function choose(glyph){
  choice=glyph;
  for(const b of tabs.children)b.setAttribute('aria-pressed',b.dataset.choice===glyph);
  show()
 }
 function tab(glyph,count){
  const key=btn('','',()=>choose(glyph));key.dataset.choice=glyph;
  key.append(node('bdi',glyph?'reactionIcon':'',glyph||l('הכול','All')),node('small','',String(count)));
  tabs.append(key)
 }
 if(rows.length){tab('',rows.length);for(const [g,n] of grouped)tab(g,n);list.append(tabs,roster);choose('')}
 else list.append(node('div','selText',l('אין תגובות כרגע','No reactions yet')));
 if(p.hasPeer!==false)list.append(action('changeReaction',p.ownReaction?l('החלפת תגובה','Change reaction'):l('הוספת תגובה','Add reaction'),'smile',()=>{
  close();window.genieEmoji.open(e=>reaction(s,e))
 }));
 list.querySelector('button')?.focus({preventScroll:true})
}
