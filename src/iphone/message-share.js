// Installed web client extension. Keep the source message, media lease and
// native share gesture scoped to a single visible selection.
const webShares=(()=>{
 lineArt.webExport='M12 15V2m-5 5 5-5 5 5M7 10H5q-2 0-2 2v8q0 2 2 2h14q2 0 2-2v-8q0-2-2-2h-2';
 const tray=node('div','webShareTray');
 tray.hidden=true;tray.setAttribute('role','toolbar');
 tray.setAttribute('aria-label',l('העברה ושיתוף','Forward and share'));
 by('composeArea').append(tray);
 const maxBytes=64*1024*1024;
 const fileKinds=new Set(['photo','video','sticker','audio','file']);
 const ext={'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp',
  'video/mp4':'mp4','video/webm':'webm','audio/mpeg':'mp3','audio/mp4':'m4a',
  'audio/ogg':'ogg','audio/webm':'webm','audio/wav':'wav','audio/flac':'flac','audio/aac':'aac','audio/amr':'amr'};
 const isFile=p=>!!(p.note||p.upload||p.media||fileKinds.has(p.kind));
 function restricted(p){
  return !p||protectedPost(p)||p.once||p.viewOnce||p.ephemeral||p.expired||p.deleted||p.placeholder||
   p.spoiler||p.protected||p.noforwards||p.noForwards||p.media?.once||p.media?.viewOnce||
   p.media?.spoiler||p.entities?.some(e=>e.type==='spoiler')
 }
 function eligible(p){
  if(restricted(p)||p.direct||p.feed&&p.feed!=='telegram'||p.poll||p.shared||p.card)return false;
  if(!isFile(p))return (!p.kind||p.kind==='text')&&!!content(p).trim();
  if(p.feed==='telegram')return !!p.media?.token;
  if(p.wa)return !!p.thumbRev&&fileKinds.has(p.kind)&&(p.kind!=='file'||p.canSave);
  return !!(p.upload||p.note)
 }
 function canForward(items){
  const posts=items.map(s=>s.post);
  if(posts.some(p=>restricted(p)||p.feed||p.canForward===false))return false;
  if(posts.some(isFile))return posts.length===1?!!mediaLabel(posts[0]):mixedItems(posts);
  return posts.every(p=>!!content(p))
 }
 function guard(items){
  const owner=window.waChat?.archiveOwner;
  const check=items.map(s=>{
   const p=s.post,{id,jid,mine,kind,thumbRev,textRev,text,caption,upload,note}=p;
   return ()=>valid(s)&&s.post.id===id&&s.post.jid===jid&&s.post.mine===mine&&s.post.kind===kind&&
    s.post.thumbRev===thumbRev&&s.post.textRev===textRev&&s.post.text===text&&s.post.caption===caption&&
    s.post.upload===upload&&s.post.note===note&&!s.chat.hiddenHere?.has(id)&&
    (!p.wa||owner===window.waChat.archiveOwner&&active.jid===jid)
  });
  return ()=>check.every(test=>test())
 }
 function stale(){
  close();notice(l('ההודעה השתנתה. בחרו אותה מחדש','The message changed. Select it again.'))
 }
 function links(element){
  // Only the message's own parsed links. Quotes, thumbnails and preview
  // metadata are never sources for sharing or for external fetches.
  return [...new Set([...element.querySelectorAll(':scope > .caption .waTextLink')].map(el=>el.textContent))]
 }
 function fileName(original,blob,i){
  const safe=String(original||'').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim();
  return safe&&safe!=='.'&&safe!=='..'?safe:'Genie-'+(i+1)+'.'+(ext[blob.type.split(';')[0]]||'bin')
 }
 async function originalFile(p,index,current,budget,signal){
  if((p.size||p.media?.size)>budget)throw Error('large');
  let blob,name;
  if(p.wa){
   if(window.waPlayback?.busy)throw Error('busy');
   ({blob,name}=await window.GenieWhatsApp.shareAttachment(p,current,budget))
  }else if(p.feed==='telegram'){
   ({blob}=await window.chatFeeds.telegramDownload(p,{signal}));
   name=p.media.filename
  }else{
   const url=p.note?recordings.get(p.note):localPhotos.get(p.upload);
   if(!url?.startsWith('blob:'))throw Error('unavailable');
   blob=await (await fetch(url,{signal})).blob()
  }
  if(!current()||!(blob instanceof Blob)||!blob.size)throw Error('unavailable');
  if(blob.size>budget)throw Error('large');
  return new File([blob],fileName(name,blob,index),{type:blob.type})
 }
 function download(file){
  const a=node('a'),url=URL.createObjectURL(file);
  a.href=url;a.download=file.name;a.rel='noopener';a.hidden=true;
  document.body.append(a);
  try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
 }
 function detail(items){
  if(items.length>1)return items.length+l(' הודעות',' messages');
  const p=items[0].post;
  return p.filename||p.media?.filename||p.caption||mediaLabel(p)||summary(p)
 }
 function begin(items){
  resetBatch();selected=items[0];dialogItems=items
 }
 function available(data){
  try{return typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare(data))}
  catch{return false}
 }
 function openShare(items,initial,files,event){
  if(!event?.isTrusted)return;
  const s=items[0],unchanged=guard(items);
  if(!unchanged()||!items.every(x=>eligible(x.post)))return stale();
  begin(items);
  const {list,pane}=frame(s,l('שיתוף','Share'),detail(items));
  sheet(list);
  const status=node('div','webShareStatus');
  status.setAttribute('role','status');list.append(status);
  const controller=new AbortController();
  function current(){
   return !controller.signal.aborted&&pane.isConnected&&!shade.hidden&&selected===s&&
    !document.hidden&&unchanged()&&items.every(x=>eligible(x.post))
  }
  const observer=new MutationObserver(()=>{if(!pane.isConnected){controller.abort();observer.disconnect()}});
  observer.observe(shade,{childList:true});
  function fallback(data){
   status.textContent=l('השיתוף אינו זמין כאן','Sharing is unavailable here');
   if(data.text||data.url)list.append(action('copyShare',l('העתקה','Copy'),'selCopy',()=>copy(s,data.text||data.url)));
   for(const file of data.files||[]){
    list.append(action('saveShare',l('שמירה · ','Save · ')+file.name,'webExport',e=>{
     if(e.isTrusted&&current())download(file)
    }))
   }
  }
  function ready(data){
   if(!available(data))return fallback(data);
   const button=action('shareNow',l('שיתוף…','Share…'),'webExport',e=>{if(e.isTrusted)send(data)},'selPrimary');
   status.textContent=data.files?.map(f=>f.name).join(' · ')||detail(items);
   list.append(button);button.focus({preventScroll:true})
  }
  async function send(data){
   if(!current())return stale();
   if(!available(data))return fallback(data);
   list.querySelector('[data-act=shareNow]')?.remove();
   status.textContent=l('פתיחת אפשרויות שיתוף…','Opening share options…');
   try{
    await navigator.share(data);
    if(pane.isConnected)close()
   }catch(error){
    if(!pane.isConnected)return;
    if(error?.name==='AbortError')return close();
    if(error?.name==='NotAllowedError')return ready(data);
    fallback(data)
   }
  }
  // Text stays in the original trusted tap. Media can outlive user
  // activation, so offer a fresh button after asynchronous preparation.
  if(!files.length)return send(initial);
  (async()=>{
   const prepared=[];let budget=maxBytes;
   for(const post of files){
    if(!current())throw Error('changed');
    status.textContent=l('הכנת קובץ ','Preparing file ')+(prepared.length+1)+' / '+files.length;
    const file=await originalFile(post,prepared.length,current,budget,controller.signal);
    budget-=file.size;prepared.push(file)
   }
   if(!current())throw Error('changed');
   const data={...initial,files:prepared};
   if(navigator.userActivation?.isActive)return send(data);
   ready(data)
  })().catch(error=>{
   if(!pane.isConnected)return;
   if(!current())return stale();
   status.textContent=error.message==='busy'?l('סיימו את ההשמעה ונסו שוב','Finish playback and try again.'):
    error.message==='large'?l('אפשר לשתף עד 64 מ״ב בכל פעם','Share up to 64 MB at a time.'):
    error.message==='expired'?l('תוקף הקובץ פג','This file has expired.'):
    l('הכנת הקובץ נכשלה. נסו שוב מתוך ההודעה','Couldn’t prepare the original. Try again from the message.')
  })
 }
 function share(items,e){
  const posts=items.map(x=>x.post);
  const text=posts.map(p=>isFile(p)?p.caption||p.media?.caption||'':content(p)).filter(Boolean).join('\n');
  const files=posts.filter(isFile);
  const url=items.length===1&&!files.length&&links(items[0].element).find(link=>link===text.trim());
  openShare(items,url?{url:/^www\./i.test(url)?'https://'+url:url}:text?{text}:{},files,e)
 }
 function options(s){
  const items=[s],p=s.post;
  if(!eligible(p)||!valid(s))return;
  const unchanged=guard(items);
  hideMenu();hideEmojis();document.activeElement?.blur();begin(items);
  const {list}=frame(s,l('אפשרויות הודעה','Message options'),detail(items));
  sheet(list);
  const add=(op,title,icon,fn)=>list.append(action(op,title,icon,e=>{
   if(!unchanged()||!eligible(s.post))return stale();
   fn(e)
  }));
  if(canForward(items))add('forward',l('העברה','Forward'),'selForward',()=>{
   forward(s);if(!iosMenu.enabled()||!s.chat.wa)returnStep=()=>options(s)
  });
  add('share',isFile(p)?l('שיתוף הקובץ…','Share attachment…'):l('שיתוף…','Share…'),'webExport',e=>share(items,e));
  const urls=links(s.element);
  for(const value of urls){
   const suffix=urls.length===1?'':' · '+value;
   if(isFile(p)||content(p).trim()!==value)add('shareLink',l('שיתוף קישור','Share link')+suffix,'webExport',
    e=>openShare(items,{url:/^www\./i.test(value)?'https://'+value:value},[],e));
   add('copyLink',l('העתקת קישור','Copy link')+suffix,'selCopy',()=>copy(s,value))
  }
  add('select',l('בחירה מרובה','Select more'),'selSave',()=>main(s))
 }
 function decorate(row,p){
  if(!eligible(p)||row.querySelector('.webQuickShare'))return;
  const element=row.querySelector(':scope > .bubble');
  if(!element||!isFile(p)&&!element.querySelector(':scope > .caption .waTextLink'))return;
  const key=action('messageOptions',l('העברה ושיתוף','Forward and share'),'selForward',e=>{
   e.stopPropagation();
   if(!bar.hidden||!shade.hidden||!key.isConnected||!stream.contains(row)||row.chatPost!==p||!active)return;
   options({chat:active,post:p,element})
  },'selClose');
  key.className='webQuickShare';
  row.append(key)
 }
 function reset(){tray.hidden=true;tray.replaceChildren()}
 function selection(items,on){
  reset();
  if(!on||!items.every(x=>eligible(x.post)))return;
  const s=items[0],n=items.length;
  const unchanged=guard(items);
  const add=(op,title,icon,fn)=>{
   const b=action(op,title,icon,e=>{
    if(!unchanged()||!ensure(items))return stale();
    fn(e)
   },'selClose');
   b.title=title;tray.append(b)
  };
  if(canForward(items))add('forward',l('העברה','Forward'),'selForward',()=>{
   begin(items);forward(s,items.map(x=>content(x.post)).join('\n'),items)
  });
  else tray.append(node('span'));
  const count=node('span','',l('נבחרו '+n,n+' selected'));
  count.setAttribute('aria-live','polite');tray.append(count);
  add('share',l('שיתוף','Share'),'webExport',e=>share(items,e));
  tray.hidden=false
 }
 function sheet(list,recipient){
  const pane=list.parentElement,head=pane.querySelector('.selHead');
  pane.classList.add('webShareSheet');
  if(recipient)head.firstElementChild.replaceWith(avatar(recipient));
  let press;
  head.onpointerdown=e=>{
   if(e.isPrimary&&e.button===0&&!e.target.closest('button')){
    press={id:e.pointerId,y:e.clientY,start:e.timeStamp};head.setPointerCapture(press.id)
   }
  };
  head.onpointermove=e=>{
   if(e.pointerId===press?.id&&!matchMedia('(prefers-reduced-motion:reduce)').matches)
    pane.style.transform='translateY('+Math.max(0,e.clientY-press.y)+'px)'
  };
  head.onpointerup=head.onpointercancel=head.onlostpointercapture=e=>{
   if(e.pointerId!==press?.id)return;
   const y=Math.max(0,e.clientY-press.y);
   const dismiss=e.type==='pointerup'&&(y>60||y>26&&y/Math.max(1,e.timeStamp-press.start)>.6);
   press=null;pane.style.transform='';
   if(dismiss){
    if(pane.matches('.ipPicker,.ipDelete')&&returnStep)returnStep();else close()
   }else if(y&&!matchMedia('(prefers-reduced-motion:reduce)').matches)
    pane.animate([{transform:'translateY('+y+'px)'},{transform:'none'}],{duration:240,easing:'cubic-bezier(.16,.9,.25,1.1)'})
  }
 }
 function addNote(review,original,change){
  const input=node('textarea','webForwardNote');
  input.placeholder=l('הוספת הודעה','Add a message');input.dir='auto';input.rows=1;
  input.setAttribute('aria-label',input.placeholder);
  input.addEventListener('input',()=>change(original+(input.value.trim()?'\n\n'+input.value.trim():'')));
  review.append(input)
 }
 return {decorate,tray,reset,selection,canForward,guard,addNote,sheet,eligible,restricted,share,stale,detail}
})();
