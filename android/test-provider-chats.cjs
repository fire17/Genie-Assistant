// Packaged Android surface + the real phone transport. The synthetic paired
// host lives in this disposable browser context. No credentials or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');

const endpoint=String.raw`
 export default async function(){}
 export const IrohLink={async bind(){
  let accept;
  const rooms=new Map(),writes=[],providers=['codex','antigravity'].map(id=>({id,status:'ready',reason:''}));
  const data=window.fixture={writes,rooms,providers,pair(first=true){
   let claim='';
   if(first){
    const raw=atob(window.invite.slice(4).replace(/-/g,'+').replace(/_/g,'/'));
    claim=Array.from(raw.slice(32),c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
    window.invite=''
   }
   const queue=[];
   let ready;
   function push(m){
    const body=new TextEncoder().encode(JSON.stringify(m)),len=new Uint8Array(4);
    new DataView(len.buffer).setUint32(0,body.length);
    queue.push(len,body);ready?.();ready=null
   }
   push({kind:'hello',v:1,id:'1'.repeat(32),claim,watch:true,
    profile:{scope:'assistants',via:'provider',name:'Home computer',device:'Example Mac'}});
   data.notify=()=>push({kind:'changed'});
   data.drop=()=>{queue.push(new Uint8Array(4));ready?.()};
   data.reply=(key,text)=>{
    const row=rooms.get(key);
    row.pending=false;row.messages.at(-1).status='done';
    row.messages.push({id:crypto.randomUUID().replaceAll('-',''),text,provider:row.provider,mine:false,at:Date.now(),status:'done'});
    data.notify()
   };
   accept({remoteId:()=>'b'.repeat(64),async readExact(n){
    if(!queue.length)await new Promise(ok=>ready=ok);
    const bytes=queue.shift();if(bytes.length!==n)throw Error('size');return bytes
   },close(){},async write(bytes){
    const m=JSON.parse(new TextDecoder().decode(bytes.slice(4)));
    if(m.kind==='ping')return push({kind:'pong'});
    if(m.kind!=='feed')return;
    writes.push(m);
    const {id,op,params}=m,{room,provider,text}=params;
    const result=response=>push({kind:'result',id,response});
    if(op==='state')return result({providers,rooms:[...rooms.values()].map(({messages,...r})=>r)});
    const row=rooms.get(room);
    if(op==='thread'){
     if(data.delay===room){
      data.delay=null;
      data.release=()=>result({messages:[{id:'5'.repeat(32),text:'Stale answer',provider:'codex',at:1,mine:false,status:'done'}],pending:false});
      return
     }
     return result(row?{messages:row.messages,pending:row.pending}:{error:'unknown-room'})
    }
    if(op==='send'){
     if(data.holdSend){data.holdSend=false;await new Promise(done=>data.finishSend=done)}
     if(data.lose){data.lose=false;return result({error:'unknown'})}
     if(row?.pending)return result({error:'busy'});
     const r=row||{id:room,title:text.slice(0,60),messages:[]};
     Object.assign(r,{provider,at:Date.now(),pending:true});
     r.messages.push({id:params.id,text,provider,mine:true,at:r.at,status:'pending'});
     rooms.set(room,r);result({accepted:true})
    }else if(op==='cancel'&&row?.pending&&row.messages.at(-1).id===params.id){
     row.pending=false;row.messages.at(-1).status='cancelled';result({ok:true})
    }else if(op==='delete'){
     if(data.holdDelete){data.finishDelete=()=>{rooms.delete(room);result({ok:true})};return}
     rooms.delete(room);result({ok:true})
    }
    else return result({error:'invalid'});
    data.notify()
   }})
  }};
  return {nodeId:()=>'e'.repeat(64),accept:()=>new Promise(resolve=>accept=resolve),close(){accept?.(null)}}
 }}
`;
async function exercise(browser,file,dir){
 const page=await browser.newPage({viewport:dir==='rtl'?{width:360,height:740}:{width:411,height:915},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(6000);
 const errors=[],url='https://appassets.androidplatform.net/';
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  if(r.request().url()===url+'index.html')return r.fulfill({contentType:'text/html',path:file});
  if(r.request().url()===url+'irohman_web.js')return r.fulfill({contentType:'text/javascript',body:endpoint});
  return r.abort()
 });
 await page.addInitScript(()=>{
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
   shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},
   exportInvite(value,share){
    if(share!==false||!/^GC1-[a-zA-Z0-9_-]{64}$/.test(value))throw Error('Expected private host code');
    window.invite=value;return true
   }};
  window.GenieWhatsApp={request(id,raw){
   const {op}=JSON.parse(raw);
   if(op==='send')throw Error('Unexpected WhatsApp send');
   const reply={state:{phase:'online',linked:true,rev:1},list:{chats:[]}}[op]||{};
   queueMicrotask(()=>waReply(id,JSON.stringify(reply)))
  }}
 });
 const q=s=>page.locator(s),tap=s=>q(s).tap(),wait=s=>q(s).waitFor();
 const card=name=>'#agentPanel [data-provider="'+name+'"]';
 const history=text=>q('#providerHistory').getByText(text,{exact:false}).first().waitFor();
 const dragReply=async selector=>{
  const row=q('#providerHistory '+selector).last();
  await row.scrollIntoViewIfNeeded();
  const b=await row.locator('.bubble').boundingBox(),step=b.x+b.width/2<page.viewportSize().width/2?1:-1;
  const x=b.x+b.width/2,y=b.y+b.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+step*76,y,{steps:8});await page.mouse.up();
  await wait('#providerReply:not([hidden])')
 };
 const send=async(text,n)=>{
  await q('#providerDraft').fill(text);await tap('#providerSend:enabled');
  await page.waitForFunction(i=>fixture.writes.filter(m=>m.op==='send').length>=i,n);
  const frame=await page.evaluate(i=>fixture.writes.filter(m=>m.op==='send')[i-1],n);
  assert.equal(frame.confirmed,true);
  assert.deepEqual(Object.keys(frame.params).sort(),['id','provider','room','text']);
  assert.match(frame.params.id,/^[a-f0-9]{32}$/);assert.match(frame.params.room,/^[a-f0-9]{32}$/);
  return frame.params
 };
 const reply=async(room,text)=>{
  await page.evaluate(([key,v])=>fixture.reply(key,v),[room,text]);await history(text)
 };
 const choose=async(name,context=false)=>{
  await tap('#providerSwitch');await wait('#providerPicker');
  const checkbox=q('#providerContext');
  assert.equal(await checkbox.isChecked(),false);
  if(context)await checkbox.check();
  await tap('#providerPicker [data-provider="'+name+'"]');
  await q('#providerPicker').waitFor({state:'hidden'})
 };
 const within=async()=>assert.deepEqual(await q('#agentPanel').evaluate(e=>
  [e,...e.querySelectorAll('#providerHistory,#providerPicker')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.id)
 ),[],dir+' panel clipped');
 await page.goto(url+'index.html');
 await wait('#stage.in-chat');await q('#stage').evaluate((e,d)=>e.dir=d,dir);
 await tap('#compose');await tap('#providerChats');await tap('#providerPair');
 await tap('#agentPanel .gcPrimary:enabled');
 await page.waitForFunction(()=>!!window.invite);
 await page.evaluate(()=>fixture.pair());
 await wait(card('codex')+':enabled');await within();
 await tap(card('codex'));await wait('#providerDraft');
 // A legacy text-only bridge keeps the same controls. Touching an
 // unavailable action explains the route, without touching the mic,
 // silently pasting a file, or dispatching a provider request.
 for(const button of ['.chatMic','.chatCamera','.chatFile']){
  const control=q('#agentPanel '+button);
  assert(await control.isVisible());
  assert.equal(await control.getAttribute('aria-disabled'),'true');
  assert.match(await control.getAttribute('aria-description'),dir==='rtl'?/טקסט/:/text only/);
  if(button==='.chatCamera')continue;
  const b=await control.boundingBox();
  await page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);
  await wait('.prSheet');
  if(button==='.chatMic'){
   assert.equal(await q('.prSheet .gcPrimary').count(),0);
   await tap('.prSheet .prSplit .prLink')
  }else{
   assert.equal(await q('#providerDraft').inputValue(),'');
   await q('.prSheet input[type=file]').setInputFiles({name:'note.txt',mimeType:'text/plain',buffer:Buffer.from('Local draft')});
   await page.waitForFunction(()=>document.querySelector('#providerDraft').value==='Local draft')
  }
 }
 assert.equal(await page.evaluate(()=>fixture.writes.some(m=>m.op==='send')),false);
 // The local post exists before a transport acknowledgement and survives
 // the thread echo, even if the next draft happens to be identical.
 await page.evaluate(()=>{
  fixture.holdSend=true;fixture.pops=[];
  const pop=window.outgoingUI.pop;
  window.outgoingUI.pop=row=>{fixture.pops.push(row.dataset.id);pop(row)}
 });
 const a=await send('First private question',1);
 const firstPost=q('#providerHistory .mine[data-id="'+a.id+'"]');
 await firstPost.locator('.waReceipt[data-status="1"]').waitFor();
 const localBubble=await firstPost.locator('.bubble').elementHandle();
 const draft=q('#providerDraft');
 const face=el=>el.evaluate(e=>{
  const c=getComputedStyle(e);
  return [c.fontFamily,c.fontSize,c.fontWeight,c.letterSpacing]
 });
 assert.deepEqual(await face(draft),await face(firstPost.locator('.caption')),'provider input matches message typography');
 const editorState=()=>draft.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart,el.selectionEnd]);
 assert.deepEqual(await editorState(),[true,'',0,0],'keep typing after a tap on Send');
 await page.keyboard.insertText(a.text);
 await draft.evaluate(el=>el.setSelectionRange(1,5));
 await page.evaluate(()=>fixture.finishSend());
 await firstPost.locator('.waReceipt[data-status="2"]').waitFor();
 assert.deepEqual(await editorState(),[true,a.text,1,5],'acknowledgement must leave the next selection alone');
 await q('#providerDraft').fill('');
 assert.equal(a.provider,'codex');assert.equal(a.text,'First private question');
 await reply(a.room,'First private answer');
 assert.equal(await firstPost.count(),1);
 assert.deepEqual(await page.evaluate(()=>fixture.pops),[a.id]);
 assert(await localBubble.evaluate(e=>e.isConnected),'the echo must keep the local bubble');
 await tap('#agentPanel .gcFind');await q('.gcFindBar input').fill('private answer');await q('.prContent[data-find-hit]').waitFor();await tap('.gcFindGo');
 assert(await q('.prBubble:focus').evaluate(el=>el.textContent.includes('First private answer')));
 assert.equal(await q('#providerHistory .day').count(),1);
 assert.equal(await q('#providerHistory .post>.bubble.inlineStamp>.caption + .stamp time').count(),2);
 assert.equal(await q('#providerHistory .mine .waReceipt[data-status="3"]').count(),1);
 assert.equal(await q('#providerHistory header').count(),0);
 await dragReply('.received');
 assert.equal(await q('#providerReply .snippet').textContent(),'First private answer');
 await choose('antigravity');
 assert(await q('#providerReply').isHidden(),'Changing providers must park the reply with its draft');
 const b=await send('New question only',2);
 assert.equal(b.room,a.room);assert.equal(b.provider,'antigravity');
 assert.equal(b.text,'New question only','No automatic disclosure of other provider messages');
 await reply(a.room,'Second answer');
 await history('First private answer');await within();
 await choose('codex',true);
 assert.equal(await q('#providerReply .snippet').textContent(),'First private answer');
 await tap('#providerReply button');
 const c=await send('Use that answer',3);
 assert.equal(c.room,a.room);assert.equal(c.provider,'codex');
 assert.match(c.text,/New question only/);assert.match(c.text,/Second answer/);
 assert.match(c.text,/Use that answer/);assert.doesNotMatch(c.text,/First private/);
 await tap('#providerStop');
 await page.waitForFunction(()=>fixture.writes.some(m=>m.op==='cancel'&&m.confirmed));
 await q('#providerStop').waitFor({state:'hidden'});
 const d=await send('Follow up',4);
 assert.equal(d.text,'Follow up','Shared context must be one-shot');
 await reply(a.room,'Final answer');
 await tap('#agentPanel .gcBack');
 const row='#agentPanel [data-room="'+a.room+'"]';
 await wait(row);await tap(card('antigravity'));
 const e=await send('Another room',5);
 assert.notEqual(e.room,a.room);assert.equal(e.provider,'antigravity');
 await reply(e.room,'Separate answer');
 assert.doesNotMatch(await q('#providerHistory').textContent(),/First private|Final answer/);
 await tap('#agentPanel .gcBack');await wait(row);
 await page.evaluate(room=>fixture.delay=room,a.room);
 await tap(row);await page.waitForFunction(()=>!!fixture.release);
 await tap('#agentPanel .gcBack');await tap('#agentPanel [data-room="'+e.room+'"]');
 await history('Separate answer');
 await page.evaluate(()=>{fixture.release();fixture.notify()});
 await page.waitForFunction(()=>fixture.writes.at(-1).op==='thread');
 assert.doesNotMatch(await q('#providerHistory').textContent(),/Stale answer|First private|Final answer/);
 await q('#providerDraft').fill('Draft survives reconnect');
 await wait('#providerSend:enabled');
 await page.evaluate(()=>fixture.drop());
 await page.waitForFunction(()=>document.querySelector('#providerSend')?.disabled);
 await page.evaluate(key=>{
  const messages=fixture.rooms.get(key).messages;
  messages.push({...messages.at(-1),id:'7'.repeat(32),text:'Fresh after reconnect'});
  fixture.pair(false)
 },e.room);
 await history('Fresh after reconnect');await wait('#providerSend:enabled');
 assert.equal(await q('#providerDraft').inputValue(),'Draft survives reconnect');
 const writes=await page.evaluate(()=>fixture.writes);
 assert.equal(writes.filter(m=>m.op==='send').length,5);
 assert.ok(writes.every(m=>m.confirmed===['send','cancel','delete'].includes(m.op)));
 assert.equal(writes.find(m=>m.op==='cancel').params.id,c.id);
 await choose('codex');
 await tap('#agentPanel .gcBack');await tap('#agentPanel [data-room="'+e.room+'"]');
 // Choosing a provider is not permission to move the original draft.
 await wait('#providerSwitch[data-choice=codex]:enabled');
 assert.equal(await q('#providerDraft').inputValue(),'');
 assert.equal(await q('#providerSend').isEnabled(),false);
 await q('#providerDraft').fill('Codex only');
 await choose('antigravity');
 await wait('#providerSend:enabled');
 assert.equal(await q('#providerDraft').inputValue(),'Draft survives reconnect');
 await choose('codex');
 assert.equal(await q('#providerDraft').inputValue(),'Codex only');
 assert.equal(await page.evaluate(()=>fixture.writes.filter(m=>m.op==='send').length),5);
 await tap('#agentPanel .gcBack');await tap(card('codex'));
 await q('#providerDraft').fill('Unsent draft');await tap('#agentPanel .gcBack');
 await q('#agentPanel [data-room]').first().tap();
 assert.equal(await q('#providerDraft').inputValue(),'Unsent draft');
 await page.evaluate(()=>fixture.lose=true);
 const f=await send('Lost acknowledgement',6);
 await wait('#providerReview');
 const lostPost=q('#providerHistory .mine[data-id="'+f.id+'"]');
 await lostPost.locator('.waReceipt[data-status="0"]').waitFor();
 await q('#providerReview').tap();
 await tap('.prSheet .gcPrimary');
 await page.waitForFunction(()=>fixture.writes.filter(m=>m.op==='send').length===7);
 assert.deepEqual(await page.evaluate(()=>fixture.writes.filter(m=>m.op==='send').at(-1).params),f);
 await page.evaluate(key=>fixture.reply(key,'**After retry**'),f.room);
 await q('#providerHistory .received .caption strong').filter({hasText:'After retry'}).waitFor();
 assert.equal(await lostPost.count(),1,'retry must not duplicate an uncertain message');
 assert.equal(await page.evaluate(id=>fixture.pops.filter(key=>key===id).length,f.id),1,'retry must not replay the entry animation');
 await dragReply('.mine');assert.equal(await q('#providerReply .snippet').textContent(),'Lost acknowledgement');
 await tap('#providerReply button');
 await dragReply('.received');
 const g=await send('Review this',8);
 assert.match(g.text,/"quote":\{"from":"codex","text":"\*\*After retry\*\*"\}/);
 assert.doesNotMatch(g.text,/Lost acknowledgement/);
 await reply(f.room,'Reviewed');
 assert(await q('#providerReply').isHidden());
 assert.equal(await q('#providerHistory .waQuote .snippet').textContent(),'After retry');
 assert.equal(await q('#providerHistory .waQuote .snippet strong').textContent(),'After retry');
 assert.equal(await q('#providerHistory .mine .caption').last().textContent(),'Review this');
 await tap('#providerHistory .waQuote');
 assert.equal(await q('#providerHistory [data-quote-focus] .caption').textContent(),'After retry');
 await page.evaluate(key=>{
  const messages=fixture.rooms.get(key).messages;
  for(let i=0;i<25;i++)messages.push({...messages.at(-1),id:'answer-'+i,text:'Example '+i});
  fixture.notify()
 },f.room);
 await history('Example 24');
 await q('#providerHistory').evaluate(e=>e.scrollTop=0);
 await tap('#agentPanel .waCatchUp:not([hidden])');
 await page.waitForFunction(()=>{
  const e=document.getElementById('providerHistory');return e.scrollHeight-e.clientHeight-e.scrollTop<2
 });
 await within();
 await q('#providerDraft').fill('x'.repeat(12001));
 assert.ok(await q('#providerSend').isDisabled());
 await q('#providerDraft').fill('Must not send while deleting');
 await page.evaluate(()=>fixture.holdDelete=true);
 await tap('#agentPanel .gcHead button:last-child');await tap('.prDelete');
 await page.waitForFunction(()=>!!fixture.finishDelete);
 await page.keyboard.press('Escape');
 assert.ok(await q('#providerSend').isDisabled());
 await page.evaluate(()=>fixture.finishDelete());
 await wait(card('codex'));assert.equal(await q('[data-room="'+f.room+'"]').count(),0);
 assert.equal(await page.evaluate(()=>fixture.writes.filter(m=>m.op==='send').length),8);
 assert.deepEqual(errors,[]);
 await page.context().close()
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-providers-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl'])await exercise(browser,file,dir);
  console.log('Provider pairing, swipe replies, quote navigation, latest, room isolation, switching, opt-in context, cancellation and reconnect passed in both directions')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
