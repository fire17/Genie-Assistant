const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('mention confirmation reviews exact group, every identity, quote and wire text, ignoring supplied confirmation flags',async()=>{
 let dialog,last;
 const ops=[],review={id:'ticket',jid:'333@g.us',recipient:'Team',members:[{name:'Sam',identity:'+200'},{name:'אור',identity:'WhatsApp ID · 300'}],text:'Hi @200 @300',quote:'Our plans',author:'100@lid'};
 const window={addEventListener(){},waReply(id,s){last=JSON.parse(s)}};
 const element=()=>({children:[],style:{},setAttribute(){},remove(){},append(...x){this.children.push(...x)},
  showModal(){dialog=this},close(action){this.returnValue=action;this.onclose()}});
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:element(),body:element(),createElement:element},sessionStorage:{setItem(){}},setInterval(){},
  fetch:async(_,data)=>{
   const r=JSON.parse(data.body);ops.push(r);
   return {ok:true,json:async()=>r.op==='reviewMention'?review:{cached:true}}
  }
 });
 const tags=[{start:3,end:7,jid:'200@s.whatsapp.net'},{start:8,end:12,jid:'300@lid'}];
 const submit=()=>window.GenieWhatsApp.request(1,JSON.stringify({op:'sendMention',id:'target',jid:'333@g.us',name:'forged',tags,text:'Hi @Sam @אור',phase:'confirmed'}));
 let pending=submit();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(ops,[{op:'reviewMention',jid:review.jid,id:'target',text:'Hi @Sam @אור',tags}]);
 assert.deepEqual(dialog.children[1].children.map(c=>c.textContent),['To\n333@g.us\nTeam','Mentioned (2)','+200\n@Sam','WhatsApp ID · 300\n@אור','Reply to\n100@lid\nOur plans','Message as sent\nHi @200 @300']);
 dialog.children.at(-1).children[0].onclick();await pending;
 assert.deepEqual(ops.at(-1),{op:'cancelMention',id:'ticket'});assert.equal(last.error,'cancelled');
 pending=submit();await new Promise(resolve=>setImmediate(resolve));
 dialog.children.at(-1).children[1].onclick();await pending;
 assert.deepEqual(ops.at(-1),{op:'sendMention',id:'ticket',phase:'confirmed'});assert.equal(last.cached,true)
})
