// One layout contract for every conversation. A route grants individual
// actions, never the listeners (or destination) of a different room.
const chatControls=(()=>{
 const actions=[
  ['gallery','photo','גלריה','Gallery'],['camera','snap','מצלמה','Camera'],
  ['place','waPlacePin','מיקום','Location'],['contact','people','איש קשר','Contact'],
  ['doc','waFile','מסמך','Document'],['poll','waSurvey','סקר','Poll'],
  ['event','waEvent','אירוע','Event'],['audio','waMusic','שמע','Audio'],
  ['stickers','waStickerTab','מדבקות','Stickers']
 ];
 const unavailable=()=>inboxLabel('האפשרות הזו עדיין לא זמינה בשיחה הזאת','This action isn’t available in this chat yet.');
 const flag=(el,key,value)=>{if(el[key]!==value)el[key]=value};
 // Use aria-disabled for unavailable features so touch and keyboard users
 // can still discover the reason. Transient locks use native disabled.
 function explain(el,reason){
  if((el.dataset.blocked||'')===(reason||''))return;
  if(reason){
   el.dataset.blocked=reason;
   el.setAttribute('aria-disabled','true');
   el.setAttribute('aria-description',reason);
   el.title=reason
  }else{
   delete el.dataset.blocked;
   el.removeAttribute('aria-disabled');el.removeAttribute('aria-description');
   el.removeAttribute('title')
  }
 }
 function feedback(el,reason){
  if(el.closest('#agentPanel'))window.agentPeer?.messageBlocked(reason);
  else notice(reason)
 }
 function buttons(grid,handlers,reasons={},report=notice){
  for(const [key,symbol,he,en] of actions){
   const fn=handlers[key],reason=reasons[key]||(!fn&&unavailable());
   const button=btn('','',()=>reason?report(reason,key):fn());
   button.dataset.attach=key;
   button.append(iconEl(symbol),node('span','',inboxLabel(he,en)));
   explain(button,reason);grid.append(button)
  }
 }
 // An agent channel has no phone recipient. Render the shared glyphs
 // without ever borrowing call listeners from the last person chat.
 function agentCalls(){
  return [['waVideo','שיחת וידאו','Video call'],['waPhone','שיחה קולית','Voice call']].map(([name,he,en])=>{
   const reason=inboxLabel('שיחות קוליות ושיחות וידאו אינן זמינות עם הסוכן הזה','Voice and video calls aren’t available with this agent.');
   const key=btn('','icon gcCall',()=>feedback(key,reason));
   key.innerHTML=graphic(name);
   key.setAttribute('aria-label',inboxLabel(he,en));
   explain(key,reason);
   return key
  })
 }
 function paint({field,send,mic,camera,attach,emoji},hasMedia,stop,locked,reasons={}){
  const sending=!!field.value.trim()||hasMedia;
  flag(send,'hidden',stop||!sending);flag(mic,'hidden',stop||sending);
  flag(send,'disabled',locked||!sending||!!reasons.text);
  flag(camera,'disabled',locked);flag(attach,'disabled',locked);
  flag(mic,'disabled',locked);
  explain(mic,reasons.voice);explain(camera,reasons.camera);
  explain(attach,reasons.files);explain(emoji,reasons.text);
  flag(field,'readOnly',!!reasons.text)
 }
 function intercept(root,show=notice){
  const block=e=>{
   const el=e.target.closest('[data-blocked]');
   if(!el||!root.contains(el))return;
   e.stopImmediatePropagation();e.preventDefault();
   if(e.type==='click')show(el.dataset.blocked,el)
  };
  root.addEventListener('click',block,true);
  root.addEventListener('pointerdown',block,true)
 }
 const room={field:draft,send:by('send'),mic:by('record'),camera:by('camera'),attach:by('photo'),emoji:by('happy')};
 intercept(by('sendForm'));
 function syncRoom(){
  const reasons=window.chatFeeds?.controls(active)||{};
  paint(room,!!previewURL,false,!!dictate?.on,reasons)
 }
 return {paint,syncRoom,buttons,intercept,explain,unavailable,feedback,agentCalls}
})();
