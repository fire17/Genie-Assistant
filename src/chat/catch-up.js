// Local navigation only. Neither counting nor scrolling emits a read receipt.
 const catchUp=(()=>{
  const unread=new Set(),jump=button('',end,'waCatchUp');
  const count=node('bdi','waPending');
  jump.append(count,node('span','waDown','↓'));jump.hidden=true;
  by('composeArea').append(jump);
  const incoming=p=>!p.mine&&!['deleted','notice'].includes(p.kind);
  const label=n=>stage.dir==='ltr'?(n===1?'1 unread message':n+' unread messages'):(n===1?'הודעה אחת שלא נקראה':n+' הודעות שלא נקראו');
  let owner=null,frame=0;
  function reset(){
   owner=null;unread.clear();jump.hidden=true;
   cancelAnimationFrame(frame);frame=0
  }
  function update(){
   frame=0;
   if(!owner||active!==owner||active.historical){jump.hidden=true;return}
   const gap=stream.scrollHeight-stream.clientHeight-stream.scrollTop;
   if(gap<36)unread.clear();
   const n=unread.size,hidden=gap<36||(!n&&gap<Math.min(stream.clientHeight*.6,210));
   if(jump.hidden!==hidden)jump.hidden=hidden;
   if(hidden)return;
   const text=n?String(n):'';
   if(count.textContent!==text)count.textContent=text;
   count.hidden=!n;
   jump.setAttribute('aria-label',n?label(n):stage.dir==='ltr'?'Jump to latest':'להודעות האחרונות')
  }
  function schedule(){if(owner&&!frame)frame=requestAnimationFrame(update)}
  function end(){
   if(active===owner&&!active.historical){
    stream.scrollTo({top:stream.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})
   }
  }
  function open(t,n){
   reset();owner=t;
   if(n>0){
    const rows=Array.from(stream.querySelectorAll('.post')).filter(el=>el.chatPost?.wa&&incoming(el.chatPost)).slice(-n);
    if(rows.length){
     const text=n>rows.length&&t.more?(stage.dir==='ltr'?'Unread messages':'הודעות שלא נקראו'):label(rows.length);
     const line=node('div','day waUnread',text);
     rows[0].before(line);
     const r=stream.getBoundingClientRect();
     if(r.height)stream.scrollTop+=(line.getBoundingClientRect().top-r.top)*stream.clientHeight/r.height-22;
    }
   }
   schedule()
  }
  function append(t,batch,before,pinned,lastAt){
   if(owner!==t)return;
   for(const p of batch){
    if(!incoming(p)){unread.delete(p.id);continue}
    if(!pinned&&!before.has(p.id)&&p.at>=lastAt)unread.add(p.id)
   }
   schedule()
  }
  stream.addEventListener('scroll',schedule,{passive:true});
  new ResizeObserver(schedule).observe(stream);
  return {open,append,reset}
 })();
