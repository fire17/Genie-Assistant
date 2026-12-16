// Deep links work in the phone-only view as well as in the studio.
const dest=request.get('view');
if(['agents','wishes','tasks','apps','library','calls','projects'].includes(dest)){
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  openMessages();
  if(dest==='agents')selectChatKind('agents');
  else if(['calls','projects'].includes(dest))switchDock(dest);
  else{
   wishTab=dest;switchDock('wishes');
   const target=desk.wishes.find(w=>w.id===request.get('item'));
   if(target)openWish(target);
  }
 }))
}
