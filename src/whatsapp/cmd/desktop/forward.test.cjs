const test=require('node:test'),assert=require('node:assert/strict'),fixture=require('./desktop-fixture.cjs');
const jid='201@g.us',items=[{item:'text',caption:'First'},{item:'photo',caption:'Sunset'},{item:'voice message'}];
for(const mixed of [false,true]){
 test('forward '+(mixed?'a selection':'media')+' binds ordered revisions, recipient and a single host ticket',async()=>{
  const {ops,send,tap,denied,prompts}=fixture(r=>r.op==='reviewForward'?{id:'ticket',jid,name:'Circle',items}:{cached:true});
  const data={op:'forwardMedia',jid,before:'100@lid',...(mixed?{forwardItems:items.map((_,i)=>({id:String(i),revision:'token'}))}:{id:'msg',revision:'old'})};
  await denied({...data,phase:'confirmed'});
  tap(data);await denied(mixed?{...data,forwardItems:[...data.forwardItems].reverse()}:{...data,revision:'other'});
  tap(data);await denied({...data,jid:'wrong'});
  assert.deepEqual(ops,[]);
  tap(data);assert.deepEqual(await send(data),{cached:true});await denied(data);
  assert.deepEqual(ops,[{...data,op:'reviewForward'},{op:'forwardMedia',id:'ticket',phase:'confirmed'}]);
  assert.deepEqual(prompts,[])
 })
}
