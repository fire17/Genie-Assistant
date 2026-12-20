// This control selects which messages are visible. The independent picker in
// the header still owns the delivery channel, drafts and account actions.
window.roomFilters=(()=>{
 const bar=node('div'),rail=node('div','filters');
 bar.id='roomFilters';bar.hidden=true;bar.append(rail);
 rail.setAttribute('role','group');
 let change,selected,signature;
 function reveal(){
  if(bar.hidden||rail.scrollWidth<=rail.clientWidth)return;
  const key=rail.querySelector('[aria-pressed=true]');
  if(!key)return;
  // Keep the conversation and its scroll anchor still. scrollIntoView would
  // also move ancestors of the strip in a resized WebView.
  const left=key.offsetLeft-rail.scrollLeft;
  if(left<8||left+key.offsetWidth>rail.clientWidth-8)
   rail.scrollLeft=key.offsetLeft+(key.offsetWidth-rail.clientWidth)/2
 }
 function localize(){
  if(bar.hidden)return;
  rail.setAttribute('aria-label',inboxLabel('סינון הודעות לפי מקור','Filter messages by source'));
  rail.firstElementChild.textContent=inboxLabel('הכול','All');
  reveal()
 }
 function chip(id){
  const key=btn('','',()=>{
   if(bar.hidden||!key.isConnected||id===selected||glass.dataset.picking||voiceNote)return;
   change(id)
  });
  key.dataset.channel=id;key.setAttribute('aria-controls','history');
  if(id!=='all'){
   const mark=window.chatFeeds.icon(id);
   mark.setAttribute('aria-hidden','true');
   key.append(mark,node('bdi','',mark.title))
  }
  return key
 }
 function hide(){
  if(bar.hidden)return;
  bar.hidden=true;rail.replaceChildren();
  change=signature=selected=null
 }
 function show(ids,current,onChange){
  const channels=[...new Set(ids)].filter(id=>id&&id!=='all');
  if(channels.length<2)return hide();
  const next=channels.includes(current)?current:'all',names=channels.join(',');
  change=onChange;
  if(signature===names&&next===selected)return;
  if(!bar.isConnected)by('room').querySelector('.roomHead').after(bar);
  const rebuild=names!==signature;
  if(rebuild)rail.replaceChildren(chip('all'),...channels.map(chip));
  signature=names;selected=next;
  for(const key of rail.children)key.setAttribute('aria-pressed',String(key.dataset.channel===selected));
  if(bar.hidden)bar.hidden=false;
  if(rebuild)localize();else reveal()
 }
 new MutationObserver(localize).observe(stage,{attributes:true,attributeFilter:['dir']});
 // Rotation changes the available width without changing the channels.
 new ResizeObserver(reveal).observe(rail);
 return {show,hide}
})();
