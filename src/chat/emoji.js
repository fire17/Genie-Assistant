// Emoji stay as Unicode in the draft, message, clipboard and transport.
// This picker has no network hooks and never indexes conversation text.
function hideEmojis(){window.genieEmoji.hide()}
window.genieEmoji=(()=>{
 // [category, glyph, English name, Hebrew name, aliases, tone variants?]
 const data=EMOJI_CATALOG;
 let external=null;
 const panel=by('emojis'),toggle=by('happy'),tabs=by('emojiTabs'),grid=by('emojiGrid');
 const input=by('emojiSearch'),star=by('emojiFavorite'),erase=by('emojiErase'),options=by('emojiOptions');
 const categories=[
  ['Recent','אחרונים','M3 11a9 9 0 1 1 4 8.5M3 5v6h6m3-4v5l3 2'],
  ['Smileys and people','פרצופים ואנשים','M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 9h.2m7.6 0h.2M7.6 14a5 5 0 0 0 8.8 0'],
  ['Animals and nature','בעלי חיים וטבע','M3 10a1.9 2.5 0 1 0 3.8 0A1.9 2.5 0 1 0 3 10m4-5a1.9 2.5 0 1 0 3.8 0A1.9 2.5 0 1 0 7 5m6 0a1.9 2.5 0 1 0 3.8 0A1.9 2.5 0 1 0 13 5m4 5a1.9 2.5 0 1 0 3.8 0 1.9 2.5 0 1 0-3.8 0M12 12q-3 0-6 5c-1 3 1 5 4 4q2-1 4 0c3 1 5-1 4-4q-3-5-6-5'],
  ['Food and drink','אוכל ושתייה','M3 10a9 7 0 0 1 18 0ZM3 15q2-2 4.5 0t4.5 0 4.5 0 4.5 0M4 18v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1M10 6h.1m4 1h.1'],
  ['Activities','פעילויות','M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M5 5l14 14M5 19 19 5M2 10c5-2 10 3 12 12M10 2c1 6 6 11 12 12'],
  ['Travel and places','נסיעות ומקומות','M3 11l2-6a2 2 0 0 1 2-1.5h10A2 2 0 0 1 19 5l2 6m-18 0h18v7H3ZM6 18v2m12-2v2M6 14.5h2m8 0h2'],
  ['Objects','חפצים','M9.5 18h5M10 21h4M9 15c0-3-4-3-4-7a7 6 0 1 1 14 0c0 4-4 4-4 7Z'],
  ['Symbols','סמלים','M12 21 4 13C-2 6 7 0 12 6c5-6 14 0 8 7Z'],
  ['Flags','דגלים','M5 22V4m0 0c5-5 9 4 15 0v10c-6 4-10-5-15 0'],
  ['Favorites','מועדפים','M12 2l3 6.4 7 .8-5.2 4.9 1.4 7-6.2-3.4-6.2 3.4 1.4-7L2 9.2l7-.8Z']
 ];
 const keyboard='M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15h8';
 const del='M8 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-6-7ZM11 9l6 6m0-6-6 6';
 const close='M6 6l12 12M18 6 6 18';
 let choices,searchTerms,category=1,recipient=null,held=null,blockClick=false,storage;
 let counts=new Map();
 let presets=null,choosingPreset=false,drawer=false,editingSlot=-1;
 const defaults=node('div','reactionDefaults'),handle=node('div','reactionGrip');
 defaults.hidden=handle.hidden=true;panel.prepend(handle,defaults);
 function frequent(){
  initialize();load();
  // Stable ties follow the most recent confirmed reaction. Existing accounts
  // retain their previous picker choices until they react here.
  return counts.size?[...counts].sort((a,b)=>b[1]-a[1]).slice(0,32).map(x=>x[0]):recent.slice(0,32)
 }
 function recordReaction(char){
  initialize();load();
  if(!choices.has(char))return;
  const count=(counts.get(char)||0)+1;
  counts.delete(char);
  counts=new Map([[char,count],...[...counts].slice(0,63)]);
  // Decay old preferences without keeping event history, recipients or times.
  if(count>=32)for(const [glyph,n] of counts){
   if(n>1)counts.set(glyph,n>>1);else counts.delete(glyph)
  }
  save()
 }
 function editDefaults(index){
  editingSlot=index;drawDefaults();select(0);
  defaults.querySelector(index<0?'.reactionEdit':'[aria-pressed=true]')?.focus({preventScroll:true})
 }
 function drawDefaults(){
  const heading=node('div','reactionHeading'),slots=node('div','reactionSlots');
  const editing=editingSlot>=0,title=l('Default reactions','תגובות ברירת מחדל');
  label(panel,editing?title:l('Choose a reaction','בחירת תגובה'));
  if(editing){
   const back=btn('','reactionBack',()=>editDefaults(-1));
   back.innerHTML=graphic('arrow');label(back,l('Back to reactions','חזרה לתגובות'));
   heading.append(back)
  }
  const toggle=btn(editing?l('Done','סיום'):l('Edit','עריכה'),'reactionEdit',()=>editDefaults(editing?-1:0));
  heading.append(node('strong','',title),toggle);
  for(const [i,char] of quick().entries()){
   const b=btn(char,'emojiGlyph',()=>{
    if(!drawer||!defaults.contains(b)||defaults.inert)return;
    if(editingSlot<0)pick(char);
    else{editingSlot=i;drawDefaults();defaults.querySelector('[aria-pressed=true]').focus({preventScroll:true})}
   });
   if(editing){
    b.setAttribute('aria-pressed',i===editingSlot);
    label(b,l('Replace shortcut ','החלפת תגובה ')+(i+1)+' · '+char)
   }
   slots.append(b)
  }
  defaults.replaceChildren(heading,slots);
  panel.toggleAttribute('data-edit-defaults',editingSlot>=0)
 }
 let gripY;
 handle.onpointerdown=e=>{gripY=e.clientY;handle.setPointerCapture(e.pointerId)};
 handle.onpointerup=e=>{
  if(gripY==null)return;
  const dy=e.clientY-gripY;gripY=null;
  if(dy>42&&!panel.hasAttribute('data-tall'))back();
  else if(Math.abs(dy)>16){panel.toggleAttribute('data-tall',dy<0);syncThread()}
 };
 handle.onpointercancel=()=>{gripY=null};
 let recent=[],favorites=[],tones={},startX=null,restore=null,query='',rtl=true;
 const l=(en,he)=>rtl?he:en;
 const title=i=>categories[i][rtl?1:0];
 const fold=s=>s.normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7\ufe0f]/gu,'').toLowerCase().trim();
 function glyph(path){
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85"><path d="'+path+'"/></svg>'
 }
 function label(el,s){el.setAttribute('aria-label',s);el.title=s}
 function icon(el,path,text){el.innerHTML=glyph(path);label(el,text)}
 function initialize(){
  if(choices)return;
  choices=new Map();
  for(const row of data)for(const char of [row[1],...row[5]||[]])choices.set(char,row);
  for(let i=0;i<9;i++){
   const b=btn('', '',()=>select(i));b.dataset.category=i;
   b.innerHTML=glyph(categories[i][2]);tabs.append(b)
  }
 }
 function load(){
  const key='genie.emoji.v1.'+(active?.wa?'wa':'local');
  if(storage===key)return;
  storage=key;
  let saved;
  try{saved=JSON.parse(localStorage.getItem(storage))}catch{}
  const valid=list=>Array.isArray(list)?list.filter(c=>choices.has(c)).slice(0,64):[];
  recent=valid(saved?.recent);favorites=valid(saved?.favorites);tones={};
  counts=new Map();
  if(Array.isArray(saved?.counts))for(const pair of saved.counts.slice(0,64)){
   if(Array.isArray(pair)&&choices.has(pair[0])&&Number.isInteger(pair[1])&&pair[1]>0&&pair[1]<32)counts.set(pair[0],pair[1])
  }
  const slots=saved?.presets;
  presets=Array.isArray(slots)&&slots.length===6&&new Set(slots).size===6&&slots.every(c=>choices.has(c))?slots.slice():null;
  for(const [root,variant] of Object.entries(saved?.tones||{})){
   if(choices.get(variant)?.[1]===root)tones[root]=variant
  }
 }
 function save(){
  // Local picks only. Neither conversation IDs nor search strings are persisted.
  try{localStorage.setItem(storage,JSON.stringify({recent,favorites,tones,presets,counts:counts.size?[...counts]:undefined}))}catch{}
 }
 function clearAccount(){
  try{localStorage.removeItem('genie.emoji.v1.wa')}catch{}
  if(storage==='genie.emoji.v1.wa'){hide();storage=null;counts.clear();recent=[];favorites=[];tones={};presets=null}
 }
 function insert(char){
  const draft=external?.field||by('draft');
  const {selectionStart:start,selectionEnd:end,value,maxLength}=draft;
  if(maxLength>=0&&value.length-(end-start)+char.length>maxLength){
   if(external?.host?.id==='agentPanel')window.agentPeer.messageFull();
   else notice(l('Your message is full','ההודעה הגיעה לאורך המרבי'));
   return false
  }
  draft.setRangeText(char,start,end,'end');
  draft.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));return true
 }
 function eraseLast(){
  const draft=external?.field||by('draft');
  if(recipient){hide(null,true);return}
  const {selectionStart:start,selectionEnd:end,value}=draft;
  if(!end)return;
  let from=start;
  if(start===end){
   if(initials)from=initials.segment(value).containing(end-1).index;
   else{
    const before=value.slice(0,end);
    from=end-Array.from(before).at(-1).length;
    for(const char of choices.keys())if(before.endsWith(char))from=Math.min(from,end-char.length)
   }
  }
  draft.setRangeText('',from,end,'end');
  draft.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}))
 }
 function pick(char){
  if(!choices.has(char)||panel.hidden)return;
  if(drawer&&editingSlot>=0){setQuick(editingSlot,char);dismissOptions();drawDefaults();return}
  if(choosingPreset){hide(char);return}
  if(!recipient&&!insert(char))return;
  const row=choices.get(char);
  recent=[char,...recent.filter(c=>c!==char)].slice(0,48);
  if(row[5])tones[row[1]]=char;
  save();
  if(recipient){hide(char);return}
  if(!options.hidden){dismissOptions();render(true)}
 }
 function cell(char,variant=false){
  const row=choices.get(char),b=btn(char,'emojiGlyph',()=>{
   // A delayed activation from a previous draft must never reach a
   // newly opened reaction callback in the shared picker.
   if(panel.contains(b)&&!b.closest('[inert]'))pick(char)
  });
  const shades=l(['light','medium light','medium','medium dark','dark'],['בהיר','בינוני בהיר','בינוני','בינוני כהה','כהה']);
  const names=(char.match(/\p{Emoji_Modifier}/gu)||[]).map(g=>shades[g.codePointAt(0)-0x1f3fb]);
  label(b,[row[rtl?3:2],...names].join(' · '));
  b.dataset.glyph=char;b.tabIndex=-1;
  if(!variant)b.setAttribute('aria-keyshortcuts','Shift+F10');
  if(!variant&&row[5])b.setAttribute('data-tones','');
  return b
 }
 function results(){
  if(!query){
   if(category===0)return recent;
   if(category===9)return favorites;
   return data.filter(r=>r[0]===category).map(r=>tones[r[1]]||r[1])
  }
  const exact=input.value.trim();
  if(choices.has(exact))return [exact];
  if(!searchTerms)searchTerms=data.map(r=>[fold(r[2]),fold(r[3]),fold(r[1]+' '+r[4])]);
  const words=query.split(/\s+/),matches=[];
  for(let i=0;i<data.length;i++){
   const terms=searchTerms[i];
   if(!words.every(w=>terms.some(s=>s.includes(w))))continue;
   const score=terms.includes(query)?0:terms[0].startsWith(query)||terms[1].startsWith(query)?1:terms[2].split(' ').includes(query)?2:3;
   const base=data[i][1];
   matches.push([score,tones[base]||base])
  }
  return matches.sort((a,b)=>a[0]-b[0]).map(r=>r[1])
 }
 function render(preserve=false){
  const y=preserve?grid.scrollTop:0;
  const focused=preserve&&grid.contains(document.activeElement)?document.activeElement:null;
  const position=focused?Array.prototype.indexOf.call(grid.children,focused):-1;
  const batch=document.createDocumentFragment(),chars=results();
  if(drawer&&!query&&category===0){
   const frequentChoices=frequent();
   if(frequentChoices.length){
    batch.append(node('strong','reactionGroup',l('Frequently used','בשימוש תכוף')));
    for(const char of frequentChoices)batch.append(cell(char))
   }
   batch.append(node('strong','reactionGroup',title(1)));
   for(const row of data)if(row[0]===1)batch.append(cell(tones[row[1]]||row[1]))
  }else for(const char of chars)batch.append(cell(char));
  if(!chars.length&&!(drawer&&!query&&category===0)){
   const text=query?l('No emoji found','לא נמצאו אימוג׳ים'):category===9?
    l('Hold an emoji to add it to favorites','לחיצה ארוכה על אימוג׳י תוסיף אותו למועדפים'):
    l('The emoji you use will appear here','האימוג׳ים שבחרת יופיעו כאן');
   const empty=node('div','emojiEmpty',text);empty.setAttribute('role','status');batch.append(empty)
  }
  label(grid,query?l('Search results','תוצאות החיפוש'):title(category));
  grid.replaceChildren(batch);grid.scrollTop=y;
  [...tabs.children,star].forEach((b,i)=>{
   b.setAttribute('aria-pressed',!query&&i===category);
   if(b!==star)b.tabIndex=i===(category===9?0:category)?0:-1
  });
  // A tone change or favorite removal replaces the focused DOM node.
  const at=grid.children[Math.min(position,grid.childElementCount-1)];
  const target=at?.matches('[data-glyph]')?at:grid.querySelector('[data-glyph]');
  if(target)target.tabIndex=0;
  if(focused)(target||star).focus({preventScroll:true})
 }
 function select(i){
  input.blur();input.value=query='';dismissOptions();category=i;render()
 }
 function dismissOptions(){
  options.hidden=true;options.replaceChildren();grid.inert=tabs.inert=defaults.inert=by('emojiFooter').inert=false;
  if(restore?.isConnected)restore.focus({preventScroll:true});
  restore=null
 }
 function variants(button){
  if(panel.hidden||!grid.contains(button)||grid.inert)return;
  const char=button.dataset.glyph,row=choices.get(char);
  if(!row)return;
  restore=button;options.replaceChildren();
  const box=node('div','emojiChoice');
  if(row[5]){
   const palette=node('div',row[5].length>5?'emojiMixed':'');palette.id='emojiVariants';
   for(const option of [row[1],...row[5]]){
    const b=cell(option,true);b.setAttribute('aria-pressed',char===option);palette.append(b)
   }
   box.append(palette)
  }
  const favorite=favorites.includes(char);
  const action=btn(favorite?l('Remove from favorites','הסרה מהמועדפים'):l('Add to favorites','הוספה למועדפים'),'emojiStarAction',()=>{
   favorites=favorite?favorites.filter(c=>c!==char):[char,...favorites].slice(0,64);
   save();dismissOptions();if(category===9)render(true)
  });
  action.prepend(iconEl('star'));box.append(action);
  options.append(box);options.hidden=false;label(options,row[rtl?3:2]);
  grid.inert=tabs.inert=defaults.inert=by('emojiFooter').inert=true;
  const selected=options.querySelector('[aria-pressed=true]')||action;
  selected.tabIndex=0;selected.focus({preventScroll:true});
  selected.scrollIntoView({block:'nearest'})
 }
 function stopHolding(){if(held)clearTimeout(held.timer);held=null}
 grid.onpointerdown=e=>{
  stopHolding();blockClick=false;startX=null;
  if(!e.isPrimary||e.button!==0)return;
  const b=e.target.closest('[data-glyph]');if(!b)return;
  startX=e.clientX;
  held={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
   blockClick=true;startX=null;stopHolding();variants(b)
  },410)}
 };
 grid.onpointermove=e=>{if(held&&Math.hypot(e.clientX-held.x,e.clientY-held.y)>10)stopHolding()};
 grid.onpointerup=e=>{
  stopHolding();
  if(startX!==null&&!query&&Math.abs(e.clientX-startX)>65){
   const next=category+Math.sign(e.clientX-startX)*(rtl?1:-1);
   blockClick=true;if(next>=0&&next<=8)select(next)
  }
  startX=null
 };
 grid.onpointercancel=()=>{startX=null;stopHolding()};
 grid.addEventListener('click',e=>{if(blockClick){blockClick=false;e.preventDefault();e.stopPropagation()}},true);
 grid.oncontextmenu=e=>{
  e.preventDefault();stopHolding();startX=null;
  const button=e.target.closest('[data-glyph]');
  if(button&&options.hidden)variants(button)
 };
 // One Tab stop per group. Arrow keys follow the actual rows, including
 // full-width section headings and the five-column mixed-tone palette.
 function plainKey(e){return !e.isComposing&&e.keyCode!==229&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey}
 function direction(key){
  return key==='ArrowLeft'?(rtl?1:-1):key==='ArrowRight'?(rtl?-1:1):0
 }
 function rememberGlyph(e){
  const el=e.target;
  if(!el.matches('[data-glyph]')||el.tabIndex===0)return;
  el.parentNode.querySelector('[tabindex="0"]')?.setAttribute('tabindex','-1');
  el.tabIndex=0
 }
 grid.addEventListener('focusin',rememberGlyph);
 options.addEventListener('focusin',rememberGlyph);
 function focusGlyph(el){
  if(!el)return;
  el.focus({preventScroll:true});el.scrollIntoView({block:'nearest'})
 }
 function glyphKey(e){
  const cell=e.target;
  if(!cell.matches('[data-glyph]')||!plainKey(e))return;
  if(e.key==='Home'||e.key==='End'){
   e.preventDefault();
   focusGlyph(e.key==='Home'?cell.parentNode.querySelector('[data-glyph]'):cell.parentNode.lastElementChild);return
  }
  const horizontal=direction(e.key),step=horizontal||(e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0);
  if(!step)return;
  e.preventDefault();
  const next=step>0?'nextElementSibling':'previousElementSibling';
  let row,nearest,dist=Infinity;
  for(let el=cell[next];el;el=el[next]){
   if(!el.matches('[data-glyph]'))continue;
   if(horizontal){nearest=el;break}
   if(el.offsetTop===cell.offsetTop)continue;
   if(row!=null&&el.offsetTop!==row)break;
   row=el.offsetTop;
   const d=Math.abs(el.offsetLeft-cell.offsetLeft);
   if(d<dist){dist=d;nearest=el}
  }
  focusGlyph(nearest)
 }
 tabs.onkeydown=e=>{
  if(!plainKey(e))return;
  const step=direction(e.key);
  const next=step?Number(e.target.dataset.category)+step:e.key==='Home'?0:e.key==='End'?8:null;
  if(next==null)return;
  e.preventDefault();
  if(tabs.children[next]){select(next);tabs.children[next].focus({preventScroll:true})}
 };
 grid.onkeydown=e=>{
  if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey){e.preventDefault();variants(e.target);return}
  if(e.key==='Enter'||e.key===' ')blockClick=false;
  glyphKey(e)
 };
 options.onkeydown=e=>{
  if(e.key!=='Tab')return glyphKey(e);
  e.preventDefault();
  const action=options.querySelector('.emojiStarAction');
  const tone=options.querySelector('[data-glyph][tabindex="0"]');
  (tone&&e.target===action?tone:action).focus({preventScroll:true})
 };
 options.onclick=e=>{if(e.target===options)dismissOptions()};
 input.oninput=()=>{query=fold(input.value);render()};
 input.onkeydown=e=>{
  if(!plainKey(e)||!['Enter','ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();
  const first=grid.querySelector('[data-glyph]');
  if(first)focusGlyph(e.key==='ArrowUp'?grid.lastElementChild:first)
 };
 erase.onclick=eraseLast;star.onclick=()=>select(9);
 function hide(char=null,returnFocus=false){
  if(panel.hidden)return;
  drawer=false;editingSlot=-1;defaults.hidden=handle.hidden=true;
  panel.removeAttribute('data-reaction-drawer');panel.removeAttribute('data-edit-defaults');panel.removeAttribute('data-tall');
  const fn=recipient;recipient=null;choosingPreset=false;window.waChat?.stickers?.close();
  stopHolding();dismissOptions();input.blur();panel.hidden=true;
  grid.replaceChildren();input.value=query='';blockClick=false;
  const button=external?.button||toggle;
  button.setAttribute('aria-expanded','false');button.innerHTML=graphic('smile');
  label(button,l('Emoji','אימוג׳י'));
  if(external){external.marker.replaceWith(panel);external=null}else syncThread();
  if(fn)fn(typeof char==='string'?char:null,returnFocus)
 }
 function back(){
  if(panel.hidden)return false;
  if(window.waChat?.stickers?.close())return true;
  if(!options.hidden)dismissOptions();
  else if(query){
   input.value=query='';render();
   if(!panel.contains(document.activeElement))tabs.querySelector('[tabindex="0"]').focus({preventScroll:true})
  }
  else if(drawer&&editingSlot>=0)editDefaults(-1);
  else{
   const trigger=!recipient&&(external?.button||toggle);
   hide(null,true);
   if(trigger?.isConnected)trigger.focus({preventScroll:true})
  }
  return true
 }
 function open(callback,customizing=false,asDrawer=false,target=null){
  if(!target&&(!active||!glass.classList.contains('thread'))){callback?.(null);return}
  hide();initialize();load();
  rtl=stage.dir!=='ltr';recipient=callback||null;choosingPreset=customizing&&!!recipient;
  if(target){
   target.field.blur();target.marker=document.createComment('emoji');
   panel.before(target.marker);target.host.append(panel);external=target
  }else dismissChatMenus();
  window.waChat?.stickers?.prepare(!recipient&&!external,!recipient);
  panel.hidden=false;(external?.button||toggle).setAttribute('aria-expanded','true');
  const mode=choosingPreset?l('Replace quick reaction','החלפת תגובה מהירה'):recipient?l('Choose a reaction','בחירת תגובה'):l('Emoji','אימוג׳י');
  label(panel,mode);label(tabs,l('Categories','קטגוריות'));icon(star,categories[9][2],title(9));
  icon(external?.button||toggle,recipient?close:keyboard,recipient?l('Cancel','ביטול'):l('Keyboard','מקלדת'));
  input.placeholder=recipient?mode:l('Search emoji','חיפוש אימוג׳י');label(input,input.placeholder);
  icon(erase,recipient?close:del,recipient?l('Cancel','ביטול'):l('Backspace','מחיקת תו'));
  erase.toggleAttribute('data-delete',!recipient);
  [...tabs.children].forEach((b,i)=>label(b,title(i)));
  drawer=asDrawer;
  if(drawer){
   panel.setAttribute('data-reaction-drawer','');defaults.hidden=handle.hidden=false;
   input.placeholder=l('Search with text or emoji','חיפוש בטקסט או באימוג׳י');label(input,input.placeholder);
   drawDefaults()
  }
  select(drawer||recent.length?0:1);
  tabs.querySelector('[tabindex="0"]').focus({preventScroll:true});
  if(external)return;
  syncThread();
  if(!recipient)stream.scrollTop=stream.scrollHeight
 }
 function dismissChatMenus(){hideMenu();draft.blur()}
 toggle.onclick=()=>{
  if(panel.hidden){open();return}
  const editing=!recipient;hide();if(editing)draft.focus({preventScroll:true})
 };
 draft.addEventListener('focus',()=>hide());
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!panel.hidden){e.preventDefault();e.stopPropagation();back()}
 },true);
 // WhatsApp history may omit the optional emoji presentation selector.
 // Keep the original data and send only canonical picker values.
 const variantsByText=new Map();
 function canonical(text){
  if(!text||text.length>100)return '';
  initialize();
  if(choices.has(text))return text;
  if(!variantsByText.size)for(const g of choices.keys())variantsByText.set(g.replaceAll('\ufe0f',''),g);
  return variantsByText.get(text.replaceAll('\ufe0f',''))||''
 }
 function quick(){
  initialize();load();
  return presets?.slice()||['👍','❤️','😂','😮','😢','🙏'].map(g=>tones[g]||g)
 }
 function setQuick(index,char){
  const row=quick();
  if(!Number.isInteger(index)||index<0||index>=row.length||!choices.has(char))return;
  const old=row.indexOf(char);
  if(old>=0)row[old]=row[index];
  row[index]=char;presets=row;save()
 }
 function resetQuick(){initialize();load();presets=null;save()}
 function emojiCount(text){
  if(text.length>100||!(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(text)))return 0;
  let n=0;
  if(initials){
   for(const {segment} of initials.segment(text)){
    if(!segment.trim())continue;
    if(!canonical(segment)||++n>3)return 0
   }
   return n
  }
  // Older WebViews without Intl.Segmenter still support joined families,
  // mixed-tone handshakes, flag pairs and keycaps as whole emoji.
  for(let rest=text.trim();rest;){
   if(++n>3)return 0;
   let i=rest.length;
   while(i&&!canonical(rest.slice(0,i)))i--;
   if(!i)return 0;
   rest=rest.slice(i).trimStart()
  }
  return n
 }
 function openFor(field,button,host){
  if(external?.field===field){hide();field.focus({preventScroll:true});return}
  open(null,false,false,{field,button,host})
 }
 return {open,openFor,hide,back,clearAccount,emojiCount,canonical,quick,frequent,recordReaction,setQuick,resetQuick}
})();

