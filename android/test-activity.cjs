// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-activity-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const later=window.setTimeout;
   window.setTimeout=(fn,ms,...args)=>later(fn,ms===1750?(location.search==='?wake'?10000:120):ms,...args);
   // Only a generated local tone reaches MediaRecorder. No device input.
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
    const ctx=window.toneContext=new AudioContext(),out=ctx.createMediaStreamDestination();
    const tone=ctx.createOscillator();tone.connect(out);tone.start();await ctx.resume();
    window.toneTrack=out.stream.getAudioTracks()[0];return out.stream
   }});
   if(location.search==='?wake'){
    let layers=[];
    Object.assign(window.GenieHost,{
     panelArt(){},clearPanels(){layers=[]},panelGlyphs:q=>'1'.repeat(JSON.parse(q).length),
     panels(raw){layers=JSON.parse(raw).layers.map(l=>typeof l==='number'?layers.find(v=>v.id===l):l);return true}
    });
    window.headerSnapshot=()=>layers.some(l=>l?.kind==='header')
   }
   window.mode='typing';window.requests=[];window.delayed=[];window.signals=[];
   const at=Date.now(),people=[{jid:'111@s.whatsapp.net',name:'First',at,text:'One'},{jid:'222@g.us',name:'Second',at:at-5000,text:'Two',group:true}];
   if(location.search==='?unified'){
    localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{telegram:true}}));
    people[0].jid='15550100001@s.whatsapp.net';
    window.genieProviders={telegram:{paired:()=>true,async request(op){
     if(op==='state')return {enabled:true,telegramMedia:true,account:'sample'};
     if(op==='list')return {chats:[{jid:'tg.sample.1',name:'First',address:'handle',identityPhone:'+15550100001',
      at:at+2000,lastInbound:at+2000,text:'Telegram preview',canSend:true}]};
     if(op==='thread')return {messages:[{id:'1',at:at+2000,text:'Telegram message'}]};
     return {}
    }}}
   }
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let out={};
    if(r.op==='state'){
     out={phase:mode==='offline'?'offline':'online',linked:mode!=='unlink',rev:1,account:'a'.repeat(64)};
     if(r.activityJids?.includes('222@g.us')&&mode==='inbox'){
      out.activities={'222@g.us':{typing:5000,recording:0,typingName:'Taylor'}};
     }
     if(r.phase==='chat'&&r.jid&&mode!=='pause'){
      out.activity={typing:mode==='recording'?0:mode==='short'?220:5000,recording:['recording','both'].includes(mode)?5300:0};
      if(mode==='named')out.activity.typingName='Taylor';
      if(mode==='short')window.mode='freeze';
      else if(mode==='freeze'){delayed.push(()=>waReply(id,JSON.stringify(out)));return}
     }
    }else if(r.op==='list')out.chats=people;
    else if(r.op==='thread')out.messages=[{id:'sample',kind:'text',text:'Hello',at}];
    else if(r.op==='readThrough')out={ok:true,unread:0};
    else if(r.op==='typing')signals.push({request:r,at:performance.now()});
    else if(r.op==='saveDraft')out={ok:true};
    else if(r.op==='send')out={id:'outgoing',cached:true,at:Date.now()};
    later(()=>waReply(id,JSON.stringify(out)),6)
   }}
  });
  const launch=async(query='')=>{
   await p.goto('https://appassets.androidplatform.net/index.html'+query);
   await p.evaluate(()=>deviceInsets(390,900,32,24,0))
  };
  await launch();
  const mode=x=>p.evaluate(x=>window.mode=x,x);
  const wait=kind=>p.waitForFunction(x=>document.querySelector('#who small')?.dataset.activity===x,kind);
  const who=p.locator('#who small'),rows=p.locator('#chatRows .contact');
  const first=rows.filter({hasText:'First'}),group=rows.filter({hasText:'Second'});
  const preview=group.locator('.summary');
  await preview.getByText('Two',{exact:true}).waitFor();
  await mode('inbox');
  await group.locator('.summary[data-activity=typing] .waActivityPeople bdi').filter({hasText:'Taylor'}).waitFor();
  assert.equal(await first.locator('.waActivity').count(),0);
  assert.equal(await p.evaluate(()=>requests.some(q=>q.op==='readThrough')),false);
  await mode('typing');
  await preview.getByText('Two',{exact:true}).waitFor();
  assert.equal(await preview.locator('.waActivity').count(),0);
  await first.click();
  await wait('typing');assert.match(await who.textContent(),/בהקלדה/);
  const animations=()=>who.locator('.waActivityDots > i').evaluateAll(dots=>dots.map(dot=>{
   const s=getComputedStyle(dot);return [s.animationName,s.animationDelay]
  }));
  const dots=await animations();
  assert.equal(dots.length,3);assert(dots.every(([name])=>name==='waTypingDot'));
  assert.equal(new Set(dots.map(([,delay])=>delay)).size,3);
  await p.emulateMedia({reducedMotion:'reduce'});
  assert((await animations()).every(([name])=>name==='none'));
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.waitForFunction(()=>requests.some(r=>r.op==='readThrough'&&r.jid==='111@s.whatsapp.net'));
  await mode('recording');await wait('recording');
  await p.locator('#who').click();await p.locator('.infoHero').waitFor();
  assert.doesNotMatch(await p.locator('.infoHero').textContent(),/הקלטת/);
  await p.locator('.infoBack').click();
  await mode('pause');await wait(undefined);
  assert.equal(await who.textContent(),'WhatsApp');
  await mode('short');await wait('typing');await wait(undefined);
  assert.equal(await who.textContent(),'WhatsApp');
  await p.waitForFunction(()=>delayed.length>0);
  await p.locator('#leaveRoom').click();await p.locator('#chatRows .contact').getByText('Second').click();
  await p.waitForFunction(()=>document.querySelector('#who strong')?.textContent==='Second');
  await p.evaluate(()=>{window.mode='pause';delayed.splice(0).forEach(reply=>reply())});
  assert.equal(await who.getAttribute('data-activity'),null);
  await p.evaluate(()=>document.querySelector('#stage').dir='ltr');
  await mode('both');await wait('both');assert.equal(await who.textContent(),'Typing and recording…');
  await mode('named');await wait('typing');assert.equal(await who.textContent(),'Taylor is typing…');
  await mode('offline');await wait(undefined);
  assert.match(await who.textContent(),/WhatsApp/);
  await mode('typing');await wait('typing');await mode('unlink');await p.locator('#waGate').waitFor();
  assert.equal(await who.count(),0);
  const ops=await p.evaluate(()=>requests);
  assert(ops.every(r=>['state','list','thread','avatar','readThrough'].includes(r.op)));
  // Presence refreshes must never cause repeat reads or publish typing.
  const reads=ops.filter(r=>r.op==='readThrough');
  assert.equal(new Set(reads.map(r=>r.jid)).size,reads.length);
  for(const r of reads){
   assert(['111@s.whatsapp.net','222@g.us'].includes(r.jid));
   assert.deepEqual(r,{op:'readThrough',jid:r.jid,id:'sample'});
  }
  const focused=ops.filter(r=>r.op==='state'&&r.jid);
  assert(focused.length);
  for(const r of focused)assert.deepEqual(r,{op:'state',phase:'chat',jid:r.jid,activityJids:[]});
  assert(ops.some(r=>r.phase==='chat'&&r.jid===''&&r.activityJids?.includes('222@g.us')));

  // A fresh, linked session. The only permitted typing payload is a state,
  // account and destination. The user's text must never be included.
  await launch('?outgoing');
  const draft=p.locator('#draft'),back=p.locator('#leaveRoom');
  const history=()=>p.evaluate(()=>signals.map(s=>s.request));
  const expectSignals=async(phases,jid='111@s.whatsapp.net')=>{
   if(phases.length)await p.waitForFunction(n=>signals.length>=n,phases.length);
   assert.deepEqual(await history(),phases.map(phase=>({op:'typing',jid,account:'a'.repeat(64),phase})))
  };
  const nativeEdit=value=>draft.evaluate((el,text)=>{
   el.value=text;el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}))
  },value);
  const togglePrivate=async()=>{
   await p.tap('#inboxMore');await p.tap('#menu [data-receipts=private]');
   await p.locator('#veil').evaluate(v=>v.click())
  };
  const record=async()=>{
   await p.locator('#record').press('Enter');await p.waitForSelector('#pauseNote:enabled');
   assert(await p.evaluate(()=>toneTrack.readyState==='live'))
  };
  const discard=async()=>{
   await p.tap('#trashNote');
   await p.waitForFunction(()=>toneTrack.readyState==='ended'&&document.querySelector('#voiceNote').hidden);
   await p.evaluate(()=>toneContext.close())
  };
  await first.tap();await wait('typing');
  await draft.evaluate(el=>{el.value='Restored';el.dispatchEvent(new Event('input',{bubbles:true}))});
  await expectSignals([]);
  await draft.fill('First edit');
  await expectSignals(['composing']);
  await draft.pressSequentially(' more');
  await expectSignals(['composing']);
  await expectSignals(['composing','paused']);
  const idle=await p.evaluate(()=>signals[1].at-signals[0].at);
  assert(idle>=1800&&idle<3900,'Idle typing pause took '+idle+'ms');
  await nativeEdit('Native keyboard');
  await expectSignals(['composing','paused','composing']);
  await draft.fill('');
  await expectSignals(['composing','paused','composing','paused']);
  assert(await p.evaluate(()=>signals[3].at-signals[2].at<1500),'Clearing must not wait for idle expiry');

  // Operate the same switch while the room is still active. Once private,
  // even a queued final pause must stay local. Remote activity still renders.
  await draft.fill('In progress');
  const beforePrivate=['composing','paused','composing','paused','composing'];
  await expectSignals(beforePrivate);
  await p.evaluate(()=>geniePrivacy.controls().find(b=>b.dataset.receipts==='private').click());
  assert(await p.evaluate(()=>geniePrivacy.incognito()));
  await nativeEdit('Private edit');
  await mode('recording');await wait('recording');
  await draft.fill('');await back.tap();
  await group.tap();await wait('recording');
  await draft.fill('Global private');await draft.fill('');
  await record();await discard();await back.tap();
  await togglePrivate();
  await group.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await p.tap('#pickBar [data-act=incognito]');
  await wait('recording');
  assert(await p.evaluate(()=>geniePrivacy.incognito()));
  await draft.fill('Private visit');await draft.fill('');await back.tap();
  assert.equal(await p.evaluate(()=>geniePrivacy.incognito()),false);
  await expectSignals(beforePrivate);
  await group.tap();await wait('recording');
  await p.evaluate(()=>signals.length=0);
  await record();
  await expectSignals(['recording'],'222@g.us');
  await p.tap('#pauseNote');
  await expectSignals(['recording','paused'],'222@g.us');
  await discard();
  await draft.fill('Public again');
  await expectSignals(['recording','paused','composing'],'222@g.us');
  await back.tap();
  await expectSignals(['recording','paused','composing','paused'],'222@g.us');

  // Freeze routine polling. A native burst causes one immediate refresh
  // and relinquishes the static header to the animated WebView.
  await launch('?wake');
  await mode('pause');await first.tap();
  await p.waitForFunction(()=>requests.some(r=>r.phase==='chat'&&r.jid)&&headerSnapshot());
  const start=await p.evaluate(()=>{
   window.mode='typing';
   for(let i=0;i<20;i++)waChat.activity.wake();
   return requests.filter(r=>r.op==='state').length
  });
  await wait('typing');await p.waitForFunction(()=>!headerSnapshot());
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='state').length),start+1);
  await p.evaluate(()=>{window.mode='pause';waChat.activity.wake()});
  await wait(undefined);await p.waitForFunction(()=>headerSnapshot());
  await nativeEdit('Synthetic reply');await expectSignals(['composing']);
  await p.tap('#send');
  await expectSignals(['composing','paused']);
  await p.waitForFunction(()=>requests.some(r=>r.op==='send'));
  assert.deepEqual(await p.evaluate(()=>requests.filter(r=>['typing','send'].includes(r.op)).map(r=>r.phase||r.op)),['composing','paused','send']);

  // A single identity has both a Telegram and a WhatsApp route. Only the
  // explicitly selected, visible WhatsApp destination may see keystrokes.
  await launch('?unified');
  await rows.filter({hasText:'Telegram preview'}).tap();
  await p.locator('#roomFilters').waitFor();
  await p.locator('#glass[data-feed-route=telegram]').waitFor();
  await draft.fill('For Telegram');await draft.fill('');
  await expectSignals([]);
  await p.tap('#room .feedRoute');await p.tap('#chatInfo [data-route=whatsapp]');
  await p.locator('#glass[data-feed-route=whatsapp]').waitFor();
  await draft.fill('For WhatsApp');
  const linked='15550100001@s.whatsapp.net';
  await expectSignals(['composing'],linked);
  await draft.fill('');await expectSignals(['composing','paused'],linked);
  await p.tap('#roomFilters [data-channel=telegram]');
  await draft.fill('Different channel');await draft.fill('');
  await expectSignals(['composing','paused'],linked);
  assert.deepEqual(errors,[]);
  console.log('Typing and recording, inbox and group names, motion, private visits, global privacy, unified routes and lifecycle passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
