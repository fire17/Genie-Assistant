const test=require('node:test'),assert=require('node:assert/strict'),fixture=require('./desktop-fixture.cjs');
const tags=[{start:3,end:7,jid:'200@s.whatsapp.net'},{start:8,end:12,jid:'300@lid'}];
const msg={op:'sendMention',jid:'333@g.us',id:'target',tags,text:'Hi @Sam @אור'};
const review={id:'ticket',jid:msg.jid,recipient:'Team',members:[{name:'Sam',identity:'+200'},{name:'אור',identity:'WhatsApp ID · 300'}],text:'Hi @200 @300',quote:'Our plans',author:'100@lid'};
test('one Send tap binds exact group, identities, quote and text',async()=>{
 const {ops,send,tap,denied,prompts}=fixture(r=>r.op==='reviewMention'?review:{cached:true});
 await denied({...msg,phase:'confirmed'});
 for(const changed of [{tags:tags.slice(1)},{jid:'wrong'},{id:'wrong'},{text:'wrong'}]){
  tap(msg);await denied({...msg,...changed});await denied(msg)
 }
 assert.deepEqual(ops,[]);
 tap(msg);assert.deepEqual(await send({...msg,name:'Team'}),{cached:true});await denied(msg);
 assert.deepEqual(ops,[{...msg,op:'reviewMention'},{op:'sendMention',id:'ticket',phase:'confirmed'}]);
 assert.deepEqual(prompts,[])
});
test('a mention review cannot outlive its original foreground session',async()=>{
 const {click,ops,events,document}=fixture(()=>{document.hidden=true;events.visibilitychange();document.hidden=false;return review});
 assert.equal((await click(msg)).error,'cancelled');
 assert.deepEqual(ops.map(o=>o.op),['reviewMention','cancelMention'])
});
