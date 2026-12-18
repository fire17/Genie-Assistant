// Synced stickers stay in the linked inbox. The tray holds references to
// visible messages and uses the existing bounded, lazy preview queue.
const stickers=(()=>{
 const panel=by('emojis'),footer=by('emojiFooter'),switcher=button('',switchMode,'');
 const shelf=node('section','waShelf'),head=node('div','waShelfHead'),tiles=node('div','waTiles');
 const recent=button('',()=>load(false),''),favorites=button('',()=>load(true),'');
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 lineArt.waStickerTab='M14 21H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v6l-7 7Zm0-.5V17a3 3 0 0 1 3-3h3.5M8 9h.1m6 0h.1M8 13q1.5 2 4 1';
 let generation=0,busy=false;
 shelf.hidden=switcher.hidden=true;switcher.id='stickerSwitch';
 switcher.setAttribute('aria-controls','stickerShelf');shelf.id='stickerShelf';
 const make=button('',()=>pickStickerPhoto(active),'makeSticker');
 head.append(make,recent,favorites);shelf.append(head,tiles);panel.insertBefore(shelf,footer);footer.insertBefore(switcher,by('emojiErase'));
 function prepare(enabled){
  close();switcher.hidden=!enabled||!active?.wa||!live;
  make.textContent=l('＋ יצירה','＋ Create');
  recent.textContent=l('אחרונות','Recent');favorites.textContent=l('מועדפות','Favorites')
 }
 function close(){
  const open=!shelf.hidden;
  ++generation;shelf.hidden=true;tiles.replaceChildren();panel.removeAttribute('data-stickers');
  switcher.replaceChildren(iconEl('waStickerTab'));switcher.setAttribute('aria-label',l('מדבקות','Stickers'));
  switcher.setAttribute('aria-expanded','false');
  return open
 }
 function switchMode(){
  if(!shelf.hidden){close();return}
  if(!active?.wa||!live||switcher.hidden)return;
  by('emojiSearch').blur();panel.dataset.stickers='';shelf.hidden=false;
  switcher.replaceChildren(iconEl('smile'));switcher.setAttribute('aria-label',l('אימוג׳י','Emoji'));switcher.setAttribute('aria-expanded','true');
  load(false)
 }
 function info(msg){tiles.replaceChildren(node('div','emojiEmpty',msg))}
 async function load(onlyStars){
  const gen=++generation,t=active;
  recent.setAttribute('aria-pressed',!onlyStars);favorites.setAttribute('aria-pressed',onlyStars);
  info(l('טוען מדבקות…','Loading stickers…'));
  const result=await ask('stickers',{flag:onlyStars});
  if(gen!==generation||t!==active||!live)return;
  if(result.error){info(l('לא ניתן לטעון מדבקות','Stickers unavailable'));return}
  if(!result.items?.length){
   info(onlyStars?l('לחיצה על הכוכב ליד מדבקה תשמור אותה כאן','Tap a star next to a sticker to save it here'):
    l('מדבקות מהשיחות שסונכרנו יופיעו כאן','Stickers from synced conversations will appear here'));return
  }
  const batch=document.createDocumentFragment();
  for(const item of result.items){
   const tile=node('div','waStickerTile'),key=button('',send,'waSticker waTile'),star=button('',favorite,'waTileStar');
   function refresh(){
    star.setAttribute('aria-pressed',!!item.favorite);
    star.setAttribute('aria-label',item.favorite?l('הסרה ממדבקות מועדפות','Remove from favorite stickers'):l('הוספה למדבקות מועדפות','Save to favorite stickers'))
   }
   key.setAttribute('aria-label',l('שליחת מדבקה','Send sticker'));key.append(iconEl('waStickerTab'));
   star.append(iconEl('star'));tile.append(key,star);refresh();batch.append(tile);
   lazyImage(key,'preview',{jid:item.jid,id:item.id},item.thumbRev);
   async function favorite(){
    star.disabled=true;
    const result=await ask('favoriteSticker',{jid:item.jid,id:item.id,flag:!item.favorite});
    if(gen!==generation||!live||active!==t)return;
    star.disabled=false;
    if(result.error){notice(l('שינוי המועדפים נכשל','Could not update favorites'));return}
    item.favorite=result.favorite;refresh();
    if(onlyStars&&!item.favorite){
     tile.remove();
     if(!tiles.childElementCount)load(true)
    }
   }
   async function send(){
    if(gen!==generation||!live||t!==active||busy||sending)return;
    if(!key.classList.contains('waReady')){notice(l('התצוגה המקדימה עדיין לא זמינה','Preview unavailable'));return}
    busy=true;key.setAttribute('aria-busy','true');
    const reply=replyTarget;
    try{
     const res=await ask('sendSticker',{jid:t.jid,name:String(t.name).slice(0,250),id:item.id,before:item.jid,text:reply?.id||''});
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
     version=-1;schedule(50)
    }finally{busy=false;key.removeAttribute('aria-busy')}
   }
  }
  tiles.replaceChildren(batch);tiles.scrollTop=0
 }
 return {prepare,close}
})();
