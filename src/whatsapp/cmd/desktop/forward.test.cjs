const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('forward uses the host-reviewed person and a one-time ticket only', async()=>{
 const ops=[];
 let yes=false,question,last;
 const window={addEventListener(){},waReply(id,data){last=JSON.parse(data)}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:{append(){}},createElement:()=>({})},sessionStorage:{setItem(){}},setInterval(){},
  confirm(q){question=q;return yes},
  fetch:async(_,init)=>{
   const r=JSON.parse(init.body);ops.push(r);
   return {ok:true,json:async()=>r.op==='reviewForward'?{id:'ticket',jid:'201@g.us',name:'Circle',item:'photo',caption:'Sunset'}:{cached:true}}
  }
 });
 const send=()=>window.GenieWhatsApp.request(1,JSON.stringify({op:'forwardMedia',before:'100@lid',id:'msg',revision:'old',jid:'201@g.us',name:'wrong',text:'wrong',phase:'confirmed'}));
 await send();
 assert.equal(last.error,'cancelled');
 assert.deepEqual(ops,[{op:'reviewForward',before:'100@lid',id:'msg',revision:'old',jid:'201@g.us'}]);
 assert.match(question,/201@g.us\nCircle\n\nphoto\nSunset/);
 assert(!question.includes('wrong'));
 yes=true;await send();
 assert.deepEqual(ops.at(-1),{op:'forwardMedia',id:'ticket',phase:'confirmed'});
 assert.equal(last.cached,true)
});
