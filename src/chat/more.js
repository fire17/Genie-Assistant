// Load one public asset on demand. The phone and pending draft stay mounted.
(()=>{
 const catalog=LIBRARY_DATA;
 const privatePages=LIBRARY_LOCAL;
 const list=by('libList'),library=by('library'),trigger=by('more'),tabs=by('libTabs');
 const query=by('libQuery'),back=by('libBack'),view=by('libViewer'),home=by('libHome');
 const title=by('libraryTitle'),files=by('libFiles'),pop=by('libOpen');
 const shapes={
  tree:'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4m-6 4v-4h12v4',
  star:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
  map:'m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',
  replay:'M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
  chart:'M4 20V9m5 11V4m6 16v-7m5 7V7',
  play:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM10 8l6 4-6 4z',
  wave:'M2 12h2M7 7v10M12 3v18M17 7v10M20 12h2',
  image:'M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM3 16l6-6 5 5 3-3 4 4M15 8h.01',
  spark:'M2 14c5 0 5-10 10-10s5 10 10 10M2 10c5 0 5 10 10 10s5-10 10-10',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  next:'m14 6-6 6 6 6',external:'M6 18 18 6M8 6h10v10'
 };
 function svg(name){return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+shapes[name]+'"/></svg>'}
 const base=location.protocol==='file:'&&privatePages.length?'./web/':'./';
 const pages=[...catalog,...privatePages];
 let section='main',current,scroll=0,returnTo;
 const button=key=>[...tabs.children].find(b=>b.dataset.page===key);
 function render(){
  const key=query.value.trim().toLowerCase(),seen=new Set();
  for(const t of tabs.children)t.setAttribute('aria-pressed',String(!key&&t.dataset.page===section));
  list.replaceChildren();
  for(const item of pages){
   const local=item.category==='local';
   if(key?![item.title,item.sub,item.id,item.path].join(' ').toLowerCase().includes(key):local?section!=='main':item.category!==section)continue;
   if(seen.has(item.path))continue;
   seen.add(item.path);
   if(local&&item===privatePages[0]&&!key)list.append(node('h3','','במחשב הזה בלבד'));
   if(item.id==='image-genie-replay-checkpoint'&&!key)list.append(node('h3','','תמונות'));
   const link=node('a','libItem');link.dataset.slug=item.id;link.dataset.symbol=item.icon;
   if(item.id==='composer'){link.href=base+'composer/';link.target='_blank';link.rel='noopener noreferrer'}
   else if(item.id==='device'){link.href=base+item.path;link.target='_blank';link.rel='noopener noreferrer'}
   else if(local){link.href=item.path;link.target='_blank';link.rel='noopener noreferrer'}
   else link.href=base+item.path;
   const art=node('span','libIcon');art.innerHTML=svg(item.icon);
   const copy=node('span'),name=node('strong','',item.title),desc=node('small','',item.sub);
   name.dir=desc.dir='auto';copy.append(name,desc);
   link.append(art,copy);link.insertAdjacentHTML('beforeend',svg(local||item.id==='composer'||item.id==='device'?'external':'next'));
   list.append(link)
  }
  if(!seen.size)list.append(node('p','','לא נמצאו תוצאות. אפשר לנסות מילה אחרת.'));
  list.scrollTop=0
 }
 function release(){
  const video=view.querySelector('video');
  if(video){video.pause();video.removeAttribute('src');video.load()}
  view.replaceChildren();files.replaceChildren();current=null
 }
 function show(item){
  if(item===current)return;
  release();current=item;
  home.hidden=by('libLogo').hidden=true;view.hidden=back.hidden=pop.hidden=false;
  title.textContent=item.title;library.dataset.view=item.id;
  pop.href=base+item.path;
  for(const file of item.downloads||[]){
   const a=node('a','',file.split('.').pop().toUpperCase());a.href=base+file;a.download=file;files.append(a)
  }
  const tag=item.icon==='play'?'video':item.icon==='image'?'img':'iframe';
  const media=node(tag);
  if(tag==='video'){media.controls=true;media.playsInline=true;media.preload='metadata'}
  if(tag==='img')media.alt=item.title;
  if(tag==='iframe'){
   media.title=item.title;
   media.addEventListener('load',()=>{
    const doc=media.contentDocument;if(!doc)return;
    // Keep navigation within each report out of the phone's back stack.
    doc.addEventListener('click',e=>{
     const a=e.target.closest('a');if(!a||e.ctrlKey||e.metaKey||e.button!==0)return;
     const href=a.getAttribute('href')||'';
     if(href.startsWith('#')&&doc.getElementById(href.slice(1))){
      e.preventDefault();doc.getElementById(href.slice(1)).scrollIntoView({block:'start'});return
     }
     if(a.target==='_blank'||a.hasAttribute('download'))return;
     const next=catalog.find(c=>new URL(base+c.path,location.href).href===a.href);
     if(next){e.preventDefault();navigate(next.id,true);return}
     if(a.origin!==location.origin){a.target='_blank';a.rel='noopener noreferrer'}
     else if(a.pathname.endsWith('/')||a.pathname.endsWith('/index.html')){e.preventDefault();leave(true)}
    });
    doc.addEventListener('keydown',escape)
   })
  }
  media.src=pop.href;view.append(media);back.focus({preventScroll:true})
 }
 function showList(){
  const last=current?.id;
  release();delete library.dataset.view;
  view.hidden=back.hidden=pop.hidden=true;home.hidden=by('libLogo').hidden=false;
  title.textContent='ספריית ג׳יני';render();list.scrollTop=scroll;
  const target=list.querySelector('[data-slug="'+last+'"]')||by('libClose');
  target.focus({preventScroll:true})
 }
 function sync(){
  const [root,slug]=location.hash.slice(1).split('/');
  if(root!=='more'){
   if(library.open){
    release();library.close();trigger.setAttribute('aria-expanded','false');
    if(returnTo?.isConnected)returnTo.focus({preventScroll:true});
    query.value='';scroll=0
   }
   return
  }
  const item=catalog.find(it=>it.id===slug);
  if(!library.open){
   returnTo=document.activeElement;library.showModal();trigger.setAttribute('aria-expanded','true');
   section=item?.category||'main'
  }
  if(item)show(item);
  else{section=button(slug)?slug:'main';showList()}
 }
 function navigate(slug,replace=false){
  const prev=history.state?.libraryDepth||0;
  const next=slug?'#more/'+slug:'#more';
  history[replace?'replaceState':'pushState']({libraryDepth:prev+(replace?0:1)},'',next);
  sync()
 }
 function leave(close){
  const depth=history.state?.libraryDepth||0;
  if(depth&&(close||!current||depth===2))return history.go(close?-depth:-1);
  if(current&&!close)return navigate(section,true);
  history.replaceState(null,'',location.pathname+location.search);sync()
 }
 function escape(e){
  if(!library.open||e.key!=='Escape'||e.defaultPrevented)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(!current&&query.value){query.value='';render();return}
  leave(false)
 }
 trigger.onclick=()=>navigate('');
 by('libClose').onclick=()=>leave(true);back.onclick=()=>leave(false);
 library.oncancel=e=>{e.preventDefault();leave(false)};
 library.addEventListener('click',e=>{
  if(e.target!==library)return;
  const r=library.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)leave(true)
 });
 window.addEventListener('keydown',escape,true);
 tabs.onclick=e=>{
  const tab=e.target.closest('button');if(!tab)return;
  query.value='';scroll=0;navigate(tab.dataset.page,true);tab.focus({preventScroll:true})
 };
 query.oninput=render;
 list.onclick=e=>{
  const link=e.target.closest('a');if(!link||link.target||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;
  e.preventDefault();scroll=list.scrollTop;
  // A shared link may start at More with no previous phone entry.
  if(!history.state?.libraryDepth){
   history.replaceState(null,'',location.pathname+location.search);
   history.pushState({libraryDepth:1},'','#more/'+section)
  }
  navigate(link.dataset.slug)
 };
 window.addEventListener('popstate',sync);
 sync()
})();
