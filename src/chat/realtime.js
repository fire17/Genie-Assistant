// A visual layer over the currently installed UI. The signed page owns every
// renderer and validation rule. New compositions never carry executable JS.
function createRealtime(link,chatFor,refreshRoom){
 VISUAL_BINDINGS
 const l=inboxLabel,storage='genie.ui.library.v1',lifetime=20*60*1000;
 const personalLocks=visualLocks(by('inbox'),storage);
 // One catalog drives the toolbar, validation, personal versions and previews.
 const catalog=REALTIME_OPTIONS,keys=Object.keys(catalog);
 const enabled=k=>k!=='selectorGap'||!!kindGlass;
 const valid=c=>c&&typeof c==='object'&&!Array.isArray(c)&&Object.keys(c).every(k=>
  k==='shift'?Number.isInteger(c[k])&&Math.abs(c[k])<=256:
  keys.includes(k)&&typeof c[k]==='string'&&Object.hasOwn(catalog[k][2],c[k]));
 const titleOf=k=>l(catalog[k][0],catalog[k][1]);
 const value=(k,v)=>l(...catalog[k][2][v]);
 const detail=(k,c)=>value(k,c[k]||'stock')+(k==='selectorGap'&&c.shift?'  ⁦'+(c.shift<0?'← ':'→ ')+Math.abs(c.shift)+' px⁩':'');
 const desc=c=>keys.filter(k=>c[k]||k==='selectorGap'&&c.shift).map(k=>titleOf(k)+' · '+detail(k,c)).join('  /  ')||'Stock Genie';
 const stored=[...keys,'shift'];
 const clean=c=>Object.fromEntries(stored.filter(k=>c[k]&&c[k]!=='stock').map(k=>[k,c[k]]));
 const stamp=at=>new Date(at).toLocaleString(stage.dir==='ltr'?'en-GB':'he-IL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 const goodTime=t=>Number.isSafeInteger(t)&&t>0&&t<8640000000000000;
 let library={sessions:[],home:{}},offline=false,conflict=false;
 let current=null,layer={},live=null,modal=null,previousFocus,room=null,strip=null,saveTimer;
 let unmount=null,selectedView;
 const canCompose=typeof structuredClone==='function'&&CSS.supports('selector(:has(*))');
 function visualSession(authorized,withSelector=false,initial,local=withSelector){
  return openVisualSession({root:by('inbox'),regions:inboxVisualRegions,authorized,
   discover:true,nodeRoot:local?by('inbox'):null,restoreKeys:Object.keys(initial||{}),
   indicatorInputs:local?{events:inboxEvents,states:inboxVisualStates}:null,
   allowCompare:withSelector,port:local?visualControlPort(l):null,lifetime,signal:new AbortController().signal,
   shift:withSelector&&kindGlass?{
    read:()=>layer.shift||0,
    nudge:(current,delta)=>kindGlass.nudge(layer.selectorGap||'stock',current,delta),
    write:shift=>paint(clean({...layer,shift}))
   }:null})
 }
 function restoreView(view=library.homeView){
  unmount?.();unmount=null;
  if(!canCompose||!view)return;
  let session;
  try{
   session=visualSession(()=>true,false,view,true);
   const result=session.call(JSON.stringify({op:'present',base:0,changes:view}));
   if(result.applied)unmount=session.freeze();
   else session.close()
  }catch{session?.close()}
 }
 function visualCommand(p,m){
  if(!live.views||m.audience!=='single'||m.changes!==undefined||!m.view||typeof m.view!=='object')return false;
  const owner=live;
  if(!owner.session){
   unmount?.();unmount=null;
   try{
    const initial=owner.beforeView===undefined?library.homeView:owner.beforeView;
    owner.session=visualSession(()=>live===owner&&p===room&&Date.now()<owner.until&&
     (owner.voice?!!modal&&!document.hidden&&voiceGranted():link.designReady(p)),!!owner.voice,initial);
    if(initial)owner.session.call(JSON.stringify({op:'present',base:0,changes:initial}))
   }catch{restoreView();return false}
  }
  const result=owner.session.call(JSON.stringify(m.view),!!owner.voice);
  if(result.applied){
   owner.composed=true;
   lastMove=null;lastTarget=null;
   if(!result.previewOnly)selectedView=owner.session.snapshot();
   if(owner.voice){
    result.display=owner.session.display();
    owner.choices.update(result)
   }
   if(!result.previewOnly)record(layer);
   sync()
  }
  return result
 }
 let signature=null,lastTarget=null,lastMove=null;
 try{
  signature=localStorage.getItem(storage);
  if(signature){
   const saved=JSON.parse(signature);
   if(!valid(saved.home)||(saved.favorite&&!valid(saved.favorite))||!Array.isArray(saved.sessions)||saved.sessions.length>20||
    !saved.sessions.every(s=>Number.isSafeInteger(s.base)&&Array.isArray(s.steps)&&s.steps.length&&s.steps.length<=50&&
     s.steps.every(step=>goodTime(step.at)&&valid(step.set))))throw Error();
   library=saved
  }
 }catch{offline=true}
 function persist(){
  clearTimeout(saveTimer);
  if(offline||conflict)return false;
  try{
   if(localStorage.getItem(storage)!==signature){conflict=true;return false}
   let next=JSON.stringify(library);
   while(next.length>512000&&library.sessions.length>1){
    library.sessions.pop();next=JSON.stringify(library)
   }
   localStorage.setItem(storage,next);signature=next;return true
  }catch{offline=true;return false}
 }
 function paint(patch){
  const metrics=['shape','text','spacing','rowSpacing'].some(k=>patch[k]!==layer[k]);
  const panels=metrics?[stream,by('chatRows'),...glass.querySelectorAll('.gcStream,.prStream')].filter(e=>e&&e.clientHeight):[];
  const anchors=panels.map(el=>{
   const bottom=el!==by('chatRows')&&el.scrollHeight-el.scrollTop-el.clientHeight<24;
   const top=el.getBoundingClientRect().top;
   const rect=el.getBoundingClientRect();
   const hit=bottom?null:document.elementFromPoint(rect.left+rect.width/2,top+rect.height*.35);
   let row=hit&&el.contains(hit)?hit:null;
   while(row&&row!==el&&row.parentElement!==el)row=row.parentElement;
   if(row===el)row=null;
   if(!row&&!bottom)row=Array.prototype.find.call(el.children,x=>x.getBoundingClientRect().bottom>top);
   return {el,bottom,row,y:row?.offsetTop}
  });
  layer=clean(patch);
  for(const k of stored){
   const key='data-rt-'+k;
   if(layer[k]){if(glass.getAttribute(key)!==layer[k])glass.setAttribute(key,layer[k])}else glass.removeAttribute(key)
  }
  for(const {el,row,y,bottom} of anchors){
   if(bottom)el.scrollTop=el.scrollHeight;
   else if(row)el.scrollTop+=row.offsetTop-y
  }
  sync()
 }
 // A relative command is resolved on this device against its current layer.
 // Only the result enters the library, so revisiting it never repeats a move.
 const scales={
  text:['small','stock','large','larger'],shape:['square','soft','stock','round'],
  searchShape:['square','soft','stock','round'],spacing:['compact','stock','relaxed'],
  rowSpacing:['compact','stock','relaxed']
 };
 function adjust(k,op){
  if(!keys.includes(k)||!enabled(k))return false;
  const base=layer[k]||'stock',forward=op==='next';
  if(k==='selectorGap'){
   if(!['left','right','closer','further'].includes(op))return false;
   const dir=op==='right'?1:op==='left'?-1:(op==='further'?1:-1)*(stage.dir==='rtl'?-1:1);
   const shift=kindGlass.nudge(base,layer.shift||0,dir*2);
   if(shift===(layer.shift||0))return false;
   change({shift})
  }else{
   if(!['next','previous'].includes(op))return false;
   const list=scales[k]||Object.keys(catalog[k][2]),index=list.indexOf(base)+(forward?1:-1);
   const next=scales[k]?list[index]:list[(index+list.length)%list.length];
   if(!next)return false;
   change({[k]:next})
  }
  lastMove={k,op};
  return true
 }
 function apply(changes){
  if(!changes||typeof changes!=='object'||Array.isArray(changes))return false;
  const targets=Object.keys(changes);
  if(!targets.length||!targets.every(k=>keys.includes(k)&&enabled(k)))return false;
  if(!valid(changes))return targets.length===1&&adjust(targets[0],changes[targets[0]]);
  return change(changes)
 }
 // Consume only short, unquoted instructions in the opted-in foreground chat.
 // All other messages take the normal conversation path.
 function quick(p,text){
  if(!live||p!==room||live.peer!==p||!link.designReady(p)||Date.now()>=live.until||text.length>96)return false;
  const word=text.toLowerCase().replace(/[.!…]+$/,'').replace(/\s+/g,' ');
  let k=lastTarget,op;
  if(/^(?:עוד|עוד קצת|עוד טיפה|again|a bit more)$/.test(word)&&lastMove){
   ({k,op}=lastMove)
  }else if(/^(?:תרחיק|להרחיק)(?: קצת| טיפה)? (?:את )?ה?בורר(?: קצת| טיפה)?(?: מהכותרת(?: של ג[׳']?יני)?)?$/.test(word)||/^move (?:the )?selector (?:a bit )?(?:away|further)(?: from the title)?$/.test(word)){
   k='selectorGap';op='further'
  }else if(k==='selectorGap'){
   const direction=word.replace(/^(?:לא,? )?(?:עוד )?(?:קצת |טיפה |a (?:little|bit) )?/,'');
   op=new Map([['שמאלה','left'],['ימינה','right'],['left','left'],['right','right'],['יותר רחוק','further'],['יותר קרוב','closer'],['closer','closer'],['further','further']]).get(direction)
  }else if(k){
   if(/^(?:הבא|next|עוד טיפה יותר גדול|קצת יותר גדול|bigger|a bit bigger)$/.test(word))op='next';
   if(/^(?:הקודם|previous|קצת יותר קטן|smaller|a bit smaller)$/.test(word))op='previous'
  }
  if(!k||!op||!enabled(k))return false;
  live.grant?.supersede();
  if(!adjust(k,op))notice(l('הגעת לקצה','Already at the limit'));
  return true
 }
 function change(diff){
  if(!valid(diff)||!Object.keys(diff).length)return false;
  lastTarget='selectorGap' in diff||'shift' in diff?'selectorGap':Object.keys(diff).at(-1);
  lastMove=null;
  const set=clean({...layer,...('selectorGap' in diff?{shift:0}:{}),...diff});
  if(JSON.stringify(set)===JSON.stringify(layer)){sync();return true}
  record(set);
  paint(set);
  return true
 }
 function record(set){
  if(!current){
   current={base:window.genieReleases?.current||releaseNotes[0]?.version||0,steps:[]};
   library.sessions.unshift(current);
   library.sessions.length=Math.min(20,library.sessions.length)
  }
  const view=selectedView===undefined?library.homeView:selectedView;
  current.steps.push({at:Date.now(),set,...(view!==undefined?{view}:{})});
  if(current.steps.length>50)current.steps.shift();
  clearTimeout(saveTimer);saveTimer=setTimeout(()=>{persist();sync()},180);
 }
 function end(keepView=false){
  const wasSpeaking=!!live?.voice;
  if(wasSpeaking)modal?.removeAttribute('data-voice');
  peek(false);
  const wasLive=!!live;
  if(live){
   clearTimeout(live.timer);
   const owner=live;
   live=null;
   owner.choices?.clear();
   owner.unpick?.();
   owner.use?.close();
   owner.grant?.stop();
   owner.session?.close();
   if(owner.voice&&call?.visualCall===owner.voice)stop();
   // The selector and authored view form one preview. Restore the pair
   // together on every exit, including interruption and lost visibility.
   if(keepView!==true){
    selectedView=owner.beforeView;restoreView(selectedView);paint(owner.beforeLayer)
   }
  }
  if(current)persist();
  current=null;lastTarget=null;lastMove=null;
  if(wasSpeaking&&modal&&voiceAvailable())modal.querySelector('.rtTalk').click();
  else if(wasLive&&modal?.querySelector('.rtSample'))modal.querySelector('.rtEdit').click();
  else sync()
 }
 function receive(p,m){
  if(!live||live.voice||p!==room||live.peer!==p||live.grant.sid!==m.sid||!link.designReady(p)||
     !Number.isSafeInteger(m.seq)||m.seq<=live.seq||m.seq>10000)return false;
  if(Date.now()>=live.until){end();return false}
  if(m.audience==='group'&&!live.group)return false;
  if(Object.hasOwn(m,'view')){
   live.seq=m.seq;
   return visualCommand(p,m)
  }
  if(!apply(m.changes))return false;
  live.seq=m.seq;
  return true
 }
 function voiceAvailable(){
  return (!room||link.designReady(room))&&localVoiceAvailable()
 }
 function localVoiceAvailable(){
  return voiceGranted()&&!call&&!voiceNote
 }
 function voiceCapable(){
  return canCompose&&typeof inChatTask!=='undefined'&&inChatTask&&
   (phoneMagic()||typeof window.GenieHost?.realtime==='function'&&typeof window.GenieHost?.control==='function')
 }
 function phoneMagic(){return typeof window.GenieHost?.magicLive==='function'}
 function voiceGranted(){
  try{return voiceCapable()&&(phoneMagic()||window.GenieHost.paired()===true)}catch{return false}
 }
 async function speak(e){
  if(!e.isTrusted||!e.currentTarget.isConnected||!voiceAvailable()||live||document.hidden)return;
  const owner={peer:room,beforeLayer:layer,beforeView:selectedView,views:true,until:Date.now()+lifetime,timer:setTimeout(end,lifetime)};
  live=owner;
  owner.choices=visualChoices(modal.querySelector('.rtSheet'),l,view=>{
   if(live!==owner||!modal||document.hidden||!voiceGranted())return;
   const result=visualCommand(owner.peer,{audience:'single',view});
   if(result?.applied)owner.driver?.supersede()
   else notice(l('לא ניתן לעבור לחלופה','Could not switch view'))
  });
  owner.use=appUseControls({root:by('inbox'),host:modal.querySelector('.rtBar'),field:search,owner,personalLocks,
   view:()=>owner.session,allowed:()=>live===owner&&!!modal&&!document.hidden&&voiceGranted()&&Date.now()<owner.until,l,notice});
  owner.voice={visualCall:port=>owner.driver=visualVoiceTurns({
   ...port,appUse:owner.use,allowed:()=>live===owner&&!!modal&&!document.hidden&&voiceGranted()&&Date.now()<owner.until,
   context:()=>{
    const info=visualCommand(owner.peer,{audience:'single',view:{op:'catalog'}});
    if(!Number.isSafeInteger(info?.revision))return null;
    const regions=owner.session.brief();
    return {revision:info.revision,comparison:info.comparison,history:info.history,customized:info.customized,display:owner.session.display(),direction:stage.dir==='rtl'?'rtl':'ltr',shift:info.shift,last:info.last,regions}
   },
   choices:()=>{personalLocks.flush();return owner.session?.choiceDirectory()},
   overview:limit=>owner.session?.overview(limit),
   capture:()=>owner.session?.capture(),
   readChange:(cursor,base)=>owner.session?.readChange(cursor,base),
   hint:text=>{
    if(!owner.session&&text)visualCommand(owner.peer,{audience:'single',view:{op:'catalog'}})
    return owner.session?.hint(text)
   },
   preflight:input=>owner.session?.preflight(input),
   present:view=>visualCommand(owner.peer,{audience:'single',view}),
   failure:()=>notice(l('התגובה התעכבה. פתחו שוב את העריכה בקול.','Response timed out. Restart voice editing.')),
   finish:()=>{if(live===owner)end()}
  })};
  modal.setAttribute('data-voice','');
  owner.unpick=visualLockPicker(by('inbox'),modal.querySelector('.rtBar'),l,notice,()=>owner.driver?.supersede(),personalLocks);
  peek(true);
  let started=false;
  try{started=await toggle('live',195,owner.voice)}catch{}
  if(!started&&live===owner)end()
 }
 function start(p,group,views){
  if(!link.designReady(p))return;
  end();selectedView=undefined;restoreView();
  const grant=link.designStart(p,group,end,views);
  if(!grant)return;
  close();
  if(p!==room)chatFor(p);
  if(room!==p){grant.stop();return}
  live={peer:p,beforeLayer:layer,beforeView:selectedView,grant,seq:0,group,views,until:Date.now()+lifetime,timer:setTimeout(end,lifetime)};
  sync()
 }
 function bind(p,head){
  field.leave();
  if(live&&p!==live.peer)end();
  room=p;strip=null;
  if(!p)return;
  strip=btn('','rtStrip',e=>{if(e.isTrusted)open()});
  const line=head.parentElement.querySelector('.gcRule')
  if(line)line.append(strip)
  else head.after(strip)
  sync()
 }
 function viewTitle(set,view){
  const names=Object.keys(view||{});
  if(!names.length)return desc(set);
  const labels={marks:l('סימונים','Row marks'),search:l('חיפוש','Search'),sources:l('מקורות','Sources'),shelf:l('ניווט','Navigation'),rows:l('שיחות','Chats')};
  return names.map(k=>Object.hasOwn(labels,k)?labels[k]:'').filter(Boolean).join(' · ')
 }
 function sync(){
  if(strip){
   strip.hidden=!link.designReady(room);
   strip.toggleAttribute('data-live',!!live);
   strip.textContent=live?.composed?l('פריסה חיה · תצוגה ושמירה','Live layout · Preview & save'):live&&lastTarget?l('עריכה חיה','Live')+' · '+titleOf(lastTarget)+' · '+detail(lastTarget,layer):live?(live.group?l('שידור קבוצתי פעיל','Group preview live'):l('עריכה חיה','Live editing'))+
    '  ·  '+l('תצוגה ושמירה','Preview & save'):l('עריכה בזמן אמת','Edit in real time')
  }
  if(!modal)return;
  for(const el of modal.querySelectorAll('[data-setting]')){
   el.setAttribute('aria-pressed',String(el.dataset.option===(layer[el.dataset.setting]||'stock')))
  }
  const info=modal.querySelector('.rtStatus');
  if(modal.hasAttribute('data-peek')){
   const active=modal.querySelector('.rtTarget');
   if(lastTarget&&active.value!==lastTarget){active.value=lastTarget;active.onchange()}
   modal.querySelector('.rtReading').textContent=detail(active.value,layer)
  }
  const altered=selectedView!==undefined||JSON.stringify(layer)!==JSON.stringify(clean(library.home));
  info.textContent=offline?l('אין גישה לאחסון. השינויים זמניים.','Storage unavailable. Changes are temporary.'):
   conflict?l('הספרייה השתנתה בחלון אחר. פתחו מחדש כדי לשמור.','Library changed in another window. Reopen to save.'):
   live?.voice?(phoneMagic()?'Live 1.1 · Codex':l('המיקרופון פעיל','Microphone on')):
   modal.hasAttribute('data-conversation')?l('שינויים יישמרו רק לבחירתך','Only saved if you choose'):
   live?l('עריכה חיה עם ','Live with ')+live.peer.name:
   altered?l('תצוגה מקדימה במכשיר הזה','Preview on this device'):
   Object.keys(layer).length||library.homeView?l('העיצוב שלי','My default'):'Stock Genie';
  modal.querySelector('.rtEnd').textContent=live?.voice?l('סיום ללא שמירה','Exit without saving'):l('סיום','Finish');
  modal.querySelector('.rtSave').disabled=offline||conflict||(!altered&&!live)||!!live?.session?.temporary();
  modal.querySelector('.rtEnd').hidden=!live;
  modal.querySelector('.rtUndo').disabled=!altered&&!live;
  modal.querySelector('.rtStock').disabled=!Object.keys(layer).length&&!Object.keys(library.home).length&&!library.homeView&&!live;
  const log=modal.querySelector('.rtLibrary');
  if(log){
   const favorite=modal.querySelector('.rtPersonal');
   favorite.hidden=!library.favorite;
   if(library.favorite)favorite.textContent=l('העיצוב השמור שלי','My saved design')+' · '+viewTitle(library.favorite,library.favoriteView);
   const opened=new Set([...log.querySelectorAll('details[open]')].map(d=>d.session));
   const cards=library.sessions.map(s=>{
    const row=node('details'),last=s.steps.at(-1),heading=node('summary'),meta=node('span','rtMeta');
    meta.append(node('bdi','',stamp(last.at)),node('bdi','','Genie '+s.base+'  ·  '+s.steps.length));
    heading.append(meta,node('strong','',viewTitle(last.set,last.view)));
    row.append(heading);row.session=s;row.open=opened.has(s);
    function steps(){
     if(!row.open||row.childElementCount>1)return;
     [...s.steps].reverse().forEach((step,i)=>{
      const use=btn('','rtStep',()=>{end();selectedView=step.view;restoreView(selectedView);paint(step.set);modal.querySelector('.rtEdit').click()});
      use.append(node('bdi','',i?'#'+(s.steps.length-i):l('אחרון','Latest')),node('span','',viewTitle(step.set,step.view)));
      row.append(use)
     })
    }
    row.ontoggle=steps;steps();
    return row
   });
   log.replaceChildren(...cards);
   if(!cards.length)log.append(node('p','',l('כאן יישמרו השינויים הראשונים שלך.','Your first changes will appear here.')))
  }
 }
 function peek(show){
  if(!modal)return;
  modal.toggleAttribute('data-peek',show);
  if(!show&&room)refreshRoom?.();
  const toggle=modal.querySelector('.rtPeek');
  toggle.setAttribute('aria-pressed',String(show));
  toggle.textContent=show?l('חזרה לעריכה','Back to editor'):l('תצוגת רשימת השיחות','Preview inbox');
  if(show){
   modal.querySelector('.rtEdit').click();
   const picker=modal.querySelector('.rtTarget');
   picker.value=lastTarget||(enabled('selectorGap')?'selectorGap':'searchShape');
   picker.onchange();
   const focusTarget=live?.voice?modal.querySelector('.rtClose'):toggle;
   focusTarget.focus({preventScroll:true})
  }
 }
 let releaseSurface;
 function close(){
  if(field.close()||pages.close())return true;
  if(!modal)return false;
  const voice=live?.voice;
  releaseSurface?.();releaseSurface=null;
  modal.remove();modal=null;
  if(room)refreshRoom?.();
  if(!live||voice)end();
  if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
  previousFocus=null;return true
 }
 function setHome(set,stock=false){
  let view=selectedView===undefined?library.homeView:selectedView,kept;
  try{
   if(stock)view=null;
   else if(live?.composed){
    view=live.session.snapshot();
    if(Object.keys(view).length)kept=live.session.freeze()
   }
  }catch{end();return}
  end(!!kept);
  selectedView=undefined;
  const previous=library;
  library={...library,home:clean(set),homeView:view&&Object.keys(view).length?view:null};
  if(library.homeView)library.favoriteView=library.homeView;
  else if(!stock)delete library.favoriteView;
  // Stock is a switch, even if the original session later ages out.
  if(!stock&&(Object.keys(library.home).length||library.homeView))library.favorite=library.home;
  if(!persist()){
   kept?.();library=previous;restoreView();paint(previous.home);return
  }
  if(kept)unmount=kept;
  else restoreView();
  paint(set)
 }
 function open(){
  if(field.showing()||pages.showing()||modal||!stage.classList.contains('in-chat')||glass.inert)return;
  previousFocus=document.activeElement;
  const shade=modal=node('div','rtShade'),sheet=node('section','rtSheet'),bar=node('div','rtBar');
  shade.setAttribute('data-visual-editor','');
  sheet.setAttribute('role','region');
  const title=node('h2','',l('מצב זמן אמת','Realtime'));title.id='rtTitle';sheet.setAttribute('aria-labelledby',title.id);
  const closeButton=btn('×','rtClose',close);closeButton.setAttribute('aria-label',l('סגירה','Close'));
  const tag=node('span','rtStatus');tag.setAttribute('role','status');
  const heading=node('div','rtHeading');heading.append(title,tag);bar.append(heading,closeButton);
  const toggle=btn('','rtPeek',()=>peek(!shade.hasAttribute('data-peek')));
  const picker=node('select','rtTarget');
  picker.setAttribute('aria-label',l('רכיב לעריכה','Edit component'));
  for(const k of keys.filter(enabled)){
   const item=node('option','',titleOf(k));item.value=k;picker.append(item)
  }
  const fine=node('div','rtFine'),reading=node('bdi','rtReading');
  reading.setAttribute('role','status');
  const step=right=>btn(right?'→':'←','rtNudge',()=>{
   live?.grant?.supersede();
   const k=picker.value;
   if(!adjust(k,k==='selectorGap'?(right?'right':'left'):(right?'next':'previous')))notice(l('הגעת לקצה','Already at the limit'))
  });
  const left=step(false),right=step(true);
  fine.append(left,reading,right);
  picker.onchange=()=>{
   const k=picker.value;
   if(k!==lastTarget)lastMove=null;
   lastTarget=k;
   reading.textContent=detail(k,layer);
   left.setAttribute('aria-label',k==='selectorGap'?l('שמאלה בשני פיקסלים','Move left two pixels'):l('הקודם','Previous'));
   right.setAttribute('aria-label',k==='selectorGap'?l('ימינה בשני פיקסלים','Move right two pixels'):l('הבא','Next'));
   for(const row of body.querySelectorAll('.rtChoices'))row.toggleAttribute('data-current',row.dataset.key===picker.value);
   body.scrollTop=0
  };
  const toolbar=node('div','rtToolbar');toolbar.append(toggle,picker);
  const tabs=node('div','rtTabs'),body=node('div','rtBody scroll'),foot=node('div','rtFoot');
  const edit=btn(l('עריכה','Edit'),'rtEdit',()=>select(false)),history=btn(l('הספרייה שלי','My library'),'rtHistory',()=>select(true));
  const stock=btn('Stock Genie','rtStock',()=>setHome({},true));
  const save=btn(l('שמירה כברירת מחדל','Set as default'),'rtSave',()=>setHome(layer));
  const stop=btn(l('סיום','Finish'),'rtEnd',end);
  const undo=btn(l('ביטול','Cancel'),'rtUndo',()=>{end();selectedView=undefined;restoreView();paint(library.home)});
  const talkTab=btn(l('קול','Voice'),'rtTalk',()=>select(false,true));
  tabs.append(talkTab,edit,history);foot.append(undo,stop,stock,save);
  function select(browse,talk=false){
   const canTalk=!live&&voiceAvailable();
   talk=talk&&canTalk;
   shade.toggleAttribute('data-conversation',talk);
   if(!talk&&room)refreshRoom?.();
   talkTab.hidden=!canTalk;
   talkTab.setAttribute('aria-pressed',String(talk));
   title.textContent=talk?l('מה לשנות בתיבה?','What would you change?'):l('מצב זמן אמת','Realtime');
   edit.setAttribute('aria-pressed',String(!browse&&!talk));history.setAttribute('aria-pressed',String(browse));
   body.replaceChildren();body.scrollTop=0;
   if(browse){
    const favorite=btn('','rtPersonal',()=>{end();selectedView=library.favoriteView||null;restoreView(selectedView);paint(library.favorite);select(false)});
    body.append(favorite,node('p','',l('20 המפגשים האחרונים, עד 50 שינויים בכל מפגש. בחירה פותחת תצוגה מקדימה.','Last 20 sessions, up to 50 changes each. Choose a version to preview.')),node('div','rtLibrary'))
   }else{
    const demo=node('div','rtSample');
    demo.append(node('span','',l('ככה זה ייראה','Here’s the preview')),node('span','',l('מתאים לי ✨','Looks good ✨')));
    if(!talk)body.append(demo);
    const agents=room?[room]:[...link.peers.values()].filter(p=>p.scope==='agent'&&p.via==='codex');
    const ready=agents.filter(p=>link.designReady(p));
    if(!live){
     if(talk){
      const talk=btn('','rtStartVoice',speak);
      talk.append(iconEl('mic'),node('bdi','',l('לדבר עם ג׳יני','Talk to Genie')));
      body.append(talk,node('p','',l(phoneMagic()?'Live 1.1 מעביר את תמלול שני הצדדים ואת מבנה הממשק ל־Codex בטלפון.':'המיקרופון והמידות של רכיבי הממשק ישותפו עם שירות הקול. תוכן השיחות נשאר פרטי.',phoneMagic()?'Live 1.1 shares both sides of this conversation and the layout with Codex on this phone.':'Voice and layout measurements go to the voice service. Chat text stays private.')))
     }
     const label=node('label','rtConsent'),check=node('input');check.type='checkbox';
     label.append(check,node('span','',l('קבלת שינויים גם בשידור קבוצתי במפגש הזה','Also accept group previews this session')));
     if(ready.length){
      body.append(node('p','',l('בחרו סוכן ובקשו ממנו שינוי בשיחה. רק אתם יכולים לשמור אותו כברירת מחדל. המפגש יסתיים ביציאה מהשיחה או אחרי 20 דקות.','Choose an agent and request a change in chat. Only you can set it as your default. Streaming stops after 20 minutes or when you leave the chat.')));
      const consent=node('label','rtViewConsent'),compose=node('input');
      compose.type='checkbox';
      if(canCompose&&ready.some(p=>link.viewReady(p))){
       consent.append(compose,node('span','',l('אפשרו לסוכן לערוך פריסה ואפקטים ברשימת השיחות ולקבל מידות של רכיבים. תוכן השיחות לא ישותף.','Allow this agent to preview inbox layouts and effects and inspect component sizes. No chat content is shared.')));
       body.append(consent)
      }
      for(const peer of ready){
       const go=btn('','rtStart',e=>{if(e.isTrusted&&e.currentTarget.isConnected)start(peer,check.checked,canCompose&&compose.checked&&link.viewReady(peer))});
       go.append(iconEl('agents'),node('bdi','',peer.name),node('span','',l('התחלה','Start')));body.append(go)
      }
      body.append(label)
     }else if(!voiceAvailable())body.append(node('p','',l('אפשר לערוך כאן גם בלי חיבור. לעריכה בשיחה צריך לחבר סוכן Codex שתומך במצב זמן אמת.','Chat editing needs a connected Codex agent with Realtime support. You can edit here offline.')))
    }
    if(!talk)for(const k of keys.filter(enabled)){
     const row=node('div','rtChoices');row.dataset.key=k;
     row.setAttribute('role','group');row.setAttribute('aria-label',titleOf(k));
     Object.keys(catalog[k][2]).forEach(v=>{
      const button=btn(value(k,v),'rtChoice',()=>{live?.grant?.supersede();change({[k]:v})});
      button.dataset.setting=k;button.dataset.option=v;
      if(k==='palette')button.prepend(node('i','rtSwatch'));
      row.append(button)
     });
     body.append(node('h3','',titleOf(k)),row)
    }
   }
   sync()
  }
  sheet.append(bar,toolbar,fine,tabs,body,foot);shade.append(sheet);glass.append(shade);peek(false);
  select(false,true);
  releaseSurface=mountLineSurface(stage,shade,close,e=>{
   // Test focus rules and scroll the preview before saving. A navigation
   // tap still closes the voice grant before the destination opens.
   if(!live?.voice||room)return false;
   const filter=e.target.closest?.('button[data-filter]')
   if(filter?.parentNode===inboxRail&&['all','unread','fav','groups'].includes(filter.dataset.filter))return true
   return e.target===search||e.target.closest?.('.rtShortcut')?.previousElementSibling===search||(e.type==='pointerdown'&&(box.contains(e.target)||e.target.closest?.('#sourceStrip .sourceRail')))
  });
  closeButton.focus({preventScroll:true})
 }
 function background(){
  if(!document.hidden&&stage.classList.contains('in-chat'))return;
  end();close()
 }
 window.addEventListener('pagehide',()=>{end();close()});
 document.addEventListener('visibilitychange',background);
 new MutationObserver(background).observe(stage,{attributes:true,attributeFilter:['class']});
 window.addEventListener('keydown',e=>{
  if((modal||field.showing()||pages.showing())&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close()}
 },true);
 window.addEventListener('storage',e=>{
  if((!e.key||e.key===storage)&&signature!==e.newValue){conflict=true;end()}
 });
 const field=localSurface({
  root:glass,regions:messageBarRegions,storage:'genie.ui.message-bar.v1',
  placement:messageBarPlacement,saveTitle:()=>l('שמירה לשיחות','Save for chats'),
  title:()=>l('עיצוב שורת ההודעה','Message bar style'),l,
  surface:messageBarVoice,capable:voiceCapable,granted:voiceGranted,
  available:()=>!modal&&!live&&!pages.showing()&&!glass.querySelector('.gcRecording')&&localVoiceAvailable(),
  current:target=>{
   if(!stage.classList.contains('in-chat')||glass.inert||modal||live)return null
   if(target)return target.isConnected&&!target.closest('[hidden],[inert]')&&stage.hasAttribute('data-peer')?target:null
   return glass.classList.contains('thread')&&!room&&!stage.hasAttribute('data-peer')?active:null
  }
 });
 const pages=visualPages({
  route:currentVisualPage,host:glass,l,keep:keepVisualPage,bindLineHold,
  capable:voiceCapable,granted:voiceGranted,available:localVoiceAvailable,
  allowed:()=>!modal&&!live&&!field.showing()&&stage.classList.contains('in-chat')&&!glass.inert&&
   !stage.matches('[data-peer],[data-ringing],[data-setup],[data-wa-screen],[data-native-strip]')&&
   !glass.querySelector('.gcRecording')
 });
 // The same trusted hold follows the live host. Always recheck the
 // original route before starting speech. Execution is a separate grant.
 const stripKey=by('stripe')
 let hold
 function lineTarget(){
  if(modal||room||live||field.showing()||pages.showing()||dictate||document.hidden||
     !stage.classList.contains('in-chat')||glass.inert||!voiceAvailable()||
     stage.matches('[data-setup],[data-peer],[data-ringing],[data-wa-screen],[data-native-strip],[data-line-surface]')||
     glass.querySelector('.gcRecording'))return null
  if(glass.classList.contains('thread'))return active||null
  return glass.dataset.page==='chat'&&mode==='inbox'?by('inbox'):pages.lineTarget()
 }
 function cancelHold(){if(hold){hold.cancelled=true;hold.target=null}}
 window.addEventListener('pagehide',cancelHold)
 document.addEventListener('visibilitychange',cancelHold)
 function clearHold(){clearTimeout(hold?.timer);hold=null}
 function bindLineHold(key){
  key.addEventListener('pointerdown',e=>{
   if(!e.isTrusted||!e.isPrimary||e.button!==0){cancelHold();return}
   clearHold()
   const target=lineTarget()
   hold=target?{id:e.pointerId,start:performance.now(),x:e.clientX,y:e.clientY,target}:null
   if(hold)hold.timer=setTimeout(cancelHold,12000)
   if(target&&glass.contains(document.activeElement)&&document.activeElement.matches('input,textarea'))e.preventDefault()
  })
  function checkMotion(e){
   if(hold&&(e.pointerId!==hold.id||Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>12))cancelHold()
  }
  key.addEventListener('pointermove',checkMotion)
  key.addEventListener('pointercancel',clearHold)
  key.addEventListener('contextmenu',e=>{if(hold)e.preventDefault()})
  key.addEventListener('pointerup',e=>{
   checkMotion(e)
   if(hold&&e.isTrusted&&e.pointerId===hold.id)hold.up=performance.now()
   else clearHold()
  })
  key.addEventListener('click',e=>{
   const press=hold
   clearHold()
   if(!press?.up||!e.isTrusted||!e.detail)return
   // Don't fall through to an ordinary call if the page changed mid-hold.
   if(!press.cancelled&&press.up-press.start<480&&!(key===stripKey&&phoneMagic()))return
   e.preventDefault()
   e.stopImmediatePropagation()
   if(press.cancelled||performance.now()-press.up>700||lineTarget()!==press.target)return
   if(press.target===by('inbox')){
    open()
    if(modal)speak(e)
   }else if(glass.classList.contains('thread'))field.open(null,e)
   else pages.speak(press.target,e)
  },true)
 }
 bindLineHold(stripKey)
 restoreView();paint(library.home);
 return {open,back:close,syncPage:pages.sync,receive,bind,quick,fieldOptions:field.options,leaveField:field.leave,attachField:field.attach,status(p,event){
  if(live?.peer===p&&['offline','removed'].includes(event))end();
  if(room===p)sync()
 }}
}
