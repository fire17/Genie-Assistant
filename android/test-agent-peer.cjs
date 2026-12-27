// Exercise the shared phone UI and real pairing protocol in disposable browser
// contexts. The endpoint and clipboard are in memory. No accounts or messages.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
const portraitFor=require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../src/chat/agent-icons.js'),'utf8')+'\nagentPortrait');
const photo='data:image/jpeg;base64,QQ==';
assert.equal(portraitFor({avatar:photo,harness:'Codex'}),photo);
assert.equal(portraitFor({name:'Claude',model:'Gemini',avatar:'https://example.invalid/photo'}),'');
assert.equal(portraitFor({harness:'Codex CLI'}),portraitFor({harness:'OpenAI'}));
const transport=`
 export default async function(){}
 export const IrohLink={async bind(){
  let accept;
  window.greet=(browser=false)=>{
   const raw=atob(window.copied.split('GC1-')[1].slice(0,64).replace(/-/g,'+').replace(/_/g,'/'));
   const claim=Array.from(raw.slice(32),c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
   const hello={kind:'hello',v:1,voice:true,id:'1'.repeat(32),claim,greeting:'Sample greeting',
    profile:{name:'Sample agent',scope:'agent',harness:'Codex',model:'Sample model',via:'monitor',device:'Test Mac',session:'Draft',user:'Tester'}};
   if(browser){
    delete hello.claim;
    hello.contact=window.copied.split('.').at(-1)
   }
   const frame=data=>{
    const body=new TextEncoder().encode(JSON.stringify(data)),size=new Uint8Array(4);
    new DataView(size.buffer).setUint32(0,body.length);return [size,body]
   };
   const frames=frame(hello),ids={};let resume;
   const push=(...parts)=>{frames.push(...parts);resume?.();resume=null};
   window.rename=()=>push(...frame({kind:'profile',id:'2'.repeat(32),profile:{...hello.profile,name:'Updated agent',harness:'Claude Code'}}));
   window.receipt=(kind,status)=>push(...frame({kind:'receipt',id:ids[kind],status}));
   window.deliverNote=()=>{
    const id='3'.repeat(32),body='OggS' + String.fromCharCode(0).repeat(24) + 'OpusHead';
    push(...frame({kind:'voiceStart',id,text:'Test note',size:body.length}),
     ...frame({kind:'voicePart',id,data:btoa(body)}),...frame({kind:'voiceEnd',id}))
   };
   window.drop=()=>push(new Uint8Array(4));
   accept({remoteId:()=>'a'.repeat(64),async readExact(){
    if(!frames.length)await new Promise(resolve=>resume=resolve);
    return frames.shift()
   },close(){},write(bytes){
    const data=JSON.parse(new TextDecoder().decode(bytes.slice(4)));
    ids[data.kind]=data.id;window.writes.push(data.kind);
    if(data.kind==='begin'){
     window.offer=data;
     push(...frame({kind:'ready',id:data.id}))
    }
    if(data.kind==='part')window.audioChunks.push(atob(data.data));
    if(data.kind==='finish')push(...frame({kind:'receipt',id:data.id,status:'delivered'}))
   }})
  };
  return {nodeId:()=>'e'.repeat(64),accept:()=>new Promise(resolve=>accept=resolve),close(){accept?.(null)}}
 }}
`;

