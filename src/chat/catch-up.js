// A thread fetch is never a read. Only a normal open arms this viewport.
// Search results, profile sheets and old rooms cannot acknowledge a message.
 const catchUp=(()=>{
  const unread=new Set(),feedRows=new Set(),control=latestButton(stream,draft),jump=control.jump;
  jump.id='jumpLatest';
  by('composeArea').append(jump);
  const incoming=p=>!p.mine&&!['deleted','notice'].includes(p.kind);
  let owner=null,frame=0,reading,timer,focused='';
  function focus(jid){
   if(focused!==jid){focused=jid;host?.alertFocus?.(jid)}
  }
  function visible(){
   // On Android a native editor can own focus instead of the WebView.
   // The host rejects requests while its Chat activity is in the background.
   return owner&&active===owner&&owner.wa&&window.chatFeeds.shows('whatsapp')&&!owner.historical&&live&&reading.account===attempt&&
    !document.hidden&&(window.GenieHost?.panels||document.hasFocus())&&!glass.inert&&glass.dataset.page==='chat'&&
    glass.classList.contains('thread')&&stage.classList.contains('in-chat')&&!glass.dataset.picking&&
    !by('room').inert&&!by('room').hidden&&reading.covers.every(el=>el.hidden)
  }
  function boundary(){
   const area=stream.getBoundingClientRect(),rows=stream.children;
   if(!area.height||!stream.clientHeight)return null;
   // Sample only the exposed tail, regardless of how many pages are loaded.
   const scale=area.height/stream.clientHeight,bottom=Math.min(area.bottom,innerHeight)-10*scale;
   const top=Math.max(area.top,0)+10*scale;
   let lo=0,hi=rows.length;
   while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(rows[mid].getBoundingClientRect().top<bottom)lo=mid+1;else hi=mid
   }
   let latest;
   for(let i=lo-1;i>=0;i--){
    const row=rows[i],rect=row.getBoundingClientRect();
    if(rect.bottom<=top||latest&&row.chatPost?.at<latest.at)break;
    // Treat the overflow button and the media behind it as covered. A tall
    // expanded album can have visible tiles while its bottom is offscreen.
    const album=row.matches('.mediaAlbum');
    const cells=album?row.children:null;
    let end=album?cells.length:1;
    if(album&&row.lastElementChild?.matches('.albumMore'))end=3;
    for(let j=end-1;j>=0;j--){
     const member=album?cells[j]:row,p=member.chatPost;
     if(!p?.wa||!p.id||p.jid!==owner.jid||!member.dataset.waId||p.kind==='notice')continue;
     const box=album?member.getBoundingClientRect():rect;
     const y1=Math.max(top,box.top),y2=Math.min(bottom,box.bottom);
     if(!box.height||y2-y1<Math.min(22*scale,box.height/2))continue;
     if(!member.contains(document.elementFromPoint(box.left+box.width/2,(y1+y2)/2)))continue;
     if(p.readEdge&&(!latest||p.at>=latest.at))return p;
     if(!latest||latest.at<p.at)latest=p
    }
   }
   return latest
  }
  async function acknowledge(){
   if(!visible()){focus('');return}
   const state=reading,t=owner;
   if(state.busy){state.again=true;return}
   const p=boundary();
   focus(!window.geniePrivacy?.protectedMode()&&p&&stream.scrollHeight-stream.scrollTop-stream.clientHeight<36?t.jid:'');
   if(!p||state.last?.id===p.id)return;
   // Never send an earlier boundary when paging back. Keep the API's row
   // order for timestamp ties and prefer its explicit same-second edge.
   const last=state.last;
   if(last&&(last.at>p.at||last.at===p.at&&!p.readEdge&&(last.readEdge||t.posts.indexOf(p)<t.posts.findIndex(row=>row.id===last.id))))return;
   if(window.geniePrivacy?.protectedMode()){
    if(!window.geniePrivacy.incognito()&&(!state.pending||state.pending.at<=p.at))state.pending=p;
    return
   }
   const previous=t.unread,arrivals=state.arrivals;
   state.busy=true;
   const result=await ask('readThrough',{jid:t.jid,id:p.id});
   if(state!==reading||state.account!==attempt)return;
   if(result.ok&&Number.isInteger(result.unread)&&previous===t.unread&&arrivals===state.arrivals){
    t.unread=result.unread;
    reconcile(t)
   }
   state.busy=false;
   if(!result.error)state.last=p;
   if(state.again){state.again=false;settle()}
  }
  function onReply(jid){
   if(!owner?.wa||owner.jid!==jid||!reading||owner.historical||window.geniePrivacy.incognito())return;
   const state=reading,t=owner,previous=t.unread,arrivals=state.arrivals;
   const visiblePost=visible()?boundary():null;
   const p=visiblePost&&(!state.pending||visiblePost.at>=state.pending.at)?visiblePost:state.pending;
   if(!p||state.last?.id===p.id)return;
   return window.geniePrivacy.onReply(async()=>{
    if(!live||state.account!==attempt||state.last?.id===p.id||state.last?.at>p.at)return;
    const last=state.last;state.last=p;
    const result=await ask('readThrough',{jid,id:p.id},afterReply);
    if(state!==reading||state.account!==attempt)return;
    if(result.error&&state.last===p)state.last=last;
    if(result.ok&&Number.isInteger(result.unread)&&previous===t.unread&&arrivals===state.arrivals){
     t.unread=result.unread;reconcile(t)
    }
   })
  }
  function settle(){
   clearTimeout(timer);
   if(!visible()){focus('');return}
   timer=setTimeout(acknowledge,120)
  }
  const observer=new MutationObserver(settle);
  document.addEventListener('visibilitychange',settle);
  for(const event of ['focus','blur','pageshow'])window.addEventListener(event,settle);
  by('room').addEventListener('transitionend',e=>{if(e.target===by('room'))settle()});
  function reset(){
   observer.disconnect();clearTimeout(timer);reading=null;focus('');
   owner=null;unread.clear();feedRows.clear();jump.hidden=true;
   cancelAnimationFrame(frame);frame=0
  }
  function update(){
   frame=0;
   if(!owner||active!==owner||active.historical){jump.hidden=true;return}
   settle();
   const gap=stream.scrollHeight-stream.clientHeight-stream.scrollTop;
   const showWA=window.chatFeeds.shows('whatsapp');
   if(gap<36){if(showWA)unread.clear();feedRows.clear()}
   else if(feedRows.size){
    const rect=stream.getBoundingClientRect(),edge=rect.bottom-10*rect.height/stream.clientHeight;
    for(const row of feedRows)if(!row.isConnected||row.getBoundingClientRect().bottom<=edge)feedRows.delete(row)
   }
   control.update(gap,(showWA?unread.size:0)+feedRows.size)
  }
  // Scroll frames can run between a thread update and its inbox reply.
  // Only a fresh count can retire pending IDs, including linked-device reads.
  function reconcile(t){
   if(owner!==t||active!==t||t.historical||reading.account!==attempt||
      !Number.isInteger(t.unread)||t.unread<0||unread.size<=t.unread)return;
   for(const id of unread){
    unread.delete(id);
    if(unread.size===t.unread)break
   }
   schedule()
  }
  function schedule(){if(owner&&!frame)frame=requestAnimationFrame(update)}
  function open(t,n){
   reset();owner=t;
   if(!t?.wa){schedule();return}
   const covers=[chatInfo,viewer,menu,by('waUpload'),by('clockAlert'),by('gcLayer'),by('floatLayer')].filter(Boolean);
   reading={account:attempt,covers,arrivals:0};
   for(const el of [glass,stage,by('room'),...covers])
    observer.observe(el,{attributeFilter:['inert','hidden','data-picking','data-page','class']});
   // A toast can hide just the last row. Reuse the normal exposure check
   // on dismissal, including the same foreground and duplicate guards.
   observer.observe(by('notice'),{attributeFilter:['hidden']});
   observer.observe(stream,{childList:true});
   if(n>0){
    const rows=Array.from(stream.querySelectorAll('.post')).filter(el=>el.chatPost?.wa&&incoming(el.chatPost)).slice(-n);
    if(rows.length){
     const text=n>rows.length&&t.more?(stage.dir==='ltr'?'Unread messages':'הודעות שלא נקראו'):latestUnreadLabel(rows.length);
     const line=node('div','day waUnread',text);
     (rows[0].closest('.mediaAlbum')||rows[0]).before(line);
    dates.setDivider(line);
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
    if(!pinned&&!before.has(p.id)&&p.at>=lastAt){unread.add(p.id);reading.arrivals++}
   }
   schedule()
  }
  // The WhatsApp read count only covers WhatsApp. Extra feed rows use a
  // local viewport count, even if two services use identical message IDs.
  stream.addEventListener('feedmerge',e=>{
   if(!owner||active!==owner)return;
   for(const row of e.detail)feedRows.add(row);
   schedule()
  });
  stream.addEventListener('albumexpand',schedule);
  stream.addEventListener('scroll',schedule,{passive:true});
  new ResizeObserver(schedule).observe(stream);
  return {open,append,reset,reconcile,onReply}
 })();
