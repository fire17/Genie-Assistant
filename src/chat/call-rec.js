// The Android service owns capture. Entering Calls only reads its state.
// No recorder access, file selection or transfer is triggered by a render.
const callRec=(()=>{
 Object.assign(lineArt,{
  crWave:'M2 10v4m4-8v12M10 3v18m4-14v10m4-12v14m4-9v4',
  crIn:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  crShareAudio:'M9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm0 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8.6 10.5l6.8-4m-6.8 7 6.8 4',
  crText:'M4 5h16M4 10h11M4 15h16M4 20h8'
 });
 const l=inboxLabel,available=()=>typeof window.GenieHost?.callRec==='function';
 const pending=new Map();
 let serial=0,current,explained=false;
 window.genieCallRec=(request,result)=>pending.get(request)?.(result);
 function ask(op,args={}){
  return new Promise(resolve=>{
   const request=++serial;
   function finish(data){
    pending.delete(request);clearTimeout(timer);
    resolve(data?.ok?data:{error:data?.error||'unavailable'})
   }
   const timer=setTimeout(()=>finish({error:'timeout'}),op==='status'?5000:180000);
   pending.set(request,finish);
   try{window.GenieHost.callRec(JSON.stringify({op,request,...args}))}catch{finish()}
  })
 }
 window.genieRecAsk=ask;
 window.genieRecVisible=()=>!!current?.valid()&&!document.hidden&&page.isConnected&&!page.hidden&&
  stage.matches('.in-chat:not([data-wa-screen],[data-setup],[data-ringing],[data-peer])')&&
  !glass.inert&&glass.dataset.page==='calls'&&!!page.querySelector('.crBar:not([hidden])');
 function problem(code){
  const reasons={
   permission:['נדרשת הרשאת מיקרופון להקלטה.','Allow microphone access to record.'],
   notifications:['יש לאפשר התראות כדי להציג את לחצן העצירה.','Allow notifications for the recording stop control.'],
   phone:['נדרשת הרשאת טלפון כדי לזהות שיחה סלולרית.','Allow phone access to detect a cellular call.'],
   busy:['פעולה אחרת עדיין מתבצעת.','Another operation is in progress.'],
   unsupported:['לא התקבל שמע. ייתכן ש־Android חסם את המיקרופון בזמן השיחה.','No signal. Android may have blocked the microphone during the call.'],
   storage:['לא ניתן לשמור. כדאי לבדוק שיש מספיק מקום במכשיר.','Couldn’t save. Check available device storage.'],
   short:['ההקלטה קצרה מדי לשמירה.','Recording was too short to save.'],
   timeout:['הזמן הקצוב הסתיים.','Time limit reached.'],
   invalid:['אי אפשר לקרוא את ההקלטה.','Can’t read this recording.'],
   missing:['ההקלטה כבר לא זמינה.','This recording is no longer available.'],
   large:['ההקלטה גדולה מדי לפעולה זו.','This recording is too large for this action.'],
   active:['השיחה כבר התחילה. בחרו בהקלטה מיידית.','Call already started. Choose Record instead.']
  };
  return l(...(reasons[code]||['הפעולה לא זמינה כרגע.','This action is unavailable right now.']))
 }
 function action(cls,label,icon,fn,compact=false){
  const b=btn(null,cls,e=>{if(e.isTrusted&&b.isConnected&&!b.disabled)fn(b)});
  if(icon)b.append(iconEl(icon));
  if(compact)b.setAttribute('aria-label',label);
  else b.append(node('span','',label));
  return b
 }
 function clock(sec){
  const s=Math.max(0,Math.floor(sec||0));
  return s<3600?callTime(s):Math.floor(s/3600)+':'+callTime(s%3600).padStart(5,'0')
 }
 const stamp=t=>new Date(t).toLocaleString(stage.dir==='ltr'?'en-GB':'he-IL',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const name=item=>item.title||(item.imported?l('הקלטה מיובאת','Imported recording'):l('הקלטה מהטלפון','Phone recording'));
 const idle=p=>!['starting','recording','armed','stopping'].includes(p);
 function open(options={}){
  if(!detail)scrollPlaces.calls=page.querySelector('.pageList')?.scrollTop||0;
  detail={callRec:true,from:detail,query:'',starred:false,...options};
  renderDock()
 }
 function back(){
  const d=detail;
  if(d.askStart){d.askStart='';renderDock()}
  else if(d.mode){d.mode='';d.draft=null;renderDock()}
  else if(d.item){d.item=null;renderDock()}
  else{detail=d.from;renderDock()}
  return true
 }
 function release(){
  const v=current;if(!v)return;
  current=null;
  document.removeEventListener('visibilitychange',v.visibility);v.overlay.disconnect();
  clearTimeout(v.timer);clearTimeout(v.filterTimer);
  if(v.audio){v.audio.pause();v.audio.removeAttribute('src');v.audio.load()}
 }
 function view(){
  release();
  const v=current={valid:()=>current===v&&tab==='calls',seq:0};
  v.error=node('p','crError');v.error.setAttribute('role','status');
  v.report=(code,source)=>{
   if(!v.valid())return;
   if(!code&&source&&v.failed!==source)return;
   v.failed=code?source:null;
   v.error.textContent=code&&code!=='cancelled'?problem(code):'';
   if(code==='notifications')v.error.append(action('crSettings',l('הגדרות','Settings'),null,b=>change(v,b,'settings',{})))
  };
  const covered=()=>document.hidden||stage.hasAttribute('data-wa-screen');
  v.visibility=()=>{
   clearTimeout(v.timer);v.seq++;
   if(covered())v.audio?.pause();
   else v.refresh(true)
  };
  v.refresh=async(resumed=false)=>{
   clearTimeout(v.timer);
   if(covered())return;
   const seq=++v.seq,data=await ask('status');
   if(!v.valid()||v.seq!==seq||covered())return;
   if(!data.ok){
    v.report(data.error,'status');
    if(!document.hidden&&v.status&&!idle(v.status.capture?.phase))v.timer=setTimeout(v.refresh,1500);
    return
   }
   v.report('','status');
   const prev=v.status;
   v.status=data;
   const state=data.capture||{},phase=state.phase;
   v.paint?.(state);
   if(phase==='error'&&prev?.capture?.phase!==phase)v.report(state.error||'unavailable');
   if(phase==='saved'&&state.error&&prev?.capture?.phase!==phase){
    v.report(state.error);
    v.error.prepend(l('נשמרה הקלטה חלקית. ','A partial recording was saved. '))
   }
   if(v.audio){
    const busy=!idle(phase);
    if(busy&&!v.audio.paused)v.audio.pause();
    v.player.inert=busy;v.player.toggleAttribute('data-busy',busy)
   }
   // A session may finish a call while the screen is off, returning to
   // the same armed phase with a fresh ID before the next status read.
   const prior=prev?.capture;
   const nextFile=prior?.repeat&&state.repeat&&(
    phase==='armed'&&prior.phase!=='armed'||prior.id&&state.id&&prior.id!==state.id);
   if(resumed||nextFile||prior&&!idle(prior.phase)&&idle(phase))v.reload?.();
   if(!document.hidden&&!idle(phase)){
    v.timer=setTimeout(v.refresh,phase==='recording'?320:1200)
   }
  };
  // Minimized calls return to the same visible page without firing a
  // visibilitychange. Read the service again when the overlay leaves.
  v.overlay=new MutationObserver(v.visibility);
  v.overlay.observe(stage,{attributes:true,attributeFilter:['data-wa-screen']});
  document.addEventListener('visibilitychange',v.visibility);
  return v
 }
 async function change(v,b,op,params,after){
  if(!v.valid())return;
  b.disabled=true;b.setAttribute('aria-busy','true');v.report('');
  const result=await ask(op,params);
  if(!v.valid())return;
  b.disabled=false;b.removeAttribute('aria-busy');
  if(!result.ok){v.report(result.error);return}
  after?.(result);
  if(v.valid())v.refresh()
 }
 // Status and timer are painted in place so polling never interrupts a tap.
 function controls(v,library,activeOnly=false){
  const bar=node('div','crBar'),label=node('span','crHeading'),sub=node('small');
  const title=node('strong','',library?l('מיקרופון','Microphone'):'CallRec');
  const main=library?node('div','crMain'):action('crMain crOpen',l('פתיחת הקלטות','Open recordings'),null,()=>open(),true);
  const crest=iconEl('crWave','crCrest'),meter=node('span','crMeter'),time=node('bdi','crClock');
  time.dir='ltr';meter.setAttribute('aria-hidden','true');
  for(let i=0;i<9;i++)meter.append(node('i'));
  label.append(title,sub);main.append(crest,meter,label,time);
  function begin(b,nextCall){
   if(!library&&(nextCall||!explained))return open({askStart:nextCall?'next':'now'});
   if(nextCall||!explained){detail.askStart=nextCall?'next':'now';renderDock();return}
   start(b,false)
  }
  function start(b,nextCall,repeat=false){
   const request={nextCall};
   if(nextCall&&repeat)request.repeat=true;
   change(v,b,'start',request,()=>{
    explained=true;
    if(library)detail.askStart='';
    v.prompt?.remove();
    v.status={capture:{phase:'starting',repeat}};v.paint(v.status.capture)
   })
  }
  const record=action('crRecord',l('הקלטה','Record'),null,b=>begin(b,false));
  const stop=action('crStop',l('עצירה','Stop'),null,b=>change(v,b,'stop',{},()=>v.paint({phase:'stopping'})));
  const arm=action('crArm',l('בשיחה הבאה','Next call'),'waPhone',b=>begin(b,true));
  bar.append(main,record,stop);
  if(library)bar.append(arm);
  v.paint=state=>{
   const {phase,since,duration,level}=state;
   const off=idle(phase),live=phase==='recording',armed=phase==='armed';
   const repeat=state.repeat===true&&!off;
   if(bar.dataset.phase!==phase||bar.hasAttribute('data-repeat')!==repeat)v.emptyState?.(phase,repeat);
   bar.toggleAttribute('data-repeat',repeat);
   const end=repeat?l('סיום הסבב','End session'):l('עצירה','Stop');
   if(stop.lastChild.textContent!==end)stop.lastChild.textContent=end;
   bar.dataset.phase=phase||'idle';bar.hidden=activeOnly&&off;
   stop.hidden=off;stop.disabled=phase==='stopping'||stop.hasAttribute('aria-busy');
   record.hidden=!off;arm.hidden=!off;
   time.hidden=!live;meter.hidden=!live;crest.hidden=live;
   if(live){
    const last=meter.firstChild;meter.append(last);
    last.style.height=(3+Math.min(1,Math.sqrt(Math.max(0,Number(level)||0)/100))*25)+'px';
    time.textContent=clock((duration??Date.now()-since)/1000)
   }
   const msg=armed?(repeat?l('בהמתנה','Waiting'):l('ממתינים לשיחה','Waiting for call')):live?l('מקליט','Recording'):
    phase==='stopping'?l('עוצר…','Stopping…'):phase==='starting'?l('מתחיל…','Starting…'):library?l('מיקרופון','Microphone'):'CallRec';
   if(title.textContent!==msg)title.textContent=msg;
   const session=state.until>0?l('סבב עד ','Until ')+displayTime(state.until):l('סבב של 8 שעות','8h session');
   sub.textContent=off?(library?l('שמירה במכשיר','On device'):l('הקלטות במכשיר','Device recordings')):
    repeat?session:armed?l('שיחה סלולרית אחת','One cellular call'):state.source==='whatsapp'?'WhatsApp':l('דרך המיקרופון','Microphone');
   if(!off&&v.prompt&&!v.prompt.querySelector('.crStart[aria-busy=true]')){detail.askStart='';bar.classList.remove('crAsking');v.prompt.remove()}
  };
  v.paint({});
  if(library&&!activeOnly&&detail.askStart){
   bar.classList.add('crAsking');
   const next=detail.askStart==='next';
   const panel=v.prompt=node('div','crPrompt'),buttons=node('div','crButtons');
   panel.append(node('strong','',next?l('הקלטת שיחות סלולריות','Record cellular calls'):l('הקלטה מהמיקרופון','Record from microphone')));
   // Scope belongs only to this prompt. Back, cancellation or reopening
   // always restores the single-call default.
   let repeat=false;
   const accept=action('crStart',next?l('המתנה לשיחה','Wait for call'):l('התחלת הקלטה','Start recording'),null,b=>start(b,next,repeat));
   const oneCall=l('המתנה של עד 15 דקות לשיחה סלולרית אחת.','Waits up to 15 minutes for one cellular call.');
   if(next&&typeof window.GenieHost?.callRecRepeatAvailable==='function'){
    const modes=node('div','crModes'),summary=node('p','crScope');
    modes.setAttribute('role','group');modes.setAttribute('aria-label',l('אילו שיחות להקליט','Calls to record'));
    summary.setAttribute('aria-live','polite');
    const single=action('crSingle',l('שיחה אחת','One call'),null,()=>pick(false));
    const multi=action('crRepeat',l('למשך 8 שעות','8-hour session'),null,()=>pick(true));
    function pick(value){
     if(accept.disabled)return;
     if(value)panel.dataset.repeat='true';else delete panel.dataset.repeat;
     repeat=value;single.setAttribute('aria-pressed',!repeat);multi.setAttribute('aria-pressed',repeat);
     accept.lastChild.textContent=repeat?l('הפעלת סבב הקלטות','Start session'):l('המתנה לשיחה','Wait for call');
     summary.textContent=repeat?
      l('ג׳יני תנסה להקליט כל שיחה סלולרית בנפרד. המיקרופון משתחרר בין שיחות. הסבב מסתיים בתום 8 שעות, אחרי שיחה של שעתיים או בהפעלה מחדש. אפשר לעצור מההתראה.',
       'Genie will try to record each cellular call separately and release the mic between calls. Stop from the notification. The session ends after 8 hours, a 2-hour call or a restart.'):
      oneCall
    }
    modes.append(single,multi);panel.append(modes,summary);pick(false)
   }else if(next)panel.append(node('p','',oneCall));
   panel.append(node('p','',l('יש לקבל הסכמה מכל המשתתפים לפני כל שיחה. ייתכן ש־Android יחסום את השמע או שיישמע רק הצד שלך. ההקלטה נשמרת במכשיר.','Get everyone’s permission before each call. Android may block audio or record only your side. Audio stays on this device unless you share it.')));
   buttons.append(action('crCancel',l('ביטול','Cancel'),null,back),accept);
   panel.append(buttons);bar.append(panel)
  }
  return bar
 }
 function attach(heading){
  if(!available())return;
  const v=view(),row=controls(v,false);
  heading.after(row,v.error);v.refresh()
 }
 function status(heading){
  if(!available())return;
  const v=view();
  heading.after(controls(v,true,true),v.error);v.refresh()
 }
 function contact(card,title){
  if(!available()||!title)return;
  const label=String(title).slice(0,100);
  const enter=action('crContact',l('חיפוש הקלטות לפי שם','Find recordings by name'),'crWave',()=>open({query:label,contact:label}));
  card.append(enter)
 }
 function render(){
  const v=view(),item=detail.item;
  const heading=pageTitle(item?l('הקלטה','Recording'):l('הקלטות','Recordings'));
  heading.querySelector('.next').setAttribute('aria-label',l('חזרה','Back'));
  const list=pageList();list.classList.add('crLibrary');
  if(item){
   list.append(controls(v,true,true));
   showItem(v,heading,list,item)
  }
  else showLibrary(v,heading,list);
  v.refresh()
 }
 function showLibrary(v,heading,list){
  const d=detail;
  const upload=action('crImport',l('ייבוא','Import'),'crIn',b=>change(v,b,'import',d.contact?{title:d.contact}:{},data=>{
   d.query=d.contact||'';d.starred=false;d.sort='newest';d.scroll=0;
   d.result=data.count?l('הקלטות שיובאו','Imported recordings')+' · '+data.count:'';
   if(data.skipped)d.result+=(d.result?' · ':'')+l('דילוגים','Skipped')+' · '+data.skipped;
   renderDock()
  }));
  upload.title=l('עד 20 קבצים, עד 256 מ״ב לכל קובץ','Up to 20 files, 256 MiB each');heading.append(upload);
  list.append(controls(v,true),v.error);
  if(d.contact){
   const info=node('div','crContext'),who=node('bdi','',d.contact);
   info.append(node('span','',l('שם להקלטות בייבוא','Import label')),who,
    action('crClear',l('הסרת שם','Remove label'),'x',()=>{d.contact=d.query='';renderDock()},true));
   list.append(info)
  }
  if(d.result){
   const msg=node('p','crResult',d.result);msg.setAttribute('role','status');list.append(msg);d.result=''
  }
  const filters=node('div','crFilters'),find=node('label','crFind'),search=node('input','crSearch');
  const results=node('div','crResults');
  search.placeholder=l('חיפוש בשם או בהערות','Search titles and notes');search.dir='auto';search.type='search';
  search.setAttribute('aria-label',search.placeholder);search.autocomplete='off';search.maxLength=100;search.value=d.query;
  const star=action('crFilter',l('מועדפים בלבד','Favorites only'),'star',()=>{
   d.starred=!d.starred;star.setAttribute('aria-pressed',d.starred);reset()
  },true);
  star.setAttribute('aria-pressed',d.starred);
  const order=node('select','crSort');
  order.setAttribute('aria-label',l('מיון הקלטות','Sort recordings'));
  for(const [k,caption] of [['newest',l('חדשות קודם','Newest')],['oldest',l('ישנות קודם','Oldest')],['duration',l('ארוכות קודם','Longest')]]){
   const opt=node('option','',caption);opt.value=k;order.append(opt)
  }
  order.value=d.sort||'newest';order.onchange=()=>{d.sort=order.value;reset()};
  search.oninput=()=>{d.query=search.value;reset(200)};
  find.append(iconEl('search'),search);filters.append(find,star);list.append(filters,results);
  const count=node('strong'),tools=node('div','crTools');tools.append(count,order);
  let offset=0,seq=0,group,older,body;
  function reset(wait=0){
   clearTimeout(v.filterTimer);d.older=false;d.scroll=0;seq++;
   v.filterTimer=setTimeout(()=>load(),wait)
  }
  async function load(more=false){
   const ticket=++seq,from=more?offset:0;
   results.setAttribute('aria-busy','true');
   const data=await ask('list',{offset:from,query:d.query.trim(),starred:d.starred,sort:order.value});
   if(!v.valid()||ticket!==seq)return;
   results.removeAttribute('aria-busy');
   results.querySelector('.crMore')?.remove();
   if(!Array.isArray(data.items)){
    if(!more)results.replaceChildren();
    results.append(action('crMore',l('טעינה מחדש','Try again'),'restore',b=>{b.disabled=true;load(more)}));
    v.report(data.error,'list');return
   }
   v.report('','list');
   if(!more){
    v.emptyState=null;group=older=null;body=results;results.replaceChildren(tools);
    count.textContent=l('הקלטות','Recordings')+' · '+data.total;
    if(!data.items.length){
     const empty=node('div','crEmpty'),filtered=d.query.trim()||d.starred;
     empty.append(iconEl(filtered?'search':'crWave'),node('strong','',filtered?l('אין התאמות','No matches'):l('עדיין אין הקלטות','No recordings yet')));
     if(!filtered)empty.append(node('p','',l('אפשר להקליט כמה שניות לבדיקה או לייבא הקלטות מהמכשיר.','Try a short test recording or import audio from your device.')));
     if(!filtered){
      const heading=empty.querySelector('strong'),hint=empty.querySelector('p');
      const original=[heading.textContent,hint.textContent];
      v.emptyState=(phase,repeat)=>{
       const waiting=phase==='armed',active=!idle(phase);
       heading.textContent=active?(waiting?l('מוכנים לשיחה הבאה','Ready for the next call'):l('ההקלטה תופיע כאן','Your recording will appear here')):original[0];
       hint.textContent=active&&repeat?l('אפשר לסיים את סבב ההקלטות כאן או דרך ההתראה.','End the session here or from the notification.'):active?(waiting?l('ההמתנה תסתיים אחרי 15 דקות.','Waiting ends after 15 minutes.'):l('אפשר לעצור כאן או דרך ההתראה.','Stop here or from the notification.')):original[1]
      };
      v.emptyState(v.status?.capture?.phase,v.status?.capture?.repeat)
     }
     results.append(empty)
    }
   }
   const now=new Date(),cutoff=new Date(now);cutoff.setDate(now.getDate()-6);cutoff.setHours(0,0,0,0);
   const locale=stage.dir==='ltr'?'en-GB':'he-IL';
   for(const item of data.items){
    if(!older&&item.at<cutoff&&order.value==='newest'&&!d.query.trim()&&!d.starred){
     const fold=node('details','crOlder'),summary=node('summary');
     summary.append(node('strong','',l('הקלטות ישנות יותר','Earlier recordings')),iconEl('next'));
     body=node('section');fold.append(summary,body);results.append(fold);
     older=fold;fold.open=d.older;fold.ontoggle=()=>{if(older===fold)d.older=fold.open};
     group=null
    }
    const date=new Date(item.at),day=date.toDateString();
    if(group!==day&&order.value!=='duration'){
     group=day;
     body.append(sectionTitle(day===now.toDateString()?l('היום','Today'):date.toLocaleDateString(locale,{day:'numeric',month:'long',year:'numeric'})))
    }
    const row=node('div','crRow'),copy=node('span','crSummary');
    const openItem=action('crItem',l('פתיחת הקלטה','Open recording')+' · '+name(item)+' · '+stamp(item.at),null,()=>{
     d.askStart='';d.item=item;d.scroll=list.scrollTop;renderDock()
    },true);
    const title=node('strong','',name(item));title.dir='auto';
    const meta=node('small','',order.value==='duration'?stamp(item.at):displayTime(item.at));
    meta.append(' · ',node('bdi','',source(item)));
    if(item.note)meta.append(iconEl('crText'));
    if(item.silent)meta.append(' · ',l('שקט','Silent'));
    copy.append(title,meta);
    openItem.append(iconEl('notePlay','crBadge'),copy,node('bdi','crDuration',clock(item.duration)));
    row.append(openItem,favorite(v,item,()=>{if(d.starred)load()}));body.append(row)
   }
   offset=from+data.items.length;
   if(data.items.length&&offset<data.total){
    body.append(action('crMore',l('טעינת עוד הקלטות','Load more recordings'),null,b=>{b.disabled=true;load(true)}))
   }
   if(d.scroll){
    list.scrollTop=d.scroll;
    if(d.scroll>list.scrollTop+1&&offset<d.loaded&&data.items.length&&offset<data.total){load(true);return}
    d.scroll=0
   }
   d.loaded=offset
  }
  v.reload=()=>{d.scroll=list.scrollTop;load()};load()
 }
 function source(item){
  if(item.source==='whatsapp')return 'WhatsApp';
  if(item.imported||item.source==='import')return l('ייבוא','Imported');
  if(item.source==='vr')return l('מיקרופון דיבור','Voice mic');
  return l('מיקרופון','Microphone')
 }
 function favorite(v,item,changed){
  const b=action('crStar',l('מועדפים','Favorite')+' · '+name(item),'star',()=>{
   const starred=!item.starred;
   change(v,b,'edit',{id:item.id,starred},()=>{item.starred=starred;b.setAttribute('aria-pressed',starred);changed?.()})
  },true);
  b.setAttribute('aria-pressed',!!item.starred);
  return b
 }
 function showItem(v,heading,list,item){
  const d=detail,id=item.id;
  list.classList.add('crDetail');
  if(d.mode==='edit'){
   const form=node('form','crForm'),nameLabel=node('label','',l('שם ההקלטה','Recording title')),noteLabel=node('label','',l('הערות','Notes'));
   const title=node('input','crTitle'),note=node('textarea','crNote');
   title.dir=note.dir='auto';title.autocomplete='off';title.placeholder=name(item);
   title.maxLength=100;note.maxLength=1500;note.rows=5;
   title.value=d.draft?.title??item.title??'';note.value=d.draft?.note??item.note??'';
   title.oninput=note.oninput=()=>{d.draft={title:title.value,note:note.value}};
   const buttons=node('div','crButtons'),save=action('crSave',l('שמירה','Save'),'local',()=>{
    const fields={title:title.value.trim(),note:note.value.trim()};
    change(v,save,'edit',{id,...fields},()=>{Object.assign(item,fields);back()})
   });
   form.onsubmit=e=>e.preventDefault();
   nameLabel.append(title);noteLabel.append(note);
   buttons.append(action('crCancel',l('ביטול','Cancel'),null,back),save);
   form.append(nameLabel,noteLabel,v.error,buttons);list.append(form);return
  }
  heading.append(favorite(v,item));
  const title=node('h3','',name(item)),meta=node('p','crMeta');
  title.dir='auto';
  const bytes=item.bytes||0;
  meta.append(node('bdi','',source(item)),' · ',node('bdi','',stamp(item.at)),' · ',
   node('bdi','',bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.ceil(bytes/1024)+' KB'));
  const card=v.player=node('section','crPlayer');card.append(title,meta);
  list.append(card,v.error);
  playback(v,item,card);
  if(item.silent)card.append(node('small','crSilent',l('בהקלטה הזו לא זוהה שמע.','No audio was detected in this recording.')));
  if(item.note){const note=node('p','crMemo',item.note);note.dir='auto';list.append(note)}
  const acts=node('div','crButtons');
  acts.append(action('crEdit',l('עריכה','Edit'),'write',()=>{d.mode='edit';renderDock()}),
   action('crShare',l('שיתוף','Share'),'crShareAudio',b=>{v.audio?.pause();change(v,b,'share',{id})}),
   action('crDelete',l('מחיקה','Delete'),'trash',()=>{d.mode='delete';renderDock()}));
  if(d.mode!=='delete'){list.append(acts);return}
  const panel=node('div','crPrompt'),buttons=node('div','crButtons');
  panel.append(node('strong','',l('למחוק את ההקלטה וההערות מהמכשיר?','Delete this recording and its notes from this device?')));
  buttons.append(action('crCancel',l('ביטול','Cancel'),null,back),
   action('crConfirm',l('מחיקה','Delete'),null,b=>change(v,b,'delete',{id},()=>{d.mode='';back()})));
  panel.append(buttons);list.append(panel)
 }
 function playback(v,item,card){
  const marks=detail.marks??=new Map();
  const audio=v.audio=new Audio(),rail=node('div','crRail'),seek=node('input','crSeek'),elapsed=node('bdi'),end=node('bdi');
  const times=node('div','crTimes'),tools=node('div','crTransport');
  seek.type='range';seek.min=0;seek.step='0.1';seek.setAttribute('aria-label',l('מיקום בהקלטה','Playback position'));
  rail.dir=tools.dir='ltr';times.append(elapsed,end);rail.append(seek,times);
  const duration=()=>Number.isFinite(audio.duration)?audio.duration:item.duration||0;
  function update(){
   const at=audio.readyState?audio.currentTime:marks.get(item.id)||0,total=duration();
   if(audio.readyState&&v.valid()){
    if(at>0&&at<total)marks.set(item.id,at);
    else marks.delete(item.id)
   }
   seek.max=total||1;seek.value=at;
   seek.style.setProperty('--played',(total?100*at/total:0)+'%');
   elapsed.textContent=clock(at);end.textContent=clock(total);
   seek.setAttribute('aria-valuetext',elapsed.textContent+' / '+end.textContent)
  }
  function moved(){
   play.replaceChildren(iconEl(audio.paused?'notePlay':'notePause'));
   play.setAttribute('aria-label',audio.paused?l('השמעה','Play'):l('השהיה','Pause'))
  }
  let loading;
  async function load(){
   if(!audio.src||audio.error){
    const data=await (loading??=ask('play',{id:item.id}));
    loading=null;
    if(!v.valid())return false;
    if(!data.ok||!/^https:\/\/appassets\.androidplatform\.net\/callrec\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(data.url)){
     v.report(data.error||'invalid');return false
    }
    if(!audio.src||audio.error)audio.src=data.url
   }
   return true
  }
  const play=action('crPlay',l('השמעה','Play'),'notePlay',async b=>{
   if(!audio.paused)return audio.pause();
   v.report('');b.disabled=true;
   try{if(await load()&&v.valid()&&!document.hidden&&!card.inert&&!stage.hasAttribute('data-wa-screen'))await audio.play()}
   catch{v.report('invalid')}
   finally{b.disabled=false}
  },true);
  async function jump(at){
   if(!await load()||!v.valid())return;
   const target=Math.max(0,Math.min(duration(),at));
   marks.set(item.id,target);
   audio.currentTime=target;update()
  }
  const slower=action('crJump',l('עשר שניות אחורה','Back 10 seconds'),'restore',()=>jump((marks.get(item.id)||0)-10),true);
  const faster=action('crJump crAhead',l('עשר שניות קדימה','Forward 10 seconds'),'restore',()=>jump((marks.get(item.id)||0)+10),true);
  slower.append('10');faster.append('10');
  const speed=action('crSpeed',l('מהירות השמעה','Playback speed'),null,()=>{
   const rates=[1,1.25,1.5,2,0.75],rate=rates[(rates.indexOf(audio.playbackRate)+1)%rates.length];
   audio.defaultPlaybackRate=audio.playbackRate=rate;speed.textContent=rate+'×'
  },true);
  speed.textContent='1×';
  seek.disabled=true;
  audio.oncanplay=()=>seek.disabled=false;
  seek.oninput=e=>{if(e.isTrusted&&!seek.disabled)jump(+seek.value)};
  audio.onloadedmetadata=()=>{
   const mark=marks.get(item.id);
   if(mark>0&&mark<duration())audio.currentTime=mark;
   update()
  };
  audio.ontimeupdate=audio.onseeked=update;
  audio.onplay=audio.onpause=moved;audio.onerror=()=>{if(audio.src)v.report('invalid')};
  audio.onended=()=>{audio.currentTime=0;update()};
  update();tools.append(slower,play,faster,speed);card.append(rail,tools)
 }
 return {render,attach,status,contact,back,release}
})();
