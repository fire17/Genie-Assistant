const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');

test('an active, trusted button click can only send its own reply once',async()=>{
 const sent=[],choice={op:'quickReply',jid:'100@g.us',id:'message',offset:1,revision:'a'.repeat(64)};
 let capture,response,focused=true;
 const window={addEventListener(name,fn,early){if(name==='click'&&early)capture=fn},
  waReply(id,data){response=JSON.parse(data)}};
 const document={hasFocus:()=>focused,hidden:false,head:{append(){}},createElement(){return {}}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,document,location:{hash:'#'+'f'.repeat(64)},history:{replaceState(){}},
  sessionStorage:{setItem(){}},setInterval(){},setTimeout,
  async fetch(path,data){sent.push(JSON.parse(data.body));return {ok:true,json:async()=>({cached:true})}}
 });
 const button={dataset:{waAnswer:'1'},parentElement:{dataset:{revision:choice.revision}},
  closest:()=>({chatPost:{jid:choice.jid},dataset:{waId:choice.id}})};
 const tap=(isTrusted=true,eventPhase=1,target=button)=>capture({isTrusted,eventPhase,target:{closest:()=>target}});
 async function submit(fields={},base=choice){
  response=null;
  await window.GenieWhatsApp.request(1,JSON.stringify({...base,...fields}));
  return response
 }
 const denied={error:'cancelled'};
 assert.deepEqual(await submit(),denied);
 tap(false);assert.deepEqual(await submit(),denied);
 tap(true,0);assert.deepEqual(await submit(),denied);
 focused=false;tap();assert.deepEqual(await submit(),denied);focused=true;
 document.hidden=true;tap();assert.deepEqual(await submit(),denied);document.hidden=false;
 for(const fields of [{offset:0},{offset:undefined},{id:'other'},{jid:'300@g.us'},{revision:'b'.repeat(64)},{text:'forged'}]){
  tap();assert.deepEqual(await submit(fields),denied);
  assert.deepEqual(await submit(),denied)
 }
 assert.deepEqual(sent,[]);
 tap();assert.deepEqual(await submit(),{cached:true});
 assert.deepEqual(await submit(),denied);
 const refresh={op:'refreshButtons',jid:choice.jid,id:choice.id};
 const more={dataset:{waRefresh:refresh.id,waChat:refresh.jid},closest:()=>null};
 tap();assert.deepEqual(await submit({},refresh),denied);
 tap(true,1,more);assert.deepEqual(await submit(),denied);
 tap(true,1,more);assert.deepEqual(await submit({id:'other'},refresh),denied);
 tap(true,1,more);assert.deepEqual(await submit({},refresh),{cached:true});
 assert.deepEqual(await submit({},refresh),denied);
 assert.deepEqual(sent,[choice,refresh])
})
