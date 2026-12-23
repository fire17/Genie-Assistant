// A separately granted host capability opens the interactive desk. No disk history.
const orbitProject=(()=>{
 const t=(en,he)=>stage.dir==='ltr'?en:he;
 const kinds={'Main session':['Main session','שיחה ראשית'],'Side chat':['Side chat','שיחת צד'],Agent:['Agent','סוכן']};
 const labels={
  Approval:['Waiting for approval','ממתין לאישור'],'Input requested':['Waiting for your reply','ממתין לתשובה שלך'],
  'Possible question':['May need a reply','אולי נדרשת תשובה'],'Plan only?':['May still be a plan','ייתכן שיש רק תוכנית'],
  'Blocked?':['Possible blocker','חסם אפשרי'],Working:['Working','בעבודה'],Quiet:['No recent activity','אין פעילות לאחרונה'],
  Failed:['Last turn failed','הסבב האחרון נכשל'],Stopped:['Interrupted','נעצר'],Review:['Turn ended','הסבב הסתיים'],
  'Reported done':['Reported complete','דווח שהושלם'],'No turn':['No activity yet','טרם התחיל'],
  Writing:['Writing a reply','כותב תשובה'],Responded:['Replied','השיב'], 'Running command':['Running a command','מריץ פקודה'],
  'Ran command':['Ran a command','הריץ פקודה'],'File changes':['Editing files','עורך קבצים'],
  'Web search':['Searching the web','מחפש ברשת'],'Agent activity':['Coordinating agents','מתאם בין סוכנים'],'Tool activity':['Using a tool','משתמש בכלי']
 };
 const reasons={
  Approval:['Approval is pending in Codex.','ממתין לאישור בקודקס.'],
  'Input requested':['Codex is waiting for your answer.','קודקס ממתין לתשובה שלך.'],
  'Possible question':['Orbit detected a possible question in the last reply.','נראה שהתשובה האחרונה כוללת שאלה. כדאי לבדוק בקודקס.'],
  'Plan only?':['Orbit found a plan without clear evidence of implementation.','זוהתה תוכנית. עדיין אין עדות ברורה למימוש.'],
  'Blocked?':['The last reply suggests work may be blocked.','לפי התשובה האחרונה, ייתכן שמשהו מעכב את העבודה.'],
  'Reported done':['Completion was reported. Delivery has not been independently verified here.','הסיום דווח בשיחה. המסירה עצמה עדיין לא אומתה כאן.'],
  Quiet:['Codex still marks this session active. No activity has been observed for over five minutes.','השיחה עדיין פעילה בקודקס. לא נצפתה בה פעילות כבר יותר מחמש דקות.'],
  Failed:['The last turn failed. Review the error in Codex.','הסבב האחרון נכשל. פרטי השגיאה נמצאים בקודקס.']
 };
 const translations={Audio:'שמע',Realtime:'זמן אמת','Design & layout':'עיצוב וממשק',Delivery:'הפצה','Privacy & access':'פרטיות והרשאות',Performance:'ביצועים','Data & sync':'נתונים וסנכרון',Automation:'אוטומציה',Agents:'סוכנים',Jerry:'ג׳רי','Voice design':'עיצוב בקול','Dev mode':'מצב פיתוח',Messaging:'הודעות',Composer:'שורת ההודעה','Phone providers':'ספקים בטלפון','Web & iPhone':'ווב ואייפון',Calls:'שיחות קוליות'};
 const translated=s=>t(s,Object.hasOwn(translations,s)?translations[s]:s);
 const label=k=>t(...(labels[k]||labels.Working));
 const count=(n,one,many,single,plural)=>t(n+' '+(n===1?one:many),n===1?single:n+' '+plural);
 const files=n=>count(n,'file changed','files changed','קובץ אחד השתנה','קבצים השתנו');
 const checks=n=>count(n,'check passed','checks passed','בדיקה אחת עברה','בדיקות עברו');
 const failed=n=>count(n,'check failed','checks failed','בדיקה אחת נכשלה','בדיקות נכשלו');
 const glyphs={
  search:'<circle cx="10.5" cy="10.5" r="7.3"/><path d="m16 16 5 5"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  next:'<path d="m9 5 7 7-7 7"/>',
  turn:'<path d="M4 4v8a3 3 0 0 0 3 3h13m-5-5 5 5-5 5"/>',
  main:'<circle cx="12" cy="12" r="3.5"/><ellipse rx="11" ry="5" cx="12" cy="12" transform="rotate(-34 12 12)"/><path d="M5 9a8 8 0 0 1 9-5m5 11a8 8 0 0 1-9 5"/>',
  side:'<path d="M21 10.7a8.8 8.8 0 0 1-9.1 8.1 10 10 0 0 1-3.6-.6L3 20l1.6-4.7A7.8 7.8 0 0 1 3 10.7C3 6.2 7 3 12 3s9 3.2 9 7.7Z"/><path d="M8 11h.1m3.9 0h.1m3.9 0h.1" stroke-width="2.4"/>',
  agent:'<path d="M11.5 3c.8 6 3.5 8.7 9 9.5-5.5.8-8.2 3.5-9 9-.8-5.5-3.5-8.2-9-9C8 11.7 10.7 9 11.5 3ZM19 2v5m-2.5-2.5h5"/>',
  alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3.5h.01"/>',
  topic:'<path d="M3.5 5a1.5 1.5 0 0 1 1.5-1.5h7l8.5 8.5a1.8 1.8 0 0 1 0 2.5l-6 6a1.8 1.8 0 0 1-2.5 0L3.5 12Z"/><circle cx="8" cy="8" r="1"/>',
  check:'<path d="m4 12 5 5L20 6"/>'
 };
 function icon(key){
  const n=node('span','opIcon op-'+key);
  n.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+glyphs[key]+'</svg>';
  return n
 }
 // The mark is ornamental. Activity counts always have a textual equivalent.
 function artwork(){
  const n=node('span','opArt');
  n.innerHTML='<svg viewBox="0 0 156 118" aria-hidden="true"><defs>'+
   '<radialGradient id="opLight"><stop stop-color="#75eefb" stop-opacity=".32"/><stop offset="1" stop-color="#618cee" stop-opacity="0"/></radialGradient>'+
   '<radialGradient id="opMoon" cx=".3" cy=".16" r=".91"><stop stop-color="#effffe"/><stop offset=".25" stop-color="#a4fbef"/><stop offset=".56" stop-color="#78bff5"/><stop offset=".84" stop-color="#6767c2"/><stop offset="1" stop-color="#343873"/></radialGradient>'+
   '<linearGradient id="opPath"><stop stop-color="#84d7fa" stop-opacity=".09"/><stop offset=".46" stop-color="#dafff9"/><stop offset="1" stop-color="#afa3fe" stop-opacity=".28"/></linearGradient></defs>'+
   '<circle fill="url(#opLight)" cx="78" cy="59" r="58"/><g fill="none" stroke="#b8dfff" stroke-width=".8">'+
   '<circle cx="78" cy="59" r="48" opacity=".26"/><circle cx="78" cy="59" r="37" opacity=".36"/><ellipse cx="78" cy="59" rx="74" ry="26" transform="rotate(-27 78 59)" opacity=".55"/>'+
   '<ellipse cx="78" cy="59" rx="63" ry="19" transform="rotate(24 78 59)" opacity=".32"/></g>'+
   '<circle cx="78" cy="59" r="23" fill="url(#opMoon)"/><path d="M4 59a74 26 0 0 0 148 0" transform="rotate(-27 78 59)" stroke="url(#opPath)" stroke-width="1.65" fill="none"/>'+
   '<circle cx="133" cy="24" r="5" fill="url(#opMoon)"/><circle cx="44" cy="25" r="3" fill="#d9baff"/><circle cx="109" cy="79" r="3.5" fill="#fcdebd"/>'+
   '<path fill="#e4ffff" d="m21 62 1.3 4.6L27 68l-4.7 1.4L21 74l-1.4-4.6L15 68l4.6-1.4Z"/><g fill="#f3fbff"><circle cx="118" cy="43" r="1.6"/><circle cx="68" cy="106" r="1.6"/><circle cx="147" cy="68" r="1.4"/><circle cx="30" cy="36" r="1"/></g></svg>';
  return n
 }
 let desk;
 let target,full,timer,ticket=0,revision=0,last=0,model,ui,scope,expanded,topic,query,limit,related;
 const views=()=>[['active',t('Now','עכשיו')],['needs',t('Review','לבדיקה')],['topics',t('Topics','נושאים')],['all',t('All','הכול')]];
 const pending=r=>model.warming&&!r.active;
 // A failed command can be followed by a successful retry in the same turn.
 // The project index decides what warrants attention. Preserve command counts as evidence.
 const needsReview=r=>!pending(r)&&r.needs;
 const urgent=r=>r.state==='Failed'||r.state==='Approval'||r.state==='Input requested';
 const running=r=>r.active&&r.state==='Working'&&!needsReview(r);
 const kind=r=>t(...kinds[r.kind]);
 const action=r=>pending(r)?t('Checking status…','בודק מצב…'):label(r.active&&r.state==='Working'&&Object.hasOwn(labels,r.step)?r.step:r.state);
 const description=r=>[r.edits&&files(r.edits),r.checks&&checks(r.checks),r.failed&&failed(r.failed),r.queued&&t(r.queued+' queued',r.queued+' בתור')].filter(Boolean);
 function reset(){scope='active';expanded=topic=query=related='';limit=30}
 function stop(){
  if(!target)return;
  clearInterval(timer);ticket++;
  if(full)window.GenieHost?.projectOrbit?.(0,false,0);
  wipe();target=null;ui=null
 }
 function wipe(){
  desk?.destroy();desk=null;
  revision=last=0;model=null;reset();
  if(!full){target?.querySelector('.opCard')?.remove();return}
  if(!ui)return;
  ui.input.value='';ui.search.hidden=true;ui.find.hidden=true;ui.tabs.hidden=true;
  ui.body.replaceChildren();ui.summary.textContent=t('Waiting for the paired Mac…','ממתין למק המצומד…');
  ui.totals.textContent=t('This view reconnects automatically.','החיבור יתחדש אוטומטית.');
  ui.live.classList.remove('opLive');ui.live.textContent=t('Connecting','מתחבר');
  ui.queryMode(false)
 }
 function poll(){
  if(!target?.isConnected){stop();return}
  if(document.hidden)return;
  if(last&&performance.now()-last>11500)wipe();
  window.GenieHost.projectOrbit(++ticket,full,revision)
 }
 function card(){
  if(target.querySelector('.opCard'))return;
  const b=btn(null,'opCard',()=>{detail=orbitProject;renderDock()}),copy=node('span','opIntro');
  copy.append(node('strong','','Genie Chat'),node('span','',t('Orbit · View live work','Orbit · צפייה בפעילות הפרויקט')));
  b.append(artwork(),copy,icon('next'));target.prepend(b)
 }
 function back(){
  if(!full||!ui||!model)return false;
  if(desk?.back())return true;
  if(related){related='';expanded=''}
  else if(topic){topic='';expanded=''}
  else if(!ui.search.hidden){ui.queryMode(false);query='';ui.input.value='';expanded=''}
  else return false;
  limit=30;render(true);return true
 }
 function choose(id){
  expanded=topic=related=query='';limit=30;scope=id;
  ui.input.value='';ui.queryMode(false);render(true)
 }
 function start(list,inside){
  if(typeof window.GenieHost?.projectOrbit!=='function')return;
  target=list;full=inside;
  if(full){
   reset();list.classList.add('opPage');
   const bar=page.querySelector('.titlebar'),title=bar.querySelector('h2');
   bar.classList.add('opBar');title.textContent='Orbit';
   bar.querySelector('button').setAttribute('aria-label',t('Back','חזרה'));
   const live=node('span','opStatus'),find=btn(null,'opSearchButton',()=>{ui.queryMode(true);ui.input.focus()});
   live.setAttribute('role','status');find.setAttribute('aria-label',t('Search all sessions','חיפוש בכל השיחות'));find.append(icon('search'));
   const search=node('div','opSearch'),input=node('input','opQuery'),close=btn(null,'opSearchButton',()=>{topic=related='';back();find.focus()});
   close.append(icon('close'));close.setAttribute('aria-label',t('Close search','סגירת החיפוש'));
   input.placeholder=t('Search sessions and topics','חיפוש שיחות ונושאים');input.dir='auto';
   input.type='search';input.setAttribute('aria-label',input.placeholder);input.autocomplete='off';input.spellcheck=false;
   input.oninput=()=>{expanded=topic=related='';query=input.value.trim().toLowerCase();limit=30;render(true)};
   input.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close.click()}};
   search.append(input,close);bar.append(live,find,search);
   const hero=node('div','opHero'),copy=node('div','opIntro'),summary=node('p','opSummary'),totals=node('p','opTotals');
   copy.append(node('h3','','Genie Chat'),summary,totals);hero.append(copy,artwork());
   const tabs=node('div','opTabs'),body=node('div','opBody');
   tabs.setAttribute('role','group');tabs.setAttribute('aria-label',t('Project views','תצוגות הפרויקט'));
   for(const [id,text] of views()){
    const b=btn(text,'',()=>choose(id));b.dataset.scope=id;tabs.append(b)
   }
   function queryMode(on){
    search.hidden=!on;find.hidden=on||!model;live.hidden=title.hidden=on;
    hero.hidden=on;tabs.hidden=on||!model;
    list.classList.toggle('opSearching',on);
    desk?.searching(on)
   }
   list.append(hero,tabs,body);
   list.addEventListener('scroll',()=>tabs.classList.toggle('opPinned',list.scrollTop>=hero.offsetHeight&&list.scrollTop>0),{passive:true});
   ui={live,find,search,input,summary,totals,tabs,body,hero,queryMode};
   wipe()
  }
  timer=setInterval(poll,inside?1050:2400);poll()
 }
 function stamp(at){
  const n=node('time','opTime');
  if(!at)return n;
  const d=new Date(at*1000),locale=t('en-GB','he-IL');
  n.dateTime=d.toISOString();
  n.textContent=d.toDateString()===new Date().toDateString()?d.toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hour12:false}):d.toLocaleDateString(locale,{day:'numeric',month:'short'});
  return n
 }
 function group(key,id){
  topic=key;related=id;expanded='';limit=30;render(true)
 }
 function link(text,fn,cls='opLink'){
  const button=btn(null,cls,fn);
  button.append(node('bdi','',text),icon('next'));return button
 }
 function proof(item,map){
  const panel=node('div','opDetail');
  panel.id='opDetail';
  if(desk)panel.append(link(t('Open conversation','פתיחת השיחה'),()=>desk.open('room',item.key),'opParent'));
  const parent=map.get(item.parent);
  if(pending(item)){panel.append(node('p','',action(item)));return panel}
  if(reasons[item.state])panel.append(node('p','opWhy',t(...reasons[item.state])));
  if(item.failed)panel.append(node('p','opWhy',t('Counts include every attempt, even if a later check passed.','הספירה כוללת גם ניסיונות שנכשלו לפני בדיקה חוזרת שהצליחה.')));
  const evidence=description(item);
  const heading=node('div','opProof');
  heading.append(node('strong','',t('Latest turn','בסבב האחרון')),node('p','',evidence.join(' · ')||t('No file changes or checks recorded.','לא נרשמו שינויי קבצים או בדיקות.')));
  panel.append(heading);
  const hasChildren=model.rows.some(r=>r.parent===item.key);
  if(hasChildren&&related!==item.key)
   panel.append(link(t('Sessions under ','שיחות תחת ')+item.name,()=>group(topic,item.key),'opParent'));
  if(parent&&related!==parent.key)
   panel.append(link(t('Related sessions · ','שיחות קשורות · ')+parent.name,()=>group(topic,parent.key),'opParent'));
  if(item.topics.length){
   const topics=node('div','opTags');
   topics.append(node('strong','',t('Explore topics','מעבר לנושא')));
   for(const tag of item.topics){
    const a=btn(translated(tag),'opTopic',()=>group(tag,''));
    a.dir='auto';topics.append(a)
   }
   panel.append(topics)
  }
  return panel
 }
 function row(item,map,duplicate){
  const open=item.key===expanded,review=needsReview(item);
  const root=node('div','opRow');
  root.dataset.key=item.key;
  root.dataset.state=review?'alert':running(item)?'running':'idle';
  const b=btn(null,'opMain',()=>{
   if(desk){desk.open('room',item.key);return}
   expanded=open?'':item.key;render();
   if(!open){
    const el=ui.body.querySelector('.opMain[aria-expanded=true]')?.parentElement;
    if(el){
     const box=el.getBoundingClientRect(),viewport=target.getBoundingClientRect();
     const delta=Math.min(box.top-viewport.top-ui.tabs.getBoundingClientRect().height-8,box.bottom-viewport.bottom+20);
     if(delta>0)target.scrollTop+=delta/(viewport.height/target.offsetHeight||1)
    }
   }
  });
  b.dataset.opFocus=item.key;
  if(!desk)b.setAttribute('aria-expanded',String(open));
  if(open)b.setAttribute('aria-controls','opDetail');
  const glyph=review?'alert':item.kind==='Main session'?'main':item.kind==='Agent'?'agent':'side';
  const track=node('span','opRail');track.append(icon(glyph));
  const copy=node('span','opCopy'),name=node('bdi','opName',item.name);
  const status=node('span','opAction');
  status.append(node('span','',kind(item)),node('span','',action(item)));
  copy.append(name,status);
  const parent=map.get(item.parent),context=parent&&(item.kind==='Agent'||duplicate||parent.kind!=='Main session');
  if(context){
   const source=node('span','opSource');source.append(icon('turn'),node('bdi','',parent.name));copy.append(source)
  }
  if(duplicate){
   const disambiguator=item.topics.slice(0,2).map(translated).join(' · ');
   copy.append(node('span','opIdentity',(disambiguator?disambiguator+' · ':'')+'#'+item.key.slice(0,5).toUpperCase()))
  }
  if(!open&&!pending(item)){
   const highlight=item.queued?t(item.queued+' queued',item.queued+' בתור'):
    running(item)&&item.checks&&!item.failed?checks(item.checks):running(item)&&item.edits?files(item.edits):'';
   if(highlight)copy.append(node('span','opEvidence',highlight))
  }
  const end=node('span','opEnd');
  end.append(stamp(item.at),icon('next'));
  b.append(track,copy,end);root.append(b);
  if(open)root.append(proof(item,map));
  return root
 }
 function topicsView(frag,rows){
  const groups=new Map();
  for(const r of rows){
   if(pending(r))continue;
   for(const tag of new Set(r.topics)){
    if(!groups.has(tag))groups.set(tag,[]);
    groups.get(tag).push(r)
   }
  }
  const groupsSorted=[...groups].map(([tag,items])=>({
   tag,items,running:items.filter(running).length,needs:items.filter(needsReview).length
  })).sort((a,b)=>b.running-a.running||b.needs-a.needs||b.items.length-a.items.length||a.tag.localeCompare(b.tag));
  const desc=t('One session can cover several topics.','שיחה אחת יכולה להופיע בכמה נושאים.');
  frag.append(node('p','opLegend',model.warming?t('Collecting topics…','אוסף נושאים…'):desc));
  for(const {tag,items,running,needs} of groupsSorted){
   const b=btn(null,'opGroup',()=>group(tag,''));
   b.dataset.opFocus='topic:'+tag;
   const text=node('span','opCopy');
   const parts=[count(items.length,'session','sessions','שיחה אחת','שיחות')];
   if(running)parts.push(t(running+' working',running+' בעבודה'));
   if(needs)parts.push(t(needs+' to review',needs+' לבדיקה'));
   text.append(node('bdi','opName',translated(tag)),node('span','opGroupStat',parts.join(' · ')));
   b.append(icon('topic'),text,icon('next'));frag.append(b)
  }
  if(!groups.size&&!model.warming)frag.append(node('p','opEmpty',t('No topics found in the latest turns.','לא זוהו נושאים בסבבים האחרונים.')))
 }
 function render(resetScroll=false){
  if(!model||!ui||desk?.active())return;
  const {rows,total,warming}=model;
  const map=new Map(rows.map(r=>[r.key,r])),names=new Map();
  for(const r of rows)names.set(r.name,(names.get(r.name)||0)+1);
  const active=rows.filter(running),needs=rows.filter(needsReview);
  const quiet=rows.filter(r=>r.active&&!running(r)&&!needsReview(r));
  const number=k=>rows.filter(x=>x.kind===k).length;
  const searching=!ui.search.hidden;
  ui.summary.textContent=[active.length?t(active.length+' working',active.length+' בעבודה'):t('No current work','אין עבודה פעילה'),
   warming?t('Checking…','מעדכן…'):needs.length?t(needs.length+' to review',needs.length+' לבדיקה'):t('Nothing flagged','אין התראות')].join(' · ');
  ui.totals.textContent=[count(number('Side chat'),'side chat','side chats','שיחת צד אחת','שיחות צד'),
   count(number('Agent'),'agent','agents','סוכן אחד','סוכנים')].join(' · ');
  ui.tabs.hidden=searching;ui.find.hidden=searching;
  for(const b of ui.tabs.children)b.setAttribute('aria-pressed',String(b.dataset.scope===scope));
  const area=ui.body;
  const oldFocus=document.activeElement?.dataset.opFocus;
  const oldY=target.scrollTop,scale=target.getBoundingClientRect().height/target.offsetHeight||1;
  const visibleTop=target.getBoundingClientRect().top+ui.tabs.getBoundingClientRect().height+8;
  const anchor=!resetScroll&&oldY>0?[...area.querySelectorAll('.opRow')].find(el=>el.getBoundingClientRect().bottom>visibleTop):null;
  const anchorY=anchor?.getBoundingClientRect().top;
  const frag=document.createDocumentFragment();
  function section(title,list,max=limit){
   if(!list.length)return;
   const part=node('section','opSection');
   const head=node('h4','',title);head.append(node('span','',list.length));part.append(head);
   for(const r of list.slice(0,max))part.append(row(r,map,names.get(r.name)>1));
   if(list.length>max&&max===limit)part.append(btn(t('Show more','הצגת עוד'),'opMore',()=>{limit+=30;render()}));
   frag.append(part)
  }
  function empty(s){frag.append(node('p','opEmpty',s))}
  if(rows.length<total)frag.append(node('p','opLegend',t('Showing '+rows.length+' of '+total+' sessions','מוצגות '+rows.length+' מתוך '+total+' שיחות')));
  if(related||topic){
   const heading=related?map.get(related)?.name:translated(topic);
   const resetFilter=btn(null,'opReset',back);
   resetFilter.append(icon('close'),node('bdi','',heading||t('Clear filter','הסרת סינון')));frag.append(resetFilter);
   const list=related?rows.filter(x=>x.key===related||x.parent===related):rows.filter(x=>x.topics.includes(topic));
   if(list.length)section(related?t('Related sessions','שיחות קשורות'):t('Sessions on this topic','שיחות בנושא'),list);
   else empty(t('No matching sessions','אין שיחות מתאימות'))
  }else if(searching){
   const list=rows.filter(x=>!query||[x.name,kind(x),action(x),x.kind,x.state,map.get(x.parent)?.name||'',...x.topics,...x.topics.map(translated)].join(' ').toLowerCase().includes(query));
   if(list.length)section(query?t('Results','תוצאות'):t('All sessions','כל השיחות'),list);
   else empty(t('No results. Try a name or a topic.','לא נמצאו תוצאות. נסה שם או נושא אחר.'))
  }else if(scope==='topics')topicsView(frag,rows);
  else if(scope==='all')section(t('All sessions','כל השיחות'),rows);
  else if(scope==='needs'){
   section(t('Reported by Codex','דווח בקודקס'),needs.filter(urgent));
   section(t('Possible follow-ups','ייתכן שנדרש המשך טיפול'),needs.filter(r=>!urgent(r)));
   if(!needs.length)empty(warming?t('Checking the latest turns…','בודק את הסבבים האחרונים…'):t('Nothing needs review right now.','כרגע אין פריטים לבדיקה.'))
  }else{
   section(t('Working now','עובדים עכשיו'),active);
   const priority=needs.slice().sort((a,b)=>Number(urgent(b))-Number(urgent(a)));
   if(!active.length&&!warming)empty(t('No sessions are working right now.','כרגע אין שיחות פעילות.'));
   section(t('For review','לתשומת לבך'),priority,2);
   if(priority.length>2)frag.append(link(t('Review all '+needs.length,'לכל הפריטים לבדיקה ('+needs.length+')'),()=>choose('needs'),'opMore'));
   section(t('Open but quiet','פתוחות ללא פעילות'),quiet);
   const main=rows.find(r=>r.kind==='Main session');
   if(main&&!main.active&&!needsReview(main))section(t('Main session','שיחה ראשית'),[main]);
   if(!active.length&&!warming)section(t('Recent','פעילות אחרונה'),rows.filter(r=>r!==main&&!r.active&&!needsReview(r)).sort((a,b)=>b.at-a.at).slice(0,4))
  }
  // A live completion should not remove the evidence being read.
  if(expanded&&!frag.querySelector('.opDetail')&&map.has(expanded))
   section(t('Updated while open','המצב התעדכן'),[map.get(expanded)]);
  if(!desk)frag.append(node('p','opFoot',t('Read only · Latest turn per session. Passing checks do not confirm delivery. Review requests in Codex.','לצפייה בלבד · מוצג הסבב האחרון בכל שיחה. הצלחה בבדיקות אינה אישור מסירה. בקשות מאשרים בקודקס.')));
  area.replaceChildren(frag);
  if(oldFocus)[...area.querySelectorAll('[data-op-focus]')].find(b=>b.dataset.opFocus===oldFocus)?.focus({preventScroll:true});
  if(resetScroll)target.scrollTop=0;
  else{
   const match=anchor&&[...area.querySelectorAll('.opRow')].find(r=>r.dataset.key===anchor.dataset.key);
   if(match)target.scrollTop+=(match.getBoundingClientRect().top-anchorY)/scale;
   else target.scrollTop=oldY
  }
 }
 window.genieOrbitReceive=(id,json)=>{
  if(!target||id!==ticket||document.hidden)return;
  try{
   const data=JSON.parse(json);
   if(!data.available){wipe();return}
   if(!full){card();return}
   if(!data.revision){if(last)wipe();return}
   if(data.desk===true&&typeof window.GenieHost?.orbitDesk==='function'&&!desk){
    desk=createOrbitDesk({t,ui,target,icon,stamp,render,evidence:key=>{
     const item=model?.rows.find(r=>r.key===key);
     return item?[action(item),...description(item),...item.topics.map(translated)].join(' · '):''
    }})
   }else if(!data.desk&&desk){wipe();return}
   if(data.snapshot?.v===1&&Array.isArray(data.snapshot.rows)&&data.revision!==revision){
    model=data.snapshot;revision=data.revision;render()
   }
   if(model&&revision===data.revision){
    last=performance.now();
    if(!ui.live.classList.contains('opLive')){
     ui.live.textContent=t('Live','בזמן אמת');ui.live.classList.add('opLive')
    }
   }
  }catch{wipe()}
 };
 document.addEventListener('visibilitychange',()=>{
  if(!target)return;
  if(document.hidden){ticket++;wipe();window.GenieHost.projectOrbit(0,false,0)}
  else poll()
 });
 return {start,stop,back}
})();
