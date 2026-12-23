// Closed, owner-hosted programs. The authenticated Direct grant selects the
// participant. Never use a sender, an account, or a role supplied by a report.
function betaProgram(random,now=Date.now){
 const prefix='Genie Lab v1 Beta\n',day=86400000;
 const id=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
 const peer=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 const validText=v=>typeof v==='string'&&v.trim()!==''&&v.length<=900;
 const types=['bug','idea','help'],states=['new','working','waiting','ready','closed'];
 const fresh=()=>({role:'none',program:'',members:[],tickets:[],out:[],cursors:{},experiment:null});
 const user=(s,key)=>s.members.find(p=>p.key===key);
 const enrolled=s=>s.role==='owner'||s.role==='tester'&&s.members[0]?.state==='active';
 const own=s=>s.role==='owner';
 const active=(s,p)=>p&&p.state==='active'&&s.members.includes(p);
 const find=(s,member,ref)=>s.tickets.find(t=>t.member===member&&t.ref===ref);
 const member=(key,token,state,until)=>({key,token,state,until,opt:false});
 function must(ok){if(!ok)throw Error('beta-state')}
 function parse(text){
  if(typeof text!=='string'||text.length>2400||!text.startsWith(prefix))return;
  try{
   const v=JSON.parse(text.slice(prefix.length));
   if(id(v?.p)&&id(v.m)&&typeof v.k==='string')return v
  }catch{}
 }
 function queue(s,p,k,data={}){
  const body={p:s.program,m:p.token,k,...data};
  const text=prefix+JSON.stringify(body);
  must(text.length<=2400&&s.out.length<500);
  const id=random();
  s.out.push({id,peer:p.key,token:p.token,k,text,ref:data.r,at:now()});
  return id
 }
 function host(s){
  must(s.role==='none');
  s.role='owner';s.program=random()
 }
 function scan(s,key){
  must(s.role==='none'&&peer(key));
  s.role='scan';s.members=[member(key,'','scan',0)]
 }
 function invite(s,key){
  must(own(s)&&peer(key));
  const old=user(s,key);
  must(!old||old.state==='left'||old.state==='removed'||(old.state==='invited'&&old.until<=now()));
  if(old){
   s.members=s.members.filter(p=>p!==old);
   s.out=s.out.filter(o=>o.peer!==key)
  }
  const p=member(key,random(),'invited',now()+7*day);
  s.members.push(p);queue(s,p,'invite',{until:p.until})
 }
 function join(s,opt){
  const p=s.members[0];must(s.role==='offered'&&p.until>now());
  s.role='joining';p.state='joining';p.opt=!!opt;queue(s,p,'join',{opt:p.opt})
 }
 function revoke(s,p,state){
  p.state=state;p.opt=false;
  s.out=s.out.filter(o=>o.peer!==p.key);
  if(!own(s)){s.role='left';s.experiment=null}
 }
 function leave(s,p){
  must(s.members.includes(p)&&['active','invited','joining','offered'].includes(p.state));
  revoke(s,p,own(s)?'removed':'left');
  queue(s,p,own(s)?'remove':'leave')
 }
 function stage(t,state,side){
  if(state!==t.state){
   t.changes??=[{state:'new',side:'me',at:t.posts[0].at}];
   t.changes.push({state,side,at:now()});
   if(t.changes.length>64)t.changes.splice(1,1);
   t.state=state
  }
  t.at=now()
 }
 function newTicket(s,ref,member,type,text){
  must(types.includes(type)&&validText(text)&&id(ref));
  const t={ref,member,type,state:'new',at:now(),posts:[{text,at:now(),side:'me'}],notes:[]};
  s.tickets.unshift(t);
  return t
 }
 const canSubmit=(s,type)=>enrolled(s)&&types.includes(type)&&(type!=='idea'||s.permissions?.ideas!==false);
 const canResolve=s=>enrolled(s)&&s.permissions?.resolve!==false;
 function submit(s,type,text){
  must(canSubmit(s,type));
  const p=own(s)?null:s.members[0],ref=random();
  const t=newTicket(s,ref,p?.token||'',type,text);
  if(p)t.posts[0].delivery=queue(s,p,'ticket',{r:ref,type,text});
  return t
 }
 function target(s,t){
  must(enrolled(s)&&s.tickets.includes(t));
  if(!t.member){must(own(s));return null}
  const p=s.members.find(x=>x.token===t.member);
  must(active(s,p));return p
 }
 function reply(s,t,text,internal=false){
  must(validText(text));
  const p=target(s,t);
  if(internal){must(own(s));t.notes.push({at:now(),text});return}
  const m={side:own(s)?'team':'me',at:now(),text};
  if(p)m.delivery=queue(s,p,'reply',{r:t.ref,text});
  t.posts.push(m);stage(t,own(s)?'waiting':'working',m.side)
 }
 function status(s,t,value){
  must(states.includes(value)&&(own(s)||canResolve(s)&&['closed','working'].includes(value)));
  const p=target(s,t);
  if(p)queue(s,p,'state',{r:t.ref,value});
  stage(t,value,own(s)?'team':'me')
 }
 // Private triage metadata never travels in a report. A reopened issue
 // stays with the same membership and ticket even after a trial has ended.
 function pin(s,t){
  must(own(s)&&s.tickets.includes(t));t.pinned=!t.pinned
 }
 function review(s,filter={},label=()=>'',byTime=false){
  must(enrolled(s));
  const members=new Map(s.members.map(m=>[m.token,m]));
  const q=filter.search?.trim().toLowerCase();
  const result=s.tickets.filter(t=>{
   const p=members.get(t.member),e=s.experiment;
   if(filter.kind&&filter.kind!=='all'&&t.type!==filter.kind)return false;
   if(filter.arm&&filter.arm!=='all'&&!(p?.opt&&e&&p.run===e.run&&p.arm===filter.arm))return false;
   if(filter.member&&filter.member!==t.member)return false;
   if(filter.state&&filter.state!=='all'&&t.state!==filter.state)return false;
   if(filter.queue==='open'&&t.state==='closed'||filter.queue==='unread'&&!t.unread||filter.queue==='star'&&!t.pinned)return false;
   if(filter.queue==='mine'&&(t.state==='closed'||(own(s)?(!t.member||p?.state!=='active'||!['new','working'].includes(t.state)):!['waiting','ready'].includes(t.state))))return false;
   return !q||('#'+t.ref).includes(q)||label(t,p).toLowerCase().includes(q)||t.posts.some(x=>x.text.toLowerCase().includes(q))
  });
  return result.sort((a,b)=>(byTime?0:Number(!!b.pinned)-Number(!!a.pinned))||b.at-a.at)
 }
 // The audience is captured at review. Re-evaluate each grant and the
 // original ticket on dispatch. A later invitation carries a new token.
 function audience(s,items){
  must(own(s));const ids=new Set(),rows=[];
  const tickets=new Set(s.tickets),activeTokens=new Set(s.members.filter(p=>p.state==='active').map(p=>p.token));
  for(const t of items){
   if(!tickets.has(t)||t.state==='closed'||!activeTokens.has(t.member)||ids.has(t.member))continue;
   rows.push({m:t.member,r:t.ref});ids.add(t.member)
  }
  return rows
 }
 function dispatch(s,rows,text){
  must(own(s)&&validText(text));
  const current=audience(s,rows.map(v=>find(s,v.m,v.r)).filter(Boolean));
  for(const v of current)reply(s,find(s,v.m,v.r),text);
  return current.length
 }
 // One built-in, reversible experiment. No remote code or arbitrary UI
 // instructions. A random program membership is the unit in this pilot.
 function offer(s,p){
  const e=s.experiment;
  if(!p.opt||!active(s,p)||!e||e.state==='ended')return;
  if(p.run!==e.run){
   p.run=e.run;p.arm=p.previewArm||(parseInt(random()[0],16)<8?'A':'B');p.seen=false;p.done=false
  }
  queue(s,p,'trial',{run:e.run,arm:p.arm,state:e.state,until:e.until})
 }
 function experiment(s,action){
  must(own(s));let e=s.experiment;
  if(action==='start'){
   must(!e||e.state==='ended');
   e=s.experiment={run:random(),state:'running',until:now()+7*day}
  }else{
   must(e&&e.state!=='ended'&&['paused','running','ended'].includes(action));
   must(action==='ended'||e.until>now());e.state=action
  }
  for(const p of s.members){
   if(!p.opt||!active(s,p))continue;
   if(action==='ended')queue(s,p,'end',{run:e.run});else offer(s,p)
  }
 }
 function consent(s,opt){
  must(s.role==='tester'&&enrolled(s));
  const p=s.members[0];p.opt=!!opt;
  if(!opt){
   s.experiment=null;
   s.out=s.out.filter(o=>!['seen','done'].includes(o.k))
  }
  queue(s,p,'consent',{opt:p.opt})
 }
 function trial(s){
  const e=s.experiment;
  return s.role==='tester'&&s.members[0]?.opt&&e?.until>now()&&e.state==='running'?e:null
 }
 function measure(s,run,done){
  const e=trial(s);
  if(!e||e.run!==run||(done?(!e.seen||e.done):e.seen))return;
  queue(s,s.members[0],done?'done':'seen',{run});e[done?'done':'seen']=true
 }
 function receive(s,key,report){
  const p=user(s,key),v=parse(report.text);
  if(!p||!v||!id(report.id)||report.media)return;
  if(!own(s)&&['scan','offered'].includes(s.role)&&v.k==='invite'&&Number.isSafeInteger(v.until)&&v.until>now()&&v.until<=now()+8*day){
   s.role='offered';s.program=v.p;s.members=[member(key,v.m,'offered',v.until)];return
  }
  if(v.p!==s.program||v.m!==p.token)return;
  if(own(s)&&v.k==='leave'){revoke(s,p,'left');return}
  if(!own(s)&&v.k==='remove'){revoke(s,p,'removed');return}
  if(own(s)&&v.k==='join'&&p.state==='invited'&&p.until>now()&&typeof v.opt==='boolean'){
   p.state='active';p.opt=v.opt;queue(s,p,'accepted');offer(s,p);return
  }
  if(!own(s)&&v.k==='accepted'&&s.role==='joining'&&p.state==='joining'){
   s.role='tester';p.state='active';return
  }
  if(!enrolled(s)||!active(s,p))return;
  if(own(s)){
   if(v.k==='consent'&&typeof v.opt==='boolean'){
    p.opt=v.opt;
    if(!p.opt)s.out=s.out.filter(o=>o.peer!==key||o.k!=='trial');
    else offer(s,p)
   }
   if(p.opt&&s.experiment?.state==='running'&&s.experiment.until>now()&&p.run===v.run){
    if(v.k==='seen')p.seen=true;
    if(v.k==='done'&&p.seen)p.done=true
   }
  }else{
   if(v.k==='end'&&v.run===s.experiment?.run)s.experiment=null;
   if(v.k==='trial'&&p.opt&&id(v.run)&&['A','B'].includes(v.arm)&&['running','paused'].includes(v.state)&&Number.isSafeInteger(v.until)&&v.until>now()&&v.until<=now()+8*day){
    const old=s.experiment?.run===v.run?s.experiment:{};
    s.experiment={...old,run:v.run,state:v.state,arm:v.arm,until:v.until}
   }
  }
  if(!id(v.r))return;
  const t=find(s,p.token,v.r);
  if(!t){
   if(own(s)&&v.k==='ticket'&&types.includes(v.type)&&validText(v.text)){
    const next=newTicket(s,v.r,p.token,v.type,v.text);next.unread=true
   }
   return
  }
  if(v.k==='reply'&&validText(v.text)){
   t.posts.push({at:now(),side:own(s)?'me':'team',text:v.text});
   stage(t,own(s)?'working':'waiting',own(s)?'me':'team')
  }else if(v.k==='state'&&states.includes(v.value)&&(!own(s)||['closed','working'].includes(v.value))){
   stage(t,v.value,own(s)?'me':'team')
  }else return;
  t.unread=true
 }
 function ingest(s,key,reports){
  if(!peer(key)||!user(s,key))return;
  for(const r of reports){
   if(!Number.isSafeInteger(r?.seq)||r.seq<=(s.cursors[key]||0))continue;
   receive(s,key,r);s.cursors[key]=r.seq
  }
 }
 function allowed(s,o){
  const p=user(s,o.peer);
  if(!p||p.token!==o.token||!s.out.includes(o))return false;
  if(o.k==='invite')return p.state==='invited'&&p.until>now();
  if(o.k==='join')return p.state==='joining'&&p.until>now();
  if(['leave','remove'].includes(o.k))return ['left','removed'].includes(p.state);
  return active(s,p)&&(!['trial','seen','done'].includes(o.k)||p.opt)
 }
 return {fresh,parse,own,enrolled,active,user,host,scan,invite,join,leave,submit,reply,status,ingest,
  types,states,review,pin,canSubmit,canResolve,allowed,find,audience,dispatch,experiment,consent,trial,measure}
}

