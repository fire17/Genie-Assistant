const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm'),fs=require('node:fs');
test('group confirmation shows all names and IDs and sends only upon explicit approval',async()=>{
 let dialog,last;
 const ops=[],members=Array.from({length:258},(_,i)=>({jid:(100+i)+'@s.whatsapp.net',name:'Member '+i}));
 members.push({jid:'999@lid',name:'Last person'});
 const window={addEventListener(){},waReply(id,s){last=JSON.parse(s)}};
 const element=()=>({children:[],style:{},setAttribute(){},remove(){},append(...x){this.children.push(...x)},
  showModal(){dialog=this},close(action){this.returnValue=action;this.onclose()}});
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:element(),body:element(),createElement:element},sessionStorage:{setItem(){}},setInterval(){},
  fetch:async(_,data)=>{
   const r=JSON.parse(data.body);ops.push(r);
   return {ok:true,json:async()=>r.op==='describeGroup'?{id:r.id,text:'Weekend',members}:{created:true}}
  }
 });
 const create=()=>window.GenieWhatsApp.request(1,JSON.stringify({op:'createGroup',id:'fixture',text:'Wrong'}));
 let pending=create();await new Promise(resolve=>setImmediate(resolve));
 const body=dialog.children[1];
 assert.match(body.style.cssText,/overflow:auto/);
 assert.equal(body.children.length,members.length+1);
 assert.match(body.children[0].textContent,/Weekend/);
 assert.match(body.children.at(-1).textContent,/Last person\nWhatsApp ID · 999/);
 dialog.children.at(-1).children[0].onclick();await pending;
 assert.equal(last.error,'cancelled');assert.deepEqual(ops.map(r=>r.op),['describeGroup']);
 pending=create();await new Promise(resolve=>setImmediate(resolve));
 dialog.children.at(-1).children[1].onclick();await pending;
 assert.deepEqual(ops.at(-1),{op:'createGroup',id:'fixture',phase:'confirmed'});assert.equal(last.created,true)
});
