// The Android page talks to two isolated in-memory fixtures. No actual sign-in or provider traffic.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');

// Deliberately reuse a phone room ID in the optional paired computer. A missing
// namespace on either contacts or drafts must fail this test.
const computer=String.raw`
 export default async function(){}
 export const IrohLink={async bind(){
  let accept;
  window.pairComputer=room=>{
   const binary=atob(invite.slice(4).replace(/-/g,'+').replace(/_/g,'/'));
   const claim=Array.from(binary.slice(32),b=>b.charCodeAt(0).toString(16).padStart(2,'0')).join('');
   window.invite='';
   const chunks=[];let ready;
   function push(message){
    const body=new TextEncoder().encode(JSON.stringify(message)),header=new Uint8Array(4);
    new DataView(header.buffer).setUint32(0,body.length);
    chunks.push(header,body);ready?.();ready=null
   }
   push({kind:'hello',v:1,id:'1'.repeat(32),claim,watch:true,
    profile:{scope:'assistants',via:'provider',name:'Computer',device:'Example Mac'}});
   accept({remoteId:()=>'b'.repeat(64),close(){},async readExact(n){
    if(!chunks.length)await new Promise(ok=>ready=ok);
    const next=chunks.shift();if(next.length!==n)throw Error('Unexpected byte count');return next
   },async write(bytes){
    const m=JSON.parse(new TextDecoder().decode(bytes.slice(4)));
    if(m.kind==='ping')return push({kind:'pong'});
    if(m.kind!=='feed')return;
    computerWrites.push(m);
    const result=response=>push({kind:'result',id:m.id,response});
    if(m.op==='state')return result({providers:[{id:'codex',status:'ready'}],rooms:[
     {id:room,title:'Computer room',at:Date.now(),provider:'codex',pending:false}]});
    if(m.op==='thread'&&m.params.room===room)return result({messages:[
     {id:'2'.repeat(32),provider:'codex',text:'Computer message',at:Date.now(),status:'done',mine:false}],pending:false});
    result({error:'invalid'})
   }})
  };
  return {nodeId:()=>'e'.repeat(64),accept:()=>new Promise(resolve=>accept=resolve),close(){accept?.(null)}}
 }}
`;
function phoneFixture(){
 window.computerWrites=[];window.invites=0;
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
  shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},
  exportInvite(value,share){if(share!==false)throw Error('Unexpected sharing');window.invites++;window.invite=value;return true}};
 window.GenieWhatsApp={request(id,raw){
  const {op}=JSON.parse(raw);
  if(op==='send')throw Error('Unexpected WhatsApp send');
  const reply={state:{phase:'online',linked:true,rev:1},list:{chats:[]}}[op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(reply)))
 }};
 const phases={chatgpt:'signin',codex:'missing',antigravity:'signin'},rooms=new Map();
 const phone=window.phoneMock={writes:[],set(k,status){phases[k]=status;genieProvidersChanged()},
  failures(key,reasons){
   const r=rooms.get(key);
   for(const error of reasons)r.messages.push({id:'test-'+error,provider:'chatgpt',text:'Example',mine:true,at:Date.now(),
    status:['reply-cutoff','reply-format','reply-media','reply-encoding','reply-json','reply-fields','reply-size','uncertain'].includes(error)?'uncertain':'failed',error});
   genieProvidersChanged()
  },
  answer(key,text){
   const r=rooms.get(key);r.pending=false;r.messages.at(-1).status='done';phases[r.provider]='ready';
   r.messages.push({id:'a-'+r.messages.at(-1).id,provider:r.provider,text,mine:false,at:Date.now(),status:'done'});
   genieProvidersChanged()
  }};
 window.GenieProviders={request(ticket,raw){
  const m=JSON.parse(raw),{room,provider,op,text,id}=m,r=rooms.get(room);
  phone.writes.push(m);
  const reply=value=>queueMicrotask(()=>genieProviderReply(ticket,JSON.stringify(value)));
  if(op==='state')return reply({directLogin:phone.directLogin,providers:Object.entries(phases).map(([id,status])=>({id,status,reason:status})),
   rooms:[...rooms.values()].map(({messages,...meta})=>meta)});
  if(op==='manage'||op==='dismissSetup'||op==='connect'&&phone.directLogin&&provider==='chatgpt')return reply({ok:true});
  if(op==='thread')return reply(r?{messages:r.messages,pending:r.pending}:{error:'unknown-room'});
  if(op==='send'&&phases[provider]==='ready'&&!r?.pending){
   const row=r||{id:room,title:text.slice(0,60),messages:[]};
   Object.assign(row,{provider,at:Date.now(),pending:true});phases[provider]='busy';
   row.messages.push({id,provider,text,mine:true,at:row.at,status:'pending'});rooms.set(room,row);
   reply({accepted:true});return
  }
  if(op==='cancel'&&r?.pending&&r.messages.at(-1).id===id){
   r.pending=false;r.messages.at(-1).status='cancelled';phases[r.provider]='ready';
   reply({ok:true});genieProvidersChanged();return
  }
  if(op==='delete'&&r&&!r.pending){rooms.delete(room);reply({ok:true});genieProvidersChanged();return}
  reply({error:'invalid'})
 }}
}
async function exercise(browser,file,dir){
 const rtl=dir==='rtl',screen=process.env.PHONE_SCREEN_DIR;
 const page=await browser.newPage({viewport:rtl?{width:320,height:650}:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 page.setDefaultTimeout(5500);
 const url='https://appassets.androidplatform.net/',errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  if(r.request().url()===url+'index.html')return r.fulfill({contentType:'text/html',path:file});
  if(r.request().url()===url+'irohman_web.js')return r.fulfill({contentType:'text/javascript',body:computer});
  return r.abort()
 });
 await page.addInitScript(phoneFixture);
 const q=s=>page.locator(s),tap=s=>q(s).tap(),wait=s=>q(s).waitFor(),back=()=>tap('#agentPanel .gcBack');
 const card=k=>'#agentPanel [data-provider="'+k+'"]';
 const quick=k=>'.prQuick [data-provider="'+k+'"]',gpt=quick('chatgpt');
 const history=text=>q('#providerHistory').getByText(text,{exact:true}).waitFor();
 const phase=(k,v)=>page.evaluate(([k,v])=>phoneMock.set(k,v),[k,v]);
 const verb=(k,s)=>q(card(k)+' .prChoice').filter({hasText:s}).waitFor();
 async function layout(name){
  assert.deepEqual(await q('#glass').evaluate(root=>
   [...root.querySelectorAll('#agentPanel,.prQuick,.prQuick *,.prHome,.prModes,.prPhoneCard,.prPlan,.prTools,.prStream,.prSheet,.prChoices')]
    .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.id)),[],dir+' overflow');
  if(name&&screen){
   fs.mkdirSync(screen,{recursive:true});
   await page.screenshot({path:path.join(screen,'Genie-phone-'+name+(rtl?'-rtl':'')+'.png'),animations:'disabled'})
  }
 }
 async function send(text,n){
  await q('#providerDraft').fill(text);await tap('#providerSend:enabled');
  await page.waitForFunction(i=>phoneMock.writes.filter(m=>m.op==='send').length>=i,n);
  const m=await page.evaluate(i=>phoneMock.writes.filter(m=>m.op==='send')[i-1],n);
  assert.deepEqual(Object.keys(m).sort(),['id','op','provider','room','text']);
  assert.match(m.room,/^[0-9a-f]{32}$/);assert.match(m.id,/^[0-9a-f]{32}$/);
  await wait('#providerStop:enabled');assert.ok(await q('#providerSwitch').isDisabled());
  return m
 }
 const answer=async(key,text)=>{
  await page.evaluate(([room,v])=>phoneMock.answer(room,v),[key,text]);
  await history(text);await wait('#providerSwitch:enabled')
 };
 await page.goto(url+'index.html');
 await wait('#stage.in-chat');await q('#stage').evaluate((e,d)=>e.dir=d,dir);
 await tap('#compose');await wait(gpt+':enabled');
 assert.equal(await q(gpt).textContent(),rtl?'המשך עם ChatGPT':'Continue with ChatGPT');
 assert.match(await q('#providerInfo').textContent(),/Plus.*Pro.*OpenAI/);
 await wait(quick('codex'));await wait(quick('antigravity'));await layout('new');
 await q('#searchBox').fill('Search');assert.equal(await q('.prQuick').count(),0);
 await q('#searchBox').fill('');await tap('#providerComputerLink');await wait('#providerPair');await back();
 // Old bridge without directLogin still owns sign-in. Leaving cancels navigation.
 await tap(gpt);await page.waitForFunction(()=>phoneMock.writes.some(m=>m.op==='manage'&&m.provider==='chatgpt'));
 await tap('#exitChat');await page.evaluate(()=>phoneMock.directLogin=true);
 assert.equal(await page.evaluate(()=>phoneMock.writes.some(m=>m.op==='dismissSetup')),false);
 await phase('chatgpt','ready');await tap('#compose');
 await q(gpt).filter({hasText:rtl?'שיחה עם':'Chat with'}).waitFor();
 assert.equal(await q('#providerDraft').count(),0);
 await phase('chatgpt','signin');await q(gpt).filter({hasText:rtl?'המשך':'Continue'}).waitFor();
 await tap(gpt);
 assert.deepEqual(await page.evaluate(()=>phoneMock.writes.filter(m=>m.op==='connect')),[{op:'connect',provider:'chatgpt'}]);
 await phase('chatgpt','busy');await q(gpt).filter({hasText:rtl?'ניהול':'Manage'}).waitFor();
 await tap(gpt);await page.waitForFunction(()=>phoneMock.writes.filter(m=>m.op==='manage').length===2);
 await phase('chatgpt','consent');await q(gpt).filter({hasText:rtl?'אישור':'Review'}).waitFor();
 await tap(gpt);await page.waitForFunction(()=>phoneMock.writes.filter(m=>m.op==='connect').length===2);
 assert.equal(await q('#providerDraft').count(),0);
 await tap('#exitChat');
 assert.deepEqual(await page.evaluate(()=>phoneMock.writes.filter(m=>m.op==='dismissSetup')),[{op:'dismissSetup'}]);
 await tap('#compose');await wait(gpt);
 await phase('chatgpt','ready');await q(gpt).filter({hasText:rtl?'שיחה עם':'Chat with'}).waitFor();
 assert.equal(await q('#providerDraft').count(),0);
 // Returning from the browser and confirming in native UI opens one empty room.
 await phase('chatgpt','signin');await q(gpt).filter({hasText:rtl?'המשך':'Continue'}).waitFor();await tap(gpt);
 await phase('chatgpt','consent');await q(gpt).filter({hasText:rtl?'אישור':'Review'}).waitFor();
 assert.equal(await q('#providerDraft').count(),0);
 await phase('chatgpt','ready');await wait('#providerSwitch[data-choice=chatgpt]');
 await back();await wait(gpt);await tap(gpt);await wait('#providerSwitch[data-choice=chatgpt]');
 await back();await wait(gpt);await tap(quick('antigravity'));
 await page.waitForFunction(()=>phoneMock.writes.some(m=>m.op==='manage'&&m.provider==='antigravity'));
 await phase('antigravity','ready');await wait('#providerSwitch[data-choice=antigravity]');
 await back();await wait(gpt);await tap('#providerChats');await wait('#providerPhone[aria-pressed=true]');
 await wait(card('chatgpt')+':enabled');assert.equal(await q('#agentPanel').getAttribute('dir'),dir);
 assert.equal(await q('#providerPair').count(),0);await layout('lobby');
 await phase('chatgpt','signin');await verb('chatgpt',rtl?'כניסה':'Sign in');
 await tap(card('chatgpt'));
 await page.waitForFunction(()=>phoneMock.writes.filter(m=>m.op==='connect').length===4);
 assert.equal(await q('#providerDraft').count(),0);
 await phase('chatgpt','consent');await verb('chatgpt',rtl?'אישור':'Review');
 assert.equal(await q('#providerDraft').count(),0);
 assert.equal(await page.evaluate(()=>phoneMock.writes.filter(m=>m.op==='send').length),0);
 await phase('chatgpt','ready');await wait('#providerPlan [data-manage=chatgpt]');
 assert.equal(await page.evaluate(()=>phoneMock.writes.filter(m=>m.op==='dismissSetup').length),1);
 assert.match(await q('#providerPlan').textContent(),rtl?/שימוש במינוי ChatGPT/:/Using ChatGPT plan/);
 await layout();const first=await send('Plan a hiking trip',1);
 assert.equal(first.provider,'chatgpt');await history(rtl?'ממתינים ל־ChatGPT':'Waiting for ChatGPT');
 await answer(first.room,'What season are you considering?');
 await tap('#providerSwitch');await wait('#providerPicker');
 assert.equal(await q('#providerContext').isChecked(),false);
 await tap(card('codex'));await page.waitForFunction(()=>phoneMock.writes.some(m=>m.op==='manage'&&m.provider==='codex'));
 assert.equal(await q('#providerSwitch').getAttribute('data-choice'),'chatgpt');
 await phase('codex','ready');await verb('codex',rtl?'בחירה':'Choose');await layout('switch');
 await tap(card('codex'));await wait('#providerSwitch[data-choice=codex]');
 const second=await send('Suggest a packing list',2);
 assert.equal(second.provider,'codex');assert.equal(second.room,first.room);assert.equal(second.text,'Suggest a packing list');
 await answer(first.room,'Pack water and a map.');await history('Plan a hiking trip');
 await tap('#providerSwitch');await q('#providerContext').check();
 const brief=q('#providerPicker .prPreview');assert.match(await brief.inputValue(),/Suggest a packing list/);
 assert.match(await brief.inputValue(),/Pack water and a map/);assert.doesNotMatch(await brief.inputValue(),/season/);
 await brief.fill('Pack water');await layout();await tap(card('chatgpt'));
 const third=await send('Check this',3);
 assert.equal(third.provider,'chatgpt');assert.equal(third.room,first.room);
 assert.match(third.text,/Pack water/);assert.match(third.text,/Check this/);assert.doesNotMatch(third.text,/map|packing list|season/);
 await tap('#providerStop');await q('#providerStop').waitFor({state:'hidden'});
 assert.deepEqual(await page.evaluate(()=>phoneMock.writes.filter(m=>m.op==='cancel')),[{op:'cancel',id:third.id,room:first.room}]);
 const fourth=await send('Next question',4);assert.equal(fourth.text,'Next question');
 await answer(first.room,'Phone answer');await q('#providerDraft').fill('Phone draft');await back();
 const row='#agentPanel [data-room="'+first.room+'"]';await wait(row);
 assert.equal(await page.evaluate(()=>invites),0);assert.deepEqual(await page.evaluate(()=>computerWrites),[]);
 await tap('#providerComputer');await wait('#providerPair');assert.equal(await q(row).count(),0);
 await tap('#providerPair');await tap('#agentPanel .gcPrimary:enabled');
 await page.waitForFunction(()=>!!window.invite);await page.evaluate(room=>pairComputer(room),first.room);
 await wait('#providerComputer[aria-pressed=true]');await wait(row);
 assert.match(await q(row).textContent(),/Computer room/);await tap(row);await history('Computer message');
 assert.doesNotMatch(await q('#providerHistory').textContent(),/Phone answer/);assert.equal(await q('#providerDraft').inputValue(),'');
 await q('#providerDraft').fill('Other draft');await back();await tap('#providerPhone');await wait(row);await tap(row);
 await history('Phone answer');assert.equal(await q('#providerDraft').inputValue(),'Phone draft');
 assert.doesNotMatch(await q('#providerHistory').textContent(),/Computer message/);
 await phase('chatgpt','signin');await page.waitForFunction(()=>document.querySelector('#providerSend')?.disabled);
 assert.equal(await q('#providerDraft').inputValue(),'Phone draft');
 await phase('chatgpt','ready');await wait('#providerSend:enabled');await back();await back();
 const ids=await page.evaluate(()=>agentPeer.contacts().map(c=>c.providerRoom));
 assert.deepEqual(ids.sort(),[first.room,'phone:'+first.room].sort());
 await page.evaluate(room=>agentPeer.open(agentPeer.contacts().find(c=>c.providerRoom==='phone:'+room)),first.room);
 await history('Phone answer');
 await page.evaluate(room=>phoneMock.failures(room,['reply-cutoff','reply-format','reply-empty','reply-incomplete','usage-unavailable','unsupported','rejected','uncertain',
  'reply-media','reply-encoding','reply-json','reply-fields','reply-size']),first.room);
 for(const message of rtl?['התשובה נקטעה','לא ניתן לקרוא','בלי להחזיר טקסט','לפני שהשלים','מכסת המינוי','אינם זמינים','דחה את הבקשה','המסירה לא ודאית']:
  ['Reply interrupted','Couldn’t read','finished without text','stopped before finishing','couldn’t check plan usage','unavailable on your plan','rejected the request','Delivery uncertain'])
  await q('#providerHistory small').filter({hasText:message}).waitFor();
 const issues=rtl?['מענה לא צפוי','שיטת הדחיסה','רצף הנתונים','חסרים פרטים','גדולה מדי']:
  ['unexpected page','unsupported compression','decode ChatGPT','reply were missing','too large to read'];
 for(const [i,phrase] of issues.entries()){
  const bubble=q('#providerHistory small').filter({hasText:phrase});
  assert.ok((await bubble.textContent()).endsWith((rtl?'כדאי לבדוק לפני שליחה חוזרת.':'Check before resending.')+' · G'+(i+1)))
 }
 await layout('reply-errors');await tap('#agentPanel .gcHead button:last-child');await tap('.prDelete');
 await wait('#providerPhone[aria-pressed=true]');assert.equal(await q(row).count(),0);
 await tap('#providerComputer');await tap(row);await history('Computer message');
 assert.equal(await q('#providerDraft').inputValue(),'Other draft');
 assert.ok(await page.evaluate(()=>computerWrites.every(m=>['state','thread'].includes(m.op))));
 assert.equal(await page.evaluate(()=>phoneMock.writes.filter(m=>m.op==='send').length),4);
 assert.deepEqual(errors,[]);await page.context().close()
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-phone-ui-'));let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  browser=await chromium.launch({channel:'chrome'});
  for(const direction of ['ltr','rtl'])await exercise(browser,file,direction);
  console.log('Inline provider setup, sign-in cancellation, reply errors, explicit context, switching, stops and isolated computer chats passed in LTR and RTL')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
