// The only source of a projection is a deliberate gesture in a mounted log.
// Three chat hosts share this adapter. No room identifier or history reader is
// exported to agents. A session and all of its listeners die with that log.
const closeConversationZoom=(()=>{
 const selector='#history,#agentPanel .gcStream,#agentPanel .prStream';
 const concealed='.tgSpoiler,[data-spoiler],[hidden],[inert],[aria-hidden="true"]';
 // textContent includes concealed descendants. Redact the whole excerpt
 // before topic extraction, including once-only media and revealed spoilers.
 function excerpt(caption,post,host){
  if(!caption||post?.once||post?.spoiler||post?.media?.once||post?.media?.spoiler||
    ['once','ephemeral','masked','deleted','unavailable'].includes(post?.kind)||
    (Array.isArray(post?.entities)&&post.entities.some(e=>e?.type==='spoiler')))return '';
  const covering=caption.closest(concealed);
  if((covering&&covering!==host)||caption.querySelector(concealed))return '';
  return caption.textContent.slice(0,700)
 }
 const minmax=(x,l=0,h=1)=>Math.max(l,Math.min(h,x));
 const mix=(a,b,t)=>a+(b-a)*t;
 const fade=(x,a,b)=>{const t=minmax((x-a)/(b-a));return t*t*(3-2*t)};
 const colors=['#9cfff0','#ffd0a5','#cfbcff','#a2dafe','#ffc1e1','#bee794'];
 const names={place:['מקום','Place'],time:['זמן','Time'],supplies:['ציוד ואוכל','Supplies'],cost:['תקציב','Budget'],work:['עבודה','Work'],travel:['נסיעה','Travel'],general:['שיחה','Chat']};
 const tones={place:0,supplies:1,time:2,work:3,cost:4,travel:5};
 const paths={place:'M12 22S4 15 4 9a8 8 0 1 1 16 0c0 6-8 13-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 time:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
 supplies:'M2 9h20l-3 11H5L2 9m4 0 4-6m8 6 4-6M10 13v3m4-3v3',
 general:'M5 18l-1 4 6-3a9 8 0 1 0-5-1Zm3-7h8',
 union:'M3 5h11M9 12h12M3 19h16',fan:'M4 16 2 5l13-2m5 4H7v13h14V7ZM11 12h6',
 weave:'M2 4C11 4 12 20 22 20M2 13C11 13 11 4 22 4M2 21C11 21 10 12 22 12',close:'M6 6l12 12M6 18 18 6'};
 function el(parent,tag,cls,text){
  const n=document.createElement(tag);n.className=cls;if(tag==='button')n.type='button';
  if(text!=null)n.textContent=text;parent.append(n);return n
 }
 function svg(p,name,attrs={}){
  const n=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value);
  p.append(n);return n
 }
 function glyph(p,key){
  svg(svg(p,'svg',{viewBox:'0 0 24 24','aria-hidden':'true'}),'path',{d:paths[key]||paths.general})
 }
 function box(n,x,y,w,h){
  n.style.transform='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0)';
  if(w!=null)n.style.width=w.toFixed(2)+'px';
  if(h!=null)n.style.height=h.toFixed(2)+'px'
 }
 const ratio=host=>host.getBoundingClientRect().width/host.offsetWidth||1;
 const roomKey=host=>host===stream?active:host;
 const usable=host=>host?.isConnected&&host.clientHeight>30&&!document.hidden&&!glass.dataset.picking&&
  !host.closest('[hidden],[inert],[data-recording]')&&(host!==stream||!!active&&glass.classList.contains('thread'));
 let focus=null,grip=null,wheelTimer=0,style='union';
 function start(host,clientY){
  if(host&&focus?.host===host)return focus;
  if(!usable(host))return null;
  focus?.close();
  const en=stage.dir==='ltr',tr=(h,e)=>en?e:h;
  const owner=roomKey(host),root=host.parentElement,model=createConversationLadder(),ids=new WeakMap();
  let baseHeight=host.scrollHeight,extraY=0,hostTop=0,serial=0,frame=0,dirty=false,queued=0,scroll=host.scrollTop,width,height,zoom=0;
  let items=[],moments=[],chapters=[],rails=[],lane='',anchor='',closed=false,drag=false;
  const matches=()=>host.isConnected&&roomKey(host)===owner&&host.parentElement===root&&root.isConnected&&!root.closest('[hidden],[inert]')&&
   (host!==stream||glass.classList.contains('thread'))&&!document.hidden&&host.clientHeight>0;
  function snapshot(){
   const scale=ratio(host),rect=host.getBoundingClientRect(),pool=[];
   let day='',near=0,best=Infinity;
   // Bound measurement even when the user has paged in thousands of posts.
   const children=host.children;
   let lo=0,hi=children.length;
   while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(children[mid].getBoundingClientRect().bottom<clientY)lo=mid+1;else hi=mid
   }
   const begin=minmax(lo-190,0,Math.max(0,children.length-385)),end=Math.min(children.length,begin+385);
   for(let at=begin;at<end;at++){
    const row=children[at];
    if(row.hidden||row.inert)continue;
    if(row.matches('.day'))day=row.textContent.trim();
    if(row.dataset.day)day=row.dataset.day;
    if(!row.matches('.post,.gcPeerRow,.mediaAlbum')||row.matches('.waHistoryNotice'))continue;
    const bubble=row.matches('.mediaAlbum')?row:row.querySelector(':scope > .bubble');
    if(!bubble||bubble.hidden)continue;
    const r=bubble.getBoundingClientRect();
    if(!r.height||!r.width)continue;
    const d=Math.abs((r.top+r.bottom)/2-clientY);
    if(d<best){near=pool.length;best=d}
    pool.push({bubble,row,r,day})
   }
   const first=minmax(near-90,0,Math.max(0,pool.length-180)),seen=new Set();
   return pool.slice(first,first+180).map(({bubble,row,r,day})=>{
    const p=row.chatPost,mine=row.classList.contains('mine');
    const fallback=()=>{if(!ids.has(row))ids.set(row,'local-'+(++serial));return ids.get(row)};
    const raw=row.dataset.id||p?.id;
    let id=raw?JSON.stringify([p?.feed||'',p?.jid||'',mine,String(raw)]):fallback();
    if(id.length>200||seen.has(id))id=fallback();seen.add(id);
    const kind=bubble.querySelector('.waPlayer')?tr('הודעה קולית','Voice message'):
     bubble.querySelector('.picture,.waPreview,img,video')||bubble.matches('.mediaAlbum')?tr('מדיה','Media'):tr('הודעה','Message');
    const caption=bubble.querySelector(':scope > .prContent,:scope > .gcText,:scope > .caption');
    const text=excerpt(caption,p,host);
    const sender=bubble.querySelector('.waSender')?.textContent||'';
    const time=bubble.querySelector('time')?.textContent||'';
    const data={id,mine,at:p?.at,text,day:row.dataset.date||day,time,sender,kind};
    return {id,data,bubble,x:(r.left-rect.left)/scale,y:(r.top-rect.top)/scale+host.scrollTop,w:r.width/scale,h:r.height/scale}
   })
  }
  items=snapshot();
  if(items.length<2){model.revoke();return null}
  const ui=el(root,'div','zl');ui.dir=en?'ltr':'rtl';
  wire(ui);
  const viewport=el(ui,'div','zlScroll'),scene=el(viewport,'div','zlScene');
  const bar=el(ui,'div','zlBar'),slider=el(bar,'input','');
  slider.type='range';slider.min=0;slider.max=3;slider.step=.001;
  slider.setAttribute('aria-label',tr('מרחק בשיחה','Conversation zoom'));
  const live=el(ui,'button','zlLive');live.setAttribute('aria-live','polite');
  const styles=[['union','איחוד','Merge'],['fan','מניפה','Fan'],['weave','שזירה','Weave']];
  const buttons=styles.map(([name,h,e])=>{
   const b=el(bar,'button','');glyph(b,name);el(b,'span','',tr(h,e));b.dataset.style=name;
   b.onclick=()=>{stop();style=name;lane='';redraw()};return b
  });
  const exit=el(bar,'button','zlClose');glyph(exit,'close');exit.setAttribute('aria-label',tr('חזרה להודעות','Back to messages'));
  const prevAttr=host.getAttribute('aria-hidden');
  let peekTimer=0,press=null,reveal=null,suppressed=null;
  const evidence=new WeakMap();
  function releasePeek(){
   clearTimeout(peekTimer);press=null;
   if(reveal){reveal.remove();reveal=null}
  }
  scene.addEventListener('pointerdown',e=>{
   releasePeek();suppressed=null;
   const key=e.target.closest('.zlMoment,.zlLine'),r=key&&evidence.get(key);
   if(!r||!e.isPrimary||e.button||drag)return;
   press={x:e.clientX,y:e.clientY};
   peekTimer=setTimeout(()=>{
    if(!matches()||!key.isConnected||!press||drag)return;
    reveal=el(ui,'div','zlPeek');
    reveal.toggleAttribute('data-bottom',press.y<ui.getBoundingClientRect().top+height*ratio(host)*.46);
    el(reveal,'small','',[tr('מקור','Source'),sender(r),r.time].filter(Boolean).join(' · '));
    el(reveal,'div','',text(r)).dir='auto';suppressed=key
   },375)
  });
  scene.addEventListener('pointermove',e=>{
   if(press&&Math.hypot(press.x-e.clientX,press.y-e.clientY)>9)releasePeek()
  });
  for(const ev of ['pointercancel','pointerup','lostpointercapture','pointerleave'])scene.addEventListener(ev,releasePeek);
  scene.addEventListener('click',e=>{
   if(suppressed&&suppressed.contains(e.target)){e.preventDefault();e.stopImmediatePropagation();suppressed=null}
  },true);
  const topic=g=>names[g.topic]?tr(...names[g.topic]):g.topic.slice(5);
  const amount=n=>tr(n===1?'הודעה אחת':n+' הודעות',n===1?'1 message':n+' messages');
  const sender=m=>m.mine?tr('אני','You'):m.sender;
  const text=m=>m.text||m.kind;
  function build(){
   model.sync(items.map(x=>x.data));
   const view=model.view(),index=new Map(items.map(x=>[x.id,x]));
   const last=new Set(view.lanes.map(a=>a.at(-1))),ranks=new Map(view.lanes.map((a,i)=>[a[0].topic,i]));
   const color=g=>colors[tones[g.topic]??ranks.get(g.topic)%colors.length];
   scene.replaceChildren();moments=[];chapters=[];rails=[];
   for(const chapter of view.chapters){
    const panel=el(scene,'div','zlChapter');panel.dir=ui.dir;
    const heading=el(panel,'div','zlDay',chapter.day||tr('שיחה','Conversation'));
    el(heading,'small','',amount(chapter.count));
    const rhythm=el(panel,'div','zlRhythm');
    const c={panel,groups:[]};chapters.push(c);
    for(const g of chapter.groups){
     const card=el(scene,'button','zlMoment');card.dir=ui.dir;
     if(g.question)card.dataset.question='';
     const tint=color(g);card.style.setProperty('--lane',tint);
     const meta=el(card,'div','zlMeta');
     el(meta,'bdi','',topic(g));el(meta,'span','','· '+amount(g.rows.length));el(meta,'time','',g.source.time);
     const title=el(card,'div','zlTitle');el(title,'bdi','',g.title);
     const other=g.rows.find(x=>x!==g.source);
     const detail=el(card,'div','zlDetail');
     el(detail,'bdi','',[sender(g.source),other?text(other):g.question?tr('שאלה','Question'):g.source.kind].filter(Boolean).join('  ·  '));
     const stack=el(card,'div','zlStack'),m={card,meta,title,detail,stack,g,last:last.has(g),items:[],tint};
     card.onclick=()=>jump(g.source.id);evidence.set(card,g.source);
     for(const [i,r] of g.rows.entries()){
      const line=el(scene,'button','zlLine',text(r));line.dir='auto';
      const tone=r.mine?'#b6ddff':tint;
      if(r.mine)line.dataset.mine='';
      line.style.setProperty('--tone',tone);
      line.onclick=()=>jump(r.id);evidence.set(line,r);
      const mark=el(rhythm,'i','');mark.style.background=tone;mark.style.height=5+Math.min(11,r.text.length/6)+'px';
      const item=index.get(r.id);
      Object.assign(item,{line,m});
      if(i>0)el(stack,'i','').style.setProperty('--tone',tone);
      m.items.push(item)
     }
     c.groups.push(m);moments.push(m)
    }
   }
   const drawing=svg(scene,'svg',{'class':'zlPath','aria-hidden':'true'});
   for(const [i,group] of view.lanes.slice(0,3).entries()){
    const key=group[0].topic,col=color(group[0]);
    const path=svg(drawing,'g',{fill:'none','stroke-linecap':'round'});
    const under=svg(path,'path',{stroke:'#233049','stroke-width':7});
    const route=svg(path,'path',{stroke:col,'stroke-width':2.65});
    const stops=moments.filter(m=>m.g.topic===key);
    for(const m of stops){
     const button=m.mark=el(scene,'button','zlMark');button.hidden=true;
     button.setAttribute('aria-label',tr('הדגשת נושא ','Highlight ')+topic(m.g));
     button.style.setProperty('--lane',col);
     const gem=el(button,'span','zlGem');
     if(m.last){button.dataset.last='';glyph(gem,key)}
     button.onclick=()=>{lane=lane===key?'':key;redraw()}
    }
    rails.push({i,key,under,route,path,stops})
   }
   if(!rails.some(x=>x.key===lane))lane='';
  }
  function measure(){
   width=host.clientWidth;height=host.clientHeight;hostTop=host.offsetTop;baseHeight=host.scrollHeight;
   box(ui,host.offsetLeft,host.offsetTop,width,height);
   ui.toggleAttribute('data-small',width<335);
  }
  function resetRows(){
   for(const a of items)for(const name of ['--zl-to','--zl-scale'])a.bubble.style.removeProperty(name)
  }
  function nearest(y){
   let found=items[0],dist=Infinity;
   for(const x of items){
    if(x.hidden)continue;
    const delta=Math.abs(x.center+extraY-y);
    if(delta<dist){dist=delta;found=x}
   }
   return found
  }
  const find=id=>items.find(x=>x.id===id);
  // A subject continues through intervening messages, even when the
  // messages belong to a different subject. Only occurrences get a stop.
  function weave(a,railWidth){
   for(const {i,key,under,route,path} of rails){
    path.style.opacity=a*(lane&&lane!==key?.13:.93);
    let d='',prev=0,old=0;
    for(let j=0;j<moments.length;j++){
     const m=moments[j],y=m.center;
     const cycle=[[0,2,1],[1,2,0],[2,0,1],[1,0,2],[0,2,1],[2,1,0]];
     const q=cycle[j%6][i];
     const x=19+(railWidth-38)*(q*.45+.05+.042*Math.sin(j*1.82+i));
     const half=(old+y)/2;
     d+=j?' C'+prev+' '+half+' '+x+' '+half+' '+x+' '+y:'M'+x+' '+y;
     prev=x;old=y;
     if(m.g.topic!==key)continue;
     box(m.mark,x-20,y-20);
     m.mark.style.opacity=a*(lane&&lane!==key?.25:1);
     m.mark.hidden=a<.08;
     m.mark.setAttribute('aria-pressed',String(lane===key))
    }
    route.setAttribute('d',d);under.setAttribute('d',d)
   }
  }
  function paint(z,id,pivot){
   zoom=minmax(z,0,3);anchor=id;slider.value=zoom;
   const fan=style==='fan',braid=style==='weave';
   const intro=fade(zoom,0,.56),mini=fade(zoom,.55,1),fold=fade(zoom,1,2),out=fade(zoom,2.05,3);
   const details=fade(zoom,.79,.98)*(1-fade(zoom,1.08,1.43));
   const summary=fade(zoom,2.61,2.92);
   const compact=fold*(1-out);
   const original=1-fade(zoom,.19,.35);
   const visible=fade(zoom,.29,.46);
   const graph=braid?fade(zoom,.25,.57)*(1-fade(zoom,2.08,2.47)):0;
   const railWidth=minmax(width*.27,78,122);
   const margin=mix(13,railWidth+3,graph);
   const right=width-13;
   ui.dataset.style=style;
   buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.style===style)));
   bar.style.opacity=fade(zoom,.06,.28);bar.inert=zoom<.07;
   host.style.setProperty('--zl-raw',original);
   const fit=minmax((height-95-chapters.length*73)/moments.length-1,36,46);
   let y=11;
   for(const c of chapters){
    const start=y;
    y+=compact*56;
    for(const m of c.groups){
     const {g,card,meta,detail,stack,title}=m,count=g.rows.length;
     const isLast=m.last;
     const firstHeight=fan?117:39+count*30;
     const h=mix(mix(mix(firstHeight,82,mini),fit,fold),isLast?88:0,out);
     const cx=margin+compact*8+(fan?17:0)*(1-fold);
     const w=right-cx-(compact*8+(fan?17:0)*(1-fold));
     const first=m.items[0],end=m.items.at(-1);
     const yy=mix(first.y,y,intro),hh=mix(end.y+end.h-first.y,h,intro);
     m.center=yy+hh/2;
     const faded=lane&&lane!==g.topic?.25:1;
     const show=visible*faded*(isLast?1:1-fade(zoom,2.2,2.58));
     card.style.opacity=show;
     card.style.setProperty('--card',1-compact*.9);
     card.toggleAttribute('data-anchor',m.items.some(x=>x.id===anchor));
     card.inert=show<.08;
     box(card,cx,yy,w,hh);
     const lines=fan?0:(1-fade(zoom,.55,.69))*fade(zoom,.286,.433);
     const full=fan?1:fade(zoom,.63,.91);
     const top=mix(17,hh/2,full);
     title.style.top=top+'px';
     title.style.fontSize=mix(15.4-compact*.8,17,summary)+'px';
     meta.style.opacity=detail.style.opacity=String(Math.max(summary,fan?1-fade(zoom,1.12,1.65):details));
     stack.hidden=!fan;
     if(fan){
      const f=fade(zoom,.21,.55)*(1-fade(zoom,.57,1.31));
      stack.style.opacity=f*.83;
      for(const [j,child] of Array.from(stack.children).entries()){
       const side=j%2===0?1:-1;
       child.style.transform='translate('+(side*9*f)+'px,'+(-7*f)+'px) rotate('+(side*(4.2+j*.85)*f)+'deg)'
      }
     }
     for(const [i,x] of m.items.entries()){
      const sw=Math.min(w-24,Math.max(98,Math.min(245,46+text(g.rows[i]).length*7.25)));
      const px=x.data.mine?cx+w-sw-10:cx+10,py=yy+32+i*30;
      const shrink=fade(zoom,.56,.82);
      const ty=fan?m.center:mix(py+13,m.center,shrink);
      const tx=fan?cx+w/2:mix(px+sw/2,cx+w/2,shrink);
      x.center=mix(x.y+x.h/2,ty,intro);x.hidden=show<.06&&zoom>2;
      if(original>0){x.dx=(tx-x.x-x.w/2)*intro;x.s=mix(1,Math.min(1,sw/x.w,27/x.h),intro)}
      const line=x.line;
      line.hidden=lines<.015;line.inert=lines<.5;
      if(!line.hidden){
       const cw=mix(sw,6,shrink);
       box(line,tx-cw/2,x.center-13,cw,26);
       line.style.opacity=lines*faded
      }
     }
     y+=h+mix(mix(fan?24:11,compact?1:11,compact),isLast?12:0,out)
    }
    box(c.panel,margin,start,right-margin,Math.max(0,y-start+6));
    c.panel.style.opacity=fade(zoom,1.43,1.86)*(1-fade(zoom,2.08,2.45));
    y+=compact*17
   }
   const length=mix(baseHeight,y+84,intro);
   const extra=extraY=Math.max(0,(height-length)*.5)*intro;
   scene.style.height=Math.max(height-extra,length-extra)+'px';
   scene.style.transform=extra?'translateY('+extra+'px)':'';
   if(graph||ui.hasAttribute('data-drawn'))weave(graph,railWidth);
   ui.toggleAttribute('data-drawn',graph>0);
   const target=find(anchor)||items[0];
   const offset=target.hidden?moments.find(m=>m.last&&m.g.topic===target.m.g.topic)?.center:target.center;
   viewport.scrollTop=minmax((offset??target.center)+extra-pivot,0,Math.max(0,length-height));
   scroll=viewport.scrollTop;
   if(original>0){
    for(const x of items){
     if(x.y-host.scrollTop>height*2||x.y+x.h-host.scrollTop< -height)continue;
     x.bubble.style.setProperty('--zl-to',x.dx+'px '+(x.center-x.y-x.h/2+host.scrollTop-scroll)+'px');
     x.bubble.style.setProperty('--zl-scale',x.s)
    }
   }
   slider.setAttribute('aria-valuetext',[tr('הודעות','Messages'),tr('רגעים','Moments'),tr('פרקים','Chapters'),tr('נושאים','Topics')][Math.round(zoom)])
  }
  function redraw(){
   let x=find(anchor);
   if(!x||x.hidden||x.center+extraY<viewport.scrollTop||x.center+extraY>viewport.scrollTop+height-46)x=nearest(viewport.scrollTop+height*.46);
   paint(zoom,x.id,x.center+extraY-viewport.scrollTop)
  }
  function stop(){cancelAnimationFrame(frame);frame=0}
  function jump(id){
   const x=find(id);
   if(!x||!matches())return close();
   stop();
   const from=zoom,at=performance.now(),p=x.center+extraY-viewport.scrollTop;
   function step(t){
    if(!matches())return close();
    const f=matchMedia('(prefers-reduced-motion:reduce)').matches?1:fade(t-at,0,320+from*65);
    paint(from*(1-f),id,mix(p,height*.49,f));
    if(f<1)frame=requestAnimationFrame(step);
    else close(id)
   }
   frame=requestAnimationFrame(step)
  }
  function close(id){
   if(closed)return;
   closed=true;
   releasePeek();stop();cancelAnimationFrame(queued);clearTimeout(wheelTimer);
   changes.disconnect();visibility.disconnect();size.disconnect();
   const target=find(id);
   ui.remove();resetRows();model.revoke();
   host.style.removeProperty('--zl-raw');
   host.removeAttribute('data-zl-source');
   if(host.getAttribute('inert')==='zoom')host.removeAttribute('inert');
   if(prevAttr==null)host.removeAttribute('aria-hidden');else host.setAttribute('aria-hidden',prevAttr);
   if(focus?.host===host){focus=null;grip=null}
   if(target?.bubble.isConnected&&matches()){
    host.scrollTop=target.y+target.h/2-height*.49;
    target.bubble.setAttribute('data-zl-focus','');
    setTimeout(()=>target.bubble.removeAttribute('data-zl-focus'),950)
   }
  }
  function freeze(y){
   stop();const v=(y-host.getBoundingClientRect().top)/ratio(host);
   const x=nearest(viewport.scrollTop+v);
   return {z:zoom,id:x.id,offset:x.center+extraY-viewport.scrollTop-v,y}
  }
  function move(point,z,y){
   if(!matches())return close();
   paint(z,point.id,(y-host.getBoundingClientRect().top)/ratio(host)+point.offset)
  }
  function release(){
   drag=false;
   if(zoom<.001)return close();
   if(!host.inert)host.setAttribute('inert','zoom');
   if(dirty)queue()
  }
  function refresh(){
   queued=0;if(closed)return;
   if(!matches())return close();
   if(drag)return;
   releasePeek();
   const was=nearest(viewport.scrollTop+height*.5),pivot=was.center+extraY-viewport.scrollTop;
   const oldEnd=items.at(-1).id,oldFirst=items[0].id;
   const prior=items;
   resetRows();measure();
   items=snapshot();dirty=false;
   if(items.length<2||(!items.some(i=>i.id===oldFirst||i.id===oldEnd||i.id===was.id)&&host!==stream))return close();
   const changed=model.sync(items.map(x=>x.data))!==rev;
   if(changed){
    build();rev=model.view().revision;
    if(items.at(-1).id!==oldEnd&&prior.some(item=>item.id===oldEnd)
       &&items.some(item=>item.id===oldEnd)&&viewport.scrollHeight-viewport.scrollTop-height>80)
     live.textContent=tr('↓ הודעות חדשות','↓ New messages')
   }else{
    for(let i=0;i<items.length;i++){
     const m=prior[i].m;
     items[i].m=m;items[i].line=prior[i].line;
     m.items[m.items.indexOf(prior[i])]=items[i]
    }
   }
   const x=find(was.id)||items.at(-1);
   paint(zoom,x.id,pivot);
   if(viewport.scrollHeight-viewport.scrollTop-height<85)live.textContent=''
  }
  function queue(){
   dirty=true;
   if(!matches())return close();
   if(!drag&&!queued)queued=requestAnimationFrame(refresh)
  }
  const changes=new MutationObserver(records=>{
   if(records.some(r=>r.target===host||r.type==='characterData'||r.target.closest?.('.caption,.gcText,.prContent,.post,.gcPeerRow')))queue()
  });
  const visibility=new MutationObserver(()=>{if(!matches()||!ui.isConnected)close()});
  const size=new ResizeObserver(()=>{if(host.clientWidth!==width||host.clientHeight!==height||host.offsetTop!==hostTop)queue()});
  const api={host,ui,close,freeze,move,release,lock(){releasePeek();clearTimeout(wheelTimer);drag=true},startWheel(z,y){
   const x=freeze(y);drag=true;move(x,zoom+z,y);
   clearTimeout(wheelTimer);wheelTimer=setTimeout(release,150)
  }};
  let rev=0;
  exit.onclick=()=>close();
  live.onclick=()=>jump(items.at(-1).id);
  slider.oninput=()=>{stop();const x=find(anchor);paint(+slider.value,anchor,x.center+extraY-viewport.scrollTop)};
  slider.onchange=release;
  viewport.addEventListener('scroll',()=>{scroll=viewport.scrollTop;if(live.textContent&&viewport.scrollHeight-scroll-height<65)live.textContent=''},{passive:true});
  if(host.contains(document.activeElement))document.activeElement.blur();
  host.dataset.zlSource='';host.setAttribute('aria-hidden','true');
  measure();build();rev=model.view().revision;
  for(const x of items){x.center=x.y+x.h/2}
  anchor=nearest(scroll+height*.54).id;
  scene.style.height=host.scrollHeight+'px';viewport.scrollTop=scroll;
  changes.observe(host,{subtree:true,childList:true,characterData:true,attributeFilter:['hidden','inert','aria-hidden','data-spoiler']});
  visibility.observe(root,{childList:true,attributes:true,attributeFilter:['hidden','inert','class']});
  if(root!==glass)visibility.observe(glass,{attributes:true,attributeFilter:['class','inert','hidden']});
  size.observe(host);
  paint(0,anchor,find(anchor).center-scroll);
  focus=api;return api
 }

 function from(event){
  return event.target.closest?.('.zl')?focus?.host:event.target.closest?.(selector)
 }
 const pair=e=>{
  const [a,b]=e.touches;
  return {y:(a.clientY+b.clientY)/2,d:Math.max(4,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))}
 };
 const capture={capture:true,passive:false};
 function touchStart(e){
  if(e.touches.length!==2||e.target.closest?.('.zlBar'))return;
  const host=from(e);
  if(!host||!Array.from(e.touches).every(t=>from(t)===host))return;
  const p=pair(e),session=start(host,p.y);
  if(!session)return;
  e.preventDefault();session.lock();grip={...session.freeze(p.y),d:p.d}
 }
 function touchMove(e){
  if(!grip||!focus||e.touches.length!==2)return;
  e.preventDefault();const {y,d}=pair(e);
  focus.move(grip,grip.z+1.18*Math.log2(grip.d/d),y)
 }
 function end(e){
  if(grip&&e.touches.length<2){grip=null;focus?.release()}
 }
 for(const key of ['touchend','touchcancel'])document.addEventListener(key,end,true);
 function wheel(e){
  if(!e.ctrlKey&&!e.metaKey)return;
  const host=from(e);
  if(!host||!focus&&e.deltaY<=0)return;
  const session=start(host,e.clientY);if(!session)return;
  e.preventDefault();session.startWheel(minmax(e.deltaY*.008,-.3,.3),e.clientY)
 }
 const wired=new WeakSet();
 function wire(host){
  if(!host||wired.has(host))return;
  wired.add(host);
  host.addEventListener('touchstart',touchStart,capture);
  host.addEventListener('touchmove',touchMove,capture);
  host.addEventListener('wheel',wheel,capture)
 }
 // No scroll-blocking handlers on the inbox, composer, gallery or settings.
 wire(stream);
 document.addEventListener('pointerover',event=>wire(event.target.closest?.(selector)),true);
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&focus){e.preventDefault();e.stopImmediatePropagation();focus.close();return}
  if(!['-','+','='].includes(e.key)||e.target.closest?.('input,textarea,[contenteditable]')||e.metaKey||e.ctrlKey)return;
  const host=from(e);if(!host)return;
  const r=host.getBoundingClientRect(),y=r.top+r.height*.5;
  const session=start(host,y);if(session){e.preventDefault();session.startWheel(e.key==='-'?.18:-.18,y)}
 },true);
 document.addEventListener('pointerdown',e=>{
  wire(e.target.closest?.(selector));
  if(!focus||from(e)===focus.host)return;
  const back=e.target.closest?.('#leaveRoom,.gcBack');
  if(!back)focus.close()
 },true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)focus?.close()});
 document.addEventListener('click',e=>{
  if(focus&&e.target.closest?.('#leaveRoom,.gcBack')){
   e.preventDefault();e.stopImmediatePropagation();focus.close()
  }
 },true);
 window.addEventListener('pagehide',()=>focus?.close());
 return ()=>{if(!focus)return false;focus.close();return true}
})();
