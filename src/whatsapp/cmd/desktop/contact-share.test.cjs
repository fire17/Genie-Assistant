const test=require('node:test'),assert=require('node:assert/strict'),fixture=require('./desktop-fixture.cjs');
const jid='333@g.us',contact={op:'sendContact',jid,id:'15550100123@s.whatsapp.net',text:'Sam'};
const pin={op:'sendPlace',jid,place:{lat:0.01234567891,lon:-1.9999,name:'Sample',address:'Test address'}};
const review={id:'ticket',jid,recipient:'Team',name:'Sam',phone:'+15550100123',coordinates:'0.01234567891, -1.9999'};
for(const [data,op] of [[contact,'reviewContact'],[pin,'reviewPlace']]){
 test(data.op+' uses the reviewed recipient, exact payload and one ticket without a second prompt',async()=>{
  const {tap,send,ops,denied,prompts}=fixture(r=>r.op===op?review:{cached:true});
  await denied({...data,phase:'confirmed'});
  tap(data);await denied({...data,jid:'wrong'});
  tap(data);await denied(data===pin?{...pin,place:{...pin.place,lon:1}}:{...data,text:'Other'});
  assert.deepEqual(ops,[]);
  tap(data);assert.deepEqual(await send(data),{cached:true});
  await denied(data);
  assert.deepEqual(ops,[{...data,op},{op:data.op,id:'ticket',phase:'confirmed'}]);
  assert.deepEqual(prompts,[])
 })
}
test('a different reviewed name or phone cannot be substituted',async()=>{
 for(const changed of [{name:'Other'},{phone:'+1500'},{jid:'other'}]){
  const {click,ops}=fixture(()=>({...review,...changed}));
  assert.equal((await click(contact)).error,'changed');assert.equal(ops.length,1)
 }
});
test('dismissing the place editor during review cancels its ticket',async()=>{
 const {tap,send,ops}=fixture(()=>{control.isConnected=false;return review});
 const control=tap(pin);
 assert.deepEqual(await send(pin),{error:'cancelled'});
 assert.deepEqual(ops.map(o=>o.op),['reviewPlace','cancelPlace'])
});
