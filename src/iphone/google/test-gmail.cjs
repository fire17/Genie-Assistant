// Offline browser contract checks. Every Google request is answered locally.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/gmail.js','utf8');
const ui=fs.readFileSync(__dirname+'/../../chat/gmail.js','utf8');
const profile={emailAddress:'reader@example.invalid'};
const base='https://gmail.googleapis.com/gmail/v1/users/me/';
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const header=(name,value)=>({name,value});
const part=text=>({mimeType:'text/plain',body:{data:Buffer.from(text).toString('base64url')}});
function row(id,labels=['INBOX'],from='Reader <someone@example.invalid>'){
 return {id:String(id),internalDate:String(id*1000),labelIds:labels,snippet:'A &amp; B &#x1F600;',
  payload:{...part('שלום '+id),headers:[header('From',from),header('Subject','Topic '+id)]}}
}
function fixture(route,globals={}){
 const calls=[];
 const fetch=async(href,options)=>{
  const url=new URL(href),path=href.slice(base.length).split('?')[0];
  calls.push({path,url,options});
  const data=path==='profile'&&route.profile===undefined?profile:
   path==='profile'?route.profile:await route(path,url.searchParams,options);
  return data instanceof Response?data:Response.json(data)
 };
 const open=vm.runInNewContext(source+'\nopenBrowserGmail',
  {crypto,atob,btoa,URL,AbortController,TextEncoder,TextDecoder,setTimeout,clearTimeout,fetch,...globals});
 const control=new AbortController();
 return {calls,open:()=>open('synthetic',control.signal),abort:()=>control.abort()}
}
test('read-only grant, fixed Google origin, no cookies, cache, redirects or storage',async()=>{
 const f=fixture(path=>path==='threads'?{threads:[{id:'f'}]}:{id:'f',messages:[row(1)]});
 const api=await f.open(),state=await api.request('state');
 assert.equal(api.email,profile.emailAddress);
 assert.equal(state.enabled,true);
 assert.equal(state.account,api.account);
 assert.equal(JSON.stringify(state).includes(api.email),false);
 assert.equal((await api.request('send',{confirmed:true})).error,'readonly');
 assert.equal((await api.request('modify')).error,'invalid');
 assert.equal(f.calls.length,1);
 const {chats}=await api.request('list');
 assert.equal(chats[0].canSend,false);
 assert.equal(chats[0].text,'A & B 😀');
 const {messages}=await api.request('thread',{jid:chats[0].jid});
 assert.equal(messages[0].text,'שלום 1');
 assert.deepEqual(f.calls.map(c=>c.path),['profile','threads','threads/f','threads/f']);
 for(const {url,options} of f.calls){
  assert.ok(url.href.startsWith(base));
  assert.ok(!url.href.includes('synthetic'));
  assert.equal(options.headers.Authorization,'Bearer synthetic');
  assert.equal(options.method,'GET');
  assert.equal(options.cache,'no-store');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit')
 }
 assert.equal(f.calls[0].url.searchParams.get('fields'),'emailAddress');
 assert.equal(f.calls[1].url.searchParams.get('labelIds'),'INBOX');
 assert.equal(f.calls[2].url.searchParams.get('format'),'metadata');
 assert.deepEqual(f.calls[2].url.searchParams.getAll('metadataHeaders'),['From','Subject','Date']);
 assert.equal(f.calls[3].url.searchParams.get('format'),'full')
});
test('minimal metadata can still supply a preview without fetching message bodies',async()=>{
 const item=row(1);
 delete item.internalDate;
 delete item.snippet;
 item.payload={headers:[...item.payload.headers,header('Date','Tue, 03 Jan 2023 10:00:00 +0000')]};
 const f=fixture(path=>path==='threads'?{threads:[{id:'f'}]}:{id:'f',messages:[item]});
 const {chats}=await (await f.open()).request('list');
 assert.equal(chats[0].at,Date.UTC(2023,0,3,10));
 assert.equal(chats[0].text,'someone@example.invalid');
 assert.equal(f.calls.length,3)
});
test('search encodes each parameter, bounds concurrent lookups, skips gone and archived threads',async()=>{
 let parallel=0,peak=0;
 const f=fixture(async path=>{
  if(path==='threads')return {threads:Array.from({length:20},(_,i)=>({id:i.toString(16)})),nextPageToken:'page2'};
  parallel++;peak=Math.max(peak,parallel);await wait();parallel--;
  const id=path.split('/')[1];
  if(id==='3')return new Response(null,{status:404});
  if(id==='5')return {id,messages:[row(1,['SENT']),row(2,['INBOX','DRAFT'])]};
  return {id,messages:[row(2,['SENT']),row(1,['INBOX','UNREAD']),row(3,['INBOX','TRASH']),row(4,['INBOX','SPAM'])]}
 });
 const api=await f.open();
 const query='subject:שלום &labelIds=TRASH + to:person@example.invalid';
 const {chats,before}=await api.request('search',{query:' '+query+' ',before:'old & +' });
 assert.deepEqual(f.calls[1].url.searchParams.getAll('labelIds'),['INBOX']);
 assert.equal(f.calls[1].url.searchParams.get('q'),query);
 assert.equal(f.calls[1].url.searchParams.get('pageToken'),'old & +');
 assert.equal(peak,3);
 assert.equal(before,'page2');
 assert.equal(Array.from(chats,c=>c.jid.split('.')[1]).join(''),'01246789');
 assert.deepEqual(JSON.parse(JSON.stringify(chats[0])),{jid:chats[0].jid,address:'someone@example.invalid',
  name:'Topic 2',text:'A & B 😀',at:2000,mine:true,unread:1,lastInbound:1000,canSend:false})
});
test('fresh grants do not open old IDs. Invalid paths, queries and cursors stay local',async()=>{
 const f=fixture(path=>path==='threads'?{threads:[{id:'ab'}]}:{id:'ab',messages:[row(1)]});
 const first=await f.open(),second=await f.open();
 const [{jid}]=(await first.request('list')).chats;
 assert.notEqual(first.account,second.account);
 const count=f.calls.length;
 assert.equal((await second.request('thread',{jid})).error,'invalid');
 for(const bad of [null,'',jid.replace('ab','a1'),'../me',{},jid+'.extra']){
  assert.equal((await first.request('thread',{jid:bad})).error,'invalid')
 }
 for(const query of [' ',null,{},'x'.repeat(513),'foo\nbar']){
  assert.equal((await first.request('search',{query})).error,'invalid')
 }
 assert.equal((await first.request('list',{before:'\0'})).error,'invalid');
 assert.equal((await first.request('thread',{jid,before:'?'})).error,'invalid');
 assert.equal(f.calls.length,count)
});
test('full threads return plain text and bounded attachment labels only. No HTML, trackers or draft bodies',async()=>{
 const external='https://tracker.invalid/',secret='attachment-private';
 const one=row(1),two=row(2,['INBOX'],'other@example.invalid'),three=row(3,['SENT']);
 one.payload.mimeType='multipart/mixed';
 one.payload.parts=[
  {...part(secret),filename:'a/b\u202ec.txt',body:{...part(secret).body,size:12,attachmentId:secret}},
  {...part(secret),headers:[header('Content-Disposition','attachment')]},
  {mimeType:'multipart/alternative',parts:[{...part(external),mimeType:'text/html'},part('Plain 🙂')]},
  {mimeType:'message/rfc822',parts:[part(secret)]}
 ];
 two.payload.mimeType='text/html';two.payload.body=part(external).body;
 three.payload.mimeType='multipart/mixed';
 three.payload.parts=[part('a'.repeat(9000)),...Array.from({length:12},(_,i)=>({filename:'doc'+i}))];
 const rows=[three,one,row(4,['INBOX','DRAFT']),row(5,['TRASH']),row(6,['SPAM']),two];
 const f=fixture(path=>path==='threads'?{threads:[{id:'abc'}]}:{id:'abc',messages:rows});
 const api=await f.open(),[{jid}]=(await api.request('list')).chats;
 const {messages}=await api.request('thread',{jid});
 assert.equal(messages.length,3);
 assert.equal(messages[0].text,'someone@example.invalid\nPlain 🙂\n\n📎 \u2068a b c.txt\u2069 · 12 B');
 assert.equal(messages[1].text,'other@example.invalid\nA & B 😀');
 assert.equal(messages[2].text.length,8192);
 assert.equal(messages[2].text.match(/📎/g).length,8);
 assert.ok(messages[2].text.endsWith('…'));
 assert.ok(!JSON.stringify(messages).includes(external)&&!JSON.stringify(messages).includes(secret));
 assert.equal(f.calls.length,4)
});
test('history returns 30 messages at a time with an exclusive validated cursor',async()=>{
 const rows=Array.from({length:32},(_,i)=>row(i+1));
 const f=fixture(path=>path==='threads'?{threads:[{id:'a'}]}:{id:'a',messages:rows});
 const api=await f.open(),[{jid}]=(await api.request('list')).chats;
 const page=await api.request('thread',{jid});
 assert.equal(page.messages.length,30);
 assert.equal(page.before,'3');
 const first=await api.request('thread',{jid,before:page.before});
 assert.equal(first.messages.length,2);
 assert.equal(first.messages[1].id,'2');
 assert.equal(first.before,undefined);
 assert.equal((await api.request('thread',{jid,before:'ff'})).error,'invalid');
 for(const m of rows)m.labelIds=['SENT'];
 assert.equal((await api.request('thread',{jid})).error,'invalid')
});
test('safe failures on grant expiry, failed authorization, oversized responses and malformed data',async()=>{
 for(const [status,expected] of [[401,'auth'],[403,'permission'],[429,'limited'],[500,'connection']]){
  const f=fixture(()=>new Response('private',{status}));
  assert.equal((await (await f.open()).request('list')).error,expected);
  const denied=fixture({profile:new Response('private',{status})});
  await assert.rejects(denied.open(),{message:expected})
 }
 await assert.rejects(fixture({profile:{emailAddress:'ambiguous,from@example.invalid'}}).open(),{message:'auth'});
 for(const data of [new Response('invalid'),{threads:[{id:'../other'}]},new Response('{}',{headers:{'Content-Length':1e8}})]){
  const f=fixture(()=>data),api=await f.open();
  assert.equal((await api.request('list')).error,data.headers?.has('Content-Length')?'limited':'connection')
 }
 const f=fixture(()=>new Response(new Uint8Array(6*1024*1024+1)));
 assert.equal((await (await f.open()).request('list')).error,'limited')
});
test('disconnect cancels active reads, rejects late results and prevents new reads',async()=>{
 let release;
 const f=fixture(()=>new Promise(resolve=>{release=resolve}));
 const api=await f.open(),pending=api.request('list');
 f.abort();release({threads:[{id:'a'}]});
 assert.ok(f.calls.at(-1).options.signal.aborted);
 assert.equal((await pending).error,'cancelled');
 assert.equal((await api.request('state')).error,'cancelled');
 assert.equal((await api.request('list')).error,'cancelled');
 assert.equal(f.calls.length,2)
});
test('shared Gmail search UI submits only on user action and opens the matching read-only thread',async()=>{
 const f=fixture(path=>path==='threads'?{threads:[{id:'f'}]}:{id:'f',messages:[row(1)]});
 const api=await f.open(),window={};
 window.GenieGmail={async request(ticket,data){
  const {op,...args}=JSON.parse(data);
  window.gmailReply(ticket,JSON.stringify(await api.request(op,args)))
 }};
 const elements=[],results=[];
 function node(tag){
  const element={tag,isConnected:true,dataset:{},value:'',focus(){},blur(){},append(){},replaceChildren(){},setAttribute(){}};
  elements.push(element);return element
 }
 const submit=node('button');
 vm.runInNewContext(ui,{window,stage:{dir:'ltr'},node,iconEl:node,btn:(label,style,click)=>Object.assign(submit,{click})});
 const driver=window.geniePhoneGmail;
 await driver.request('state');
 assert.equal(driver.searchable(),true);
 let selected;
 const done=new Promise(resolve=>{
  driver.find(node('div'),(list,icon,name,detail,choose)=>{results.push({name,detail,choose});resolve()},c=>{selected=c})
 });
 const input=elements.find(v=>v.tag==='input');
 input.value='in:inbox';input.oninput();submit.click({isTrusted:false});
 assert.equal(f.calls.length,1);
 submit.click({isTrusted:true});await done;
 assert.equal(results[0].name,'Topic 1');
 assert.equal(results[0].detail,'someone@example.invalid · A & B 😀');
 results[0].choose();
 assert.equal(selected.canSend,false);
 const page=await driver.request('thread',{jid:selected.jid});
 assert.equal(page.messages[0].text,'שלום 1')
});
