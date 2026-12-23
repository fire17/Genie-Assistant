// Local rehearsals have their own program, account key and delivery queue.
// A profile ID never selects a real identity, grant, contact or transport.
function betaPlayground(api,random,store,seed={},now=Date.now){
 let session,sequence=0;
 const key=()=>random()+random();
 const check=ok=>{if(!ok)throw Error('beta-profile')};
 const lookup=(room,id)=>room.profiles.find(p=>p.id===id);
 const owner=id=>id==='manager';
 function view(room,id){
  if(owner(id))return room.manager;
  const profile=lookup(room,id);
  check(profile);
  if(profile.role==='member')return {role:'member',tickets:[],members:[],out:[]};
  if(profile.role==='helper'){
   // A helper receives an explicit, temporary copy of public conversation posts.
   // No member key, contact, internal note, ticket ID or ability to dispatch.
   const tickets=room.manager.tickets.filter(t=>assigned(room,id,t)).map(t=>({
    grant:t.delegation.grant,until:t.delegation.until,proposal:t.delegation.proposal,
    state:t.state,type:t.type,posts:t.posts.slice(0,t.delegation.end).map(({side,text})=>({side,text}))
   }));
   return {role:'helper',tickets,members:[],out:[]}
  }
  if(profile.role==='observer'){
   // A separate projection. No membership tokens, private notes or posts.
   return {role:'observer',tickets:room.manager.tickets.map(({type,state})=>({type,state})),out:[],members:[]}
  }
  return profile.client
 }
 function drain(room){
  // Deliver exactly the same envelopes as Direct, including invitation,
  // acceptance, consent, exposure and completion. Nothing leaves this store.
  for(let turn=0;turn<6;turn++){
   let sent=false;
   for(const p of room.profiles){
    if(!p.client)continue;
    const pass=(from,to,source,dest)=>{
     const rows=from.out.filter(o=>o.peer===dest);
     if(!rows.length)return;
     const reports=rows.filter(o=>api.allowed(from,o)).map(o=>({...o,seq:++room.seq}));
     from.out=from.out.filter(o=>o.peer!==dest);
     api.ingest(to,source,reports);sent=true
    };
    pass(room.manager,p.client,room.key,p.id);
    pass(p.client,room.manager,p.id,room.key)
   }
   if(!sent)break
  }
  check(!room.manager.out.length&&room.profiles.every(p=>!p.client?.out.length))
 }
 function configure(room,values,id){
  const {role,name,arm,ideas,resolve}=values;
  check(['tester','observer','member','helper'].includes(role)&&typeof name==='string'&&name.trim()&&name.length<=36);
  check(['A','B',''].includes(arm));
  const p=id?lookup(room,id):{id:key(),role};
  check(p&&p.role===role&&!room.profiles.some(v=>v!==p&&v.name.toLowerCase()===name.trim().toLowerCase()));
  if(!id)room.profiles.push(p);
  p.name=name.trim();
  p.grants=Object.fromEntries(['wishes','projects','calls','agents','send','wish','plan','dial'].map(k=>[k,values.grants?.[k]!==false]));
  if(role!=='tester'){p.arm=arm;return p.id}
  if(!id){
   p.client=api.fresh();
   api.scan(p.client,room.key);api.invite(room.manager,p.id);
   drain(room)
  }
  const member=api.user(room.manager,p.id);
  check(member&&['active','invited'].includes(member.state));
  p.client.permissions={ideas:!!ideas,resolve:!!resolve};
  member.previewArm=arm;
  if(!id){
   if(!values.invitation)api.join(p.client,!!arm)
  }else if(p.client.role==='tester'&&p.arm!==arm){
   // Changing treatment in the rehearsal starts a new observation.
   delete member.run;p.client.experiment=null;
   api.consent(p.client,!!arm)
  }
  p.arm=arm;
  drain(room);
  return p.id
 }
 function create(names){
  const room={key:key(),seq:0,manager:api.fresh(),profiles:[]};
  api.host(room.manager);api.experiment(room.manager,'start');
  for(const [i,name] of names.entries())configure(room,{role:'tester',name,arm:i?'B':'A',ideas:true,resolve:true});
  return room
 }
 // Use the existing practice record, even for rooms created before the inbox.
 // No client chat bodies, internal notes or transport identities in the summary.
 function scopeFor(account,program){
  check(account&&api.own(program)&&program.program);
  return ['practice-v1',account,program.program]
 }
 async function overview(account,program){
  const generation=sequence;
  const room=await store(scopeFor(account,program));
  if(generation!==sequence||session||!room)return null;
  check(api.own(room.manager)&&Array.isArray(room.profiles));
  const review=betaReviewTools(api);
  const manager=room.manager,people=new Map(room.profiles.map(p=>[p.id,p]));
  const identities=new Map(manager.members.map(m=>[m.token,people.get(m.key)]));
  let unread=0,latest=null,local=null;
  for(const ticket of manager.tickets){
   const p=identities.get(ticket.member);
   if(!p)continue;
   if(ticket.unread)unread++;
   if(latest&&latest.at>=ticket.at)continue;
   const other=api.find(p.client,ticket.member,ticket.ref);
   latest={name:p.name,id:p.id,at:ticket.at,m:ticket.member,r:ticket.ref,
    ...review.result(ticket),team:ticket.posts.at(-1).side==='team',state:ticket.state,active:api.enrolled(p.client),
    waiting:!!other?.unread&&api.enrolled(p.client),
    preview:Array.from(ticket.posts.at(-1).text).slice(0,100).join('')}
  }
  for(const p of room.profiles){
   const last=p.apps?.messages?.at(-1);
   if(!last||last.contact==='genie'&&p.grants?.agents===false)continue;
   if(!local||local.at<last.at)local={name:p.name,id:p.id,contact:last.contact,at:last.at}
  }
  return {unread,latest,local,total:manager.tickets.length,profiles:room.profiles.length}
 }
 function close(){session=null;sequence++}
 async function start(account,program,names){
  const scope=scopeFor(account,program);
  close();
  const generation=sequence;
  let room=await store(scope);
  if(generation!==sequence)return false;
  if(!room){room=create(names);await store(scope,room)}
  if(generation!==sequence)return false;
  check(api.own(room.manager)&&Array.isArray(room.profiles));
  session={scope,room,id:'manager'};return true
 }
 function select(id){
  check(session&&!session.busy&&(owner(id)||lookup(session.room,id)));
  session.id=id
 }
 async function write(fn){
  const a=session;check(a&&!a.busy);
  a.busy=true;
  try{
   const room=structuredClone(a.room);
   const result=fn(room,a.id);
   if(result===false)return false;
   drain(room);
   for(const t of room.manager.tickets)if(t.delegation&&!assigned(room,t.delegation.id,t))delete t.delegation;
   await store(a.scope,room);
   if(session!==a)return false;
   a.room=room;
   return result??true
  }finally{a.busy=false}
 }
 function change(fn){
  return write((room,id)=>{
   const s=view(room,id);
   check(owner(id)||lookup(room,id)?.role==='tester');
   return fn(s)
  })
 }
 function eligible(room,t){
  return !!t&&t.state!=='closed'&&room.manager.members.some(m=>m.token===t.member&&m.state==='active')
 }
 function assigned(room,id,t){
  return t.delegation?.id===id&&t.delegation.until>now()&&eligible(room,t)
 }
 function assign(member,ref,helper){
  return write((room,id)=>{
   check(owner(id));
   const t=api.find(room.manager,member,ref);check(t);
   if(!helper){delete t.delegation;return}
   check(eligible(room,t)&&lookup(room,helper)?.role==='helper');
   t.delegation={id:helper,grant:key(),until:now()+3600000,end:t.posts.length}
  })
 }
 function propose(grant,text){
  return write((room,id)=>{
   check(lookup(room,id)?.role==='helper'&&typeof text==='string'&&text.trim()&&text.length<=900);
   const t=room.manager.tickets.find(t=>t.delegation?.grant===grant);
   check(t&&assigned(room,id,t));
   t.delegation.proposal=text.trim();t.unread=true;
  })
 }
 function save(values,id){
  return write((room,actor)=>{check(owner(actor));return configure(room,values,id)})
 }
 function list(){
  if(!session)return [];
  return session.room.profiles.map(({id,name,role,arm,client,grants})=>({
   id,name,role,arm,grants:{...grants},permissions:client?.permissions&&{...client.permissions},
   unread:client?.tickets.filter(t=>t.unread).length||0,state:client?.role
  }))
 }
 function actor(room,id){return owner(id)?room.manager:lookup(room,id)}
 function access(room=session.room,id=session.id){
  const p=actor(room,id),s=view(room,id);
  const arm=p.client?api.trial(s)?.arm:p.arm;
  return genieProfileAccess({role:s.role,grants:p.grants,arm,practice:true})
 }
 function workspace(){
  return genieProfileWorkspace(actor(session.room,session.id),access(),'read',{},Date.now,seed)
 }
 function perform(id,op,value){
  return write((room,active)=>{
   check(active===id&&op!=='read');
   genieProfileWorkspace(actor(room,id),access(room,id),op,value,Date.now,seed)
  })
 }
 return {start,overview,select,close,change,save,list,access,workspace,perform,assign,propose,
  get preview(){return session?.scope[2]==='development-preview'},get active(){return !!session},get id(){return session?.id},
  get data(){return session&&view(session.room,session.id)},
  name:id=>session&&lookup(session.room,id)?.name}
}
