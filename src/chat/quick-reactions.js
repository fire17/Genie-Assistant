// A preset edit uses the same picker, but never the message reaction callback.
const quickReactions=(()=>{
 lineArt.resetQuick='M4 11a8 8 0 1 1 2 7M4 4v7h7';
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 let editor=null,held=null;
 function release(){clearTimeout(held?.timer);held=null}
 function stop(){
  release();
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
   own.setAttribute('aria-label',l('הסרת תגובה ','Remove reaction ')+mine);
   own.setAttribute('aria-pressed','true');bar.append(own)
  }
  row.forEach((emoji,i)=>{
   const b=btn(emoji,'',()=>{
    if(!current(s))return;
    if(editor)edit(s,i);else reaction(s,emoji)
   });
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
   strip.append(tool('moreEmoji',l('כל האימוג׳ים','All emoji'),'plus',()=>{
    close();picker.open(e=>reaction(s,e))
   }));
   bar.append(strip,tool('editQuick',l('עריכת תגובות מהירות','Edit quick reactions'),'write',()=>edit(s,0)))
  }
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)release()});
 return {draw,stop,get editing(){return !!editor}}
})();
