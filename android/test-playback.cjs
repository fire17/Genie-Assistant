// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-playback-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(5500);
  // Procedural silent WAV. No account, exported messages, or recordings.
  const long=Buffer.alloc(44+9*1024*1024),short=Buffer.alloc(44+12*32000);
  for(const data of [long,short]){
   data.write('RIFF',0);data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);
   data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
   data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);
   data.write('data',36);data.writeUInt32LE(data.length-44,40);
  }
  const urls=[];
  await p.route('**/*',async r=>{
   const req=r.request();
   if(req.resourceType()==='document')return r.fulfill({contentType:'text/html',path:file});
   if(req.resourceType()!=='media')return r.abort();
   urls.push(req.url());
   const data=req.url().endsWith('T'.repeat(26))?long:short;
   const offset=Number(req.headers().range?.match(/^bytes=(\d+)-/)?.[1]||0);
   try{await r.fulfill({body:data.subarray(offset),status:206,contentType:'audio/wav',headers:{
    'accept-ranges':'bytes','cache-control':'no-store','content-range':'bytes '+offset+'-'+(data.length-1)+'/'+data.length
   }})}catch{}
  });
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   // Load the actual friend lifecycle so a state reply on resume can still
   // bind and check it while a single-use playback claim is outstanding.
   window.friendRequests=0;
   window.GenieHost.friendRequest=()=>{window.friendRequests++};
   const at=Date.now(),out={id:'1',kind:'audio',seconds:295,text:'קול',caption:'',waveform:btoa(Array.from({length:64},(_,i)=>String.fromCharCode(12+Math.floor(20*Math.abs(Math.sin(i)*Math.cos(i*.24))))).join('')),at},token='T'.repeat(26);
   window.ops=[];window.ready=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const v=r.op==='state'?{phase:'online',linked:true,rev:window.rev||(window.refresh?3:2)}:
     r.op==='list'?{chats:[{...out,jid:'test@example',name:'אור'},
      {...out,at:at-1,jid:'played@example',name:'Played',incomingPlayed:true,seconds:10},
      {...out,at:at-2,jid:'file@example',name:'Music',text:'🎵 Audio',fileAudio:true},
      {...out,at:at-3,jid:'plain@example',name:'Plain',kind:'text',text:'voice-note.webm'},
      {...out,at:at-4,jid:'legacy@example',name:'Legacy',seconds:0}]}:
     r.op==='thread'?{messages:window.batch||[{...out,star:!!window.refresh,incomingPlayed:!!window.refresh},{id:'2',kind:'once',text:'(1)',at:at-1500}]}:
     r.op==='played'?{ok:true}:
     r.op==='openAudio'?{token:window.batch?r.id.repeat(26):token}:
     r.op==='pollAudio'?{status:ready?'ready':'loading',size:9437228,received:5000000}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const summary=name=>p.locator('#chatRows .contact').filter({hasText:name}).locator('.summary');
  await summary('אור').locator('.voicePreview').waitFor();
  assert.match(await summary('אור').locator('small').textContent(),/\(4:55\)$/);
  assert.equal(await summary('Played').locator('.voicePreview[data-played=true]').count(),1);
  assert.equal(await summary('Music').locator('.previewMusic').count(),1);
  assert.equal(await summary('Plain').locator('small').textContent(),'voice-note.webm');
  assert.equal(await summary('Plain').locator('.voicePreview').count(),0);
  assert.match(await summary('Legacy').locator('small').textContent(),/^(הודעה קולית|Voice message)$/);
  assert.equal(await p.evaluate(()=>ops.some(o=>['openAudio','played'].includes(o.op))),false);
  await p.locator('#chatRows').getByText('אור').first().click();
  const key=p.locator('#history .waDownload');
  const played=()=>p.evaluate(()=>ops.filter(r=>r.op==='played'));
  await key.waitFor();assert.equal(await key.count(),1);
  const seek=p.locator('#history .waTrack input'),speed=p.locator('#history .waRate');
  const face=p.locator('#history .waPlayer .face'),mic=p.locator('#history .waPlayedMic');
  assert(await face.isVisible()&&await mic.isVisible()&&await speed.isHidden());
  assert.equal(await p.locator('#history .waListenTime').innerText(),'4:55');
  assert.equal(await seek.getAttribute('aria-valuetext'),'0:00 / 4:55');
  assert.match(await p.locator('#history .waTrack path').first().getAttribute('d'),/v26/);
  await seek.press('ArrowRight');assert.equal(await seek.inputValue(),'5');
  await key.click();await key.getByText('52%').waitFor();
  await key.click();await p.waitForFunction(()=>ops.some(r=>r.op==='closeAudio'));
  assert.equal(urls.length,0);
  assert.deepEqual(await played(),[],'opening and cancelling a download is not playing');
  assert.equal(await p.locator('#history .waPlayedMic').getAttribute('data-played'),'false');
  await p.evaluate(()=>{window.ready=true});
  await key.click();
  await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.duration>290);
  assert(urls.length>0&&urls.every(u=>u==='https://appassets.androidplatform.net/genie-audio/'+'T'.repeat(26)));
  await p.waitForFunction(()=>{const a=document.querySelector('audio.waMedia');return !a.paused&&a.currentTime>=5});
  await p.waitForFunction(()=>ops.some(r=>r.op==='played'));
  assert.deepEqual(await played(),[{op:'played',jid:'test@example',id:'1',transfer:'T'.repeat(26)}]);
  await p.locator('#history .waPlayedMic[data-played=true]').waitFor({state:'attached'});
  assert(await face.isHidden()&&await speed.isVisible());
  for(const rate of [1.5,2,1,1.5]){
   await speed.click();
   assert.equal(await p.evaluate(()=>document.querySelector('audio.waMedia').playbackRate),rate)
  }
  await key.click();
  await p.waitForFunction(()=>document.querySelector('audio.waMedia').paused);
  await seek.evaluate(el=>{el.value='184';el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))});
  assert.equal(await seek.getAttribute('aria-valuetext'),'3:04 / 4:55');
  await seek.press('ArrowLeft');
  await p.waitForFunction(()=>document.querySelector('audio.waMedia').currentTime===179);
  // A receipt, star, or reaction can redraw the entire bubble.
  await key.click();await p.waitForFunction(()=>!document.querySelector('audio.waMedia').paused);
  await p.evaluate(()=>{window.currentAudio=document.querySelector('audio.waMedia');window.refresh=true;document.dispatchEvent(new Event('visibilitychange'))});
  await p.locator('#history .messageStar').waitFor();
  assert(await p.evaluate(()=>currentAudio===document.querySelector('audio.waMedia')&&!currentAudio.paused&&currentAudio.currentTime>=179));
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='openAudio').length),2);
  assert.equal((await played()).length,1,'seek, redraw and resume must not duplicate receipt');
  assert.equal(await speed.textContent(),'1.5×');
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'player.png')});
  await p.evaluate(()=>{document.querySelector('audio.waMedia').currentTime=284});
  await p.waitForFunction(()=>document.querySelector('audio.waMedia').currentTime>=284);
  await p.evaluate(()=>waChat.bind(null));await key.waitFor();
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeAudio').length===2);
  assert.equal(await p.evaluate(()=>ops.some(r=>r.op==='media')),false);
  assert.equal(await p.locator('audio.waMedia').count(),0);
  // Returning to the note starts where we left off, not at the beginning.
  await key.click();
  await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.currentTime>=284);
  await p.evaluate(()=>{document.querySelector('audio.waMedia').currentTime=294.83});
  await p.waitForFunction(()=>!document.querySelector('audio.waMedia'));
  assert.equal(await seek.inputValue(),'0');
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeAudio').length===3);
  // A tap captures this run only. Use real media end events and separate
  // tokens to check ordering, cancellation and release of the previous clip.
  const thread=async(...posts)=>p.evaluate(async posts=>{
   const base=new Date().setHours(12,0,0,0);
   window.batch=posts.map((post,i)=>({kind:'audio',seconds:12,at:base+i*1000,text:'קול',id:'ABCD'[i],...post})).reverse();
   await waChat.open(waChat.rows[0]);ops.length=0
  },posts);
  const button=id=>p.locator('#history [data-wa-id="'+id+'"] .waDownload');
  const playing=async id=>p.waitForFunction(id=>{
   const a=document.querySelector('audio.waMedia');
   return a?.src.endsWith(id.repeat(26))&&!a.paused&&a.duration===12&&a.playbackRate===1.5
  },id);
  const finish=async()=>p.evaluate(()=>{const a=document.querySelector('audio.waMedia');a.currentTime=a.duration-.1});
  const stopped=async()=>p.waitForFunction(()=>!document.querySelector('audio.waMedia')&&!document.querySelector('.waDownload[aria-busy]'));
  const order=async()=>p.evaluate(()=>ops.filter(r=>['openAudio','closeAudio'].includes(r.op)).map(r=>(r.op==='openAudio'?'+':'-')+r.id[0]).join(''));
  await thread({},{},{},{fileAudio:true});
  await button('A').click();await playing('A');
  assert.equal(await order(),'+A');
  await finish();await playing('B');
  assert.equal(await order(),'+A-A+B');
  await finish();await playing('C');
  await finish();await stopped();
  assert.equal(await order(),'+A-A+B-B+C-C');
  assert.deepEqual((await played()).map(r=>r.id),['A','B','C']);
  for(const kind of [{mine:true},{fileAudio:true},{incomingPlayed:true}]){
   await thread(kind);
   await button('A').click();await playing('A');await finish();await stopped();
   assert.deepEqual(await played(),[],'own audio, files and already heard notes need no played receipt')
  }
  for(const boundary of [{mine:true},{kind:'text'},{kind:'once'},{kind:'ephemeral'},{kind:'masked'},{kind:'deleted'}]){
   await thread({},boundary,{});
   await button('A').click();await playing('A');await finish();await stopped();
   assert.equal(await order(),'+A-A')
  }
  // A pending next note can disappear during a sync. Never skip over it.
  await thread({},{},{});
  await button('A').click();await playing('A');
  await p.evaluate(()=>{batch[1].kind='deleted';window.rev=4;document.dispatchEvent(new Event('visibilitychange'))});
  await button('B').waitFor({state:'detached'});await finish();await stopped();
  assert.equal(await order(),'+A-A');
  // Notes added after Play require a new tap, even if the current row redraws.
  await thread({});
  await button('A').click();await playing('A');
  await p.evaluate(()=>{
   batch.unshift({...batch[0],id:'B',at:batch[0].at+1000});batch[1].star=true;
   window.rev=5;document.dispatchEvent(new Event('visibilitychange'))
  });
  await button('B').waitFor();await finish();await stopped();
  assert.equal(await order(),'+A-A');
  // Seeking to the end is not a natural completion.
  await button('A').click();await playing('A');
  await p.locator('#history [data-wa-id="A"] .waTrack input').press('End');
  await stopped();assert.equal(await order(),'+A-A+A-A');
  // A new tap takes priority. An old ended callback cannot open another note.
  await thread({},{},{});
  await button('A').click();await playing('A');
  await p.evaluate(()=>{window.oldEnd=document.querySelector('audio.waMedia').onended});
  await button('C').click();await playing('C');await p.evaluate(()=>oldEnd());
  await finish();await stopped();assert.equal(await order(),'+A-A+C-C');
  // Recording or leaving the conversation while the next clip loads cancels it.
  for(const recording of [true,false]){
   await thread({},{},{});
   await button('A').click();await playing('A');
   await p.evaluate(()=>{window.ready=false});await finish();await button('B').getByText('52%').waitFor();
   await p.evaluate(recording=>{
    if(recording)document.querySelector('#room').setAttribute('data-recording','');
    else waChat.bind(null);
    window.ready=true
   },recording);
   await stopped();assert.equal(await order(),'+A-A+B-B');
   assert.deepEqual((await played()).map(r=>r.id),['A'],'interrupted queued note must remain unheard');
   await p.evaluate(()=>document.querySelector('#room').removeAttribute('data-recording'))
  }
  // Incognito keeps the same player and queue, but neither a primary play
  // nor an automatic handoff may notify the sender or mark the room read.
  await p.tap('#leaveRoom');
  await p.tap('#inboxMore');
  await p.tap('#menu [data-receipts=private]');
  await p.locator('#veil').evaluate(v=>v.click());
  await thread({},{});
  await button('A').click();await playing('A');
  await finish();await playing('B');await finish();await stopped();
  assert.deepEqual(await played(),[]);
  assert.equal(await p.evaluate(()=>ops.some(o=>o.op==='readThrough')),false);
  await p.tap('#leaveRoom');await p.tap('#inboxMore');
  await p.tap('#menu [data-receipts=private]');
  await p.locator('#veil').evaluate(v=>v.click());
  // Hundreds of seeks across different notes retain only the most recent
  // offsets, independent of recording length and without loading any audio.
  const offsets=await p.evaluate(()=>{
   const seekFor=id=>{
    const bubble=document.createElement('div');
    waPlayback.render({id,jid:'fixture',at:12,kind:'audio',seconds:86400},bubble);
    return bubble.querySelector('input')
   };
   for(let i=0;i<150;i++){
    const s=seekFor(i);
    s.value='7230';s.dispatchEvent(new Event('change'))
   }
   const before=[0,21,22,149].map(i=>seekFor(i).valueAsNumber);
   const last=seekFor(149);last.value='86400';last.dispatchEvent(new Event('change'));
   waPlayback.clearAccount();
   return [...before,seekFor(149).valueAsNumber,seekFor(22).valueAsNumber]
  });
  assert.deepEqual(offsets,[0,0,7230,7230,0,0]);
  // A quick pause keeps the decoder. After an idle minute, only a resume
  // offset survives. An idle note must not keep the host token warm forever.
  await p.clock.install();
  await thread({incomingPlayed:true});
  const first=button('A');
  const paused=()=>p.waitForFunction(()=>document.querySelector('audio.waMedia')?.paused&&!document.querySelector('.waDownload.running'));
  await first.click();
  await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.duration===12);
  await first.click();await paused();
  await p.clock.fastForward(5000);
  assert.equal(await order(),'+A');
  await first.click();await p.waitForFunction(()=>!document.querySelector('audio.waMedia').paused);
  await first.click();await paused();
  await p.evaluate(()=>document.querySelector('audio.waMedia').currentTime=6);
  await p.clock.fastForward(62000);
  assert.equal(await order(),'+A-A','release paused audio after the grace period');
  assert.equal(await p.locator('audio.waMedia').count(),0);
  const polls=()=>p.evaluate(()=>ops.filter(r=>r.op==='pollAudio').length);
  const count=await polls();
  await p.clock.fastForward(62000);
  assert.equal(await polls(),count,'released tokens stop polling');
  await first.click();
  await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.currentTime>=6);
  await finish();await stopped();
  assert.equal(await order(),'+A-A+A-A');
  // Losing foreground retires a Direct lease, even if a played receipt
  // redrew the row while the host was authorizing the first and only tap.
  for(const delayed of [true,false]){
   await p.evaluate(delayed=>{
    const history=document.querySelector('#history');
    const note={id:'private',token:'private',kind:'audio',seconds:12,once:true};
    window.showPrivate=played=>{
     const bubble=document.createElement('div');
     waPlayback.render({...note,played},bubble,null,null,'/never-play-this');
     history.replaceChildren(bubble)
    };
    window.claims=window.releases=0;
    window.genieFriends.playOnce=async()=>{
     window.claims++;
     if(delayed)await new Promise(resolve=>window.allowPrivate=resolve);
     return {src:'/genie-direct/temporary',end:()=>window.releases++}
    };
    showPrivate(false)
   },delayed);
   await p.locator('#history .waOncePlay').click();
   if(!delayed)await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.duration===12);
   await p.evaluate(delayed=>{
    showPrivate(true);
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
    if(delayed)allowPrivate()
   },delayed);
   await p.waitForFunction(()=>window.releases===1);
   await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
   await p.clock.runFor(200);
   assert.equal(await p.locator('#history .waOncePlayed').count(),1,'do not leave an expired play target after return');
   assert.equal(await p.locator('audio.waMedia,#history .waOncePlay').count(),0);
   assert.deepEqual(await p.evaluate(()=>[claims,releases]),[1,1])
  }
  assert.equal(await p.evaluate(()=>friendRequests),0,'no account or network required for fixture audio');
  assert.equal(urls.filter(url=>url.endsWith('/genie-direct/temporary')).length,1);
  assert(!urls.some(url=>url.includes('never-play-this')));
  assert.deepEqual(errors,[]);
  console.log('Long notes, consecutive playback, interruption, protection, cancellation, seek, speed, redraw and cleanup passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
