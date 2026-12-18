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
test('mixed selection review shows the exact ordered text and media, then consumes one ticket',async()=>{
 let dialog,last;
 const ops=[],items=[{item:'text',caption:'First'},{item:'photo',caption:'Sunset'},{item:'voice message',caption:''}];
 const window={addEventListener(){},waReply(id,s){last=JSON.parse(s)}};
 const element=()=>({children:[],style:{},setAttribute(){},remove(){},append(...x){this.children.push(...x)},
  showModal(){dialog=this},close(action){this.returnValue=action;this.onclose()}});
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:element(),body:element(),createElement:element},sessionStorage:{setItem(){}},setInterval(){},
  fetch:async(_,data)=>{
   const r=JSON.parse(data.body);ops.push(r);
   return {ok:true,json:async()=>r.op==='reviewForward'?{id:'batch',jid:'111@lid',name:'Sam',items}:{sent:3,cached:true}}
  }
 });
 const send=()=>window.GenieWhatsApp.request(1,JSON.stringify({op:'forwardMedia',before:'other',jid:'111@lid',forwardItems:items.map((_,i)=>({id:String(i),revision:'token'}))}));
 let pending=send();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(dialog.children[1].children.map(c=>c.textContent),['111@lid\nSam','1. text\nFirst','2. photo\nSunset','3. voice message']);
 dialog.children.at(-1).children[0].onclick();await pending;
 assert.equal(last.error,'cancelled');assert.equal(ops.length,1);
 pending=send();await new Promise(resolve=>setImmediate(resolve));
 dialog.children.at(-1).children[1].onclick();await pending;
 assert.deepEqual(ops.at(-1),{op:'forwardMedia',id:'batch',phase:'confirmed'});assert.equal(last.sent,3)
});
