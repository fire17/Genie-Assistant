const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('new local sticker needs desktop approval for the selected destination', async()=>{
 const ops=[];
 let yes=false,question,last;
 const window={addEventListener(){},waReply(id,data){last=JSON.parse(data)}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:{append(){}},createElement:()=>({})},sessionStorage:{setItem(){}},setInterval(){},
  confirm(q){question=q;return yes},
  fetch:async(_,init)=>{ops.push(JSON.parse(init.body));return {ok:true,json:async()=>({cached:true})}}
 });
 const request={op:'sendMadeSticker',jid:'201@g.us',name:'Circle',sticker:'example',text:'reply-id'};
 const send=()=>window.GenieWhatsApp.request(1,JSON.stringify({...request,phase:'confirmed'}));
 await send();
 assert.equal(last.error,'cancelled');assert.deepEqual(ops,[]);
 assert.match(question,/201@g.us\nCircle/);
 yes=true;await send();
 assert.deepEqual(ops,[{...request,phase:'confirmed'}]);
 assert.equal(last.cached,true)
});
