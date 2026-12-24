window.genieLab=(()=>{
 const host=window.GenieHost;
 if(typeof host?.labFrame!=='function'||host.chatTask?.()!==true)return;
 const l=inboxLabel,panel=node('dialog','labPanel'),title=()=>l('מעבדת ג׳יני','Genie Lab');
 panel.id='genieLab';document.body.append(panel);
 const types={Bug:()=>l('תקלה','Bug'),Change:()=>l('שינוי','Change'),Idea:()=>l('רעיון','Idea')};
 const labels=()=>({
  local:l('נשמר במכשיר · בחירת יעד','On device · Set a destination'),
  queued:l('בהמתנה לשליחה','Waiting to send'),delivered:l('הגיע למעבדה','Delivered to Lab'),
  review:l('ממתין לבדיקה','Awaiting review'),dismissed:l('נשאר במעבדה','Kept in Lab'),
  submitted:l('ממתין לאישור הסוכן','Waiting for agent receipt'),forwarded:l('הגיע לסוכן','Delivered to agent'),
  uncertain:l('לא התקבל אישור. בדקו לפני שליחה חוזרת','Delivery unknown. Check before retrying.'),
  failed:l('לא נשלח','Couldn’t send')
 });
 let view='',url,limit=30,editing,shown,expiry;
 const queue=labOutbox(changed,()=>warn(l('לא ניתן לשמור במכשיר','Couldn’t save on this device')));
 const capture=labCapture(host,l,(clip,seconds,poster,context)=>compose({clip,seconds,poster,context}),warn);
 const history=labContext(host,l,capture.safe);
 const pref=()=>'genie.lab.shake.v1.'+queue.data.id;
 const enabled=()=>!queue.data.loading&&localRead(pref(),false)===true&&host.labMotion();
 let armed=false;
 const display=p=>p&&p.name+' · '+p.key.slice(0,6);
 const person=key=>display(queue.peers().find(p=>p.key===key))||l('חיבור לא זמין','Link unavailable');
 const agent=key=>display(queue.agents().find(a=>a.key===key));
 function destination(){
  const {target,agent:key}=queue.data.config;
  if(!target)return null;
  const label=target==='self'?agent(key):display(queue.peers().find(p=>p.key===target));
  return label||l('חיבור לא זמין','Link unavailable')
 }
 const portable=()=>l('במכשיר בלבד','On this phone only');
 function warn(message){
  const status=panel.querySelector('.labWarning');
  if(!panel.open||!status)return notice(message);
  status.hidden=false;status.textContent=message
 }
 function changed(){
  window.genieBeta?.account(queue.data.id);
  const next=enabled();
  if(next!==armed){host.labArm(next);armed=next;history.arm(next)}
  if(!active&&stage.classList.contains('in-chat')&&(!queue.data.loading||by('chatRows').querySelector('.labFace')))makeList();
  if(view==='chat')render()
 }
 function row(){
  const s=queue.data,m=s?.list.at(-1);if(!m)return;
  const text=types[m.type]()+' · '+(m.peer?person(m.peer):labels()[m.state]);
  return {id:'genie-lab-'+s.id,lab:true,kind:'lab',name:title(),posts:[{at:m.at,text}],unread:s.list.filter(m=>m.unread).length}
 }
 function release(){
  clearTimeout(expiry);
  for(const player of panel.querySelectorAll('video')){
   player.onloadeddata=player.onplay=player.onpause=player.ontimeupdate=player.onerror=null;
   player.pause();player.removeAttribute('src');player.load();player.closest('.labPlayer')?.remove()
  }
  if(url)URL.revokeObjectURL(url);url=null
 }
 function close(){
  capture.cancel();release();view='';editing=null;
  if(panel.open)panel.close();
  document.body.removeAttribute('data-lab');
  panel.replaceChildren()
 }
 function back(){
  if(capture.active()){capture.cancel();return true}
  if(!panel.open)return false;
  if(view==='chat')close();else open();
  return true
 }
 function head(name,options){
  release();view=name;panel.dir=stage.dir;panel.lang=stage.dir==='ltr'?'en':'he';
  const header=node('header'),leave=btn('','labIcon',back);
  leave.setAttribute('aria-label',l('חזרה','Back'));leave.append(iconEl('next'));
  const caption=node('div');
  caption.append(node('strong','',title()),node('small','',name==='settings'?l('חיבורים וגישה','Connections & access'):
   name==='compose'?l('בדיקה לפני שליחה','Review before sending'):destination()||portable()));
  header.append(leave,caption);
  if(options){const button=btn('','labIcon',settings);button.setAttribute('aria-label',l('הגדרות מעבדה','Lab settings'));button.append(iconEl('settings'));header.append(button)}
  const warning=node('p','labWarning');warning.hidden=true;warning.setAttribute('role','alert');
  const body=node('section','labBody');
  panel.replaceChildren(header,warning,body);
  panel.setAttribute('aria-label',title());
  document.body.setAttribute('data-lab','');
  if(!panel.open)panel.showModal();
  return body
 }
 function player(container,blob,seconds,poster){
  release();
  const frame=node('div','labPlayer'),canvas=node('canvas'),video=node('video'),bar=node('div');
  const time=node('span'),seek=node('input');
  const play=btn('','',()=>{
   if(!video.paused)return video.pause();
   video.play().catch(()=>{if(frame.isConnected)warn(l('לא ניתן לנגן את הסרטון','Couldn’t play this recording'))})
  });
  const toggle=()=>{
   play.textContent=video.paused?'▶':'Ⅱ';
   play.setAttribute('aria-label',video.paused?l('ניגון','Play recording'):l('השהיה','Pause recording'))
  };
  const fmt=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  seek.type='range';seek.min=0;seek.step=0.1;seek.value=0;seek.setAttribute('aria-label',l('מיקום','Seek'));
  const sync=()=>{
   const duration=Number.isFinite(video.duration)&&video.duration>0?video.duration:seconds||0;
   time.textContent=fmt(video.currentTime)+(duration?' / '+fmt(duration):'');
   seek.hidden=!duration;seek.max=duration;seek.value=video.currentTime;
   if(video.readyState>=2&&video.videoWidth){
    if(canvas.width!==video.videoWidth||canvas.height!==video.videoHeight){
     canvas.width=video.videoWidth;canvas.height=video.videoHeight
    }
    canvas.getContext('2d').drawImage(video,0,0)
   }
  };
  if(poster){
   const preview=new Image();
   preview.onload=()=>{
    if(video.readyState>=2||!frame.isConnected)return;
    canvas.width=preview.width;canvas.height=preview.height;canvas.getContext('2d').drawImage(preview,0,0)
   };
   preview.src=poster
  }
  // Use an inline canvas so Android's default video poster cannot cover
  // the first frame or switch to an external fullscreen player.
  canvas.onclick=()=>play.click();seek.oninput=()=>{video.currentTime=+seek.value};
  video.playsInline=true;video.preload='auto';video.onloadeddata=video.ontimeupdate=sync;
  video.onplay=video.onpause=toggle;
  video.onerror=()=>warn(l('לא ניתן להציג את הסרטון','Recording preview unavailable'));
  video.src=url=URL.createObjectURL(blob);
  bar.dir='ltr';bar.append(play,seek,time);frame.append(video,canvas,bar);container.append(frame);toggle();sync()
 }
 function recording(){
  if(queue.data.loading)return warn(l('המעבדה נטענת','Lab is still loading'));
  if(window.geniePrivacy?.incognito())return warn(l('ההקלטה כבויה במצב פרטי','Recording is disabled in Incognito'));
  close();document.activeElement?.blur();capture.begin()
 }
 function open(){
  editing=null;
  const body=head('chat',true);body.classList.add('labStream');
  const bar=node('footer');
  bar.append(btn(l('הקלטת מסך וקול','Screen & mic'),'labSecondary',recording),
   btn(l('דיווח חדש','New report'),'labPrimary',()=>compose({})));
  panel.append(bar);
  if(queue.data.list.some(m=>m.unread))queue.seen();
  render();queue.refresh()
 }
 function render(){
  const body=panel.querySelector('.labStream');if(!body)return;
  const s=queue.data,nearEnd=body.scrollHeight-body.scrollTop-body.clientHeight<36;
  const key=JSON.stringify([s.id,s.config,s.list.length,limit,s.list.slice(-limit).map(m=>[m.id,m.state,m.auto])]);
  if(shown===key&&body.childElementCount)return;
  shown=key;
  const restore=body.scrollHeight-body.scrollTop;
  release();body.replaceChildren();
  if(!s.list.length){
   const intro=node('div','labIntro');
   intro.append(iconEl('agents'),node('strong','',l('רגע אחד, שינוי גדול','Show us what happened')),
    node('p','',l('בחרו חיבור מאושר למעבדה. עד אז הדיווחים נשמרים כאן בלבד.','Choose a paired Lab contact in settings. Until then reports stay on this phone.')),
    btn(l('הגדרות מעבדה','Set up Lab'),'labSecondary',settings));body.append(intro)
  }
  if(s.list.length>limit)body.append(btn(l('הצגת דיווחים קודמים','Earlier reports'),'labSecondary',()=>{limit+=30;render()}));
  for(const m of s.list.slice(-limit)){
   const card=node('article',m.peer?'':'mine'),meta=node('div','labMeta');
   meta.append(node('strong','',types[m.type]()),node('time','',clock(m.at)));
   card.append(meta);
   if(m.peer)card.append(node('b','',person(m.peer)));
   if(m.text){const content=node('p','',m.text);content.dir='auto';card.append(content)}
   if(m.media){
    const preview=btn('▶  '+l('מסך וקול','Screen & mic'),'labWatch',async()=>{
     preview.disabled=true;
     try{const blob=await queue.clip(m);if(preview.isConnected)player(card,blob,m.seconds)}
     catch{warn(l('ההקלטה לא זמינה','Recording unavailable'))}
     finally{preview.disabled=false}
    });
    card.append(preview)
   }
   const status=node('small','',labels()[m.state]+(m.auto?l(' · גישה זמנית',' · Contributor'):''));
   status.setAttribute('role','status');card.append(status);
   const actions=node('div','labActions');
   if(['review','dismissed','local','failed','uncertain'].includes(m.state)){
    const target=m.peer?agent(s.config.agent):destination();
    actions.append(btn(target?l('שליחה אל ','Send to ')+target:l('בחירת יעד','Choose destination'),'',()=>target?queue.act(m,'send'):settings()))
   }
   if(m.state==='review')actions.append(btn(l('השארה כאן','Keep here'),'',()=>queue.act(m,'dismiss')));
   if(m.state!=='submitted'&&s.sending!==m)actions.append(btn(l('הסרה מקומית','Remove locally'),'',()=>queue.act(m,'remove')));
   if(actions.childElementCount)card.append(actions);
   body.append(card)
  }
  body.scrollTop=nearEnd?body.scrollHeight:body.scrollHeight-restore;
  if(nearEnd&&!document.hidden&&s.list.some(m=>m.unread))queue.seen()
 }
 function clock(at){return new Date(at).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',hour12:false})}
 function compose(data){
  if(queue.data.loading)return warn(l('המעבדה נטענת','Lab is still loading'));
  const body=head('compose'),s=queue.data;
  editing=data;data.type='Bug';
  if(data.clip)player(body,data.clip,data.seconds,data.poster);
  const tabs=node('div','labTypes');
  for(const [type,label] of Object.entries(types)){
   const button=btn(label(),'',()=>{
    data.type=type;
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b===button))
   });
   button.setAttribute('aria-pressed',String(type===data.type));tabs.append(button)
  }
  const input=node('textarea');input.maxLength=2000;input.dir='auto';
  input.placeholder=l('מה קרה ומה היית רוצה לשנות?','What happened? What would you change?');
  input.setAttribute('aria-label',input.placeholder);
  if(data.text)input.value=data.text.slice(0,input.maxLength);
  body.append(tabs,input,node('small','labHint',data.clip?
   l('בדקו שלא הוקלט מידע פרטי. הציורים אינם מסתירים פריימים קודמים.','Check for private details. Drawing over a frame won’t hide earlier frames.'):
   l('נא להשמיט סיסמאות ומידע פרטי.','Leave out passwords and private details.')));
  const include=node('input');
  if(data.context&&history.allowed()){
   const box=node('div','labContext'),details=node('details'),label=node('label');
   include.type='checkbox';include.onchange=()=>{if(include.checked)details.open=true};
   label.append(include,l('צירוף הפעילות האחרונה','Include recent activity'));
   details.append(node('summary','',l('מה יצורף לדיווח?','Preview activity')),node('p','',data.context));
   box.append(label,details);body.append(box)
  }
  const bar=node('footer'),recipient=destination(),config=s.config;
  const send=btn(recipient?l('שליחה למעבדה','Send to Lab'):l('שמירה מקומית','Save on phone'),'labPrimary',async()=>{
   if(editing!==data||s!==queue.data||send.disabled)return;
   if(s.loading||config!==s.config||recipient!==destination())return warn(l('היעד השתנה. בדקו את החיבור','Destination changed. Check your Lab settings.'));
   let text=input.value.trim();
   if(include.checked){
    if(!enabled()||!history.allowed()){
     include.checked=false;include.disabled=true;
     return warn(l('השיתוף כבוי. הפעילות הוסרה.','Sharing is off. Activity removed.'))
    }
    text=[text,data.context].filter(Boolean).join('\n\n');
    if(text.length>input.maxLength)return warn(l('קצרו את הדיווח או הסירו את הפעילות.','Shorten your note or uncheck recent activity.'))
   }
   send.disabled=true;
   try{
    await queue.submit(data.type,text,data.clip,data.seconds);
    if(editing===data)open()
   }catch{warn(l('לא ניתן לשמור את הדיווח','Couldn’t save this report'));send.disabled=false}
  });
  input.oninput=()=>{send.disabled=!data.clip&&!input.value.trim()};input.oninput();
  bar.append(btn(l('ביטול','Discard'),'labSecondary',open),send);panel.append(bar)
 }
 function settings(){
  const body=head('settings'),s=queue.data,c=s.config;
  const line=(title,detail)=>body.append(node('h3','',title),node('p','labHint',detail));
  function toggle(label,on,action){
   const button=btn(label,'labSwitch',()=>action(!on));
   button.setAttribute('role','switch');button.setAttribute('aria-checked',String(on));body.append(button);return button
  }
  function select(title,choices,value,fn){
   const label=node('label','',title),field=node('select');
   for(const [key,name] of choices)field.add(new Option(name,key));
   field.value=value||'';field.onchange=()=>{fn(field.value);settings()};
   label.append(field);body.append(label)
  }
  line(l('ניעור לדיווח','Shake to report'),l('ניעור יפעיל מיד הקלטה של מסך ג׳יני והמיקרופון עד 90 שניות. יציאה מבטלת. רק אתם שולחים לאחר בדיקה.','Shaking starts recording Genie’s screen and microphone for up to 90 seconds. Leaving cancels capture. Review before you send.'));
  body.append(node('p','labHint',l('כשתזמון מסכים פעיל, אפשר לבדוק ולצרף מסכים, פעולות ושגיאות מהדקה שלפני הניעור. בלי תוכן הודעות.','With screen timing on, you can review and attach screens, actions and errors from the last minute. Activity excludes message content.')));
  toggle(l('הפעלה בניעור','Record on shake'),enabled(),async on=>{
   if(on){
    try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});stream.getTracks().forEach(t=>t.stop())}
    catch{return warn(l('נדרשת הרשאה למיקרופון','Microphone permission is required'))}
   }
   if(view!=='settings'||queue.data!==s)return;
   try{localStorage.setItem(pref(),JSON.stringify(on));changed();settings()}catch{warn(l('השינוי לא נשמר','Setting unavailable'))}
  }).disabled=!host.labMotion();
  line(l('הדיווחים שלי','My reports'),l('בחרו את איש הקשר המאומת של המעבדה ב־Genie Direct. העותק יופיע גם בשיחה הישירה ויכול לעבור לסוכן לבדיקה.','Choose the verified Lab contact you paired in Genie Direct. Reports also appear in that direct chat and can be forwarded to the reviewer’s agent.'));
  const peers=queue.peers(),agents=queue.agents();
  select(l('יעד','Destination'),[['',portable()],...peers.map(p=>[p.key,display(p)]),...(c.agent?[['self',agent(c.agent)||l('סוכן לא זמין','Agent unavailable')]]:[])],c.target,
   target=>queue.save({...c,target}));
  line(l('בדיקת דיווחים','Review reports'),l('חברו שיחת סוכן ובחרו בודקים שדיווחיהם יופיעו כאן. ההעברה לסוכן דורשת אישור לכל דיווח כברירת מחדל.','Pair an agent chat and choose whose reports to collect. Each report waits for your approval by default.'));
  select(l('סוכן יעד','Review agent'),[['',l('ללא העברה','No forwarding')],...agents.map(a=>[a.key,[display(a),a.feedLabels].filter(Boolean).join(' · ')])],c.agent,
   key=>queue.save({...c,agent:key,grants:{},target:c.target==='self'?'':c.target}));
  let nextExpiry=Infinity;
  for(const p of peers){
   const selected=c.testers?.includes(p.key),grants={...c.grants};
   toggle(display(p),!!selected,on=>{
    const testers=new Set(c.testers);on?testers.add(p.key):testers.delete(p.key);
    delete grants[p.key];queue.save({...c,testers:[...testers],grants});settings()
   });
   if(!selected||!agent(c.agent))continue;
   const until=grants[p.key]?.until,left=until-Date.now();
   toggle(left>0?l('העברה אוטומטית עד ','Auto-forward until ')+clock(until):
    l('שיתוף ישיר לשעה עם ','Allow 1 hour of direct reports to ')+agent(c.agent),left>0,on=>{
     const since=Date.now();
     if(on)grants[p.key]={since,until:since+3600000,agent:c.agent};else delete grants[p.key];
     queue.save({...c,grants});settings()
    }).classList.add('labGrant');
   if(left>0)nextExpiry=Math.min(nextExpiry,left)
  }
  if(Number.isFinite(nextExpiry))expiry=setTimeout(()=>{if(view==='settings')settings()},nextExpiry+10)
 }
 function account(id){
  if(queue.data&&queue.data.id!==(id||'local')){history.clear();close()}
  queue.account(id)
 }
 panel.oncancel=e=>{e.preventDefault();back()};
 host.labArm(false);account('');
 return {open,close,back,row,account,settings,recording,
  betaAccount:()=>queue.data.id,
  filmDestination:()=>({label:destination(),target:queue.data.config.target,agent:queue.data.config.agent}),
  filmReview(account,to,text){
   const s=queue.data;
   if(!account||s.id!==account||s.loading||!to||s.config.target!==to.target||s.config.agent!==to.agent||
      destination()!==to.label||window.genieBeta?.filmRole?.()!=='owner'||!text.startsWith('Genie release film v1\n'))
    throw Error('Lab recipient changed');
   return queue.submit('Change',text,null,0)
  },
  reviewDraft:text=>compose({text}),
  isTester(account,peer){
   const s=queue.data;
   return !!peer&&!!account&&s?.id===account&&!s.loading&&Array.isArray(s.config.testers)&&s.config.testers.includes(peer)
  },
  refresh:queue.refresh,pause(){history.clear();capture.cancel()},frame:capture.frame,story:history.story,
  // Restoring preferences can beat Android’s page-ready check on cold launch.
  // Reapply the current account’s choice once the native host accepts calls.
  resume(){armed=enabled();history.arm(armed);host.labArm(armed);queue.refresh()},
  shake(){if(enabled()&&!panel.open&&!capture.active())capture.begin(history.freeze)}}
})();
// End of phone Lab.
