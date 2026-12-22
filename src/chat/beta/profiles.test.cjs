const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8');
const {betaProgram,betaPlayground}=new Function(source('program')+'\n'+source('profiles')+'\nreturn {betaProgram,betaPlayground}')();
const seeds=['מאיה','Noam'];
const preset={name:'New tester',role:'tester',arm:'B',ideas:false,resolve:false};
async function fixture(){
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
 const sim=betaPlayground(api,random,store);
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
