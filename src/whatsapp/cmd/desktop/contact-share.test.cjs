const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('contact sharing reviews exact saved name, number and destination, never a raw card',async()=>{
 let dialog,last;
 const ops=[],review={id:'ticket',jid:'333@g.us',recipient:'Team',name:'Sam',phone:'+15550100123'};
 const window={addEventListener(){},waReply(id,s){last=JSON.parse(s)}};
 const element=()=>({children:[],style:{},setAttribute(){},remove(){},append(...x){this.children.push(...x)},
  showModal(){dialog=this},close(action){this.returnValue=action;this.onclose()}});
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:element(),body:element(),createElement:element},sessionStorage:{setItem(){}},setInterval(){},
  fetch:async(_,data)=>{
   const r=JSON.parse(data.body);ops.push(r);
   return {ok:true,json:async()=>r.op==='reviewContact'?review:{cached:true}}
  }
 });
 const share=()=>window.GenieWhatsApp.request(1,JSON.stringify({op:'sendContact',id:'15550100123@s.whatsapp.net',jid:'333@g.us',name:'unexpected',text:'Sam',phase:'confirmed'}));
 let pending=share();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(dialog.children[1].children.map(c=>c.textContent),['To\n333@g.us\nTeam','Contact to share\nSam\n+15550100123']);
 dialog.children.at(-1).children[0].onclick();await pending;
 assert.equal(last.error,'cancelled');assert.equal(ops.length,1);
 pending=share();await new Promise(resolve=>setImmediate(resolve));
 dialog.children.at(-1).children[1].onclick();await pending;
 assert.deepEqual(ops.at(-1),{op:'sendContact',id:'ticket',phase:'confirmed'});assert.equal(last.cached,true)
});
test('static place approval shows exact server coordinates and destroys a declined ticket',async()=>{
 let dialog,last;
 const ops=[],review={id:'pin',jid:'333@g.us',recipient:'Team',name:'Sample',coordinates:'0.01234567891, -1.9999',address:'Test address'};
 const window={addEventListener(){},waReply(id,s){last=JSON.parse(s)}};
 const element=()=>({children:[],style:{},setAttribute(){},remove(){},append(...x){this.children.push(...x)},
  showModal(){dialog=this},close(action){this.returnValue=action;this.onclose()}});
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:element(),body:element(),createElement:element},sessionStorage:{setItem(){}},setInterval(){},
  fetch:async(_,data)=>{
   const r=JSON.parse(data.body);ops.push(r);
   return {ok:true,json:async()=>r.op==='reviewPlace'?review:{cached:true}}
  }
 });
 const share=()=>window.GenieWhatsApp.request(1,JSON.stringify({op:'sendPlace',jid:'333@g.us',place:{lat:0.01234567891,lon:-1.9999,name:'Sample',address:'Test address'}}));
 let pending=share();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(dialog.children[1].children.map(c=>c.textContent),['To\n333@g.us\nTeam','Static location\n0.01234567891, -1.9999','Sample','Test address']);
 dialog.children.at(-1).children[0].onclick();await pending;
 assert.equal(last.error,'cancelled');assert.deepEqual(ops.map(o=>o.op),['reviewPlace','cancelPlace']);
 pending=share();await new Promise(resolve=>setImmediate(resolve));
 dialog.children.at(-1).children[1].onclick();await pending;
 assert.deepEqual(ops.at(-1),{op:'sendPlace',id:'pin',phase:'confirmed'});assert.equal(last.cached,true)
});
