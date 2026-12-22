const test=require('node:test'),assert=require('node:assert/strict');
const create=require('./engine');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const row=(id,text,day='Thursday',at=1)=>({id:String(id),text,day,at});
test('bounded agent capability, independent sessions, local updates, correction and revocation',()=>{
 const s=create({limit:8}),other=create();
 const first=row(1,'Which beach?'),second=row(2,'The north beach.'),end=row(3,'Meet at 16:30','Friday',1234);
 const rev=s.sync([first,second,end]),old=s.view().groups[0];
 assert.equal(s.sync([first,second,end]),rev);
 assert.equal(s.tool.invoke({level:'chapters'}).items.length,2);
 assert.deepEqual(s.tool.invoke({level:'moments',id:'1'}).items[0].sources,['1','2']);
 assert.deepEqual(Object.keys(s.tool).sort(),['invoke','schema']);
 assert.equal(other.tool.invoke({level:'source',id:'2'}).items.length,0);
 assert.throws(()=>s.tool.invoke({level:'execute'}));
 s.update({upsert:[{...end,text:'Confirmed at 18:30'}]});
 assert.equal(s.view().groups[0],old);
 assert(s.tool.invoke({level:'topics',revision:rev}).stale);
 assert(s.tool.invoke({level:'topics'}).items.every(x=>!x.title.includes('16:30')));
 s.update({remove:['3']});assert.deepEqual(s.tool.invoke({level:'source',id:'3'}).items,[]);
 assert.throws(()=>s.sync([first,first]));assert.equal(s.view().groups[0],old);
 for(let i=10;i<=1000;i+=1)s.update({upsert:[row(i,'שלום '+i)]});
 assert.equal(s.view().groups.flatMap(g=>g.rows).length,8);
 assert.throws(()=>s.sync(Array(12).fill(first)));
 s.revoke();assert.throws(()=>s.tool.invoke({level:'topics'}));other.revoke()
});
test('a topic can recur across chapters, and an answered question is replaced locally',()=>{
 const s=create();
 s.sync([row(1,'ניפגש ב־17:00'),row(2,'בחוף הצוק','Friday'),row(3,'דחינו לשעה 17:30','Friday',4000000),
  row(4,'למי יש צידנית? 🧊','Friday',8000000)]);
 assert.equal(s.view().lanes[0].length,2);assert(s.view().groups.at(-1).question);
 s.update({upsert:[row(5,'מצאתי צידנית','Friday',8100000),row(6,'עדכון קטן אחרי שדיברנו בטלפון, קבענו סופית ב־18:00','Friday',8300000)]});
 assert(!s.view().groups.at(-2).question);
 assert.equal(s.view().groups.at(-1).title,'קבענו סופית ב־18:00');s.revoke()
});
test('no implicit consent, coalescing, untrusted attribution, late output, bounded incremental model work',async()=>{
 const calls=[];let ok=false,changed=0;
 const s=create({allow:()=>ok,refine:(b,{signal})=>new Promise(done=>calls.push({b,signal,done})),onChange:()=>changed++});
 s.sync([row(1,'test')]);await wait(280);assert.equal(calls.length,0);
 ok=true;s.update({upsert:[row(2,'reply')]});s.update({upsert:[row(3,'price?','Fri')]});
 await wait(295);assert.equal(calls.length,1);
 s.update({upsert:[row(3,'budget?','Fri')]});assert(calls[0].signal.aborted);
 calls[0].done([{id:'1',source:'1',title:'stale'}]);await wait(290);
 assert.equal(changed,0);
 calls[1].done([{id:'1',source:'2',title:'Recap'},{id:'3',source:'1',title:'bad evidence'}]);
 await wait(30);assert.equal(changed,1);assert.equal(s.view().groups[0].title,'Recap');assert(!s.view().groups[1].refined);
 s.update({upsert:[row(3,'new budget?','Fri')]});await wait(290);
 assert.deepEqual(calls[2].b.map(x=>x.id),['3']);
 ok=false;calls[2].done([{id:'3',source:'3',title:'forbidden'}]);
 await wait(30);assert.equal(changed,1);s.revoke()
});
