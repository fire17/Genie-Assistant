// Keep original post nodes so selection, download and playback retain their targets.
window.groupAlbums=function(root){
 const key=row=>{
  const p=row.chatPost;
  if(!p?.wa||!p.album||!['photo','video'].includes(p.kind)||p.reply||p.replyBlocked||(p.caption??p.text)||p.reactions?.length)return;
  return JSON.stringify([p.jid,!!p.mine,p.albumSender||p.sender,p.album,row.dataset.date])
 };
 const ratio=({chatPost:p})=>p.width&&p.height?p.width/p.height:1;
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
   return
  }
  if(rows.every(r=>Number.isInteger(r.chatPost.albumIndex)))rows.sort((a,b)=>a.chatPost.albumIndex-b.chatPost.albumIndex);
  const box=old?.matches('.mediaAlbum')?old:document.createElement('div');
  if(box!==old)first.before(box);
  box.className='mediaAlbum '+(rows[0].chatPost.mine?'mine':'received');
  box.dataset.date=rows[0].dataset.date;
  box.dataset.album=layout(rows);
  if(rows.some((row,i)=>box.children[i]!==row)||box.querySelectorAll('.post').length!==rows.length)box.append(...rows);
  let more=box.querySelector('.albumMore');
  if(rows.length<=4||box.dataset.expanded){more?.remove();return}
  if(!more){
   more=document.createElement('button');more.className='albumMore';
   more.onclick=()=>{box.dataset.expanded='1';more.remove();box.querySelectorAll('.waPreview')[3]?.focus({preventScroll:true})};
   box.append(more)
  }
  if(box.lastElementChild!==more)box.append(more);
  more.textContent='+'+(rows.length-3);
  more.setAttribute('aria-label',(stage.dir==='ltr'?'Show all ':'הצגת כל ')+rows.length)
 }
 const list=[];
 for(const el of [...root.children]){
  if(el.matches('.mediaAlbum')){
   const members=[...el.querySelectorAll('.post')];
   if(members.length<2||!key(members[0])||members.some(m=>key(m)!==key(members[0])))el.replaceWith(...members);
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
 for(const box of root.querySelectorAll('.mediaAlbum'))if(!box.querySelector('.post'))box.remove()
};
