// One compact bar for the active room only. Never put previews in the
// inbox model, browser storage, or the jump-back stack.
const messagePins=(()=>{
 const bar=button('',jump,'waPinned'),label=node('span'),snippet=node('bdi'),index=node('bdi');
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 const labels={photo:['תמונה','Photo'],video:['סרטון','Video'],sticker:['מדבקה','Sticker'],audio:['שמע','Audio'],file:['מסמך','Document'],poll:['סקר','Poll'],location:['מיקום','Location'],contact:['איש קשר','Contact']};
 bar.hidden=true;bar.id='waPinned';index.dir='ltr';
 bar.append(iconEl('selPin'),label,snippet,index);
 by('room').querySelector('.roomHead').after(bar);
 bar.onpointerdown=e=>{if(e.isPrimary&&e.button===0&&document.activeElement===draft)e.preventDefault()};
 let pins=[],at=0,timer,epoch=0,available=false;
 function paint(){
  const pin=pins[at];
  if(!pin){
   if(bar.hidden)return;
   bar.hidden=true;label.textContent=snippet.textContent=index.textContent='';
   return
  }
  const text=pin.kind==='text'?pin.text:l(...labels[pin.kind]);
  const title=l('הודעה מוצמדת','Pinned message');
  const number=pins.length>1?(at+1)+'/'+pins.length:'';
  if(label.textContent!==title)label.textContent=title;
  if(snippet.textContent!==text||snippet.classList.contains('waFormatted')){
   snippet.classList.remove('waFormatted','waFormatPreview');snippet.textContent=text;
   if(pin.kind==='text')formatLinkedPreview(snippet,text)
  }
  if(index.textContent!==number)index.textContent=number;
  if(bar.hidden)bar.hidden=false
 }
 function apply(items){
  const now=Date.now(),previous=pins[at]?.id,first=pins[0]?.id;
  pins=items.filter(p=>p?.id&&(p.kind==='text'||Object.hasOwn(labels,p.kind))&&(!p.until||p.until>now)&&!active?.hiddenHere?.has(p.id));
  at=first===pins[0]?.id?Math.max(0,pins.findIndex(p=>p.id===previous)):0;
  clearTimeout(timer);
  let expiry=Infinity;
  for(const p of pins)if(p.until)expiry=Math.min(expiry,p.until);
  if(Number.isFinite(expiry))timer=setTimeout(()=>apply(pins),Math.min(2147483647,expiry-now));
  paint()
 }
 function reset(){
  epoch++;available=false;
  if(pins.length)apply([])
 }
 function show(t,items){
  if(active!==t||!t?.wa||!Array.isArray(items))return;
  available=true;
  if(!items.length&&!pins.length)return;
  apply(items)
 }
 function invalidate(t,id){
  if(t===active&&pins.some(p=>p.id===id)){epoch++;apply(pins.filter(p=>p.id!==id))}
 }
 async function refresh(t){
  if(!available)return;
  const ticket=epoch,room=opening;
  const result=await readWindow('thread',{jid:t.jid,phase:'pins'});
  if(epoch===ticket&&room===opening)show(t,result.pins)
 }
 async function jump(){
  const t=active,pin=pins[at],ticket=epoch;
  if(!pin||!t?.wa||glass.hasAttribute('data-picking')||by('room').hasAttribute('data-recording'))return;
  const valid=()=>active===t&&epoch===ticket&&pins[at]?.id===pin.id&&(!pin.until||pin.until>Date.now());
  if(!valid())return apply(pins);
  // Reuse the bounded window reader and its validation, focus and return path.
  const ok=await quotes.jumpPin(dates.origin(),bar,pin.id,valid);
  if(!valid())return;
  if(ok){at=(at+1)%pins.length;paint()}
  else if(ok===false){invalidate(t,pin.id);notice(l('ההודעה אינה זמינה','Message unavailable'))}
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&pins.length)apply(pins)});
 return {show,reset,refresh,invalidate,ids:()=>pins.map(p=>p.id)}
})();
