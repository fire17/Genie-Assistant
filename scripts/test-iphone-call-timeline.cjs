// Installed shell and real thread renderer, isolated WhatsApp worker.
const {routeApp}=require('./test-iphone-chats.cjs');
const {webkit,chromium}=require('playwright-core');
const assert=require('node:assert/strict');
async function test(b,rtl){
 const p=await b.newPage({viewport:{width:rtl?320:402,height:760},locale:rtl?'he-IL':'en-US',isMobile:true,hasTouch:true,
  serviceWorkers:'block',reducedMotion:'reduce',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(6500);
 await routeApp(p);await p.routeWebSocket('**/*',s=>s.close());
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.wa.session.v1','1');
  const a='11111111111@s.whatsapp.net',b='22222222222@s.whatsapp.net';
  const at=(day,hour,second=0)=>new Date(2026,10,day,hour,0,second).getTime();
  const post=(id,text,at,kind='text')=>({id,text,at,kind,mine:false,textRev:'c'.repeat(64)});
  const msg=post('last','Morning message',at(18,11));
  const other=post('two','Different conversation',at(18,10));
  const call=(at,direction,seconds=0,video=false)=>({jid:a,at,direction,seconds,video});
  const evening=call(at(18,19),'outgoing',77);
  const f=window.fixture={rev:1,ops:[],posts:[msg],calls:[evening,evening,{...evening,jid:b,seconds:222}]};
  f.expand=()=>{
   f.posts.push(post('failed','Failed voice call',at(18,10),'notice'),
    post('typed','Missed voice call',at(18,9)),post('notice','Missed voice call',at(18,8),'notice'));
   f.calls.push(call(at(18,9),'missed'),call(at(18,8,1),'missed'),
    call(at(18,14),'outgoing'),call(at(18,14,4),'outgoing'),call(at(18,10),'outgoing'),call(at(17,21),'declined',0,true));
   f.expanded=true
  };
  window.Worker=class{
   postMessage({id,request}){
    const r=JSON.parse(request);
    f.ops.push(r);
    let result={};
    if(r.op==='state')result={phase:'online',linked:true,account:'a'.repeat(64),rev:f.rev};
    if(r.op==='list')result={chats:[{jid:a,name:'Test One',...msg},{jid:b,name:'Test Two',...other}]};
    if(r.op==='thread')result=r.jid===a?{
     messages:r.phase==='page'?f.posts.slice(1):f.posts,more:!f.expanded
    }:{messages:[other]};
    if(r.op==='calls'){
     const offset=r.offset||0;
     result=r.jid===a?{calls:f.calls.slice(offset,offset+4),more:f.calls.length>offset+4}:{calls:[]}
    }
    const send=()=>this.onmessage({data:{id,response:JSON.stringify(result)}});
    if(f.pause&&r.op==='calls'&&r.jid===a)f.release=send;else queueMicrotask(send)
   }
   terminate(){}
  }
 });
 try{
  await p.goto('https://test.invalid/'+(rtl?'iphone/app.html':''));
  const open=name=>p.locator('#chatRows .contact').filter({hasText:name}).first().tap();
  const rows=p.locator('#history .iosLogCall');
  const back=()=>p.locator('#leaveRoom').tap();
  const order=()=>p.locator('#history > .post,#history > .iosLogCall').evaluateAll(nodes=>nodes.map(n=>n.dataset.waId||n.classList[1]));
  await open('Test One');
  await rows.first().waitFor();
  assert.deepEqual(await order(),['last','outgoing']);
  assert.match(await rows.first().innerText(),/1:17/);
  assert.equal(await p.locator('#history .day:not(.waUnread)').count(),1);
  await p.evaluate(()=>window.fixture.expand());
  await p.locator('#history .waLocalPage').tap();
  await p.waitForFunction(()=>document.querySelectorAll('#history .iosLogCall').length===5);
  assert.deepEqual(await order(),['declined','notice','typed','missed','failed','last','outgoing','outgoing','outgoing']);
  assert.equal(await p.locator('#history .day:not(.waUnread)').count(),2);
  assert.equal(await rows.filter({hasText:rtl?'לא נרשם חיבור':'No connection recorded'}).count(),2);
  assert((await p.locator('[data-wa-id=failed]').innerText()).includes(rtl?'נכשלה':'Failed'));
  assert.equal(await rows.filter({hasText:rtl?'שיחת וידאו':'Video call'}).count(),1);
  assert(await rows.evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));
  assert(await p.evaluate(()=>window.fixture.ops.some(r=>r.op==='calls'&&r.offset===4)));
  await p.evaluate(()=>{window.fixture.calls[0].seconds=92;window.fixture.rev++});
  await rows.filter({hasText:'1:32'}).waitFor();
  assert.equal(await rows.count(),5);
  if(process.env.GENIE_TEST_ART)await p.screenshot({path:process.env.GENIE_TEST_ART+'/calls-'+rtl+'.png'});
  await back();await p.evaluate(()=>window.fixture.pause=true);await open('Test One');
  await p.waitForFunction(()=>!!window.fixture.release);
  await back();await open('Test Two');await p.locator('#history [data-wa-id=two]').waitFor();
  await p.evaluate(()=>window.fixture.release());
  await p.waitForTimeout(100);
  assert.deepEqual(await order(),['two']);
  assert(!await p.evaluate(()=>window.fixture.ops.some(r=>['dial','send','answer','reject'].includes(r.op))));
  assert.deepEqual(errors,[])
 }catch(e){
  console.log('timeline',await p.locator('#history').innerText(),errors,await p.evaluate(()=>window.fixture.ops.map(op=>op.op).slice(-15)));throw e
 }finally{await p.close()}
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{for(const rtl of [false,true])await test(b,rtl)}finally{await b.close()}
 console.log('iPhone WhatsApp chat and call log passed in both directions')
})().catch(e=>{console.error(e);process.exitCode=1})
