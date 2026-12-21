// A preset edit uses the same picker, but never the message reaction callback.
const quickReactions=(()=>{
 lineArt.resetQuick='M4 11a8 8 0 1 1 2 7M4 4v7h7';
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 let editor=null,held=null,owner=null,target=null;
 const pop=node('div','reactionFloat');
 pop.hidden=true;by('room').append(pop);
 // Clipping the rail during a scroll is temporary. Opening the drawer
 // or leaving selection detaches the anchor until the next hold.
 const size=new ResizeObserver(place);
 function follow(element){
  size.disconnect();target=element;
  if(!target){pop.hidden=true;return}
  size.observe(stream);size.observe(target);place()
 }
 function rebind(){
  if(target&&target!==owner.element)follow(owner.element)
 }
 function place(){
  if(!target)return;
  const room=pop.parentElement,r=room.getBoundingClientRect(),scale=r.width/room.offsetWidth;
  const clip=stream.getBoundingClientRect(),anchor=target.getBoundingClientRect();
  if(!scale||!anchor.height||!clip.height||anchor.bottom<=clip.top||anchor.top>=clip.bottom){
   if(!pop.hidden)pop.hidden=true;
   return
  }
  const top=anchor.top-59*scale;
  // Use empty space below the last message before covering its neighbour.
  const spaceBelow=!target.closest('.post')?.nextElementSibling&&anchor.bottom+62*scale<=clip.bottom;
  const y=!spaceBelow&&top>=clip.top?top:Math.min(clip.bottom-58*scale,anchor.bottom+5*scale);
  pop.style.top=(Math.max(clip.top,y)-r.top)/scale+'px';
  if(pop.hidden)pop.hidden=false
 }
 stream.addEventListener('scroll',place,{passive:true});
 let picking;
 bindWhatsAppTap?.(by('emojis'),e=>{
  const glyph=e.target.closest('.emojiGlyph');
  if(glyph&&!glyph.closest('[data-edit-defaults],[inert]'))return reactionIntent(picking,glyph.textContent)
 });
 function choose(s,drawer=false){
  if(drawer)follow(null);else close();
  window.genieEmoji.open((char,returnFocus)=>{
   picking=null;
   if(drawer&&owner!==s)return;
   if(char)return reaction(s,char);
   if(drawer)resetBatch();
   // Only explicit cancellation should move focus. Opening a different
   // picker or focusing a draft also dismisses this one.
   if(returnFocus&&valid(s))s.element.focus({preventScroll:true})
  },false,drawer);
  picking=s
 }
 function float(s){
  owner=s;
  const picker=window.genieEmoji,rail=node('div','reactionRail');
  const mine=picker.canonical(s.post.ownReaction);
  const row=picker.quick();
  for(const char of new Set([...row,...picker.frequent(),...'💪💜✨🔥😍😇🤩🥳🤗😻😅😘🤔😎'])){
   if(rail.childElementCount===14)break;
   const b=btn(char,'',()=>{if(owner===s&&valid(s))reaction(s,char)});
   bindWhatsAppTap?.(b,()=>owner===s&&reactionIntent(s,char));
   b.setAttribute('aria-pressed',mine===char);
   rail.append(b)
  }
  const plus=btn('','reactionPlus',()=>{
   if(owner!==s||!valid(s))return;
   choose(s,true)
  });
  plus.setAttribute('aria-label',l('כל האימוג׳ים','All emoji'));plus.append(iconEl('plus'));
  pop.replaceChildren(rail,plus);follow(s.element)
 }
 function release(){clearTimeout(held?.timer);held=null}
 function stop(){
  release();
  if(owner){
   follow(null);owner=null;pop.replaceChildren();
   if(by('emojis').hasAttribute('data-reaction-drawer'))window.genieEmoji.hide()
  }
  if(!editor)return;
  editor=null;
  window.genieEmoji.hide()
 }
 function current(s){
  return section==='react'&&!bar.hidden&&chosen.size===1&&chosen.get(keyOf(s))===s&&
   valid(s)&&!protectedPost(s.post)&&s.post.hasPeer!==false
 }
 function edit(s,index){
  release();
  if(!current(s))return;
  if(editor){editor.index=index;drawBatch();return}
  const pending=editor={index};
  drawBatch();
  window.genieEmoji.open(char=>{
   if(pending!==editor)return;
   editor=null;
   if(!current(s)){resetBatch();return}
   if(char)window.genieEmoji.setQuick(pending.index,char);
   drawBatch();
   bar.querySelector('[data-slot="'+pending.index+'"]')?.focus({preventScroll:true})
  },true)
 }
 function allowHold(b,s,index){
  const begin=()=>{
   if(!b.isConnected||editor)return;
   suppress=b;edit(s,index)
  };
  b.oncontextmenu=e=>{e.preventDefault();begin()};
  b.onpointerdown=e=>{
   release();
   if(!e.isPrimary||e.button!==0)return;
   b.setPointerCapture?.(e.pointerId);
   held={id:e.pointerId,x:e.clientX,y:e.clientY,timer:setTimeout(begin,440)}
  };
  b.onpointermove=e=>{
   if(held?.id===e.pointerId&&Math.hypot(e.clientX-held.x,e.clientY-held.y)>10){suppress=b;release()}
  };
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=release
 }
 function draw(s,count){
  if(owner)stop();
  release();
  count.remove();
  const strip=node('div','selReact'),picker=window.genieEmoji,row=picker.quick();
  strip.setAttribute('role','group');
  strip.setAttribute('aria-label',editor?l('בחירת תגובה להחלפה','Choose a shortcut to replace'):l('תגובה מהירה','Quick reactions'));
  strip.classList.toggle('editing',!!editor);
  const mine=picker.canonical(s.post.ownReaction);
  // Keep a one-tap way to remove an existing reaction outside the six slots.
  if(mine&&!editor&&!row.includes(mine)){
   const own=btn(mine,'quickOwn',()=>{if(current(s)&&!editor)reaction(s,mine)});
   bindWhatsAppTap?.(own,()=>current(s)&&!editor&&reactionIntent(s,mine));
   own.setAttribute('aria-label',l('הסרת תגובה ','Remove reaction ')+mine);
   own.setAttribute('aria-pressed','true');bar.append(own)
  }
  row.forEach((emoji,i)=>{
   const b=btn(emoji,'',()=>{
    if(!current(s))return;
    if(editor)edit(s,i);else reaction(s,emoji)
   });
   bindWhatsAppTap?.(b,()=>current(s)&&!editor&&reactionIntent(s,emoji));
   b.dataset.slot=i;
   const label=editor?l('החלפת תגובה ','Replace shortcut '):mine===emoji?l('הסרת תגובה ','Remove reaction '):l('תגובה ','React with ');
   b.title=label+emoji;b.setAttribute('aria-label',b.title);
   b.setAttribute('aria-pressed',editor?i===editor.index:mine===emoji);
   if(!editor)allowHold(b,s,i);
   strip.append(b)
  });
  function tool(id,label,icon,fn){
   const b=action(id,label,icon,()=>{if(current(s))fn()},'selClose');b.title=label;return b
  }
  if(editor){
   strip.append(tool('resetQuick',l('איפוס התגובות המהירות','Reset quick reactions'),'resetQuick',()=>{
    picker.resetQuick();stop();drawBatch()
   }));
   bar.append(strip,tool('stopQuick',l('סיום עריכה','Finish editing'),'selSave',()=>picker.hide()))
  }else{
   strip.append(tool('moreEmoji',l('כל האימוג׳ים','All emoji'),'plus',()=>choose(s)));
   bar.append(strip,tool('editQuick',l('עריכת תגובות מהירות','Edit quick reactions'),'write',()=>edit(s,0)))
  }
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)release()});
 return {draw,stop,float,rebind,contains:el=>pop.contains(el),containsSelection:s=>owner===s,
  get editing(){return !!editor||!!owner&&by('emojis').hasAttribute('data-reaction-drawer')}}
})();
