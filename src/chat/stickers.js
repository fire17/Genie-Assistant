// Synced stickers stay in the linked inbox. The tray holds references to
// visible messages and uses the existing bounded, lazy preview queue.
const stickers=(()=>{
 const panel=by('emojis'),footer=by('emojiFooter'),switcher=button('',switchMode,'');
 const shelf=node('section','waShelf'),head=node('div','waShelfHead'),tiles=node('div','waTiles');
 const recent=button('',()=>load(false),''),favorites=button('',()=>load(true),'');
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 lineArt.waStickerTab='M14 21H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v6l-7 7Zm0-.5V17a3 3 0 0 1 3-3h3.5M8 9h.1m6 0h.1M8 13q1.5 2 4 1';
 let generation=0,busy=false,selected=null;
 shelf.hidden=switcher.hidden=true;switcher.id='stickerSwitch';
 switcher.setAttribute('aria-controls','stickerShelf');shelf.id='stickerShelf';
 let destination;
 const make=button('',e=>{
  if(!destination||stickerRoute(active)!==destination||telegramSticker(destination)&&!e.isTrusted)return;
  pickStickerPhoto(active)
 },'makeSticker');
 head.append(make,recent,favorites);shelf.append(head,tiles);panel.insertBefore(shelf,footer);footer.insertBefore(switcher,by('emojiErase'));
 function prepare(enabled,show=enabled){
  close();destination=enabled&&active?stickerRoute(active):null;
  switcher.hidden=!show;
  chatControls.explain(switcher,show&&(!enabled||!stickerAvailable(active,destination))?chatControls.unavailable():'');
  recent.hidden=favorites.hidden=!!telegramSticker(destination);
  make.textContent=l('＋ יצירה','＋ Create');
  recent.textContent=l('אחרונות','Recent');favorites.textContent=l('מועדפות','Favorites')
 }
 function close(){
  const open=!shelf.hidden;
  if(open)panel.setAttribute('aria-label',l('אימוג׳י','Emoji'));
  if(shelf.contains(document.activeElement))switcher.focus({preventScroll:true});
  selected=null;
  for(const url of previews)URL.revokeObjectURL(url);
  previews.clear();
  ++generation;shelf.hidden=true;tiles.replaceChildren();panel.removeAttribute('data-stickers');
  switcher.replaceChildren(iconEl('waStickerTab'));switcher.setAttribute('aria-label',l('מדבקות','Stickers'));
  switcher.setAttribute('aria-expanded','false');
  return open
 }
 function switchMode(e){
  if(!shelf.hidden){close();return}
  if(switcher.dataset.blocked)return chatControls.feedback(panel,switcher.dataset.blocked);
  if(switcher.hidden||!stickerAvailable(active,destination)||destination!==stickerRoute(active))return;
  by('emojiSearch').blur();panel.dataset.stickers='';shelf.hidden=false;
  panel.setAttribute('aria-label',l('מדבקות','Stickers'));
  switcher.replaceChildren(iconEl('smile'));switcher.setAttribute('aria-label',l('אימוג׳י','Emoji'));switcher.setAttribute('aria-expanded','true');
  load(false);
  if(!e.detail)(telegramSticker(destination)?make:recent).focus({preventScroll:true})
 }
 function info(msg){
  const status=node('div','emojiEmpty',msg);
  status.setAttribute('role','status');tiles.replaceChildren(status)
 }
 function empty(onlyStars){
  info(onlyStars?l('לחיצה על הכוכב ליד מדבקה תשמור אותה כאן','Tap a star next to a sticker to save it here'):
   l('מדבקות מהשיחות שסונכרנו יופיעו כאן','Stickers from synced conversations will appear here'))
 }
 // Move between stickers without changing which action has focus.
 tiles.onkeydown=e=>{
  const tile=e.target.closest('.waStickerTile');
  if(!tile||e.altKey||e.metaKey||e.ctrlKey)return;
  const index=[...tiles.children].indexOf(tile),right=stage.dir==='ltr'?1:-1;
  const next={ArrowDown:index+4,ArrowUp:index-4,ArrowLeft:index-right,ArrowRight:index+right,Home:0,End:tiles.childElementCount-1}[e.key];
  if(next===undefined)return;
  e.preventDefault();
  tiles.children[next]?.querySelector(e.target.matches('.waTileStar')?'.waTileStar':'.waTile').focus()
 };
 function numberTiles(){
  const total=tiles.childElementCount;
  for(const [i,tile] of [...tiles.children].entries()){
   tile.setAttribute('aria-label',l('מדבקה '+(i+1)+' מתוך '+total,'Sticker '+(i+1)+' of '+total))
  }
 }
 const previews=new Set();
 function localTiles(t,route,gen){
  if(ownStickers?.contact!==t||ownStickers.route!==route||!ownStickers.items.length)
   return info(l('כאן יופיעו מדבקות שיצרת בשיחה הזו','Stickers you create here will appear in this chat.'));
  tiles.replaceChildren();
  for(const blob of ownStickers.items){
   const tile=node('div','waStickerTile'),key=button('',send,'waSticker waTile');
   const image=new Image();image.alt='';image.className='waThumb';
   image.src=URL.createObjectURL(blob);previews.add(image.src);
   image.onload=()=>key.classList.add('waReady');
   key.setAttribute('aria-label',l('שליחת מדבקה בטלגרם','Send sticker via Telegram'));
   tile.setAttribute('role','group');key.append(image);tile.append(key);tiles.append(tile);
   async function send(e){
    if(!e.isTrusted||busy||sending||gen!==generation||!key.classList.contains('waReady'))return;
    busy=true;key.setAttribute('aria-busy','true');
    try{
     const result=await window.outgoingUI.sticker(t,route,image,()=>sendTelegramSticker(e,t,route,blob,replyTarget));
     if(gen!==generation||active!==t)return;
     if(result?.sent&&result.id)hideEmojis();
     else notice(l('אין אישור שליחה. כדאי לבדוק בשיחה לפני ניסיון נוסף','Send unconfirmed. Check the chat before retrying.'))
    }finally{busy=false;key.removeAttribute('aria-busy')}
   }
  }
  numberTiles()
 }
 async function load(onlyStars){
  if(selected===onlyStars)return;
  selected=onlyStars;
  const gen=++generation,t=active,route=stickerRoute(t);
  if(!route||route!==destination)return close();
  if(telegramSticker(route))return localTiles(t,route,gen);
  recent.setAttribute('aria-pressed',!onlyStars);favorites.setAttribute('aria-pressed',onlyStars);
  info(l('טוען מדבקות…','Loading stickers…'));
  const result=await ask('stickers',{flag:onlyStars});
  if(gen!==generation||t!==active||!live)return;
  if(result.error){selected=null;info(l('לא ניתן לטעון מדבקות','Stickers unavailable'));return}
  if(!result.items?.length)return empty(onlyStars);
  const batch=document.createDocumentFragment();
  for(const item of result.items){
   const tile=node('div','waStickerTile'),key=button('',send,'waSticker waTile'),star=button('',favorite,'waTileStar');
   tile.setAttribute('role','group');
   function refresh(){
    star.setAttribute('aria-pressed',!!item.favorite);
    star.setAttribute('aria-label',item.favorite?l('הסרה ממדבקות מועדפות','Remove from favorite stickers'):l('הוספה למדבקות מועדפות','Save to favorite stickers'))
   }
   key.setAttribute('aria-label',l('שליחת מדבקה','Send sticker'));key.append(iconEl('waStickerTab'));
   star.append(iconEl('star'));tile.append(key,star);refresh();batch.append(tile);
   lazyImage(key,'preview',{jid:item.jid,id:item.id},item.thumbRev,false,{kind:'sticker'});
   if(route==='whatsapp')bindWhatsAppTap?.(key,()=>t===active&&key.classList.contains('waReady')&&
    {op:'sendSticker',jid:t.jid,id:item.id,before:item.jid,text:replyTarget?.id||''});
   async function favorite(){
    if(star.hasAttribute('aria-busy'))return;
    star.setAttribute('aria-busy','true');
    const result=await ask('favoriteSticker',{jid:item.jid,id:item.id,flag:!item.favorite});
    if(gen!==generation||!live||active!==t)return;
    star.removeAttribute('aria-busy');
    if(result.error){notice(l('שינוי המועדפים נכשל','Could not update favorites'));return}
    item.favorite=result.favorite;refresh();
    if(onlyStars&&!item.favorite){
     const focused=document.activeElement===star;
     const neighbor=tile.nextElementSibling||tile.previousElementSibling;
     tile.remove();
     if(neighbor)numberTiles();else empty(true);
     if(focused)(neighbor?.querySelector('.waTileStar')||favorites).focus()
    }
   }
   async function send(){
    if(gen!==generation||!live||t!==active||busy||sending)return;
    if(!route||route!==stickerRoute(t)){close();notice(l('ערוץ השליחה השתנה','Sending platform changed'));return}
    if(!key.classList.contains('waReady')){notice(l('התצוגה המקדימה עדיין לא זמינה','Preview unavailable'));return}
    busy=true;key.setAttribute('aria-busy','true');
    const reply=replyTarget;
    try{
     const image=key.querySelector('.waThumb');
     const res=await window.outgoingUI.sticker(t,route,image,()=>route==='whatsapp'?
      ask('sendSticker',{jid:t.jid,name:String(t.name).slice(0,250),id:item.id,before:item.jid,text:reply?.id||''}):
      directSticker(t,route,image?.src));
     if(!live)return;
     if(res.error){
      if(t!==active||res.error==='cancelled')return;
      notice(res.error==='uncertain'?l('אין אישור שליחה. כדאי לבדוק לפני ניסיון נוסף','Send unconfirmed. Check the chat before retrying'):
       res.error==='expired'?l('פג תוקף המדבקה','Sticker expired'):l('המדבקה לא נשלחה','Sticker was not sent'));
      return
     }
     if(t===active){
      if(reply===replyTarget&&reply?.id)setReply();
      if(gen===generation)hideEmojis();
      if(t.historical&&res.cached)messages(t,'open');
      if(!res.cached)notice(l('נשלח. שמירת העותק המקומי נכשלה','Sent. Local copy unavailable'))
     }
     if(route==='whatsapp'){version=-1;schedule(50)}
    }finally{busy=false;key.removeAttribute('aria-busy')}
   }
  }
  tiles.replaceChildren(batch);tiles.scrollTop=0;numberTiles()
 }
 return {prepare,close}
})();
