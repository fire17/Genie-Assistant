const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8');
const {betaProgram,betaPlayground}=new Function(source('access')+'\n'+source('program')+'\n'+source('profiles')+'\nreturn {betaProgram,betaPlayground}')();
const seeds=['מאיה','Noam'];
const preset={name:'New tester',role:'tester',arm:'B',ideas:false,resolve:false};
async function fixture(now=Date.now){
 let n=0,fail=false;
 const random=()=>(++n).toString(16).padStart(32,'0');
 const api=betaProgram(random);
 const account='e'.repeat(64),owner=api.fresh();
 api.host(owner);api.submit(owner,'bug','Production only');
 const before=structuredClone(owner),records=new Map();
 const store=async(key,value)=>{
  assert.equal(key[0],'practice-v1');
  if(value){
   if(fail)throw Error('Quota');
   records.set(JSON.stringify(key),structuredClone(value))
  }
  return structuredClone(records.get(JSON.stringify(key)))
 };
 const sim=betaPlayground(api,random,store,{},now);
 await sim.start(account,owner,seeds);
 return {api,sim,account,owner,records,check:()=>assert.deepEqual(owner,before),fail:()=>{fail=true}}
}
test('owner rehearses both sides, including private notes, reading, closure and restoration',async()=>{
 const {sim,api,account,owner,check}=await fixture();
 assert.equal(sim.data.tickets.length,0);
 const [a,b]=sim.list();
 sim.select(a.id);assert.equal(api.trial(sim.data).arm,'A');
 await sim.change(s=>api.submit(s,'idea','Only A'));
 sim.select(b.id);assert.equal(api.trial(sim.data).arm,'B');assert.deepEqual(sim.data.tickets,[]);
 sim.select('manager');
 assert.equal(sim.data.tickets.length,1);assert.equal(sim.data.tickets[0].unread,true);
 const {member,ref}=sim.data.tickets[0];
 await sim.change(s=>api.reply(s,api.find(s,member,ref),'Only staff',true));
 await sim.change(s=>api.reply(s,api.find(s,member,ref),'Please retry'));
 sim.select(a.id);
 assert.equal(api.find(sim.data,member,ref).posts.at(-1).text,'Please retry');
 assert(!JSON.stringify(sim.data).includes('Only staff'));
 assert(!JSON.stringify(sim.data).includes('Production only'));
 await sim.change(s=>api.status(s,s.tickets[0],'closed'));
 sim.close();assert(!sim.active);
 await sim.start(account,owner,seeds);
 assert.equal(sim.id,'manager');assert.equal(sim.data.tickets[0].state,'closed');
 assert.equal(sim.data.tickets[0].notes[0].text,'Only staff');
 assert.equal(sim.data.out.length,0);
 for(const p of sim.list()){sim.select(p.id);assert.equal(sim.data.out.length,0)}
 check()
});
test('role, permission enforcement, viewer projection, edit and revocation',async()=>{
 const {sim,api}=await fixture();
 const id=await sim.save(preset),read=await sim.save({...preset,role:'observer',name:'Viewer'});
 sim.select(id);
 await assert.rejects(sim.save({...preset,ideas:true},id));
 await assert.rejects(sim.change(s=>api.submit(s,'idea','Forbidden')));
 await sim.change(s=>api.submit(s,'bug','Message'));
 await assert.rejects(sim.change(s=>api.status(s,s.tickets[0],'closed')));
 await assert.rejects(sim.change(s=>api.reply(s,s.tickets[0],'Secret',true)));
 sim.select(read);
 assert.deepEqual(Object.keys(sim.data.tickets[0]).sort(),['state','type']);
 await assert.rejects(sim.change(s=>api.submit(s,'bug','no')));
 sim.select('manager');
 await sim.save({...preset,ideas:true,resolve:true,arm:'A'},id);
 sim.select(id);assert.equal(api.trial(sim.data).arm,'A');
 await sim.change(s=>api.status(s,s.tickets[0],'closed'));
 await sim.change(s=>api.submit(s,'idea','Now allowed'));
 sim.select('manager');await sim.change(s=>api.leave(s,api.user(s,id)));
 sim.select(id);assert.equal(sim.data.role,'left');
 await assert.rejects(sim.change(s=>api.submit(s,'help','Denied')))
});
test('invitation, consent, trials, audience, opt out and rollback stay local',async()=>{
 const {sim,api,check}=await fixture();
 const id=await sim.save({...preset,invitation:true});
 sim.select(id);assert.equal(sim.data.role,'offered');
 await assert.rejects(sim.change(s=>api.submit(s,'bug','Too early')));
 await sim.change(s=>api.join(s,true));
 const exp=api.trial(sim.data);assert.equal(exp.arm,'B');
 await sim.change(s=>api.measure(s,exp.run,false));
 await sim.change(s=>{api.submit(s,'bug','Local test');api.measure(s,exp.run,true)});
 sim.select('manager');
 const m=api.user(sim.data,id);
 assert(m.done&&m.seen);
 await sim.change(s=>api.dispatch(s,api.audience(s,s.tickets),'Team'));
 await sim.change(s=>api.experiment(s,'paused'));
 sim.select(id);assert.equal(api.trial(sim.data),null);assert.equal(sim.data.tickets[0].posts[1].text,'Team');
 sim.select('manager');await sim.change(s=>api.experiment(s,'running'));
 sim.select(id);assert.equal(api.trial(sim.data).arm,'B');
 await sim.change(s=>api.consent(s,false));assert.equal(api.trial(sim.data),null);
 sim.select('manager');await sim.change(s=>api.experiment(s,'ended'));
 assert.equal(sim.data.out.length,0);check()
});
test('only a program host starts practice, scoped per account and program, no stale or partial writes',async()=>{
 const {sim,api,owner,account,fail,check}=await fixture();
 await assert.rejects(sim.start(account,api.fresh(),seeds));
 const [a]=sim.list();
 await assert.rejects(sim.save({...preset,name:a.name}));
 assert.throws(()=>sim.select('root'));
 sim.select(a.id);
 const pending=sim.change(s=>api.submit(s,'bug','Account one'));sim.close();
 assert.equal(await pending,false);
 await sim.start('local',owner,seeds);assert.deepEqual(sim.data.tickets,[]);
 const other=api.fresh();api.host(other);
 await sim.start(account,other,seeds);assert.deepEqual(sim.data.tickets,[]);
 fail();await assert.rejects(sim.change(s=>api.submit(s,'bug','No space')));
 assert.deepEqual(sim.data.tickets,[]);check()
});
const access=new Function(source('access')+'\nreturn genieProfileAccess')();
test('development exposes Beta setup without granting management, ordinary users keep four tabs',()=>{
 for(const development of [false,true]){
  const a=access({role:'none',development});
  assert.equal(a.can('beta'),development);assert(!a.can('manage'));assert(!a.can('report'));
  assert.equal(a.tabs.at(-1),'calls');
  assert.equal(a.tabs.length,development?5:4)
 }
 assert.deepEqual(access({role:'tester'}).tabs,['chat','wishes','projects','beta','calls']);
 assert.deepEqual(access({role:'owner',grants:{calls:false,projects:false}}).tabs,['chat','wishes','beta']);
 assert.equal(access({role:'member',practice:true,development:true}).can('beta'),false);
 assert.equal(access({role:'observer',practice:true,grants:{send:true}}).can('send'),false)
});
test('area and command checks agree for every tab combination',()=>{
 for(const role of ['observer','tester','member','owner'])for(let bits=0;bits<256;bits++){
  const flags=['agents','send','projects','plan','wishes','wish','calls','dial'];
  const grants=Object.fromEntries(flags.map((k,i)=>[k,!!(bits&(1<<i))]));
  const p=access({role,practice:true,grants});
  for(const [area,op] of [['projects','plan'],['wishes','wish'],['calls','dial']]){
   assert.equal(p.tabs.includes(area),grants[area]);
   assert.equal(p.can(op),role!=='observer'&&grants[area]&&grants[op])
  }
  assert.equal(p.can('send'),role!=='observer'&&grants.send);
  assert.equal(p.can('manage'),role==='owner');assert.equal(p.can('unregistered'),false);
  assert.equal(p.tabs[0],'chat')
 }
});
test('workspace actions use the active profile only, survive restart and cannot reach real contacts',async()=>{
 const {sim,api,account,owner,check}=await fixture();
 const [a,b]=sim.list();sim.select(a.id);assert.equal(sim.access().variant,'A');
 await sim.perform(a.id,'send',{contact:'maya',text:'Only A'});
 await assert.rejects(sim.perform(a.id,'send',{contact:account,text:'no'}));
 await sim.perform(a.id,'call',{contact:'daniel'});
 await sim.perform(a.id,'wish',{text:'Wish'});await sim.perform(a.id,'complete',{index:0});
 await sim.perform(a.id,'project',{text:'Trip'});await sim.perform(a.id,'task',{index:0,text:'Pack'});
 await sim.perform(a.id,'check',{index:0,item:0});
 sim.select(b.id);assert.equal(sim.access().variant,'B');
 await assert.rejects(sim.perform(a.id,'send',{contact:'maya',text:'old action'}));
 assert.deepEqual(sim.workspace(),{messages:[],calls:[],projects:[],wishes:[]});
 sim.select('manager');assert.equal(sim.data.tickets.length,0);assert.equal(sim.data.out.length,0);
 await sim.change(s=>api.experiment(s,'paused'));
 sim.select(b.id);assert(!sim.access().quick);
 sim.select('manager');await sim.change(s=>api.experiment(s,'running'));
 sim.close();await sim.start(account,owner,seeds);sim.select(a.id);
 const own=sim.workspace();assert.equal(own.messages[0].text,'Only A');assert.equal(own.calls.length,1);
 assert(own.wishes[0].done);assert.equal(own.projects[0].items[0][1],1);check()
});
test('read-only, non-member, revoked features and denied dispatch including deep actions',async()=>{
 const {sim,api,check}=await fixture();
 const guest=await sim.save({...preset,role:'member',name:'Guest',grants:{wishes:false,agents:false,calls:false}});
 const read=await sim.save({...preset,role:'observer',name:'Viewer'});
 sim.select(guest);assert(!sim.access().can('beta'));
 await assert.rejects(sim.change(s=>api.host(s)));
 await assert.rejects(sim.perform(guest,'send',{contact:'genie',text:'No'}));
 await assert.rejects(sim.perform(guest,'wish',{text:'No'}));
 await assert.rejects(sim.perform(guest,'call',{contact:'maya'}));
 await sim.perform(guest,'project',{text:'project'});
 sim.select('manager');await sim.save({...preset,name:'Guest',role:'member',grants:{projects:false}},guest);
 sim.select(guest);assert.deepEqual(sim.workspace().projects,[]);
 await assert.rejects(sim.perform(guest,'task',{index:0,text:'No'}));
 sim.select(read);
 for(const action of ['project','task','check','wish','complete','call','send','grant','read']){
  await assert.rejects(sim.perform(read,action,{contact:'maya',index:0,text:'Denied'}))
 }
 check()
});
test('exit opens a recoverable inbox with the latest ticket and the other side of its reply',async()=>{
 const {sim,api,owner,account,check}=await fixture();
 const [maya,noam]=sim.list();
 sim.select(maya.id);
 await sim.change(s=>api.submit(s,'help','First report'));
 sim.close();
 const summary=await sim.overview(account,owner);
 assert.equal(summary.unread,1);
 assert.equal(summary.latest.id,maya.id);
 assert.equal(summary.latest.name,maya.name);
 assert.equal(summary.latest.preview,'First report');
 assert(!JSON.stringify(summary).includes('Production only'));
 assert.equal(await sim.overview('different-account',owner),null);
 const another=api.fresh();api.host(another);
 assert.equal(await sim.overview(account,another),null);
 await sim.start(account,owner,seeds);
 const {m,r}=summary.latest;
 await sim.change(s=>{const t=api.find(s,m,r);t.unread=false;api.reply(s,t,'Staff only',true);api.reply(s,t,'Please retry')});
 sim.close();
 const after=await sim.overview(account,owner);
 assert.equal(after.unread,0);
 assert.equal(after.latest.r,r);
 assert(after.latest.team&&after.latest.waiting);
 assert.equal(after.latest.preview,'Please retry');
 assert(!JSON.stringify(after).includes('Staff only'));
 await sim.start(account,owner,seeds);sim.select(noam.id);
 assert.equal(api.find(sim.data,m,r),undefined);
 await assert.rejects(sim.overview(account,api.fresh()));
 assert.equal(await sim.overview(account,owner),null);
 sim.select(after.latest.id);
 assert.equal(api.find(sim.data,m,r).posts.at(-1).text,'Please retry');
 check()
});
test('ordinary practice conversations remain local and are recoverable without a message preview',async()=>{
 const {sim,owner,account,records,check}=await fixture();
 const [maya]=sim.list();
 sim.select(maya.id);
 await sim.perform(maya.id,'send',{contact:'daniel',text:'Just chatting'});
 sim.close();
 const before=structuredClone(records);
 const summary=await sim.overview(account,owner);
 assert.equal(summary.unread,0);
 assert.equal(summary.local.contact,'daniel');
 assert.equal(summary.local.id,maya.id);
 assert(!JSON.stringify(summary).includes('Just chatting'));
 assert.deepEqual(records,before);
 await sim.start(account,owner,seeds);sim.select(summary.local.id);
 assert.equal(sim.workspace().messages[0].text,'Just chatting');
 check()
});
test('one-hour contributor gets one snapshot, no later posts, no notes, no send and no stale grants',async()=>{
 let now=40000;
 const {sim,api,check}=await fixture(()=>now);
 const [maya,noam]=sim.list();
 const helper=await sim.save({...preset,name:'Reviewer',role:'helper'});
 sim.select(maya.id);await sim.change(s=>api.submit(s,'help','My report'));
 sim.select(noam.id);await sim.change(s=>api.submit(s,'bug','Other tester'));
 sim.select('manager');
 const {member,ref}=sim.data.tickets.find(t=>t.posts[0].text==='My report');
 const ticket=s=>api.find(s,member,ref);
 await sim.change(s=>api.reply(s,ticket(s),'Internal',true));
 await assert.rejects(sim.assign(member,ref,noam.id));
 await sim.assign(member,ref,helper);
 await sim.change(s=>api.reply(s,ticket(s),'Subsequent message'));
 sim.select(helper);
 const view=sim.data,grant=view.tickets[0].grant;
 assert.equal(view.tickets.length,1);
 assert.equal(view.tickets[0].posts[0].text,'My report');
 for(const key of [member,ref,'Internal','Other tester','Subsequent message'])assert(!JSON.stringify(view).includes(key));
 assert(!sim.access().can('send'));assert(!sim.access().can('report'));assert(sim.access().can('beta'));
 await assert.rejects(sim.change(s=>api.submit(s,'help','Blocked')));
 await assert.rejects(sim.perform(helper,'send',{contact:'maya',text:'Blocked'}));
 await assert.rejects(sim.assign(member,ref,null));
 await sim.propose(grant,'Suggested response');
 sim.select(maya.id);assert(!JSON.stringify(sim.data).includes('Suggested response'));
 assert.equal(ticket(sim.data).posts.length,2);
 sim.select('manager');assert.equal(ticket(sim.data).delegation.proposal,'Suggested response');
 await sim.assign(member,ref,null);sim.select(helper);
 assert.equal(sim.data.tickets.length,0);await assert.rejects(sim.propose(grant,'Revoked'));
 sim.select('manager');await sim.assign(member,ref,helper);sim.select(helper);
 const next=sim.data.tickets[0].grant;assert.notEqual(next,grant);
 await assert.rejects(sim.propose(grant,'Wrong grant'));
 now+=3600000;assert.equal(sim.data.tickets.length,0);await assert.rejects(sim.propose(next,'Expired'));
 sim.select('manager');await sim.assign(member,ref,helper);
 await sim.change(s=>api.status(s,ticket(s),'closed'));
 assert(!ticket(sim.data).delegation);sim.select(helper);assert.equal(sim.data.tickets.length,0);check()
});
