// Measure in the phone's own coordinate space. The visual viewport may pan as well as shrink.
const composer=by('composeArea'),chatInfo=by('chatInfo');
function syncThread(){
 if(!active||!glass.classList.contains('thread')||tab!=='chat')return;
 const v=window.visualViewport,rect=stage.getBoundingClientRect();
 const device=stage.deviceLayout;
 const scale=device?parseFloat(stage.style.getPropertyValue("--ratio")):rect.width/W;
 if(!scale)return;
 const bottom=v?v.offsetTop+v.height:innerHeight;
 const keyboard=innerWidth<=820&&v&&(draft===document.activeElement||by('emojiSearch')===document.activeElement||glass.classList.contains('typing'))&&rect.bottom-bottom>50;
 const inset=device?device.foot:keyboard?Math.min(H-285,Math.max(0,(rect.bottom-bottom)/scale)):0;
 const base=device?(device.typing?7:Math.max(7,31-device.foot)):inset?7:31;
 const pinned=stream.scrollHeight-stream.scrollTop-stream.clientHeight<4;
 glass.classList.toggle('typing',device?device.typing:!!inset);
 glass.style.setProperty('--keyboard',inset+'px');
 glass.style.setProperty('--safeBase',base+'px');
 const height=composer.hasAttribute('data-morph')?parseFloat(getComputedStyle(composer).height):composer.offsetHeight;
 const center=(device?.height??H)-inset-base-height+21;
 stage.style.setProperty('--threadShift',(center-(device?.dock??Y))*(device?scale:parseFloat(getComputedStyle(stage).width)/W)+'px');
 if(pinned)stream.scrollTop=stream.scrollHeight
}
// Preserve the bottom edge when an accessory, recording tray or widget changes the available height.
let historyHeight=0;
const threadMeasure=new ResizeObserver(()=>{
 if(!active||tab!=='chat')return;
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
 window.waUpload?.cancel();
 historyHeight=0;finishNote(false);if(noteMotion)settleNoteTray(false);stopNotePlayback();closeChatInfo();
 glass.classList.remove('typing');glass.style.removeProperty('--keyboard');glass.style.removeProperty('--safeBase')
}
function closeChatInfo(){
 if(chatInfo.hidden)return;
 chatInfo.hidden=true;chatInfo.back=null;chatInfo.replaceChildren();by('room').inert=!active;by('inbox').inert=!!active;
 const restore=chatInfo.restoreTo;chatInfo.restoreTo=null;
 (restore?.isConnected&&glass.contains(restore)?restore:active?who:by('inboxMore')).focus({preventScroll:true})
}
who.onclick=()=>openChatInfo();
Object.assign(lineArt,{
 shareContact:'M15 5V2l7 7-7 7v-4C9 12 5 15 2 21Q3 6 15 5Z'
});
function openChatInfo(entry=null){
 if(!active||voiceNote)return;
 hideMenu();hideEmojis();stopNotePlayback();
 const person=active,events=callHistory.filter(c=>c.id===person.id);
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
  back.setAttribute('aria-label',previous?'חזרה לפרטים':'חזרה לשיחה');
  body.replaceChildren();body.scrollTop=0;
  if(!reduced.matches)body.animate([{opacity:.4,transform:'translateX(-8px)'},{opacity:1,transform:'none'}],{duration:180,easing:'ease-out'})
 }
 function goTo(el){
  closeChatInfo();
  if(!el)return;
  stream.scrollTo({top:el.offsetTop-(stream.clientHeight-el.offsetHeight)/2,behavior:reduced.matches?'instant':'smooth'});
  if(!reduced.matches)el.animate([{filter:'brightness(1)'},{filter:'brightness(1.55)'},{filter:'brightness(1)'}],{duration:980})
 }
 function jumpPost(post){goTo(posts[person.posts.indexOf(post)])}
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
  show(person.agent?'פרטי הסוכן':person.group?'פרטי הקבוצה':'פרטי איש הקשר');
  const hero=node('div','infoHero');
  hero.append(avatar(person),node('strong','',person.name),node('small','',subtitle));
  const shortcuts=node('div','infoActions');
  for(const [icon,title,action] of [['bubble','הודעה',()=>{closeChatInfo();draft.focus({preventScroll:true})}],['shareContact','שיתוף',share],['search','חיפוש',searchChat]]){
   const key=btn(title,'',action);key.prepend(iconEl(icon));shortcuts.append(key)
  }
  if(person.wa){
   const voice=btn('שיחה','',()=>{closeChatInfo();window.waChat.dial(person)});voice.prepend(iconEl('waPhone'));shortcuts.append(voice)
  }
  const group=node('div','infoBlock');
  const fav=item('star',person.fav?'הסרה מהמועדפים':'הוספה למועדפים',null,()=>{
   person.fav=!person.fav;window.waChat.change(person,'fav',person.fav);updateFav();saveChat();refreshFav()
  });
  function refreshFav(){
   fav.setAttribute('aria-pressed',person.fav);
   fav.querySelector('b').textContent=person.fav?'הסרה מהמועדפים':'הוספה למועדפים'
  }
  refreshFav();group.append(fav);
  if(person.id==='genie')group.append(item('settings','הגדרות ג׳יני',null,()=>{closeChatInfo();runQuick({kind:'settings'})}));
  body.append(hero,shortcuts,group);
  if(person.wa&&person.group)window.waChat.groupProfile(person,group,show,profile,body,item);
  if(person.wa){
   if(typeof window.GenieWhatsApp?.videoApp==='function')group.append(item('snap','שיחת וידאו ב־WhatsApp','פתיחת האפליקציה והתחלת השיחה משם',()=>window.GenieWhatsApp.videoApp(person.group?'':person.jid)));
   group.append(item('photo','מדיה, קבצים וקישורים',null,()=>window.waChat.findLibrary(person,'media',profile)),
    item('star','הודעות שסומנו בכוכב',null,()=>window.waChat.findLibrary(person,'star',profile)))
  }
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
 if(!reduced.matches)chatInfo.animate([{transform:'translateX(-25%)',opacity:0},{transform:'none',opacity:1}],{duration:215,easing:'ease-out'})
}
