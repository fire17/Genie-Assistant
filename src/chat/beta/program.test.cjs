const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8');
const {betaProgram,betaTransport}=new Function(source('program')+'\n'+source('transport')+'\nreturn {betaProgram,betaTransport}')();
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
function fixture(){
 let clock=1000,n=0;
 const api=betaProgram(()=>(++n).toString(16).padStart(32,'0'),()=>clock);
 const owner=api.fresh(),client=api.fresh();
 api.host(owner);api.invite(owner,b);api.scan(client,a);
 const pass=(from,to,sender)=>{
  const rows=from.out.splice(0).map(o=>({...o,seq:++n}));
  api.ingest(to,sender,rows);api.ingest(to,sender,rows);return rows
 };
 const enroll=opt=>{
  pass(owner,client,a);api.join(client,opt);pass(client,owner,b);pass(owner,client,a);
  assert(api.enrolled(client));assert.equal(owner.members[0].state,'active')
 };
 return {api,owner,client,pass,enroll,expire(){clock+=8*86400000}}
}
test('only the chosen link and current invitation admit a tester',()=>{
 const {api,owner,client,pass,expire}=fixture();
 api.ingest(client,c,[{...owner.out[0],seq:1}]);assert.equal(client.role,'scan');
 pass(owner,client,a);api.join(client,false);
 assert.equal(api.enrolled(client),false);
 assert.throws(()=>api.submit(client,'bug','test'));
 const invitation=owner.members[0];
 api.invite(owner,c);api.ingest(owner,c,[{...client.out[0],seq:3}]);assert.equal(invitation.state,'invited');
 expire();pass(client,owner,b);assert.equal(invitation.state,'invited');assert.equal(owner.out.some(o=>o.k==='accepted'),false)
});
test('retries, private notes, participant status, forged authors, scoped ticket refs',()=>{
 const {api,owner,client,pass,enroll}=fixture();enroll(false);
 const draft=api.submit(client,'bug','Example');
 const rows=pass(client,owner,b);assert.equal(owner.tickets.length,1);
 api.ingest(owner,b,[{...rows[0],seq:500}]);assert.equal(owner.tickets.length,1);
 const t=owner.tickets[0];api.reply(owner,t,'Do not send',true);assert.equal(owner.out.length,0);
 assert.throws(()=>api.reply(client,draft,'forbidden',true));
 assert.throws(()=>api.status(client,draft,'ready'));
 const fake={p:owner.program,m:t.member,k:'state',r:t.ref,value:'ready',role:'owner'};
 api.ingest(owner,b,[{...rows[0],seq:501,text:'Genie Lab v1 Beta\n'+JSON.stringify(fake)}]);assert.equal(t.state,'new');
 api.reply(owner,t,'Question');api.status(owner,t,'ready');pass(owner,client,a);
 assert.equal(draft.posts.at(-1).text,'Question');assert.equal(draft.state,'ready');assert.equal(draft.notes.length,0)
});
test('aggregate once per member, reject cancelled snapshot and new membership',()=>{
 const {api,owner,client,pass,enroll}=fixture();enroll(false);
 api.submit(client,'bug','test');api.submit(client,'idea','two');pass(client,owner,b);
 const audience=api.audience(owner,owner.tickets);assert.equal(audience.length,1);
 assert.equal(api.dispatch(owner,audience,'Update'),1);api.leave(owner,owner.members[0]);
 assert.deepEqual(owner.out.map(o=>o.k),['remove']);
 pass(owner,client,a);assert.equal(client.role,'left');assert.throws(()=>api.submit(client,'idea','later'));
 api.invite(owner,b);assert.equal(api.dispatch(owner,audience,'Stale selection'),0)
});
test('opt-in, allocation, real exposure, submission, expiry, pause and withdrawal',()=>{
 const {api,owner,client,pass,enroll,expire}=fixture();enroll(false);
 api.experiment(owner,'start');assert.equal(owner.out.length,0);
 api.consent(client,true);pass(client,owner,b);pass(owner,client,a);
 const {arm,run}=api.trial(client);assert(['A','B'].includes(arm));
 api.measure(client,run,true);assert.equal(client.out.length,0);
 for(const done of [false,false,true,true])api.measure(client,run,done);
 assert.deepEqual(client.out.map(o=>o.k),['seen','done']);pass(client,owner,b);assert(owner.members[0].done);
 api.experiment(owner,'paused');pass(owner,client,a);assert.equal(api.trial(client),null);
 api.experiment(owner,'running');pass(owner,client,a);assert.equal(api.trial(client).arm,arm);
 expire();assert.equal(api.trial(client),null);
 api.consent(client,false);pass(client,owner,b);assert(!owner.members[0].opt)
});
test('durable transmission: uncertain send retries identical id, account changes cancel',async()=>{
 const {api}=fixture(),saved=new Map(),sent=[];
 let paused=true,fail=false;
 const opts={store:async(k,v)=>{if(fail)throw Error('storage');if(v)saved.set(k,structuredClone(v));return structuredClone(saved.get(k))},
  contacts:()=>[{key:b}],changed(){},fail(){},paused:()=>paused,request:async(account,peer,q)=>{
   if(!q.id)return {reports:[]};
   assert(q.current());sent.push(q.id);return sent.length===1?{error:'offline'}:{ok:true}
  }};
 const tr=betaTransport(api,opts);tr.account(a);await tr.settled();
 await tr.change(api.host);await tr.change(s=>api.invite(s,b));
 assert.equal(saved.get(a).out.length,1);
 paused=false;await tr.pump();paused=true;assert.equal(tr.data.out.length,1);
 tr.account(c);await tr.settled();assert.equal(tr.data.role,'none');assert.equal(tr.data.out.length,0);
 tr.account(a);await tr.settled();paused=false;await tr.pump();paused=true;
 assert.equal(sent[1],sent[0]);assert.equal(saved.get(a).out.length,0);
 fail=true;assert.equal(await tr.change(s=>api.submit(s,'idea','x')),false);assert.equal(tr.data.tickets.length,0)
});
test('manager queue distinguishes opening from responding, supports private pins and searches only public posts',()=>{
 const {api,owner,client,pass,enroll}=fixture();enroll(true);
 const report=api.submit(client,'help','Hello');
 api.submit(client,'idea','חלום');
 pass(client,owner,b);
 const t=api.find(owner,report.member,report.ref);
 const review=f=>api.review(owner,f,()=> 'Maya');
 assert.equal(review({queue:'mine'}).length,2);
 t.unread=false;
 assert.equal(review({queue:'unread'}).length,1);
 assert.equal(review({queue:'mine'}).length,2);
 assert.equal(review({search:'maya',kind:'help'})[0],t);
 assert.equal(review({search:'חלום'}).length,1);
 assert.equal(review({search:'#'+t.ref})[0],t);
 api.pin(owner,t);assert.equal(review({})[0],t);
 api.reply(owner,t,'Internal only',true);
 assert.equal(review({search:'internal'}).length,0);
 api.reply(owner,t,'Can you try again?');pass(owner,client,a);
 assert.equal(review({queue:'mine'}).length,1);
 assert.equal(review({queue:'star',search:'TRY'})[0],t);
 assert.equal(report.pinned,undefined);
 assert.throws(()=>api.pin(client,report));
 api.status(owner,t,'ready');pass(owner,client,a);
 assert.equal(api.review(client,{queue:'mine'})[0],report);
 api.status(client,report,'closed');pass(client,owner,b);
 assert.equal(review({queue:'open'}).length,1);
 api.status(client,report,'working');pass(client,owner,b);
 assert.equal(review({queue:'mine'}).length,2);
 assert.deepEqual(t.changes.map(x=>x.state),['new','waiting','ready','closed','working']);
 assert.deepEqual(report.changes,t.changes);
 api.leave(owner,owner.members[0]);assert.equal(review({queue:'mine'}).length,0)
});
const betaReviewTools=new Function(source('program')+'\nreturn betaReviewTools')();
test('topics count people separately, exclude unrelated reports and keep organizer labels private',()=>{
 const {api,owner,client,pass,enroll}=fixture();enroll(false);
 const review=betaReviewTools(api,()=>3*86400000);
 api.submit(client,'bug','Voice dropped');api.submit(client,'idea','שיפור הקלטה');
 pass(client,owner,b);
 const [t,u]=owner.tickets;
 const groups=review.groups(owner,[t,u,t,client.tickets[0]],'area');
 assert.equal(groups.length,1);assert.equal(groups[0].key,'voice');
 assert.equal(groups[0].people.size,1);assert.equal(groups[0].items.length,2);assert.equal(groups[0].late,2);
 assert.throws(()=>review.groups(client,client.tickets,'area'));
 assert.throws(()=>review.classify(owner,t,'__proto__','Bad area'));
 assert.throws(()=>review.classify(client,client.tickets[0],'beta','Not allowed'));
 review.classify(owner,t,'beta','  Back to    inbox ');review.classify(owner,u,'','back to inbox');
 assert.equal(review.area(t),'beta');assert.equal(t.topic,'Back to inbox');
 assert.equal(review.groups(owner,[t,u],'topic').length,1);assert.equal(owner.out.length,0);
 api.reply(owner,t,'More details?');pass(owner,client,a);
 assert(!JSON.stringify(client).includes('Back to inbox'));
 review.classify(owner,t,'','');assert.equal(review.area(t),'voice');
 api.leave(owner,owner.members[0]);assert.equal(review.groups(owner,[u],'area')[0].late,0)
});
test('only a tester closing a ready fix verifies it and a repeat goes back to the team',()=>{
 const {api,owner,client,pass,enroll}=fixture();enroll(false);
 const review=betaReviewTools(api);
 api.submit(client,'bug','Please fix it');pass(client,owner,b);
 const [t]=owner.tickets,[mine]=client.tickets;
 const outcome=()=>review.groups(owner,[t],'outcome')[0].key;
 api.status(owner,t,'ready');pass(owner,client,a);assert.equal(outcome(),'ready');
 api.status(client,mine,'working');pass(client,owner,b);assert.equal(outcome(),'returned');
 api.status(owner,t,'ready');pass(owner,client,a);
 api.status(client,mine,'closed');pass(client,owner,b);assert.equal(outcome(),'verified');
 api.status(client,mine,'working');pass(client,owner,b);assert.equal(outcome(),'returned');
 api.status(owner,t,'ready');api.status(owner,t,'closed');assert.equal(outcome(),'closed');
 api.status(owner,t,'ready');api.reply(owner,t,'Another question');pass(owner,client,a);
 api.status(client,mine,'closed');pass(client,owner,b);assert.equal(outcome(),'closed')
});
