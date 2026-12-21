const assert=require('node:assert/strict'),test=require('node:test'),fixture=require('./desktop-fixture.cjs');
test('group creation retains a branded approval for the full host-reviewed roster',async()=>{
 const members=Array.from({length:258},(_,i)=>({jid:(100+i)+'@s.whatsapp.net',name:'Member '+i}));
 members.push({jid:'999@lid',name:'Last person'});
 const {send,ops,prompts,window,document}=fixture(r=>r.op==='describeGroup'?{id:r.id,text:'Weekend',members}:{created:true});
 const create=()=>send({op:'createGroup',id:'fixture',text:'Wrong'});
 assert.deepEqual(await create(),{error:'cancelled'});
 assert.deepEqual(ops.map(r=>r.op),['describeGroup']);
 const {title,detail,action}=prompts[0];
 assert.equal(title,'Create WhatsApp group?');assert.equal(action,'Create');
 assert(detail.startsWith('Weekend'));assert(!detail.includes('Wrong'));
 for(const p of members)assert(detail.includes(p.name+'\n'));
 assert.match(detail,/Last person\nWhatsApp ID · 999/);
 document.getElementById=()=>({dir:'rtl'});
 window.genieConsent=({action})=>action==='יצירה';
 assert.equal((await create()).created,true);
 assert.deepEqual(ops.at(-1),{op:'createGroup',id:'fixture',phase:'confirmed'})
});