// Actual WebM encoder, IndexedDB, review UI, private stream and receipt.
// A synthetic oscillator replaces the microphone. No media leaves the page.
async function voiceRoundTrip(p){
 const q=s=>p.locator(s),tap=s=>q(s).tap();
 await p.evaluate(()=>{
  window.audioChunks=[];
  const context=window.syntheticContext=new AudioContext();
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
   await context.resume();
   const tone=context.createOscillator(),out=context.createMediaStreamDestination();
   tone.connect(out);tone.start();
   window.testTrack=out.stream.getAudioTracks()[0];return out.stream
  }}});
 });
 await tap('.gcEdit .chatMic');
 await p.waitForFunction(()=>window.testTrack&&document.querySelector('.gcRecording time')?.textContent==='0:01');
 // A send now reaches the outbox immediately. A failed local write
 // must recover the original, playable draft without another send.
 await p.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){
   IDBObjectStore.prototype.put=put;
   throw new DOMException('Synthetic write failure','UnknownError')
  }
 });
 await tap('.gcFile .gcFinish');
 await q('#agentNotice:not(:empty)').waitFor();
 await q('.gcFile .gcVoicePlayer').waitFor();
 assert.equal(await p.evaluate(()=>testTrack.readyState),'ended');
 assert(!await p.evaluate(()=>writes.includes('begin')));
 await p.evaluate(()=>window.drop());
 await p.waitForFunction(()=>/Waiting to reconnect|ממתינים לחיבור מחדש/.test(document.querySelector('.gcHealth').textContent));
 await tap('.gcFile .gcSend');
 await q('.gcMine.gcVoice .gcReceipt[data-status=sending] .waReceipt[data-status="1"]').waitFor();
 const pendingRecording=await q('.gcMine.gcVoice audio').elementHandle();
 assert(!await p.evaluate(()=>writes.includes('begin')));
 await p.evaluate(()=>window.greet());
 await q('.gcMine.gcVoice .gcReceipt[data-status=delivered]').waitFor();
 assert.equal(await q('.gcMine.gcVoice').count(),1);
 assert(await pendingRecording.evaluate(e=>e.isConnected),'ack must retain the pending player');
 assert.match(await q('.gcMine.gcVoice audio').getAttribute('aria-label'),/(?:Voice message|הודעה קולית) \(0:\d\d\)/);
 const result=await p.evaluate(async()=>{
  await syntheticContext.close();
  const bytes=audioChunks.join('');
  return [offer.voice,bytes.length===offer.size,bytes.length>200,
   Array.from(bytes.slice(0,4),x=>x.charCodeAt(0)),writes.filter(k=>k==='finish').length]
 });
 assert.deepEqual(result,[true,true,true,[26,69,223,163],1]);
 await tap('.gcMine.gcVoice .waDownload');
 await p.waitForFunction(()=>document.querySelector('.gcMine.gcVoice audio')?.currentTime>0)
}

