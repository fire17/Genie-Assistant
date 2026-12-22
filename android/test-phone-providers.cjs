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
function phoneFixture(chatTools){
 window.computerWrites=[];window.invites=0;
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
  shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},
  exportInvite(value,share){if(share!==false)throw Error('Unexpected sharing');window.invites++;window.invite=value;return true}};
 window.GenieWhatsApp??={request(id,raw){
  const {op}=JSON.parse(raw);
  if(op==='send')throw Error('Unexpected WhatsApp send');
  const reply={state:{phase:'online',linked:true,rev:1},list:{chats:[]}}[op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(reply)))
 }};
 const phases={chatgpt:chatTools?'ready':'signin',codex:'missing',antigravity:'signin'},rooms=new Map(),staged=new Map();
 const phone=window.phoneMock={writes:[],staging:[],directLogin:chatTools,set(k,status){phases[k]=status;genieProvidersChanged()},
  expire(){staged.clear()},
  snapshot(){return [...rooms.entries()]},
  restore(rows){for(const [id,r] of rows)rooms.set(id,r);genieProvidersChanged()},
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
 let dictation;
 window.GenieProviders={request(ticket,raw){
  const m=JSON.parse(raw),{room,provider,op,text,id}=m,r=rooms.get(room);
  if(op==='send'&&phone.holdSend){
   phone.holdSend=false;phone.finishSend=()=>window.GenieProviders.request(ticket,raw);return
  }
  phone.writes.push(m);
  const reply=value=>queueMicrotask(()=>genieProviderReply(ticket,JSON.stringify(value)));
  if(phone.agentTools&&op==='agentFiles')return reply({files:phone.cleared?[]:[{path:'out/intro.mp4',bytes:125000,offer:'a'.repeat(32)}],count:phone.cleared?0:1});
  if(op==='agentReturn'&&m.offer==='a'.repeat(32))return reply({ticket:'b'.repeat(32),name:'intro.mp4',size:125000});
  if(op==='send'&&phone.lost){phone.lost=false;return reply({error:'unknown'})}
  if(phone.agentTools&&op==='agentSave')return reply({ok:true});
  if(phone.agentTools&&op==='agentClear'){phone.cleared=true;return reply({ok:true})}
  if(op==='state')return reply({codexLogin:true,codexDeviceChoice:true,chatTools,agentTools:phone.agentTools,directLogin:phone.directLogin,providers:Object.entries(phases).map(([id,status])=>({id,status,reason:status})),
   workLinks:[...rooms.values()].filter(r=>r.work&&!phone.hideLinks).map(({id:room,work,messages})=>{
    const latest=messages.findLast(x=>x.mine&&x.provider===work.provider);
    return {room,provider:work.provider,at:latest.at,status:latest.status,sources:m.workKnown?.includes(room)?undefined:work.sources}
   }),
   rooms:[...rooms.values()].map(({messages,work,...meta})=>meta)});
  if(chatTools&&op==='models'&&provider==='chatgpt')return reply({models:[
   {id:'first',name:'First',default:true,efforts:['low'],defaultEffort:'low',media:['image','file']},
   {id:'vision',name:'Vision',default:false,efforts:['low','high'],defaultEffort:'low',media:['image','file']}]});
  if(chatTools&&op==='models'&&provider==='codex')return reply({models:[
   {id:'voice',name:'Voice model',default:true,efforts:[],defaultEffort:'',media:['image','audio']}]});
  if(chatTools&&op==='dictate'){dictation=reply;return}
  if(dictation&&(op==='dictateFinish'||op==='dictateCancel')){
   dictation(op==='dictateFinish'?{text:'Dictated text'}:{error:'cancelled'});dictation=null;return reply({})
  }
  if(op==='manage'||op==='dismissSetup'||op==='connect'&&(provider==='codex'||phone.directLogin&&provider==='chatgpt'))return reply({ok:true});
  if(op==='thread')return reply(r?{messages:r.messages,pending:r.pending}:{error:'unknown-room'});
  if(op==='send'&&phases[provider]==='ready'&&!r?.pending){
   const extras={model:m.model,effort:m.effort};
   if(m.agent)extras.steps=[{tool:'media_info'},{tool:'trim_video',path:'out/intro.mp4'}];
   if(m.media?.length){
    const parts=m.media.map(token=>staged.get(token));
    if(new Set(m.media).size!==parts.length||parts.some(p=>!p||p.room!==room||p.provider!==provider||p.offset!==p.meta.size))
     return reply({error:'media-expired'});
    extras.media=parts.map(p=>p.meta);m.media.forEach(token=>staged.delete(token))
   }
   const row=r||{id:room,title:text.slice(0,60),messages:[]};
   if(m.workSources){
    if(row.work||!m.workSources.every(key=>/^[0-9a-f]{64}$/.test(key)))return reply({error:'invalid'});
    row.work={provider,sources:m.workSources}
   }
   Object.assign(row,{provider,at:Date.now(),pending:true});phases[provider]='busy';
   row.messages.push({id,provider,text,mine:true,at:row.at,status:'pending',extras:chatTools?extras:undefined});rooms.set(room,row);
   reply({accepted:true});return
  }
  if(op==='cancel'&&r?.pending&&r.messages.at(-1).id===id){
   r.pending=false;r.messages.at(-1).status='cancelled';phases[r.provider]='ready';
   reply({ok:true});genieProvidersChanged();return
  }
  if(op==='delete'&&r&&!r.pending){rooms.delete(room);reply({ok:true});genieProvidersChanged();return}
  reply({error:'invalid'})
 }};
 if(!chatTools)return;
 // A synthetic tone goes only to MediaRecorder. Never request the real microphone.
 Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
  const ctx=phone.audio=new AudioContext(),tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
  tone.connect(out);tone.start();await ctx.resume();phone.track=out.stream.getAudioTracks()[0];return out.stream
 }});
 window.GenieProviders.stage=(ticket,raw)=>{
  const {op,room,provider,token,name,mode,mime,size,offset,data,ticket:grant,recordingSeconds}=JSON.parse(raw);
  const reply=value=>queueMicrotask(()=>genieProviderReply(ticket,JSON.stringify(value)));
  phone.staging.push({op,provider,token,name,mode,offset,recordingSeconds});
  if(op==='mediaReturnChunk'&&grant==='b'.repeat(32)){
   const count=Math.min(125000-offset,98304);
   return reply({offset:offset+count,data:btoa((offset?'B':'A').repeat(count))})
  }
  if(op==='mediaStart'){
   const token=phone.staging.length.toString(16).padStart(32,'0'),meta={name,mode,mime,size,recordingSeconds};
   staged.set(token,{room,provider,meta,offset:0});
   return reply({...meta,token,offset:0})
  }
  const p=staged.get(token);
  if(p&&(p.room!==room||p.provider!==provider))return reply({error:'media-expired'});
  if(op==='mediaDrop'){staged.delete(token);return reply({ok:true})}
  if(!p||op!=='mediaChunk'||p.offset!==offset||!data||data.length>65536)return reply({error:'invalid'});
  p.offset+=atob(data).length;
  reply(p.offset<=p.meta.size?{offset:p.offset}:{error:'invalid'})
 }
}
async function exercise(browser,file,dir,chatTools){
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
 await page.addInitScript(phoneFixture,chatTools);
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
 if(chatTools){
  // The same local voice surface belongs to the signed host, not the provider.
  await page.evaluate(()=>{
   window.styleWire=[]
   Object.assign(GenieHost,{paired:()=>true,control:p=>styleWire.push(JSON.parse(p)),realtime:on=>styleWire.push({on})})
  })
  await tap(gpt);await wait('#providerModel:enabled');
  await q('#providerDraft').fill('Local fixture')
  await tap('.rtAccess')
  await wait('.rtInline')
  await tap('.rtBegin')
  await page.waitForFunction(()=>styleWire.some(m=>m.on))
  await page.evaluate(()=>deviceEvent('pause',''))
  await q('.rtInline').waitFor({state:'detached'})
  assert.equal(await page.evaluate(()=>styleWire.at(-1)?.on),false)
  assert.equal(await q('#providerDraft').inputValue(),'Local fixture')
  assert.equal(await page.evaluate(()=>phoneMock.writes.some(m=>m.op==='send')),false)
  await q('#providerDraft').fill('')
  await page.evaluate(()=>GenieHost.paired=()=>false)
  const bar='#agentPanel .gcEdit ',emoji=bar+'.chatEmoji',input=q(bar+'input[type=file][multiple]');
  for(const selector of ['.chatCamera','.chatFile','.chatMic'])await wait(bar+selector+':enabled');
  const mic=q(bar+'.chatMic');
  assert.equal(await mic.getAttribute('aria-disabled'),'true');
  assert.match(await mic.getAttribute('aria-description'),rtl?/הקלטות/:/recordings/);
  assert.equal(await q(bar+'.chatCamera').getAttribute('aria-disabled'),null);
  await layout('empty');
  await tap(bar+'.chatFile');await wait('.chatAttachmentSheet');
  assert.deepEqual(await q('.chatAttachmentSheet [data-attach]').evaluateAll(buttons=>buttons.map(b=>b.dataset.attach)),
   ['gallery','camera','place','contact','doc','poll','event','audio','stickers']);
  assert.deepEqual(await q('.chatAttachmentSheet [data-attach][aria-disabled=true]').evaluateAll(buttons=>buttons.map(b=>b.dataset.attach)),
   ['place','contact','poll','event','audio','stickers']);
  await layout('menu');await tap('.chatAttachmentSheet .gcFinish');
  const chatDraft=await q('#draft').inputValue();
  await tap(emoji);await wait('#agentPanel #emojis');
  await q('#agentPanel #emojiGrid [data-glyph]').first().tap();
  assert.ok(await q('#providerDraft').inputValue());assert.equal(await q('#draft').inputValue(),chatDraft);
  await tap(emoji);await q('#emojis').waitFor({state:'hidden'});await q('#providerDraft').fill('');
  await tap('#providerModel');await tap('[data-model="vision"]');await tap('[data-effort="high"]');
  await layout('model');await tap('#providerApply');await q('#providerApply').waitFor({state:'hidden'});
  const sends=()=>page.evaluate(()=>phoneMock.writes.filter(m=>m.op==='send'));
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await input.setInputFiles(['first.png','second.png','remove.png'].map(name=>({name,mimeType:'image/png',buffer:pixel})));
  const tray=q('.prTray .prAttachment');
  await tray.nth(2).waitFor();await wait('#providerSend:enabled');
  await tray.nth(2).locator('button').tap();await tray.nth(2).waitFor({state:'hidden'});
  await page.waitForFunction(()=>phoneMock.staging.some(m=>m.op==='mediaDrop'));
  await wait('#providerSend:enabled');await layout('media');assert.deepEqual(await sends(),[]);
  assert.ok(await q('#providerSwitch').isDisabled());assert.ok(await q('#providerModel').isDisabled());
  await page.evaluate(()=>phoneMock.holdSend=true);
  await q('#providerDraft').focus();
  await tap('#providerSend');
  await wait('#providerHistory .mine .waReceipt[data-status="1"]');
  assert(await q('#providerDraft').evaluate(el=>document.activeElement===el),'keep the keyboard for captionless sends');
  assert.equal(await q('#providerHistory .mine .waPreview').count(),2);
  const pendingImage=await q('#providerHistory .mine .waPreview img').last().elementHandle();
  await page.evaluate(()=>phoneMock.finishSend());
  await wait('#providerStop:enabled');
  await wait('#providerHistory .mine .waReceipt[data-status="2"]');
  const [first]=await sends();
  assert.equal(first.provider,'chatgpt');assert.equal(first.model,'vision');assert.equal(first.effort,'high');
  assert.equal(first.text,'');assert.equal(new Set(first.media).size,2);
  for(const token of first.media)assert.match(token,/^[a-f0-9]{32}$/);
  const staging=await page.evaluate(()=>phoneMock.staging);
  const parts=staging.filter(m=>m.op==='mediaChunk').map(m=>m.token);
  const dropped=staging.filter(m=>m.op==='mediaDrop').map(m=>m.token);
  assert.equal(parts.length,3);assert.equal(dropped.length,1);
  assert.deepEqual(parts.sort(),[...first.media,...dropped].sort());
  assert.ok(!first.media.includes(dropped[0]));
  await answer(first.room,'Two pictures.');
  const attachments=q('#providerHistory .waVisual .waPreview');
  await attachments.first().waitFor();assert.equal(await attachments.count(),2);
  assert(await pendingImage.evaluate(img=>img.isConnected),'accepted media must retain the original preview');
  const original=await attachments.last().locator('img').getAttribute('src');
  assert.match(original,/^blob:/);
  await attachments.last().tap();await wait('.prSheet img.prFull');
  assert.equal(await q('.prSheet img.prFull').getAttribute('src'),original);
  await tap('.prSheet .prSplit .prLink');
  // A model without native audio should offer on-device dictation to an editable draft.
  const blocked=await mic.boundingBox();
  await page.touchscreen.tap(blocked.x+blocked.width/2,blocked.y+blocked.height/2);
  await wait('#agentPanel .prSheet .gcPrimary');
  assert.equal(await page.evaluate(()=>phoneMock.writes.some(m=>m.op==='dictate')),false);
  await tap('#agentPanel .prSheet .gcPrimary');await tap('#agentPanel .gcFinish');
  await page.waitForFunction(()=>document.querySelector('#providerDraft').value==='Dictated text');
  assert.equal(await page.evaluate(()=>phoneMock.writes.find(m=>m.op==='dictate').language),rtl?'he-IL':'en-US');
  assert.equal((await sends()).length,1);assert.equal(await page.evaluate(()=>!!phoneMock.audio),false);
  await q('#providerDraft').fill('What is different?');await tap('#providerSend:enabled');await wait('#providerStop:enabled');
  const turns=await sends();assert.equal(turns.length,2);
  assert.equal(turns[1].room,first.room);assert.equal(turns[1].text,'What is different?');
  assert.equal(turns[1].media?.length||0,0);
  await answer(first.room,'Same image.');assert.equal(await attachments.count(),2);
  // Two chunks exercise the byte offset handshake. Frame extraction is native.
  await input.setInputFiles({name:'clip.mp4',mimeType:'video/mp4',buffer:Buffer.alloc(49153)});
  await wait('.prTray video');await wait('#providerSend:enabled');
  assert.match(await tray.textContent(),rtl?/4 תמונות.*בלי קול/:/4 video frames.*No audio/);
  const clip=await page.evaluate(()=>phoneMock.staging.slice(-3));
  assert.equal(clip[0].mode,'frames');assert.deepEqual(clip.slice(1).map(m=>m.offset),[0,49152]);
  await tap('#providerSend');await wait('#providerStop:enabled');
  assert.deepEqual((await sends())[2].media,[clip[1].token]);await answer(first.room,'Four stills.');
  await phase('codex','ready');await tap('#providerSwitch');await verb('codex',rtl?'בחירה':'Choose');
  await tap(card('codex'));await wait('#providerSwitch[data-choice=codex]');
  assert.equal(await attachments.count(),0);
  assert.equal(await page.evaluate(async url=>{
   const image=new Image();image.src=url;
   try{await image.decode();return true}catch{return false}
  },original),false,'Changing providers must invalidate the old local preview');
  await tap('#providerModel');await tap('[data-model="voice"]');await tap('#providerApply');
  assert.equal(await mic.getAttribute('aria-disabled'),null);
  // A separately enabled review keeps the rich, local draft player.
  await page.evaluate(()=>localStorage.setItem('genie.chat.reviewBeforeSend','true'));
  await tap(bar+'.chatMic');await wait('#agentPanel .gcFinish');
  await page.waitForFunction(()=>phoneMock.audio?.currentTime>.25);
  await tap('#agentPanel .gcFinish');await wait('.prTray .waPlayer .waDownload');await wait('#providerSend:enabled');
  const recordingTitle=await q('.prTray .prVoiceDraft strong').textContent();
  assert.match(recordingTitle,rtl?/הודעה קולית/:/Voice message/);
  assert.doesNotMatch(recordingTitle,/\.webm/i);
  assert.equal(await q('.prTray audio[controls]').count(),0);
  await wait('.prTray .waTrack input:not(:disabled)');
  const playLocal=async selector=>{
   await q(selector+' audio').evaluate(a=>{
    window.played=false;window.lastPlayer=a;a.muted=true;a.addEventListener('playing',()=>window.played=true,{once:true})
   });
   await tap(selector+' .waDownload');await page.waitForFunction(()=>window.played)
  };
  await playLocal('.prTray .waPlayer');await layout('voice-draft');
  assert.equal(await page.evaluate(()=>phoneMock.track.readyState),'ended');
  await page.evaluate(()=>phoneMock.audio.close());
  assert.equal((await sends()).length,3);
  const recording=await page.evaluate(()=>phoneMock.staging.find(m=>m.op==='mediaStart'&&m.provider==='codex'));
  assert.equal(recording.mode,'voice');assert(recording.recordingSeconds>0);
  await tap('#providerSend');await wait('#providerStop:enabled');
  const voice=(await sends())[3];assert.equal(voice.provider,'codex');assert.equal(voice.model,'voice');
  assert.equal(voice.media.length,1);assert.equal(voice.room,first.room);assert.equal(voice.text,'');
  assert(await page.evaluate(()=>lastPlayer.paused&&!lastPlayer.hasAttribute('src')&&!lastPlayer.isConnected));
  const sentPlayer=await q('#providerHistory .waPlayer audio').elementHandle();
  await answer(first.room,'Voice received.');
  assert(await sentPlayer.evaluate(el=>el.isConnected&&el===document.querySelector('#providerHistory .waPlayer audio')),
   'A delivery receipt and provider reply should preserve the original voice player');
  await sentPlayer.dispose();
  await wait('#providerHistory .waPlayer .stamp');await playLocal('#providerHistory .waPlayer');
  await wait('#providerHistory .waPlayer .face img');
  await layout('voice-sent');
  await tap('#providerSwitch');await verb('chatgpt',rtl?'בחירה':'Choose');await tap(card('chatgpt'));
  assert(await page.evaluate(()=>lastPlayer.paused&&!lastPlayer.hasAttribute('src')&&!lastPlayer.isConnected));
  assert.equal(await q('#providerHistory .waPlayer').count(),0);
  await q('#providerHistory .prAttachment').filter({hasText:rtl?'אינה זמינה להשמעה':'Playback unavailable'}).waitFor();
  assert.equal(await q('#providerHistory .prAttachment').filter({hasText:recordingTitle}).count(),1);
  await tap('#providerModel');await wait('[data-effort="high"][aria-pressed=true]');
  await tap('[data-effort=""]');await tap('#providerApply');await tap('#providerModel');
  await wait('[data-effort=""][aria-pressed=true]');
  await tap('#providerApply');
  assert.ok(await q('#providerWorkspace').isHidden());
  await page.evaluate(()=>{phoneMock.agentTools=true;genieProvidersChanged()});
  await wait('#providerWorkspace:enabled');await layout('workspace');
  assert.equal(await mic.getAttribute('aria-disabled'),null);
  await tap(bar+'.chatMic');await wait('#agentPanel .gcFinish');
  await page.waitForFunction(()=>phoneMock.audio?.currentTime>.25);
  await tap('#agentPanel .gcFinish');await wait('.prTray .waPlayer .waDownload');await wait('#providerSend:enabled');
  await page.evaluate(()=>phoneMock.audio.close());
  await input.setInputFiles({name:'talk.mp4',mimeType:'video/mp4',buffer:Buffer.alloc(49153)});
  await wait('.prTray video');await wait('#providerSend:enabled');
  assert.ok(await q('#providerWorkspace').isDisabled());
  const archived=await page.evaluate(()=>phoneMock.staging.filter(x=>x.op==='mediaStart').slice(-2));
  assert.deepEqual(archived.map(x=>x.mode),['workspace','workspace']);
  assert.match(await q('.prVoiceDraft').innerText(),rtl?/המודל לא ישמע/:/model won’t hear/);
  await q('#providerDraft').fill('Trim the video');await tap('#providerSend');await wait('#providerStop:enabled');
  const job=(await sends()).at(-1);
  assert.equal(job.agent,true);assert.equal(job.media.length,2);assert.equal(job.provider,'chatgpt');
  await page.evaluate(({room,id})=>genieAgentStep(room,id,'trim_video'),job);
  await q('#agentPanel .prStatus').filter({hasText:rtl?'חיתוך סרטון':'Trim video'}).waitFor();
  await answer(job.room,'Clip ready');await tap('.prActivity summary');
  await wait('#providerHistory .waPlayer .waTrack');
  await wait('.prActivity bdi');await tap('#providerWorkspace');await wait('.prFileRow');
  await layout('files');await tap('.prFileRow button');
  await q('.prFileName small').filter({hasText:rtl?'נשמר':'Saved'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>phoneMock.writes.filter(x=>x.op==='agentSave')),[{op:'agentSave',room:job.room,provider:'chatgpt',path:'out/intro.mp4'}]);
  await tap('#providerFileSheet .prDelete');
  assert.equal(await page.evaluate(()=>phoneMock.cleared),undefined);
  await tap('.prSheet .prDelete');await q('#agentPanel .prMask').waitFor({state:'hidden'});
  assert.equal(await q('#providerHistory .waPlayer').count(),0);
  await tap('#providerWorkspace');await wait('.prFiles p');await tap('[data-agent="false"]');
  await q('#providerDraft').fill('Just chat');await tap('#providerSend');await wait('#providerStop:enabled');
  assert.equal((await sends()).at(-1).agent,undefined);await answer(job.room,'Normal chat');
  await tap('#providerSwitch');await verb('codex',rtl?'בחירה':'Choose');await tap(card('codex'));
  await tap('#providerWorkspace');await wait('[data-agent="true"][aria-pressed=true]');await tap('[data-agent="true"]');
  await tap('#providerSwitch');await verb('chatgpt',rtl?'בחירה':'Choose');await tap(card('chatgpt'));
  await tap('#providerWorkspace');await wait('[data-agent="false"][aria-pressed=true]');
  await tap('[data-agent="true"]');
  const reopen=async()=>{
   await back();
   await page.evaluate(room=>agentPeer.open(agentPeer.contacts().find(c=>c.providerRoom==='phone:'+room)),first.room);
   await wait('#providerDraft')
  };
  // Interrupted recordings stay on this phone until an explicit review.
  // A real MediaRecorder encodes a synthetic tone, with no physical input.
  const starts=()=>page.evaluate(()=>phoneMock.staging.filter(x=>x.op==='mediaStart').length);
  const initialStarts=await starts(),initialSends=(await sends()).length;
  const record=async()=>{
   await tap(bar+'.chatMic');await wait('#agentPanel .gcFinish');
   await page.waitForFunction(()=>phoneMock.audio?.currentTime>.25)
  };
  const micReleased=async()=>{
   assert.equal(await page.evaluate(()=>phoneMock.track.readyState),'ended');
   await page.evaluate(()=>phoneMock.audio.close())
  };
  const localDraft=async()=>{
   await wait('.prTray .gcUseVoice');await wait('.prTray .waPlayer .waDownload');
   assert.equal(await starts(),initialStarts);assert.equal((await sends()).length,initialSends);
   assert(await q('#providerSend').isDisabled());assert(await q('#providerSwitch').isDisabled())
  };
  await record();await back();await micReleased();await localDraft();
  await reopen();await localDraft();
  await tray.first().locator(':scope > .icon').tap();await wait(bar+'.chatMic:enabled');
  await page.evaluate(()=>localStorage.setItem('genie.chat.recordingBack',JSON.stringify('ask')));
  await record();await back();await wait('.gcContinueRecording');await micReleased();
  await tap('.gcContinueRecording');await wait('.gcFinish');
  await page.waitForFunction(()=>phoneMock.audio?.currentTime>.25);
  await page.evaluate(()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));
   delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));
   localStorage.removeItem('genie.chat.recordingBack')
  });
  await micReleased();await localDraft();
  await tap('.prTray .waPlayer .waDownload');await wait('.prTray .waRate');
  await tap('.prTray .gcUseVoice');await wait('#providerSend:enabled');
  assert.equal(await starts(),initialStarts+1);assert.equal((await sends()).length,initialSends);
  await tray.first().locator(':scope > .icon').tap();await wait(bar+'.chatMic:enabled');
  // Normally the recorder Send itself submits exactly one attachment.
  await page.evaluate(()=>localStorage.removeItem('genie.chat.reviewBeforeSend'));
  await record();await tap('#agentPanel .gcFinish');await wait('#providerStop:enabled');await micReleased();
  assert.equal((await sends()).length,initialSends+1);
  const directVoice=(await sends()).at(-1);
  assert.equal(directVoice.media.length,1);assert.equal(directVoice.provider,'chatgpt');
  assert.equal(directVoice.room,first.room);assert.equal(directVoice.text,'');
  await answer(first.room,'Voice received directly');
  await page.evaluate(()=>localStorage.setItem('genie.chat.reviewBeforeSend','true'));
  // A completed, unsent voice recording and its video survive Back. Native
  // staging is reused. Their caption can never silently go on its own.
  await tap(bar+'.chatMic');await wait('#agentPanel .gcFinish');
  await page.waitForFunction(()=>phoneMock.audio?.currentTime>.25);
  await tap('#agentPanel .gcFinish');await wait('.prTray .waPlayer .waDownload');await wait('#providerSend:enabled');
  await page.evaluate(()=>phoneMock.audio.close());
  await input.setInputFiles(['saved.mp4','other.mp4'].map(name=>({name,mimeType:'video/mp4',buffer:Buffer.alloc(49153)})));
  const caption='Trim the clip. '.repeat(14);
  await wait('#providerSend:enabled');await q('#providerDraft').fill(caption);
  const before=await starts();await reopen();await wait('#providerSend:enabled');
  assert.equal(await tray.count(),3);await wait('.prTray .waPlayer .waDownload');assert.equal(await starts(),before);
  assert.equal(await q('#providerDraft').inputValue(),caption);
  // Native staging can expire while the original recording is still on
  // screen. No stale token retries, implicit re-preparation or silent sends.
  await page.evaluate(()=>phoneMock.expire());
  await tap('#providerSend');await wait('#providerPrepare:enabled');
  const refused=await sends(),stale=refused.at(-1);
  assert.equal(stale.media.length,3);assert.ok(await q('#providerSend').isDisabled());
  await reopen();await wait('#providerPrepare:enabled');
  assert.equal(await starts(),before);assert.equal(await tray.count(),3);
  assert.equal(await q('#providerDraft').inputValue(),caption);
  await wait('.prTray .waPlayer .waDownload');await layout('expired');
  await phase('chatgpt','signin');await wait('#providerPrepare:disabled');
  await phase('chatgpt','ready');await tap('#providerPrepare:enabled');
  await wait('#providerSend:enabled');assert.ok(await q('#providerPrepare').isHidden());
  assert.equal(await starts(),before+3);assert.deepEqual(await sends(),refused);
  assert.equal(await q('#providerDraft').inputValue(),caption);
  const oldSize=page.viewportSize();await page.setViewportSize({width:320,height:304});
  await page.waitForFunction(()=>{
   const el=document.querySelector('#providerSend'),b=el.getBoundingClientRect();
   return b.bottom<=innerHeight&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
  });
  await page.setViewportSize(oldSize);
  await tray.first().locator(':scope > .icon').tap();await tray.last().locator('button').tap();
  await q('#providerDraft').fill('');
  const drops=()=>page.evaluate(()=>phoneMock.staging.filter(x=>x.op==='mediaDrop').length),prior=await drops();
  await page.evaluate(()=>phoneMock.lost=true);await tap('#providerSend');await tap('#providerReview');
  assert.ok(await q('#providerPrepare').isHidden());
  const retry=(await sends()).at(-1);
  assert.equal(retry.room,stale.room);assert.equal(retry.provider,stale.provider);
  assert.equal(retry.media.length,1);assert.ok(!stale.media.includes(retry.media[0]));
  await wait('.prSheet .prAttachment');assert.match(await q('.prSheet').innerText(),/saved\.mp4/);
  await tap('.prSheet > .prLink:last-child');await wait('#providerWorkspace:enabled');
  assert.equal(await drops(),prior+1);assert.equal(await tray.count(),0);
  // Provider changes preserve independent text and a single reviewed excerpt.
  await q('#providerDraft').fill('Only for the first provider');
  await tap('#providerSwitch');await q('#providerContext').check();await q('#providerPicker .prPreview').fill('Reviewed excerpt');
  await tap(card('codex'));assert.equal(await q('#providerDraft').inputValue(),'');
  await q('#providerDraft').fill('Use it');await reopen();await wait('#providerSend:enabled');
  assert.equal(await q('#providerDraft').inputValue(),'Use it');await wait('.prContext:not(#providerReview)');
  await tap('#providerSend');await wait('#providerStop:enabled');
  const handoff=(await sends()).at(-1);assert.equal(handoff.provider,'codex');
  assert.match(handoff.text,/Reviewed excerpt/);assert.doesNotMatch(handoff.text,/Only for/);
  await page.evaluate(({room,id})=>genieAgentStep(room,id,'trim_video'),handoff);
  await reopen();await wait('#providerStop:enabled');
  await q('#agentPanel .prStatus').filter({hasText:rtl?'חיתוך סרטון':'Trim video'}).waitFor();
  await tap('#providerStop');await wait('#providerWorkspace:enabled');
  await phase('chatgpt','signin');await tap('#providerSwitch');await verb('chatgpt',rtl?'כניסה':'Sign in');
  await tap(card('chatgpt'));await tap('.prSheet .prSplit .prLink');
  assert.equal(await page.evaluate(()=>phoneMock.writes.filter(x=>x.op==='dismissSetup').length),1);
  await phase('chatgpt','ready');await tap('#providerSwitch');await verb('chatgpt',rtl?'בחירה':'Choose');
  await tap(card('chatgpt'));assert.equal(await q('#providerDraft').inputValue(),'Only for the first provider');
  await back();
  // Work on this has no access to a real source chat, Android file or model.
  // A generated output returns as a reviewed File, never a chat send.
  const sent=(await sends()).length,stagedCount=await starts();
  assert.equal(await page.evaluate(()=>agentPeer.workRuns()),false);
  assert.equal(await page.evaluate(()=>agentPeer.openWork({text:'Invalid',sourceKeys:['raw ID']})),false);
  assert.ok(await page.evaluate(()=>{
   phoneMock.cleared=false;
   const selected=new File(['synthetic'],'notes.txt',{type:'text/plain'});
   window.workReturn=async result=>{
    const output=await agentPeer.workFile(result),bytes=new Uint8Array(await output.arrayBuffer());
    let rejected=false;
    try{await agentPeer.workFile(result)}catch{rejected=true}
    phoneMock.output=[output.name,output.type,bytes.length,bytes[0],bytes.at(-1),rejected]
   };
   return agentPeer.openWork({text:'Draft from selected items',files:[selected],sourceKeys:['a'.repeat(64),'b'.repeat(64)],onResult:workReturn})
  }));
  await wait('#providerWork');assert.equal(await starts(),stagedCount);
  assert.equal(await q('#providerWork [data-provider]').count(),2);
  await tap('#providerWork [data-provider=chatgpt]');await wait('#providerSend:enabled');
  assert.equal(await q('#providerDraft').inputValue(),'Draft from selected items');
  assert.equal((await sends()).length,sent);assert.equal(await starts(),stagedCount+1);
  const task=await page.evaluate(()=>agentPeer.workRuns('a'.repeat(64))[0]);
  assert.equal(task.status,'pending');assert.equal(task.provider,'chatgpt');
  assert.deepEqual(Object.keys(task).sort(),['at','provider','room','status']);
  await back();
  assert.equal(await page.evaluate(key=>agentPeer.resumeWork('c'.repeat(64),key),task.room),false);
  assert.ok(await page.evaluate(key=>agentPeer.resumeWork('b'.repeat(64),key,workReturn),task.room));
  await wait('#providerSend:enabled');
  assert.equal(await q('#providerDraft').inputValue(),'Draft from selected items');
  await tap('#providerSend');await wait('#providerStop:enabled');
  const work=(await sends()).at(-1);assert.notEqual(work.room,first.room);assert.equal(work.agent,true);
  assert.equal(work.room,task.room);assert.deepEqual(work.workSources,['a'.repeat(64),'b'.repeat(64)]);
  assert.equal(work.text,'Draft from selected items');
  const waitTask=status=>page.waitForFunction(value=>agentPeer.workRuns('a'.repeat(64))[0]?.status===value,status);
  await waitTask('running');await answer(work.room,'File ready');await waitTask('ready');
  await tap('#providerWorkspace');await wait('.prReturn');
  await layout('return');await tap('.prReturn');
  await page.waitForFunction(()=>phoneMock.output);
  assert.deepEqual(await page.evaluate(()=>phoneMock.output),['intro.mp4','video/mp4',125000,65,66,true]);
  assert.equal((await sends()).length,sent+1);
  // Only the native fixture survives this restart. A new return handler
  // can access the original room without resending or leaking another task.
  const persisted=await page.evaluate(()=>phoneMock.snapshot());
  await page.reload();await wait('#stage.in-chat');await q('#stage').evaluate((e,d)=>e.dir=d,dir);
  await page.evaluate(rows=>{phoneMock.agentTools=true;phoneMock.restore(rows)},persisted);
  await waitTask('ready');
  assert.ok(await page.evaluate(key=>agentPeer.resumeWork('a'.repeat(64),key,async result=>{
   const file=await agentPeer.workFile(result);phoneMock.output=[file.name,file.size,result.room]
  }),task.room));
  await history('File ready');await tap('#providerWorkspace');await tap('.prReturn');
  await page.waitForFunction(()=>phoneMock.output);
  assert.deepEqual(await page.evaluate(()=>phoneMock.output),['intro.mp4',125000,task.room]);
  assert.equal((await sends()).length,0);
  await phase('codex','ready');await tap('#providerSwitch');await verb('codex',rtl?'בחירה':'Choose');await tap(card('codex'));
  await q('#providerDraft').fill('Unsent for another provider');await back();
  assert.ok(await page.evaluate(key=>agentPeer.resumeWork('b'.repeat(64),key),task.room));
  await history('File ready');assert.equal(await q('#providerDraft').inputValue(),'');
  await q('#providerDraft').fill('Cancel this follow-up');await tap('#providerSend:enabled');
  await waitTask('running');assert.equal((await sends())[0].workSources,undefined);
  assert.equal((await sends())[0].provider,'chatgpt');
  await tap('#providerStop:enabled');await waitTask('error');await back();
  assert.ok(await page.evaluate(()=>agentPeer.openWork({text:'Another run',sourceKeys:['a'.repeat(64)]})));
  await tap('#providerWork [data-provider=codex]');await wait('#providerSend:enabled');
  assert.deepEqual(await page.evaluate(()=>agentPeer.workRuns('a'.repeat(64)).map(x=>x.status)),['pending','error']);
  await q('#providerDraft').fill('');await back();
  assert.equal(await page.evaluate(()=>agentPeer.workRuns('a'.repeat(64)).length),1);
  await page.evaluate(()=>{phoneMock.hideLinks=true;genieProvidersChanged()});
  await page.waitForFunction(()=>!agentPeer.workRuns());
  assert.equal(await page.evaluate(key=>agentPeer.resumeWork('a'.repeat(64),key),task.room),false);
  await page.evaluate(()=>{phoneMock.hideLinks=false;genieProvidersChanged()});await waitTask('error');
  assert.ok(await page.evaluate(key=>agentPeer.resumeWork('b'.repeat(64),key),task.room));
  await history('File ready');await tap('#agentPanel .gcHead button:last-child');await tap('.prDelete');
  await page.waitForFunction(()=>!agentPeer.workRuns());
  assert.deepEqual(errors,[]);await page.context().close();return
 }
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
 await wait('#providerPicker [data-codex-device]');
 await tap(card('codex'));await page.waitForFunction(()=>phoneMock.writes.some(m=>m.op==='connect'&&m.provider==='codex'));
 assert.equal(await page.evaluate(()=>phoneMock.writes.some(m=>m.deviceCode)),false);
 await page.evaluate(()=>genieCodexSetup('downloading',42));
 assert.match(await q(card('codex')).innerText(),/42%/);
 await page.evaluate(()=>genieCodexSetup('ready',-1));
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
module.exports={phoneFixture};
if(require.main===module)(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-phone-ui-'));let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  browser=await chromium.launch({channel:'chrome'});
  for(const direction of ['ltr','rtl'])await exercise(browser,file,direction);
  for(const direction of ['ltr','rtl'])await exercise(browser,file,direction,true);
  console.log('Provider setup, sign-in cancellation, errors, context, switching, stops, isolated computer chats, models, effort, emoji, media, agent workspace, activity, Save and clear passed in LTR and RTL')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
