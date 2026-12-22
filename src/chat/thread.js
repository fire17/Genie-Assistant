// Measure in the phone's own coordinate space. The visual viewport may pan as well as shrink.
const composer=by('composeArea'),chatInfo=by('chatInfo');
// At rest the line is centered in the 42-unit gap above the 46-unit
// message row. The tabs replace that row and share its navigation clearance.
const threadGap=21,threadBottom=foot=>stage.deviceLayout?.landscape?foot+5:Math.max(31,foot+7);
const emptyThreadLine=(height,foot)=>height-threadBottom(foot)-46-threadGap;
// Leave room for the active waveform and the whole touch target above the IME.
const keyboardDock=edge=>Math.max(threadGap,edge-32);
const webDock=emptyThreadLine(H,0);
stage.style.setProperty('--dock-y',100*webDock/H+'%');
stage.style.setProperty('--dock-space',(H-webDock)+'px');
stage.style.setProperty('--inbox-height',(webDock-threadGap)+'px');
// Native panels and the emoji drawer observe glass.typing. Give the line
// and gesture bar a direct selector so an IME change doesn't invalidate
// every message through a :has() on the entire stage.
function setThreadTyping(typing){
 glass.classList.toggle('typing',typing);
 stage.toggleAttribute('data-thread-ime',typing)
}
// Use the Android inset snapshot directly. Reading the viewport or stage
// again after its CSS variables change forces layout of the entire history.
function syncThread(event){
 const device=stage.deviceLayout;
 if(!device)syncDockKeyboard();
 if(stage.imeSliding||!active||!glass.classList.contains('thread')||tab!=='chat')return;
 let scale,inset;
 if(device){
  scale=parseFloat(stage.style.getPropertyValue('--ratio'));
  inset=device.foot
 }else{
  const v=window.visualViewport,rect=stage.getBoundingClientRect();
  scale=rect.width/W;
  const bottom=v?v.offsetTop+v.height:innerHeight;
  const keyboard=innerWidth<=820&&v&&(draft===document.activeElement||by('emojiSearch')===document.activeElement||glass.classList.contains('typing'))&&rect.bottom-bottom>50;
  inset=keyboard?Math.min(H-285,Math.max(0,(rect.bottom-bottom)/scale)):0
 }
 if(!scale)return;
 const base=device?threadBottom(inset)-inset:inset?7:31;
 const pinned=event?.type==='deviceviewport'&&event.detail?event.detail.pinHistory:stream.scrollHeight-stream.scrollTop-stream.clientHeight<4;
 setThreadTyping(device?device.typing:!!inset);
 glass.style.setProperty('--keyboard',inset+'px');
 glass.style.setProperty('--safeBase',base+'px');
 const height=composer.hasAttribute('data-morph')?parseFloat(getComputedStyle(composer).height):composer.offsetHeight;
 const center=(device?.height??H)-inset-base-height+(device?.landscape?9:threadGap);
 // Only the two line elements consume this offset. Publishing it on stage
 // would invalidate every already measured message a second time.
 const shift=(center-(device?.dock??webDock))*(device?scale:parseFloat(getComputedStyle(stage).width)/W)+'px';
 for(const el of [by('stripe'),by('voiceStrip')])el.style.setProperty('--threadShift',shift);
 if(pinned)stream.scrollTop=stream.scrollHeight
}
// Preserve the bottom edge when an accessory, recording tray or widget changes the available height.
let historyHeight=0;
const threadMeasure=new ResizeObserver(()=>{
 if(stage.imeSliding||!active||tab!=='chat')return;
 if(historyHeight&&stream.scrollHeight-stream.scrollTop-historyHeight<4&&historyHeight>stream.clientHeight)
  stream.scrollTop=stream.scrollHeight;
 syncThread();historyHeight=stream.clientHeight
});
threadMeasure.observe(stream);
threadMeasure.observe(composer);threadMeasure.observe(stage);
for(const target of [window,window.visualViewport])for(const event of ['resize','scroll'])target?.addEventListener(event,syncThread,{passive:true});
stage.addEventListener('deviceviewport',syncThread);
draft.addEventListener('focus',syncThread);draft.addEventListener('blur',()=>requestAnimationFrame(syncThread));
function dismissChatExtras(){
 window.genieCamera?.back();
 window.waUpload?.cancel();
 historyHeight=0;parkNote();if(noteMotion)settleNoteTray(false);stopNotePlayback();closeChatInfo();
 setThreadTyping(false);glass.style.removeProperty('--keyboard');glass.style.removeProperty('--safeBase')
}
function closeChatInfo(){
 if(chatInfo.hidden)return;
 chatInfo.hidden=true;chatInfo.back=null;chatInfo.replaceChildren();by('room').inert=!active;by('inbox').inert=!!active;
 const restore=chatInfo.restoreTo;chatInfo.restoreTo=null;
 (restore?.isConnected&&glass.contains(restore)?restore:active?who:by('inboxMore')).focus({preventScroll:true})
}
const profileLabel=(he,en)=>stage.dir==='ltr'?en:he;
// Share the live portrait loader and its visibility/revision checks with the
// inbox. A photo preview must never open a thread or acknowledge its messages.
function openAvatarPreview(person,source){
 if(!person||voiceNote||glass.dataset.picking||person.wa&&!window.waChat.live)return;
 const nested=!chatInfo.hidden;
 if(nested&&!chatInfo.contains(source))return;
 const l=profileLabel,previous=chatInfo.back,label=chatInfo.getAttribute('aria-label');
 const pane=node('div','avatarPreview'),name=node('h2','',person.name);
 const title=l('תמונת פרופיל','Profile photo')+' · '+person.name;
 name.dir='auto';
 function close(){
  if(!pane.isConnected)return;
  if(!nested)return closeChatInfo();
  pane.remove();chatInfo.back=previous;chatInfo.setAttribute('aria-label',label);
  for(const child of chatInfo.children)child.inert=false;
  source.focus({preventScroll:true})
 }
 function shortcut(icon,text,fn){
  const key=btn(text,'',()=>{
   if(!pane.isConnected||person.wa&&!window.waChat.live)return;
   closeChatInfo();fn()
  });
  key.prepend(iconEl(icon));return key
 }
 hideMenu();hideEmojis();stopNotePlayback();
 const back=dockBtn('x',l('סגירת התמונה','Close photo'),close,'avatarClose');
 const top=node('div','infoBar'),photo=avatar(person),actions=node('div','infoActions');
 top.append(back,name);
 const blank=node('small','avatarMissing',l('אין תמונה זמינה','No photo available'));
 actions.append(shortcut('bubble',l('הודעה','Message'),()=>{
  if(active===person)draft.focus({preventScroll:true});else openRoom(person)
 }));
 if(person.wa)actions.append(shortcut('waPhone',l('שיחה','Call'),()=>window.waChat.dial(person)));
 pane.append(top,photo,blank,actions);
 if(nested){for(const child of chatInfo.children)child.inert=true}
 else{
  chatInfo.restoreTo=source;by('room').inert=by('inbox').inert=true;
  chatInfo.replaceChildren();chatInfo.hidden=false
 }
 chatInfo.append(pane);chatInfo.back=close;chatInfo.setAttribute('aria-label',title);
 back.focus({preventScroll:true})
}
// Selection and swipe suppression run first on #glass. The normal row action
// stays on the native button, with a keyboard shortcut for the secondary tap.
chatRows.addEventListener('click',e=>{
 const row=e.target.closest('.face')?.closest('.contact');
 if(!row?.chatPerson||row.chatPerson.lab||row.closest('[inert]'))return;
 e.preventDefault();e.stopPropagation();openAvatarPreview(row.chatPerson,row)
},true);
who.onclick=e=>active?.feed?window.chatFeeds.choose():e.target.closest('.face')?openAvatarPreview(active,who):openChatInfo();
for(const target of [who,chatRows]){
 target.addEventListener('focusin',e=>{
  if(e.target!==who&&!e.target.chatPerson)return;
  e.target.setAttribute('aria-keyshortcuts','Alt+Enter');
  e.target.setAttribute('aria-description',profileLabel('תמונת פרופיל · Alt+Enter','Profile photo · Alt+Enter'))
 });
 target.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!e.altKey||e.isComposing)return;
  const person=e.target===who?active:e.target.chatPerson;
  if(person){e.preventDefault();openAvatarPreview(person,e.target)}
 })
}
Object.assign(lineArt,{
 shareContact:'M15 5V2l7 7-7 7v-4C9 12 5 15 2 21Q3 6 15 5Z'
});
function openChatInfo(entry=null){
 if(!active||voiceNote)return;
 hideMenu();hideEmojis();stopNotePlayback();
 const l=profileLabel,person=active,events=callHistory.filter(c=>c.id===person.id);
 const media=person.posts.filter(p=>photos[p.photo]||localPhotos.has(p.upload)||recordings.has(p.note)).reverse();
 const posts=[...stream.querySelectorAll('.post')];
 const backTarget=document.activeElement;
 const subtitle=person.wa?person.group||'WhatsApp':who.querySelector('small').textContent;
 const bar=node('div','infoBar'),heading=node('h2'),body=node('div','infoBody scroll');
 const back=dockBtn('next','חזרה לשיחה',()=>closeChatInfo(),'infoBack');
 bar.append(back,heading);
 chatInfo.replaceChildren(bar,body);chatInfo.hidden=false;
 chatInfo.restoreTo=backTarget;
 by('room').inert=true;
 function show(title,previous){
  heading.textContent=title;chatInfo.setAttribute('aria-label',title);
  back.onclick=previous||closeChatInfo;
  chatInfo.back=back.onclick;
  back.setAttribute('aria-label',previous?l('חזרה לפרטים','Back to details'):l('חזרה לשיחה','Back to chat'));
  body.replaceChildren();body.scrollTop=0;
  if(!reduced.matches&&previous)body.animate([{opacity:.65,transform:'translateY(-6px)'},{opacity:1,transform:'none'}],{duration:155,easing:'ease-out'})
 }
 function goTo(el){
  closeChatInfo();
  if(!el)return;
  window.revealAlbumItem(el);
  stream.scrollTo({top:el.offsetTop-(stream.clientHeight-el.offsetHeight)/2,behavior:reduced.matches?'instant':'smooth'});
  if(!reduced.matches)el.animate([{filter:'brightness(1)'},{filter:'brightness(1.55)'},{filter:'brightness(1)'}],{duration:980})
 }
 function jumpPost(post){goTo(posts.find(el=>el.chatPost===post))}
 function item(icon,text,meta,act){
  const el=btn(null,'infoItem',act),copy=node('span','infoText');
  copy.append(node('b','',text));if(meta)copy.append(node('small','',meta));
  el.append(iconEl(icon),copy,iconEl('next','infoChevron'));return el
 }
 function callItem(c,previous){
  const el=item(c.direction,c.topic||callLabels[c.direction],dayLabel(c.at)+' · '+displayTime(c.at)+(c.secs?' · '+callTime(c.secs):''),()=>details(c,previous));
  el.classList.add(c.direction);return el
 }
 function details(c,previous){
  show('פרטי שיחה',previous);
  const top=node('div','infoHero');
  const link=btn(null,'infoPerson',profile);link.append(avatar(person),node('strong','',person.name));
  const when=new Date(c.at).toLocaleDateString('he-IL',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  top.append(link,node('small','',when));
  const block=node('div','infoBlock'),summary=node('div','infoStatus '+c.direction);
  summary.append(iconEl(c.direction),node('strong','',callLabels[c.direction]),node('time','',displayTime(c.at)));
  block.append(summary);
  if(c.topic)block.append(node('div','infoLine',c.topic));
  if(c.secs)block.append(node('div','infoLine','משך השיחה · '+callTime(c.secs)));
  body.append(top,block);
  const jump=btn('הצגה בצ׳אט','infoJump',()=>goTo(stream.querySelector('[data-event="'+c.index+'"]')));jump.prepend(iconEl('bubble'));body.append(jump);
  if(events.length>1){
   const rest=node('div','infoBlock');body.append(sectionTitle('עוד שיחות עם '+person.name),rest);
   for(const other of events)if(other!==c)rest.append(callItem(other,()=>details(c,previous)))
  }
 }
 function searchChat(){
  if(person.wa)return window.waChat.findLibrary(person,'all',profile);
  show('חיפוש בשיחה',profile);
  const input=node('input'),field=node('label','lookup'),results=node('div','infoBlock');
  input.type='search';input.placeholder='חיפוש בשיחה עם '+person.name;input.maxLength=120;input.dir='auto';input.setAttribute('aria-label',input.placeholder);
  field.append(iconEl('search'),input);body.append(field,results);
  input.oninput=()=>{
   results.replaceChildren();
   const q=input.value.trim().toLocaleLowerCase();
   for(const post of [...person.posts].reverse()){
    const label=post.text||(post.note?'הודעה קולית':'תמונה');
    if(!label.toLocaleLowerCase().includes(q))continue;
    results.append(item(post.note?'mic':post.text?'bubble':'photo',label,dayLabel(post.at)+' · '+displayTime(post.at),()=>jumpPost(post)))
   }
   if(!results.childElementCount)results.append(node('div','infoLine','לא נמצאו הודעות'))
  };
  input.oninput();input.focus({preventScroll:true})
 }
 async function share(){
  const text=[person.name,person.group||agentProfiles[person.id]?.role].filter(Boolean).join(' · ');
  try{
   if(navigator.share)await navigator.share({text});
   else{await navigator.clipboard.writeText(text);notice('פרטי איש הקשר הועתקו')}
  }catch(e){if(e.name!=='AbortError')notice('השיתוף לא זמין בדפדפן הזה')}
 }
 function profile(){
  show(person.agent?l('פרטי הסוכן','Agent info'):person.group?l('פרטי הקבוצה','Group info'):l('פרטי איש הקשר','Contact info'));
  const hero=node('div','infoHero'),name=node('strong','',person.name);
  const portrait=btn(null,'infoPhoto',()=>openAvatarPreview(person,portrait));
  portrait.setAttribute('aria-label',l('הצגת תמונת פרופיל','View profile photo'));
  portrait.append(avatar(person));name.dir='auto';
  hero.append(portrait,name,node('small','',subtitle));
  const shortcuts=node('div','infoActions profileShortcuts');
  function shortcut(icon,title,action){
   const key=btn(title,'',action);key.prepend(iconEl(icon));shortcuts.append(key)
  }
  shortcut('bubble',l('הודעה','Message'),()=>{closeChatInfo();draft.focus({preventScroll:true})});
  if(person.wa)shortcut('waPhone',l('שיחה','Call'),()=>{closeChatInfo();window.waChat.dial(person)});
  shortcut('search',l('חיפוש','Search'),searchChat);
  shortcut('shareContact',l('שיתוף','Share'),share);
  const group=node('div','infoBlock'),settings=node('div','infoBlock profileSettings');
  body.append(hero,shortcuts);
  if(person.wa){
   if(window.chatFeeds?.canDeviceCard?.(person)){
    const contact=item('contactBook',l('איש קשר במכשיר','Device contact'),l('מספרי טלפון ופרטים נוספים','Phone numbers and other details'),()=>{
     if(active===person&&contact.isConnected)window.chatFeeds.deviceCard(person,()=>{
      if(active!==person)return closeChatInfo();
      openChatInfo();chatInfo.restoreTo=backTarget
     })
    });
    contact.dataset.deviceCard='';group.append(contact)
   }
   if(window.genieFriends?.eligible(person))group.append(item('agents',window.genieFriends.title(),window.genieFriends.label(person),()=>window.genieFriends.open(person)));
   if(person.group)window.waChat.groupProfile(person,group,show,profile,body,item);
   if(typeof window.GenieWhatsApp?.videoApp==='function')group.append(item('snap',l('שיחת וידאו ב־WhatsApp','Video call in WhatsApp'),l('פתיחת האפליקציה והתחלת השיחה משם','Open WhatsApp to start the call'),()=>window.GenieWhatsApp.videoApp(person.group?'':person.jid)));
   const library=category=>window.waChat.findLibrary(person,category,profile);
   group.append(item('photo',l('מדיה, קבצים וקישורים','Media, files and links'),null,()=>library('media')));
   const types=node('div','profileTypes');
   for(const [category,title] of [['file',l('מסמכים','Documents')],['links',l('קישורים','Links')],['audio',l('שמע','Audio')]]){
    const key=btn(title,'',()=>library(category));key.dataset.library=category;types.append(key)
   }
   group.append(types,item('star',l('הודעות שסומנו בכוכב','Starred messages'),null,()=>library('star')),
    item('findDate',l('מעבר לתאריך','Jump to date'),null,()=>{closeChatInfo();window.waChat.dates.open()}));
   body.append(group)
  }
  // Only reflect a linked setting after its host action has succeeded.
  function setting(icon,op,prop,title,undo,meta){
   const key=item(icon,title,meta,async()=>{
    if(active!==person||key.disabled)return;
    const flag=!person[prop];key.disabled=true;
    const r=person.wa?await window.waChat.action(person,op,{flag}):{};
    key.disabled=false;
    if(active!==person||person.wa&&!window.waChat.live)return;
    if(r.error){
     if(r.error!=='cancelled')notice(l('השינוי לא נשמר','Change could not be saved'));
     return
    }
    if(r.cached===false){notice(l('ממתינים לסנכרון','Waiting for sync'));return}
    person[prop]=flag;if(prop==='fav')updateFav();
    if(!person.wa)saveChat();
    paint()
   });
   function paint(){
    key.setAttribute('aria-pressed',String(!!person[prop]));
    key.querySelector('b').textContent=person[prop]?undo:title
   }
   key.dataset.setting=op;key.lastElementChild.replaceWith(node('span','profileSwitch'));
   paint();settings.append(key)
  }
  if(person.wa){
   setting('selMute','chatmute','muted',l('השתקת התראות','Mute notifications'),l('ביטול השתקה','Unmute notifications'),'WhatsApp');
   if(!person.archived)setting('selPin','pin','pinned',l('הצמדת השיחה','Pin chat'),l('ביטול הצמדה','Unpin chat'),'WhatsApp')
  }
  setting('star','fav','fav',l('הוספה למועדפים','Add to favorites'),l('הסרה מהמועדפים','Remove from favorites'),person.wa?'Genie':null);
  if(person.id==='genie')settings.append(item('settings','הגדרות ג׳יני',null,()=>{closeChatInfo();runQuick({kind:'settings'})}));
  body.append(settings);
  if(media.length){
   const reel=node('div','infoMedia');
   body.append(sectionTitle('מדיה משותפת · '+media.length),reel);
   for(const post of media){
    const tile=btn(null,'',()=>jumpPost(post));
    if(post.note){tile.append(iconEl('mic'),node('time','',noteClock(post.seconds)))}
    else{
     const image=new Image();image.src=photos[post.photo]||localPhotos.get(post.upload);image.alt='תמונה משותפת';tile.append(image);
     tile.onclick=()=>{by('picture').querySelector('img').src=image.src;by('picture').hidden=false;by('closePicture').focus({preventScroll:true})}
    }
    reel.append(tile)
   }
  }
  if(events.length){
   const log=node('div','infoBlock');
   body.append(sectionTitle('היסטוריית שיחות · '+events.length),log);
   for(const c of events)log.append(callItem(c,profile))
  }
  const related=chats.filter(t=>!person.wa&&!person.agent&&!person.group&&t.group?.split(', ').includes(person.name.split(' ')[0]));
  if(related.length){
   const groups=node('div','infoBlock');body.append(sectionTitle('קבוצות משותפות'),groups);
   for(const t of related)groups.append(item('people',t.name,t.group,()=>{closeChatInfo();jumpChat(t.id)}))
  }
 }
 if(entry)details(entry);else profile();
 back.focus({preventScroll:true});

}