async function run(browser,dir,recording=false,photo=false){
 const rtl=dir==='rtl',label=(he,en)=>rtl?he:en;
 const p=await browser.newPage({viewport:{width:rtl?360:410,height:rtl?740:920},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4200);
 await p.route('**/*',r=>{
  if(r.request().resourceType()==='document')return r.fulfill({contentType:'text/html',body:markup});
  if(r.request().url().endsWith('/irohman_web.js'))return r.fulfill({contentType:'text/javascript',body:transport});
  return r.abort()
 });
 await p.addInitScript(()=>{
  window.writes=[];
  window.WebSocket=class{constructor(){throw Error('unexpected connection')}};
  Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){window.copied=text}}})
 });
 await p.goto('https://example.invalid/?phone&messages');
 const q=s=>p.locator(s),tap=s=>q(s).tap(),text=s=>q(s).textContent();
 await q('#stage.in-chat').waitFor();
 await q('#stage').evaluate((e,d)=>e.dir=d,dir);
 const checkPanel=async view=>{
  await q('#stage[data-peer='+view+'] #agentPanel').waitFor();
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('.glass-content')).opacity==='0');
  assert(await q('#inbox').evaluate(e=>e.closest('.glass-content').inert));
  assert.equal(await q('#appDock').isVisible(),false);
  assert.equal(await q('#agentPanel').evaluate(e=>getComputedStyle(e).direction),dir);
  const head=await q('.gcHead').boundingBox(),back=await q('.gcBack').boundingBox();
  assert.equal(back.x+back.width/2>head.x+head.width/2,rtl);
  assert.equal(await q('.gcBack svg').evaluate(e=>Math.sign(e.getScreenCTM().a)),rtl?1:-1);
  assert.equal(await q('.gcBack').getAttribute('aria-label'),label('חזרה','Back'))
 };
 const ready=async()=>{
  await checkPanel('pair');
  await q('.gcPrimary:enabled').waitFor();
  assert.equal(await text('.gcState'),label('בתוקף לחמש דקות','Valid for five minutes'))
 };
 const connect=()=>tap('#chatRows .feedConnect');
 await tap('#compose');await connect();await ready();
 assert.equal(await text('.gcHead strong'),label('שיחה חדשה','New chat'));
 assert.equal(await q('.gcCmd').count(),0);
 await tap('.gcPrimary');
 assert(await p.evaluate(()=>/^Connect via https:\/\/assistant\.akeyo\.io\/agent\.txt GC1-[\w-]{64}\nBrowser chat: https:\/\/assistant\.akeyo\.io\/agent\/index\.html#chat=[a-f0-9]{64}\.\d{13}$/.test(window.copied)));
 assert.equal(await text('.gcState'),label('ממתינים לסוכן שלך…','Waiting for your agent…'));
 // If clipboard access is denied, the selected fallback must disappear on Back.
 await p.evaluate(()=>{window.GenieHost={exportInvite:()=>false}});
 await tap('.gcPrimary');
 assert(await q('.gcManual').evaluate(e=>e.readOnly&&e.dir==='ltr'&&e.value===window.copied&&e.selectionStart===0&&e.selectionEnd===e.value.length));
 await tap('.gcBack');await q('.glass-content:not([inert]) #inbox').waitFor();
 assert.equal(await q('.gcManual').count(),0);
 await p.evaluate(()=>{delete window.GenieHost;window.previous=window.copied});
 await connect();await ready();await tap('.gcPrimary');
 assert(await p.evaluate(()=>window.copied!==window.previous));
 await p.evaluate(()=>window.greet());await checkPanel('chat');
 if(photo){
  assert.equal(await q('.gcReact svg').count(),0);
  await p.evaluate(()=>window.audioChunks=[]);
  await q('.gcEdit input').setInputFiles({name:'photo.jpg',mimeType:'image/jpeg',
   buffer:require('node:fs').readFileSync(require.resolve('../docs/iphone/genie-chat-v1.jpg'))});
  await p.waitForFunction(()=>document.querySelector('.gcFile img')?.naturalWidth>0);
  assert.ok((await q('.gcFile img').boundingBox()).width>220);
  await tap('.gcFile .gcSend:enabled');
  await q('.gcMine .gcReceipt[data-status=delivered]').waitFor();
  await p.waitForFunction(()=>document.querySelector('.gcMine .waPreview img')?.naturalWidth>0);
  assert.equal(await q('.gcMine .genieMedia a').isVisible(),false);
  assert.equal(await q('.gcTransfer').count(),0);
  await tap('.gcMine .waPreview');await q('.geniePicture[open] img').waitFor();
  await tap('.geniePicture button');await q('.geniePicture').waitFor({state:'detached'});
  assert.equal(await p.evaluate(()=>window.writes.filter(x=>x==='begin').length),1);
  assert.deepEqual(errors,[]);await p.context().close();return
 }
 assert.equal(await text('.gcWho strong'),'Sample agent');
 assert.equal(await text('.gcWho .gcHealth'),label('מחובר','Connected'));
 assert.equal(await text('.gcWho small'),'Codex · Test Mac · Draft · Tester');
 const portrait=async selector=>q(selector+' .face img').evaluate(async image=>{await image.decode();return decodeURIComponent(image.src)});
 const codex=await portrait('.gcWho');
 assert.match(codex,/viewBox="0 0 716 716"/);
 assert.equal(await text('.gcText'),'Sample greeting');
 if(recording){
  await voiceRoundTrip(p);
  assert.deepEqual(errors,[]);await p.context().close();return
 }
 await q('.gcEdit textarea').fill('Local draft');
 await tap('.gcWho');await checkPanel('profile');
 assert.equal(await text('.gcHead strong'),label('פרטי הסוכן','Agent details'));
 assert.equal(await text('.gcProfile h2'),'Sample agent');
 assert.match(await text('.gcAttributes'),/Codex.*Sample model.*Test Mac.*Draft.*Tester.*Monitor/);
 assert.equal(await portrait('.gcProfile'),codex);
 await p.evaluate(()=>window.rename());await q('.gcProfile h2').getByText('Updated agent').waitFor();
 const claude=await portrait('.gcProfile');assert.match(claude,/#D97757/);
 await tap('.gcRemove');await tap('.gcCancel');
 await p.keyboard.press('Escape');await checkPanel('chat');
 assert.equal(await text('.gcWho strong'),'Updated agent');
 assert.equal(await q('.gcEdit textarea').inputValue(),'Local draft');
 assert.equal(await portrait('.gcWho'),claude);
 const sendText=async value=>{await q('.gcEdit textarea').fill(value);await tap('.gcEdit .gcSend')};
 const draft=q('.gcEdit textarea');
 const face=el=>el.evaluate(e=>{
  const c=getComputedStyle(e);
  return [c.fontFamily,c.fontSize,c.fontWeight,c.letterSpacing]
 });
 assert.deepEqual(await face(draft),await face(q('.gcBubble .gcText').first()),'agent input matches message typography');
 await draft.focus();
 for(const keys of [{keyCode:229},{isComposing:true},{repeat:true}])
  await draft.dispatchEvent('keydown',{key:'Enter',...keys});
 assert.equal(await draft.inputValue(),'Local draft','IME confirmation and key repeats must not send a draft');
 // Hold the real outbox write while the user edits or reopens the same chat.
 const holdReply=async()=>{
  await q('.gcReplyNote').evaluate(button=>button.click());
  await p.evaluate(()=>{
   window.geniePeerStorage={item:()=>new Promise((_,reject)=>{
    window.rejectWrite=()=>{delete window.geniePeerStorage;delete window.rejectWrite;reject(Error('storage'))}
   })}
  });
  await sendText('  Pending reply  ');
  await p.waitForFunction(()=>window.rejectWrite);
  assert.equal(await q('.gcMine .gcMessageReceipt[data-status=sending] .waReceipt[data-status="1"]').count(),1,
   'pending reply must appear before storage or transport finishes');
  assert.equal(await draft.inputValue(),'')
 };
 const rejectWrite=()=>p.evaluate(async()=>{window.rejectWrite();await new Promise(requestAnimationFrame)});
 await holdReply();
 await tap('.gcWho');await tap('.gcBack');
 await rejectWrite();
 assert.equal(await draft.inputValue(),'  Pending reply  ','restore into the reopened editor');
 assert.equal(await text('.gcQuotedNote bdi'),'↪ Sample greeting');
 assert.equal(await q('.gcMine').count(),0,'a rolled back message cannot stay in the timeline');
 assert(await q('.gcEdit .gcSend').isEnabled());
 await tap('.gcUnquote');
 await holdReply();await draft.fill('A new thought');await draft.evaluate(el=>el.setSelectionRange(2,5));await rejectWrite();
 assert.equal(await draft.inputValue(),'A new thought');
 assert.deepEqual(await draft.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd]),[true,2,5]);
 assert.equal(await q('.gcQuotedNote').count(),0,'do not attach an old quote to a new draft');
 await holdReply();await draft.fill('Edited');await draft.fill('');await rejectWrite();
 assert.equal(await draft.inputValue(),'','respect an explicit clear');
 assert.equal(await q('.gcQuotedNote').count(),0);
 const row='.agentRow[data-contact^=agent-]';
 await holdReply();await tap('.gcBack');await rejectWrite();
 assert.equal(await q(row).evaluate(el=>el.chatPerson.posts.at(-1).text),'Sample greeting','remove the failed send from persisted previews');
 assert.equal(await text(row+' .summary small'),label('טיוטה','Draft')+' ·   Pending reply  ','show the restored draft above that preview');
 await tap(row);
 assert.equal(await draft.inputValue(),'  Pending reply  ');
 assert.equal(await text('.gcQuotedNote bdi'),'↪ Sample greeting');
 await tap('.gcUnquote');
 const react=async()=>{
  const bubble=q('.gcBubble:not(.gcMine)').first();
  await bubble.scrollIntoViewIfNeeded();
  const badge=bubble.locator('.gcReact[data-reacted]');
  if(await badge.count())await badge.tap();
  else{
   const box=await bubble.boundingBox();
   await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();
   await q('.gcReactions .reactionRail').waitFor();await p.mouse.up()
  }
  await q('.gcReactions button').first().tap()
 };
 const message='.gcMessageReceipt',reaction='.gcReactionReceipt';
 const confirm=async(kind,status,expected)=>{
  const sel=kind==='text'?message:reaction;
  await p.waitForFunction(k=>window.writes.includes(k),kind);
  await p.evaluate(([k,s])=>window.receipt(k,s),[kind,status]);
  await q(sel+'[data-status="'+status+'"]').waitFor();
  assert.equal(await text(sel+' summary'),(kind==='text'?'':label('תגובה · ','Reaction · '))+expected)
 };
 await sendText('**Sample text**');
 const pendingText=await q('.gcMine').elementHandle();
 assert(await q('.gcEdit textarea').evaluate(el=>el===document.activeElement),'agent Send dropped keyboard focus');
 assert(await draft.evaluate(el=>!el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',repeat:true,cancelable:true}))),
  'holding Enter must not insert a blank line after sending');
 await confirm('text','stored',label('נשמר במחשב','Saved on computer'));
 assert.equal(await text('.gcMine .gcText strong'),'Sample text');
 assert(await pendingText.evaluate(e=>e.isConnected&&e.querySelector('.waReceipt').dataset.status==='2'));
 await tap(message+' summary');
 assert.match(await text(message+'[open] p'),/אין אישור מסירה|Delivery to the agent is unconfirmed/);
 await confirm('text','queued',label('בתור של Codex','Queued in Codex'));
 await confirm('text','accepted',label('הגשר אישר','Bridge accepted'));
 await confirm('text','monitor',label('המאזין פעיל','Monitor active'));
 await confirm('text','delivered',label('נמסר לשיחה','Delivered to session'));
 await tap(message+' summary');
 await react();
 await confirm('reaction','stored',label('נשמר במחשב','Saved on computer'));
 await tap(reaction+' summary');await q(reaction+'[open] p').waitFor();
 assert.equal(await q('.gcReceipt[data-status=read]').count(),0);
 await confirm('reaction','read',label('נקרא','Read'));
 assert.equal(await q(message).getAttribute('data-status'),'delivered');
 await confirm('text','read',label('נקרא','Read'));
 assert(await q('.gcStream').evaluate(e=>e.scrollWidth===e.clientWidth));
 await q('.gcStream').evaluate(el=>{
  const filler=document.createElement('div');filler.id='olderPosts';filler.style.minHeight='1600px';
  el.prepend(filler);el.scrollTop=0
 });
 await q('#agentPanel .waCatchUp .waDown svg').waitFor();
 await tap('#agentPanel .waCatchUp');
 await p.waitForFunction(()=>{
  const s=document.querySelector('.gcStream');
  return document.querySelector('#agentPanel .waCatchUp')?.hidden&&s.scrollHeight-s.scrollTop-s.clientHeight<2
 });
 await q('#olderPosts').evaluate(el=>el.remove());
 await p.evaluate(()=>window.deliverNote());
 await q('.gcVoice .waPlayer .waDownload').waitFor();
 assert.equal(await q('.gcVoice audio[controls]').count(),0);
 assert.equal(await q('.gcVoice .waTrack input').count(),1);
 const swipe=async (locator,sign=rtl?-1:1,vertical=0)=>{
  const box=await locator.boundingBox(),x=box.x+box.width*.5,y=box.y+box.height*.5;
  await p.mouse.move(x,y);await p.mouse.down();
  await p.mouse.move(x+80*sign,y+vertical,{steps:8});await p.mouse.up()
 };
 const voice=q('.gcVoice .gcText');
 assert(await q('.gcVoice .gcReplyNote').evaluate(el=>el.offsetWidth<=2));
 await swipe(voice,0,42);
 assert.equal(await q('.gcQuotedNote').count(),0);
 assert.equal(await q('.gcVoice audio').getAttribute('aria-label'),'Test note');
 // Start a real touch sequence beside the text bubble.
 const session=await p.context().newCDPSession(p);
 const line=await q('.gcPeerRow.mine').first().boundingBox();
 const y=line.y+line.height*.5,x=line.x+line.width*(rtl?.86:.14);
 const fire=(type,distance)=>session.send('Input.dispatchTouchEvent',{
  type,touchPoints:type==='touchEnd'?[]:[{x:x+(rtl?-1:1)*distance,y}]
 });
 await fire('touchStart',0);
 for(const d of [12,30,64,86])await fire('touchMove',d);
 await fire('touchEnd',0);await session.detach();
 await q('.gcQuotedNote').waitFor();
 assert.equal(await text('.gcQuotedNote bdi'),'↪ Sample text');
 assert.equal(await text('.gcQuotedNote bdi strong'),'Sample text');
 await tap('.gcUnquote');
 await q('.gcEdit textarea').fill('A draft');
 await swipe(voice);await q('.gcQuotedNote').waitFor();
 assert.equal(await q('.gcEdit textarea').inputValue(),'A draft');
 assert.equal(await text('.gcQuotedNote bdi'),'↪ 🎙 Test note');
 await tap('.gcUnquote');assert.equal(await q('.gcQuotedNote').count(),0);
 await q('.gcEdit textarea').fill('');
 await swipe(voice,rtl?1:-1);await q('.gcQuotedNote').waitFor();
 assert(await q('.gcEdit .chatMic').isVisible());
 await q('.gcEdit input').setInputFiles({name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('sample')});
 await q('.gcFile .gcSend:enabled').waitFor();
 await p.evaluate(()=>window.drop());await q('.gcFile .gcSend:disabled').waitFor();
 assert.equal(await text('.gcWho .gcHealth'),label('ממתינים לחיבור מחדש','Waiting to reconnect'));
 await tap('.gcFile button:first-child');
 await sendText('Offline draft');await react();
 await q('.gcPeerRow:last-child .gcMine .gcReceipt[data-status=sending]').waitFor();
 assert.equal(await text('.gcPeerRow:last-child .gcMine .gcNoteTitle'),'↪ 🎙 Test note');
 await tap('.gcPeerRow:last-child .gcNoteTitle');
 assert(await q('.gcVoice').evaluate(b=>document.activeElement===b));
 assert.equal(await q('.gcQuotedNote').count(),0);
 assert.equal(await text('.gcPeerRow:last-child .gcMine summary'),label('ממתין לחיבור','Waiting to send'));
 await q(reaction+'[data-status="sending"]').waitFor();
 await tap('.gcBack');await q('.glass-content:not([inert]) #inbox').waitFor();
 assert.equal(await text(row+' .gcIdentity'),'Claude Code · Test Mac · Draft · Tester');
 assert.equal(await text(row+' .summary small'),'Offline draft');
 assert.equal(await portrait(row),claude);
 await tap(row);await checkPanel('chat');
 assert.equal(await q('.gcReceipt[data-status=sending]').count(),2);
 await tap('.gcWho');await tap('.gcRemove');await tap('.gcWarn .gcRemove');
 await q('.glass-content:not([inert]) #inbox').waitFor();
 assert.equal(await q('.agentRow[data-contact^=agent-]').count(),0);
 await tap('#inboxMore');
 await q('#menu').getByText(label('מקורות הודעות','Message sources')).tap();
 const provider=rtl?'telegram':'gmail';
 await tap('.feedItem[data-provider='+provider+']');await ready();
 assert.match(await text('.gcCmd'),new RegExp('pair --scope '+provider+'$'));
 assert.equal(await q('.gcCmd').evaluate(e=>getComputedStyle(e).direction),'ltr');
 await tap('.gcPrimary');
 assert(await p.evaluate(()=>/^GC1-[\w-]{64}$/.test(window.copied)));
 assert.equal(await text('.gcState'),label('ממתינים לחיבור מהמחשב…','Waiting for your computer…'));
 await p.keyboard.press('Escape');await q('.glass-content:not([inert]) #inbox').waitFor();
 assert.deepEqual(await p.evaluate(()=>window.writes),['welcome','received','text','reaction','received']);
 // A browser arriving on the shared address automatically opens the
 // phone conversation. No extra phone gesture or helper claim is used.
 await tap('#compose');await connect();await ready();await tap('.gcPrimary');
 await p.evaluate(()=>window.greet(true));
 await checkPanel('chat');
 assert.equal(await text('.gcWho .gcHealth'),label('צ׳אט דפדפן · זהות לא מאומתת','Browser chat · Unverified'));
 assert.deepEqual(errors,[]);
 await p.context().close()
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const dir of ['ltr','rtl']){await run(browser,dir,true);await run(browser,dir)}
  for(const dir of ['ltr','rtl'])await run(browser,dir,false,true);
  console.log('Agent photo preview, full screen, pairing, profiles, text and reaction receipts, offline sends, revocation and private provider codes passed in both directions')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
