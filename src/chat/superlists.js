// Main → SuperLists → subset → conversation. Only the final tap opens a
// provider thread. Keep this view local to the mounted info sheet so closing
// it releases the roster, any unsaved selections and all navigation state.
const superLists=(()=>{
 const key=by('superListKey'),l=inboxLabel;
 lineArt.superChannel='M3 10l13-6v16L3 14zm3 6v3a2 2 0 0 0 4 0v-2m9-9q4 4 0 8';
 lineArt.family='M12 20 3.6 11.7C-1 6 6.3 0 12 6.6 17.7 0 25 6 20.4 11.7Z';
 lineArt.beaker='M9 3h6M10 3v6l-6 9a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-6-9V3M7.3 13h9.4';
 const names=()=>({
  family:l('משפחה','Family'),kids:'Genie 4Kids',senior:'Genie Senior',beta:l('בודקי בטא','Beta testers'),
  groups:l('קבוצות','Groups'),channels:l('ערוצים','Channels'),agents:l('סוכנים','Agents'),
  unread:l('לא נקראו','Unread'),favorites:l('מועדפים','Favorites')
 });
 const glyph={family:'family',beta:'beaker',groups:'people',channels:'superChannel',agents:'agents',unread:'bubble',favorites:'star'};
 const counter=n=>l(n===1?'שיחה אחת':n+' שיחות',n===1?'1 chat':n+' chats');
 const eligible=()=>mode==='inbox'&&!active&&inboxMain.active==='main'&&!search.value.trim()&&!window.waChat?.query&&!glass.dataset.picking&&!glass.dataset.reordering;
 const canOpen=()=>eligible()&&by('chatInfo').hidden&&menu.hidden&&stage.classList.contains('in-chat');
 const identity=t=>JSON.stringify((t.mainMembers||t.archiveMembers||[t.root||t]).map(inboxMain.key));
 function roster(source){
  return source.filter(t=>!inboxArchive.archived(t)).sort(inboxOrder)
 }
 function collections(rows){
  const auto=new Map(superListRules.lists(rows).map(({id,items})=>[id,items]));
  const manual=new Map();
  for(const {id,items} of inboxLayout.superLists(rows)){
   const title=items.slice(0,2).map(t=>t.name).join(' · ')+(items.length>2?' +'+(items.length-2):'');
   manual.set('stack:'+id,{title,items})
  }
  for(const [id,list] of inboxLists){
   const items=rows.filter(t=>list.members.has(t.id));
   if(list.rank)sortDraftList(items,list);
   manual.set(id,{title:list.name,items})
  }
  return {auto,manual}
 }
 function badge(n){
  const mark=node('span','superCount',n>999?'999+':n);
  mark.setAttribute('aria-label',l(n+' הודעות שלא נקראו',n+' unread messages'));return mark
 }
 function open(trigger=key){
  if(!canOpen())return;
  window.waChat?.cancelInboxOpen?.();search.blur();
  const head=node('div','infoBar superHead'),body=node('div','superBody scroll');
  const title=node('h2'),prev=dockBtn('next',l('חזרה','Back'),back,'infoBack');
  const content=node('div','superContent'),tabs=node('div','superTabs'),tools=node('div','superTools');
  const field=node('label','lookup'),find=node('input'),alert=node('small','superAlert');
  field.append(iconEl('search'),find);find.type='search';find.autocomplete='off';
  find.placeholder=l('חיפוש שיחות','Search chats');find.setAttribute('aria-label',find.placeholder);
  alert.setAttribute('role','alert');body.append(content);
  const more=btn(l('עוד שיחות','Show more'),'superMore',()=>{limit+=60;paint()});
  const labels=names(),edits=new Map(),positions=new Map();
  let focus='',subset='',editing=false,limit=60,rows,data,last='',broadcast;
  const matches=t=>!find.value.trim()||t.name.toLocaleLowerCase().includes(find.value.trim().toLocaleLowerCase());
  const cast=btn(l('תפוצה חכמה','Smart broadcast'),'castStart',()=>{
   const original=find.value,query=original.trim().toLocaleLowerCase();
   const current=()=>items().filter(t=>!query||t.name.toLocaleLowerCase().includes(query));
   if(broadcast||!current().some(smartBroadcast.available))return;
   const top=body.scrollTop;
   broadcast=smartBroadcast.open({items:current,head,body,tools,prev,title,exit(){
    broadcast=null;chatInfo.querySelector('.castFoot')?.remove();body.replaceChildren(content);
    navigate(data.manual.has(focus)||data.auto.has(focus)?focus:'',data.auto.has(subset)?subset:'');
    find.value=original;paint();body.scrollTop=top;
    if(cast.isConnected)cast.focus({preventScroll:true})
   }})
  });
  cast.prepend(iconEl('superChannel'));
  const route=()=>editing?'edit':subset||focus;
  const items=()=>data.manual.get(focus)?.items||data.auto.get(subset||focus)||[];
  const roleKeys=()=>focus==='family'?['kids','senior']:['beta'];
  function back(){
   if(broadcast)return broadcast.back();
   if(editing)return navigate(focus,subset);
   if(focus)return navigate('');
   closeChatInfo()
  }
  function navigate(next,part='',edit=false){
   positions.set(route(),body.scrollTop);
   focus=next;subset=part;editing=edit;limit=60;
   edits.clear();alert.textContent='';find.value='';find.dir=stage.dir;
   const name=data.manual.get(focus)?.title||labels[focus]||'SuperLists';
   title.textContent=editing?l('ניהול · ','Manage · ')+name:name;
   chatInfo.setAttribute('aria-label',title.textContent);
   head.replaceChildren(prev,title);
   if(editing){
    const done=btn(l('שמירה','Save'),'superSave',commit);head.append(done)
   }else if(!focus){
    head.append(dockBtn('plus',l('רשימה חדשה','New list'),()=>{closeChatInfo();editInboxList(key)}))
   }else if(focus==='family'||focus==='beta'){
    head.append(btn(l('ניהול','Manage'),'superManage',()=>navigate(focus,subset,true)))
   }
   tools.replaceChildren();
   if(focus&&!editing)tools.append(tabs);
   if(focus)tools.append(field);
   tools.hidden=!focus;
   if(editing)tools.append(alert);
   body.classList.toggle('superOverview',!focus);
   if(focus&&!editing)renderTabs();
   paint();
   body.scrollTop=positions.get(route())||0;
   prev.focus({preventScroll:true})
  }
  function card(id,list,label,subtitle){
   const b=btn('','superCard',()=>navigate(id)),slot=node('span','superGlyph');
   b.dataset.list=glyph[id]?id:'manual';
   if(glyph[id]||!list.length)slot.append(iconEl(glyph[id]||'layer'));
   else{
    slot.classList.add('superFan');
    for(const t of list.slice(0,3).reverse())slot.append(avatar(t,true))
   }
   const text=node('span','superText');
   text.append(node('bdi','',label),node('small','',subtitle||counter(list.length)));
   b.append(slot,text);
   const total=list.reduce((n,t)=>n+(t.unread||0),0);
   if(total)b.append(badge(total));
   b.append(iconEl('next','superArrow'));return b
  }
  function overview(){
   const grid=node('div','superGrid'),manual=node('div','superGrid manualLists');
   for(const [id,{items,title}] of data.manual)manual.append(card(id,items,title));
   if(!manual.childElementCount)manual.append(node('p','superHint',l('לחיצה ארוכה על שיחה וגרירה מעל שיחה אחרת יוצרות SuperList.','Hold a chat and drag it onto another to create a SuperList.')));
   const family=data.auto.get('family');
   grid.append(card('family',family,labels.family,'Genie 4Kids · '+data.auto.get('kids').length+'   /   Genie Senior · '+data.auto.get('senior').length));
   for(const id of ['beta','groups','unread','favorites','channels','agents']){
    const list=data.auto.get(id);
    if(!list.length&&['channels','agents'].includes(id))continue;
    grid.append(card(id,list,labels[id]))
   }
   const section=text=>node('h3','superSection',text);
   content.replaceChildren(section(l('SuperLists שלי','My SuperLists')),manual,section(l('בניהול אוטומטי','Auto-managed SuperLists')),grid)
  }
  function renderTabs(){
   let ids=[];
   if(focus==='family')ids=['kids','senior'];
   if(focus==='groups')ids=[...data.auto.keys()].filter(id=>id.startsWith('groups:'));
   tabs.hidden=!ids.length;
   if(!ids.length)return;
   tabs.replaceChildren(...['',...ids].map(id=>{
    const name=id?labels[id]||window.sourceStrip.label(id.slice(7)):l('הכל','All');
    const button=btn(name,'',()=>{if(id!==subset)navigate(focus,id)});
    button.setAttribute('aria-pressed',String(id===subset));
    button.append(node('small','',String(data.auto.get(id||focus).length)));
    return button
   }));
   const current=tabs.querySelector('[aria-pressed=true]');
   if(current)current.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  function member(t){
   const id=identity(t),name=node('bdi','',t.name),text=node('span','superText');
   const source=new Set((t.mainMembers||t.archiveMembers||[t]).map(m=>window.sourceStrip.label(inboxMain.source(m))));
   text.append(name,node('small','',[...source].join(' · ')));
   if(!editing){
    const b=btn('','superMember',()=>{
     const live=items().find(m=>identity(m)===id);
     if(!live)return;
     closeChatInfo();openRoom(live.root||live)
    });
    b.append(avatar(t,true),text);
    if(t.unread)b.append(badge(t.unread));
    b.append(iconEl('next','superArrow'));return b
   }
   const row=node('div','superMember'),options=node('div','superOptions');
   const auto=superListRules.autoRoles(t);
   for(const role of roleKeys()){
    const fixed=auto.includes(role),tag=fixed?l('מהמעבדה','From Lab'):role==='beta'?l('בטא','Beta'):role==='kids'?'4Kids':'Senior';
    const toggle=btn(tag,'',()=>{
     const values=new Set(edits.get(id)||superListRules.roles(t));
     if(values.has(role))values.delete(role);else values.add(role);
     edits.set(id,[...values]);toggle.setAttribute('aria-pressed',String(values.has(role)))
    });
    toggle.disabled=fixed;toggle.dataset.role=role;
    toggle.setAttribute('aria-label',t.name+' · '+labels[role]);
    toggle.setAttribute('aria-pressed',String(fixed||(edits.get(id)||superListRules.roles(t)).includes(role)));
    options.append(toggle)
   }
   row.append(avatar(t,true),text,options);return row
  }
  function paint(){
   if(!focus)return overview();
   const query=find.value.trim().toLocaleLowerCase(),panel=node('div','superMembers');
   const list=(editing?rows.filter(superListRules.canAssign):items()).filter(matches);
   if(!editing&&list.some(smartBroadcast.available))panel.append(cast);
   if(editing)panel.append(node('p','superHint',l('הסימון מקומי במכשיר הזה בלבד. הוא לא משתף שיחות או משנה הרשאות.','Labels stay on this device. They don’t share chats or change permissions.')));
   if(list.length){
    for(const t of list.slice(0,limit))panel.append(member(t));
    if(list.length>limit)panel.append(more)
   }else{
    const canAdd=!editing&&!query&&['family','beta'].includes(focus);
    panel.append(node('p','superHint',query?l('אין שיחות תואמות','No matching chats'):l('אין כאן עדיין שיחות מהראשי','No chats from Main here yet')));
    if(canAdd)panel.append(btn(l('בחירת שיחות','Choose chats'),'superMore',()=>navigate(focus,subset,true)))
   }
   content.replaceChildren(panel)
  }
  function commit(){
   // Resolve against the current account again. Never apply a pending
   // choice to a replacement chat or an expanded set of linked routes.
   const current=new Map(roster(inboxSource()).map(t=>[identity(t),t]));
   const changes=new Map();
   for(const [id,values] of edits){
    const t=current.get(id);
    if(!t||!superListRules.canAssign(t)){
     alert.textContent=l('הרשימה השתנתה. יש לחזור ולבחור שוב.','Chats changed. Go back and select again.');return
    }
    const selected=roleKeys();
    changes.set(t,[...superListRules.roles(t).filter(v=>!selected.includes(v)),...values.filter(v=>selected.includes(v))])
   }
   if(changes.size&&!superListRules.assign(changes)){
    alert.textContent=l('השמירה נכשלה. נסו שוב.','Couldn’t save on this device. Try again.');return
   }
   rows=[...current.values()];data=collections(rows);last='';navigate(focus,subset)
  }
  function update(source){
   if(!eligible())return closeChatInfo();
   const next=roster(source);
   const initial=!data;
   rows=next;
   // The row objects can be replaced during a sync even if their labels
   // are unchanged. Refresh tap targets without rebuilding the focused UI.
   data=collections(rows);
   const signature=JSON.stringify([
    rows.map(t=>[identity(t),t.name,t.unread,!!t.fav,!!t.group,!!t.broadcast,superListRules.roles(t),superListRules.autoRoles(t)]),
    [...data.manual].map(([id,list])=>[id,list.title,list.items.map(identity)])
   ]);
   if(broadcast){broadcast.update();return}
   if(last===signature)return;
   last=signature;
   if(initial)return;
   if(focus&&!data.manual.has(focus)&&!data.auto.has(focus))return navigate('');
   if(subset&&!data.auto.has(subset))return navigate(focus);
   if(focus&&!editing)renderTabs();
   const scroll=body.scrollTop;paint();body.scrollTop=scroll
  }
  find.oninput=()=>{find.dir=find.value?'auto':stage.dir;limit=60;body.scrollTop=0;paint()};
  body.update=update;
  chatInfo.restoreTo=trigger;chatInfo.back=back;
  chatInfo.replaceChildren(head,tools,body);chatInfo.hidden=false;
  by('inbox').inert=by('room').inert=true;
  update(inboxSource());navigate('')
 }
 function sync(source){
  const hidden=mode!=='inbox'||inboxMain.active!=='main'||!!search.value.trim()||!!window.waChat?.query;
  if(key.hidden!==hidden)key.hidden=hidden;
  if(!by('chatInfo').hidden)by('chatInfo').querySelector('.superBody')?.update(source)
 }
 function refresh(){
  const body=by('chatInfo').querySelector('.superBody');
  if(body)body.update(inboxSource())
 }
 key.append(iconEl('layer'));key.onclick=()=>open();
 return {canOpen,open,sync,refresh}
})();
