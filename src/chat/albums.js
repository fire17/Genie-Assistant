// Keep original post nodes so selection, download and playback retain their targets.
window.revealAlbumItem=function(item,focus=false){
 const box=item?.closest('.mediaAlbum');
 const button=box?.querySelector('.albumMore');
 if(!button||!focus&&[...box.children].indexOf(item)<3)return;
 box.dataset.expanded='1';button.remove();
 box.querySelector('.post[inert]')?.removeAttribute('inert');
 if(focus)item.querySelector('.waPreview')?.focus({preventScroll:true});
 box.dispatchEvent(new Event('albumexpand',{bubbles:true}))
};
// A feed merge may lift tiles back into the timeline. Keep the original
// wrapper (and expansion/scroll position) while any of its tiles survive.
const telegramBoxes=new WeakMap();
window.groupTelegramAlbums=root=>window.groupAlbums(root,true);
window.groupAlbums=function(root,telegramOnly=false){
 const key=row=>{
  const p=row.chatPost;
  // Only an explicit provider parent or a confirmed local gallery can
  // establish membership. Two messages in the same second are ambiguous.
  if(p?.feed==='telegram'&&p.sourceID&&p.media?.album&&['photo','video'].includes(p.media.kind))
   return JSON.stringify(['telegram',p.sourceID,!!p.mine,p.sender,p.media.album,row.dataset.date]);
  if(telegramOnly||!p?.wa||!p.album||!['photo','video'].includes(p.kind))return;
  return JSON.stringify([p.jid,!!p.mine,p.albumSender||p.sender,p.album,row.dataset.date])
 };
 const ratio=({chatPost:p})=>{
  const item=p.feed==='telegram'?p.media:p;
  return item.width&&item.height?item.width/item.height:1
 };
 function layout(rows){
  const a=ratio(rows[0]),b=ratio(rows[1]);
  if(rows.length===2)return a*b>1?'stack':'pair';
  if(rows.length!==3)return 'grid';
  const c=ratio(rows[2]),first=Math.abs(Math.log(a))>=Math.abs(Math.log(c));
  return (first?a:c)>1?(first?'top':'bottom'):(first?'start':'end')
 }
 function render(rows){
  if(!rows.length)return;
  const first=rows[0],old=first.parentElement;
  if(rows.length===1){
   if(old?.matches('.mediaAlbum'))old.before(rows[0]);
   if(first.inert)first.inert=false;
   return
  }
  if(rows.every(r=>Number.isInteger(r.chatPost.albumIndex)))rows.sort((a,b)=>a.chatPost.albumIndex-b.chatPost.albumIndex);
  const telegram=first.chatPost.feed==='telegram';
  const prior=telegram&&rows.map(r=>telegramBoxes.get(r)).find(box=>box?.parentNode===root&&!box.querySelector('.post'));
  const box=old?.matches('.mediaAlbum')?old:prior||document.createElement('div');
  if(box!==old)first.before(box);
  if(telegram){
   box.dataset.telegramAlbum='';
   for(const row of rows)telegramBoxes.set(row,box)
  }
  const cls='mediaAlbum '+(rows[0].chatPost.mine?'mine':'received'),shape=layout(rows);
  if(box.className!==cls)box.className=cls;
  if(box.dataset.date!==rows[0].dataset.date)box.dataset.date=rows[0].dataset.date;
  if(box.dataset.album!==shape)box.dataset.album=shape;
  if(rows.some((row,i)=>box.children[i]!==row)||box.querySelectorAll('.post').length!==rows.length)box.append(...rows);
  // The fourth poster is just a backdrop until the overflow is opened.
  // Keep its download and reaction controls out of the keyboard focus order.
  const covered=rows.length>4&&!box.dataset.expanded?rows[3]:null;
  for(const tile of rows)if(tile.inert!==(tile===covered))tile.inert=tile===covered;
  let more=box.querySelector('.albumMore');
  if(rows.length<=4||box.dataset.expanded){more?.remove();return}
  if(!more){
   more=document.createElement('button');more.className='albumMore';
   more.onclick=()=>window.revealAlbumItem(box.children[3],true);
   box.append(more)
  }
  if(box.lastElementChild!==more)box.append(more);
  const label=(stage.dir==='ltr'?'Show all ':'הצגת כל ')+rows.length;
  if(more.getAttribute('aria-label')!==label){
   more.textContent='+'+(rows.length-3);
   more.setAttribute('aria-label',label)
  }
 }
 const list=[];
 for(const el of [...root.children]){
  if(el.matches('.mediaAlbum')&&(!telegramOnly||el.hasAttribute('data-telegram-album'))){
   const members=[...el.querySelectorAll('.post')];
   if(!members.length&&el.hasAttribute('data-telegram-album'))continue;
   const id=members.length>1&&key(members[0]);
   if(!id||members.some(m=>key(m)!==id)){
    el.querySelector('.post[inert]')?.removeAttribute('inert');
    el.replaceWith(...members)
   }
   list.push(...members)
  }
  else list.push(el)
 }
 let rows=[],last;
 for(const row of list){
  const id=key(row);
  if(!id||id!==last){render(rows);rows=[]}
  if(id)rows.push(row);
  else if(row.parentElement?.matches('.mediaAlbum'))row.parentElement.before(row);
  last=id
 }
 render(rows);
 for(const box of root.querySelectorAll(telegramOnly?'.mediaAlbum[data-telegram-album]':'.mediaAlbum'))if(!box.querySelector('.post'))box.remove()
};