// Derive a local, reversible view of the current queue. Component suggestions
// are deliberately coarse. They never merge records or grant access to a peer.
function betaReviewTools(api,clock=Date.now){
 const areas={
  voice:/\b(audio|recording|microphone|voice|sound)\b|הקלט|אודיו|מיקרופון|קולי|שמע/i,
  messages:/\b(chat|message|reply|inbox|conversation)\b|שיח|הודע|צ׳אט|צ'אט|מענה|תשוב/i,
  beta:/\b(ticket|tester|simulation|beta|feedback)\b|בטא|פני[יה]|פניות|סימול|בודק|משוב/i,
  identity:/\b(account|profile|permission|login)\b|פרופיל|חשבון|הרשא|התחבר/i,
  delivery:/\b(update|version|install|release)\b|גרס|עדכו|התקנ/i,
  other:null
 };
 function suggest(t){
  const text=t.posts[0].text;
  return Object.keys(areas).find(k=>areas[k]?.test(text))||'other'
 }
 function area(t){return t.area||suggest(t)}
 function classify(s,t,key,topic){
  if(!api.own(s)||!s.tickets.includes(t)||!(key===''||Object.hasOwn(areas,key))||
   typeof topic!=='string'||topic.length>55)throw Error('beta-classify');
  if(key)t.area=key;else delete t.area;
  t.topic=topic.trim().replace(/\s+/g,' ')
 }
 function result(t){
  let ready=false,reopened=false,verified=false;
  for(const ch of t.changes||[]){
   if(ch.state==='ready'){ready=true;verified=false}
   if(ch.state==='waiting'||ch.state==='new'){ready=false;verified=false}
   if(ch.state==='working'){
    if((ready||verified)&&ch.side==='me')reopened=true;
    ready=false;verified=false
   }
   if(ch.state==='closed'){
    verified=ready&&ch.side==='me'&&!!t.member;
    ready=false
   }
  }
  return {verified,reopened}
 }
 function groups(s,items,by){
  if(!api.own(s)||!['area','topic','type','outcome','person'].includes(by))throw Error('beta-groups');
  const present=new Set(s.tickets),buckets=new Map(),visited=new Set();
  const active=new Set(s.members.filter(p=>p.state==='active').map(p=>p.token));
  const threshold=clock()-2*86400000;
  for(const t of items){
   if(!present.has(t)||visited.has(t))continue;
   visited.add(t);
   const {verified,reopened}=result(t);
   const key=by==='topic'?(t.topic||'').toLowerCase():by==='area'?area(t):by==='type'?t.type:by==='person'?t.member:
    verified?'verified':t.state==='ready'?'ready':reopened&&t.state!=='closed'?'returned':t.state;
   if(!buckets.has(key))buckets.set(key,{key,title:by==='topic'?t.topic:'',items:[],people:new Set(),open:0,unread:0,late:0,verified:0,returned:0});
   const bucket=buckets.get(key);
   bucket.items.push(t);
   if(t.member)bucket.people.add(t.member);
   if(t.state!=='closed')bucket.open++;
   if(t.unread)bucket.unread++;
   if(verified)bucket.verified++;
   if(reopened)bucket.returned++;
   if(active.has(t.member)&&t.at<threshold&&['new','working'].includes(t.state))bucket.late++
  }
  return [...buckets.values()].sort((a,b)=>b.people.size-a.people.size||b.open-a.open||b.items.length-a.items.length)
 }
 return {areas:Object.keys(areas),suggest,area,classify,groups,result}
}
