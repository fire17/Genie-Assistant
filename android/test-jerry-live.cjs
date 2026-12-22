// Loop back two real WebRTC peers using Chromium's synthetic microphone.
// No accounts, calls to a provider, persisted transcripts or real recording.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cat-rtc-'));
function host({personal,onboarding}){
 Object.assign(window,{needMic:true,offers:0,starts:0,stops:0,tracks:[],answers:0,plays:0,setup:0,requested:'',receiveAudio:false});
 window.GenieHost={leaveChatTask(){window.leftTask=true},chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){}};
 // Android draws transparent tap targets above the WebView. A tap on one
 // becomes an untrusted el.click(), even if the DOM hit test sees Jerry.
 const panels=window.jerryPanels={layers:[],issues:[]};
 Object.assign(GenieHost,{
  rawInboxGestures:()=>true,panelBounds:()=>true,panelTray:()=>true,panelArt(){},
  panelGlyphs:json=>'1'.repeat(JSON.parse(json).length),
  clearPanels(){panels.issues.push('native renderer fallback');panels.layers=[]},
  panels(raw){
   const scene=JSON.parse(raw),prev=panels.layers;
   panels.layers=scene.layers.map(l=>{
    if(typeof l==='number')return prev.find(p=>p.id===l);
    if(l.boundsOf)return {...prev.find(p=>p.id===l.boundsOf),b:l.b,top:l.top};
    return l
   });
   if(scene.layoutWidth)panels.width=scene.layoutWidth;
   if(panels.layers.length&&document.querySelector('#jerryLive[open]'))panels.issues.push('native controls above Jerry');
   return true
  }
 });
 const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
 navigator.mediaDevices.getUserMedia=async options=>{
  if(options.video||!options.audio)throw Error('Not audio only');
  const stream=await capture(options);tracks.push(...stream.getTracks());
  if(window.delayMic)await new Promise(r=>window.releaseMic=r);
  return stream
 };
 // Probe only the actual output gain. Never touch the local mic or
 // inspect audio from the app's upstream animation analyser.
 const connect=AudioNode.prototype.connect;
 // An independent 100 ms, mono 24 kHz PCM16LE sideband. A 660 Hz tone
 // distinguishes this path from the 440 Hz WebRTC loopback.
 const bytes=new Uint8Array(4800),view=new DataView(bytes.buffer);
 for(let i=0;i<2400;i++)view.setInt16(2*i,Math.round(15000*Math.sin(i*2*Math.PI*660/24000)),true);
 window.sideTone=btoa(String.fromCharCode(...bytes));
 window.sidePlaying=()=>document.querySelector('#jerryLive')?.dataset.source==='pcm';
 window.sideStarts=0;
 const start=AudioBufferSourceNode.prototype.start;
 AudioBufferSourceNode.prototype.start=function(...args){
  if(this.buffer?.sampleRate===24000&&document.querySelector('#jerryLive[open]')){
   window.sideStarts++;
   if(!document.querySelector('#jerryLive audio')?.muted)window.overlap=true
  }
  return start.apply(this,args)
 };
 AudioNode.prototype.connect=function(destination,...rest){
  // Simulate a dead WebView graph while the decoded remote track stays live.
  if(window.silentGraph&&this instanceof MediaStreamAudioSourceNode&&destination instanceof AnalyserNode){
   const silent=this.context.createGain();silent.gain.value=0;
   connect.call(this,silent);window.silenced=1+(window.silenced||0);
   return connect.call(silent,destination)
  }
  const result=connect.call(this,destination,...rest);
  if(this instanceof GainNode&&destination===this.context.destination&&document.querySelector('#jerryLive[open]')){
   window.outputGain=this;
   const probe=window.outputProbe=this.context.createAnalyser();
   probe.fftSize=2048;probe.smoothingTimeConstant=0;
   connect.call(this,probe)
  }
  return result
 };
 window.hasTone=()=>{
  const probe=window.outputProbe;
  if(probe?.context.state!=='running')return false;
  const bins=new Float32Array(probe.frequencyBinCount);
  probe.getFloatFrequencyData(bins);
  const peak=Math.max(...bins);
  return peak>-44&&Math.abs(bins.indexOf(peak)*probe.context.sampleRate/probe.fftSize-440)<30
 };
 window.isSilent=()=>{
  const probe=window.outputProbe;
  if(probe?.context.state!=='running')return false;
  const time=new Float32Array(probe.fftSize);probe.getFloatTimeDomainData(time);
  return time.every(v=>Math.abs(v)<.0001)
 };
 window.overlap=false;
 window.directPlaying=()=>{
  const audio=document.querySelector('#jerryLive audio');
  return audio?.srcObject?.active&&!audio.paused&&!audio.muted&&audio.volume>0&&audio.currentTime>0&&
   window.outputGain?.gain.value===0&&isSilent()
 };
 const muted=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'muted');
 Object.defineProperty(HTMLMediaElement.prototype,'muted',{...muted,set(value){
  if(!value&&this.closest('#jerryLive')&&this.srcObject){
   if(window.outputGain?.context.state==='running'&&window.outputGain.gain.value>0)window.overlap=true
  }
  muted.set.call(this,value)
 }});
 const play=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
  if(this.srcObject?.getAudioTracks().length){
   plays++;
   if(window.blockNext&&!this.muted&&this.closest('#jerryLive')){
    window.blockNext=false;window.blocked=true;
    this.pause();
    return Promise.reject(new DOMException('Synthetic playback policy','NotAllowedError'))
   }
  }
  return play.call(this)
 };
 window.GenieProviders={
  request(id,msg){
   if(JSON.parse(msg).op==='manage')setup++;
   else queueMicrotask(()=>window.genieProviderReply?.(id,'{"error":"offline"}'))
  },
  jerryPersonalized(){return personal},
  jerryHasMic(){return !window.needMic},
  jerryStart(id,model){
   window.key=id;starts++;requested=model;
   queueMicrotask(()=>genieJerryEvent(id,window.failure?'end':'ready',window.failure||''))
  },
  async jerryOffer(id,sdp,profile){
   offers++;window.paper=profile.includes('ג׳רי')&&profile.includes('הנייר');
   const p=window.peer=new RTCPeerConnection({iceServers:[]});
   p.ondatachannel=e=>{
    const dc=window.dataChannel=e.channel;window.channel=dc.label;
    dc.onopen=()=>{
     document.getElementById('jerryMute').click();
     window.mutedDuringSetup=tracks.at(-1).enabled===false;
     dc.send(JSON.stringify({type:'session.started',session:{model:window.reported}}))
    }
   };
   p.ontrack=e=>{window.receiveAudio=e.track.kind==='audio'};
   await p.setRemoteDescription({type:'offer',sdp});
   const ctx=window.testTone=new AudioContext(),tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
   tone.frequency.value=440;tone.connect(out);
   if(window.holdTone)window.beginTone=()=>tone.start();else tone.start();
   await ctx.resume();
   const sample=window.sample=out.stream;
   p.addTrack(sample.getAudioTracks()[0],sample);
   await p.setLocalDescription(await p.createAnswer());
   if(p.iceGatheringState!=='complete')await new Promise(resolve=>{p.onicegatheringstatechange=()=>{if(p.iceGatheringState==='complete')resolve()}});
   answers++;genieJerryEvent(id,'answer',p.localDescription.sdp)
  },
  jerryStop(){stops++;window.peer?.close();window.sample?.getTracks().forEach(t=>t.stop());window.testTone?.close().catch(()=>{})}
 };
 if(onboarding){
  Object.assign(window,{phase:'missing',checks:0,cancellations:0,connects:0});
  Object.assign(window.GenieProviders,{
   jerrySetupStatus(){checks++;queueMicrotask(()=>genieJerrySetup(phase,-1))},
   jerryDeviceCode(){window.codeClicks=(window.codeClicks||0)+1;genieJerrySetup('authorizing',-1)},
   jerryConnect(){connects++;genieJerrySetup('checking',-1)},
   jerryCancelSetup(){cancellations++}
  })
 }
}
// Capture only aggregate statistics from this synthetic call. A valid PCM
// packet must be little-endian mono and carry the loopback peer's 440 Hz tone.
function addNativeSink(){
 const pcm=window.pcm={packets:0,silences:0,bad:false,tone:false};
 let prev=0,samples=0,first=0,edges=0;
 Object.assign(GenieProviders,{
  jerryPcm(id,rate,base64){
   const bytes=atob(base64);
   if(id!==window.key||rate<8000||rate>96000||bytes.length%2||!bytes.length){pcm.bad=true;return false}
   pcm.packets++;
   for(let i=0;i<bytes.length;i+=2){
    const v=(bytes.charCodeAt(i)|bytes.charCodeAt(i+1)<<8)<<16>>16;
    samples++;
    // Hysteresis rejects codec noise in initially silent packets.
    if(v<-500)prev=-1;
    if(v>500&&prev<0){
     prev=1;
     if(!edges++)first=samples;
     else if(edges>=20&&Math.abs(rate*(edges-1)/(samples-first)-440)<18)pcm.tone=true
    }
   }
   return true
  },
  jerrySilence(id){if(id!==window.key)pcm.bad=true;pcm.silences++},
  jerryOutputStatus(id){if(id!==window.key)pcm.bad=true;return 'speaker:playing'}
 })
}
async function check(browser,html,width,height,dir){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(6500);
 const errors=[],urls=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message.slice(0,160))});
 await p.route('**/*',r=>{
  if(r.request().url()==='https://appassets.androidplatform.net/art/jerry.png')return r.fulfill({path:path.resolve('android/jerry/cat.webp'),contentType:'image/webp'});
  if(r.request().resourceType()==='document')return r.fulfill({contentType:'text/html',body:html});
  urls.push(r.request().url());return r.abort()
 });
 const q=name=>p.locator('#jerry'+name);
 async function inboxReady(){
  await p.waitForFunction(()=>jerryPanels.layers.some(l=>l.kind==='header'&&l.taps.length));
  const covering=await q('Key').evaluate(el=>{
   const r=el.getBoundingClientRect(),scale=jerryPanels.width/innerWidth;
   if(!Number.isFinite(scale)||!r.width||!r.height)throw Error('Missing panel hit geometry');
   return jerryPanels.layers.flatMap(l=>l.taps.filter(({b})=>{
    const left=l.b[0]+b[0],top=l.b[1]+b[1]-l.top;
    return left<r.right*scale-.5&&left+b[2]>r.left*scale+.5&&
     top<r.bottom*scale-.5&&top+b[3]>r.top*scale+.5
   }).map(t=>t.label))
  });
  assert.deepEqual(covering,[],'A native panel would swallow the trusted cat tap')
 }
 async function tap(name){
  if(name==='Key')await inboxReady();
  await q(name).tap();
  if(name==='Key')await p.waitForFunction(()=>document.querySelector('#jerryLive[open]')&&!jerryPanels.layers.length)
 }
 const snap=async name=>{if(process.env.CAT_SHOTS)await p.screenshot({path:path.join(process.env.CAT_SHOTS,dir+width+name+'.png')})};
 try{
  const personal=width===390,onboarding=width!==840;
  await p.addInitScript(host,{personal,onboarding});
  await p.goto('https://appassets.androidplatform.net/index.html?phone&messages');
  await p.evaluate(([w,h,d])=>{document.getElementById('stage').dir=d;deviceInsets(w,h,24,16,0)},[width,height,dir]);
  const title=p.locator('#boxTitle');
  await title.waitFor();
  if(!personal&&!process.env.GENIE_JERRY_PROFILE){
   await title.evaluate(el=>{for(let i=0;i<5;i++)el.click()});
   assert.equal(await q('Key').count(),0);
   for(let i=0;i<4;i++)await title.tap();
   assert.equal(await q('Key').count(),0);
   await title.tap();
   assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.visible.v1')),'1');
  }
  await q('Key').waitFor();
  await p.waitForTimeout(220);
  await snap('bar');
  assert(await q('Key').evaluate(el=>{
   const r=el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  }));
  const clips=await p.evaluate(()=>Array.from(document.querySelectorAll('#inbox .titlebar button, #boxTitle, #inbox .lookup')).filter(e=>!e.hidden&&e.offsetWidth).map(e=>{
   const r=e.getBoundingClientRect();return [e.id||e.className,Math.round(r.x),Math.round(r.right),Math.round(r.y)]
  }));
  if(process.env.CAT_SHOTS)console.log(width,dir,JSON.stringify(clips).slice(0,320));
  const ignoreKey=async()=>{
   const first=await p.evaluate(()=>[starts,offers,tracks.length,window.checks]);
   await q('Key').evaluate(e=>e.click());
   assert(await q('Live').isHidden());
   assert.deepEqual(await p.evaluate(()=>[starts,offers,tracks.length,window.checks]),first)
  };
  const switchOutput=async()=>{
   if(await q('Options').isHidden())await tap('Model');
   await tap('Output');
   if(await q('Options').isVisible())await tap('Model')
  };
  const chooseNext=async id=>{
   await tap('Model');
   const choice=q('Choices').locator('[data-model="'+id+'"]');
   await choice.tap();
   assert.equal(await choice.getAttribute('aria-pressed'),'true');
   assert(await q('Options').isHidden())
  };
  const stopped=async()=>{
   await q('Live').waitFor({state:'hidden'});
   await p.waitForFunction(()=>outputProbe.context.state==='closed'&&testTone.state==='closed'&&
    !document.querySelector('#jerryLive audio')&&tracks.every(t=>t.readyState==='ended')&&peer.connectionState==='closed')
  };
  await ignoreKey();await tap('Key');
  await q('Live').waitFor();
  await q('Face img').evaluate(el=>el.decode());
  assert.equal(await q('Face img').evaluate(el=>el.src.endsWith('/art/jerry.png')),personal);
  if(onboarding){
   const phase=state=>p.evaluate(s=>genieJerrySetup(s,-1),state);
   const fits=()=>q('Live').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1);
   const quiet=async()=>assert.deepEqual(await p.evaluate(()=>[starts,tracks.length,offers,setup]),[0,0,0,0]);
   await q('Setup').waitFor();
   assert.match(await q('Setup').textContent(),/Sign in to Codex|כניסה ל־Codex/);
   assert.match(await q('Info').textContent(),/96/);
   assert(await q('Start').isHidden()&&await q('Picker').isHidden()&&await fits());
   await snap('setup');
   await q('Setup').evaluate(e=>e.click());
   assert.deepEqual(await p.evaluate(()=>[checks,connects]),[1,0]);
   await tap('Setup');
   await phase('downloading');
   assert(await q('Progress').evaluate(e=>e.matches(':indeterminate')));
   await p.evaluate(()=>genieJerrySetup('downloading',42));
   assert.equal(await q('Progress').evaluate(e=>e.value),42);
   assert.equal(await q('Version').textContent(),'42%');
   assert(await fits());
   await snap('download');
   await tap('Cancel');
   await phase('ready');
   assert(await q('Live').isHidden());
   assert.deepEqual(await p.evaluate(()=>[connects,cancellations]),[1,1]);
   await p.evaluate(()=>window.phase='update');
   await tap('Key');await q('Setup').waitFor();
   assert.match(await q('Info').textContent(),/96/);
   await tap('Setup');await phase('permission');
   await p.evaluate(()=>deviceEvent('pause',''));
   assert(await q('Live').isVisible());
   await phase('installing');assert(await fits());
   await phase('cancelled');
   for(const error of ['cancelled','busy','blocked','offline','preparation','verification','download','failed','credits','subscription','limit','storage','unavailable']){
    await phase(error);
    assert.equal(await q('Live').getAttribute('data-setup'),error);
    assert(await q('Setup').isVisible()&&await q('Start').isHidden()&&await q('Progress').isHidden()&&await fits(),error)
   }
   await tap('Setup');await phase('authorizing');
   await p.evaluate(()=>document.querySelector('#stage').setAttribute('data-wa-screen','calling'));
   await q('Live').waitFor({state:'hidden'});
   await phase('ready');
   assert.equal(await p.evaluate(()=>cancellations),2);
   await p.evaluate(()=>{document.querySelector('#stage').removeAttribute('data-wa-screen');window.phase='signin'});
   await tap('Key');await q('Setup').waitFor();
   assert(!/96/.test(await q('Info').textContent()));
   assert(await q('Code').isVisible());
   await q('Code').evaluate(e=>e.click());assert.equal(await p.evaluate(()=>window.codeClicks||0),0);
   await tap('Code');assert.equal(await p.evaluate(()=>window.codeClicks),1);assert(await q('Code').isHidden());
   await phase('cancelled');
   await tap('Setup');await phase('authorizing');await snap('authorize');
   await p.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
    deviceEvent('pause','');
    genieJerrySetup('ready',-1);
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    window.phase='ready'
   });
   assert(await q('Start').isVisible()&&await q('Setup').isHidden()&&await q('Picker').isVisible());
   assert.match(await q('Status').textContent(),/Connected to Codex|מחובר ל־Codex/);
   assert.deepEqual(await p.evaluate(()=>[checks,connects,cancellations]),[3,4,2]);
   await quiet()
  }
  await snap('open');
  await q('Start').evaluate(e=>e.click());
  assert.deepEqual(await p.evaluate(()=>[starts,tracks.length,offers]),[0,0,0]);
  assert(await q('Live').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1),'Dialog overflow');
  await p.evaluate(()=>{window.needMic=false;window.failure='signin'});await tap('Start');await q('Setup').waitFor();
  assert.equal(await p.evaluate(()=>tracks.length),0);
  await q('Setup').evaluate(e=>e.click());assert.equal(await p.evaluate(()=>setup),0);
  await tap('Setup');
  await p.evaluate(()=>{window.failure='';window.needMic=true});
  if(onboarding){
   assert.deepEqual(await p.evaluate(()=>[connects,setup]),[5,0]);
   await p.evaluate(()=>{genieJerrySetup('authorizing',-1);deviceEvent('pause','');genieJerrySetup('ready',-1)});
   assert.match(await q('Start').textContent(),/Allow microphone|לאפשר מיקרופון/);
   assert.equal(await p.evaluate(()=>tracks.length),0)
  }else{
   assert.equal(await p.evaluate(()=>setup),1);
   await tap('Key')
  }
  await tap('Start');
  await p.waitForFunction(()=>tracks.length===1&&tracks[0].readyState==='ended');
  assert.equal(await p.evaluate(()=>offers),0);
  await p.evaluate(()=>{window.needMic=false;window.reported='gpt-live-1.2'});
  await p.getByRole('button',{name:'Live 1.2',exact:true}).tap();
  await tap('Start');await q('Mute').waitFor();
  await p.waitForFunction(()=>directPlaying());
  assert.deepEqual(await p.evaluate(()=>[requested,channel,receiveAudio,plays>0,answers,paper]),['gpt-live-1.2','oai-events',true,true,1,true]);
  assert(await p.evaluate(()=>!overlap&&!document.querySelector('#jerryLive audio').muted));
  assert.equal(await q('Version').textContent(),'gpt-live-1.2');
  assert(await p.evaluate(()=>mutedDuringSetup&&tracks.at(-1).enabled));
  await p.waitForFunction(async()=>{
   const stats=Array.from((await peer.getStats()).values());
   return stats.some(i=>i.type==='inbound-rtp'&&i.bytesReceived>0)&&stats.some(i=>i.type==='outbound-rtp'&&i.bytesSent>0)
  });
  await p.evaluate(()=>{
   genieJerryEvent(key,'userDelta','שלום');genieJerryEvent(key,'assistantDone','Meow <b>היי</b>');
   genieJerryEvent('wrong','end','ended')
  });
  assert.equal(await q('Caption').textContent(),'Meow <b>היי</b>');
  await p.evaluate(d=>genieJerryEvent(key,'assistantDone',d==='rtl'?'מיאו! שומעים אותי?':'Meow! Can you hear me?'),dir);
  await snap('live');
  await tap('Sound');await p.waitForFunction(()=>isSilent());
  assert(await p.evaluate(()=>tracks.at(-1).enabled&&document.querySelector('#jerryLive audio').muted));
  await tap('Sound');await p.waitForFunction(()=>directPlaying());
  // Switch without reopening the mic, renegotiating or playing both sinks.
  await switchOutput();
  await p.waitForFunction(()=>hasTone());
  assert(await p.evaluate(()=>tracks.at(-1).enabled&&document.querySelector('#jerryLive audio').muted));
  await tap('Sound');await p.waitForFunction(()=>isSilent());
  assert(await p.evaluate(()=>outputGain.gain.value===0&&document.querySelector('#jerryLive audio').muted));
  await tap('Sound');await p.waitForFunction(()=>hasTone());
  await switchOutput();await p.waitForFunction(()=>directPlaying());
  assert(await p.evaluate(()=>!overlap&&tracks.length===2&&offers===1));
  const worlds=q('Worlds').locator('button');
  const currentWorld=()=>worlds.evaluateAll(btns=>btns.findIndex(b=>b.getAttribute('aria-pressed')==='true'));
  assert.equal(await worlds.count(),5);
  assert.equal(await currentWorld(),0);
  await p.evaluate(()=>{
   genieJerryEvent(key,'userDone','עברנו ליער');genieJerryEvent('stale','assistantDone','עברנו ליער');
   genieJerryEvent(key,'assistantDelta','עברנו ליער')
  });
  assert.equal(await currentWorld(),0);
  await p.evaluate(()=>genieJerryEvent(key,'assistantDone','עברנו ליער'));
  assert.equal(await currentWorld(),2);
  await tap('World');
  assert.equal(await q('AutoWorld').getAttribute('aria-checked'),'true');
  await tap('AutoWorld');
  assert.equal(await q('AutoWorld').getAttribute('aria-checked'),'false');
  await worlds.nth(1).tap();
  await p.evaluate(()=>genieJerryEvent(key,'assistantDone','עברנו ליער'));
  assert.equal(await currentWorld(),1);
  await tap('World');
  await worlds.nth(2).tap();assert(await q('Worlds').isHidden());
  assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.world.v1')),'2');
  await chooseNext('');
  assert.deepEqual(await p.evaluate(()=>[requested,offers]),['gpt-live-1.2',1]);
  await tap('Mute');assert.equal(await p.evaluate(()=>tracks.at(-1).enabled),false);
  await p.waitForFunction(()=>directPlaying());
  await tap('Mute');assert.equal(await p.evaluate(()=>tracks.at(-1).enabled),true);
  await tap('End');await stopped();await ignoreKey();
  await inboxReady();
  assert.equal(await q('Caption').count(),0);
  await p.evaluate(()=>{window.delayMic=true;window.old=key});
  await tap('Key');await p.waitForFunction(()=>window.releaseMic!==undefined);
  await p.evaluate(()=>{window.deviceBack();releaseMic();genieJerryEvent(old,'assistantDone','wrong')});
  await p.waitForFunction(()=>tracks.every(t=>t.readyState==='ended'));
  assert.equal(await p.evaluate(()=>offers),1);
  const probeFallback=width===390||width===840;
  await p.evaluate(silent=>{window.delayMic=false;window.reported=undefined;window.silentGraph=silent},probeFallback);
  await tap('Key');await q('Mute').waitFor();
  assert.equal(await p.evaluate(()=>requested),'');
  assert(!/1[.]2/.test(await q('Version').textContent()));
  if(probeFallback){
   await p.waitForFunction(()=>window.silenced===1&&directPlaying());
   await tap('Sound');
   await p.evaluate(()=>{window.quietAudio=document.querySelector('#jerryLive audio');genieJerryEvent(key,'assistantDone','Test muted')});
   await switchOutput();await switchOutput();
   assert(await p.evaluate(()=>quietAudio.muted&&outputGain.gain.value===0&&!overlap&&tracks.at(-1).enabled));
   await tap('Sound');
   if(width===840){
    await p.evaluate(()=>{
     genieJerryEvent('stale','pcm',sideTone);
     genieJerryEvent(key,'pcm','%bad%');
     genieJerryEvent(key,'pcm','AQ==') // incomplete PCM16 sample
    });
    await p.waitForTimeout(270);
    assert(await p.evaluate(()=>!sidePlaying()&&!sideStarts&&directPlaying()));
    await p.evaluate(()=>{
     genieJerryEvent(key,'pcm',sideTone);
     window.premature=sidePlaying()||sideStarts>0
    });
    await p.waitForFunction(()=>sidePlaying()&&sideStarts===1);
    assert(await p.evaluate(()=>!premature&&!overlap&&quietAudio.muted&&tracks.at(-1).enabled));
    await tap('Sound');
    await p.evaluate(()=>genieJerryEvent(key,'pcm',sideTone));
    await p.waitForTimeout(270);
    assert(await p.evaluate(()=>sideStarts===1&&quietAudio.muted&&isSilent()));
    await tap('Sound');
    await p.waitForTimeout(140);
    assert(await p.evaluate(()=>sideStarts===1&&!overlap));
   }
   await p.evaluate(()=>{window.silentGraph=false;genieJerryEvent(key,'assistantDone','Pending on close')});
  }
  await tap('World');assert.equal(await q('AutoWorld').getAttribute('aria-checked'),'false');
  assert.equal(await q('Worlds').locator('button').nth(2).getAttribute('aria-pressed'),'true');
  await chooseNext('gpt-live-1.1');
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&peer.connectionState==='closed'));
  await tap('Key');
  await q('Mute').waitFor();
  assert.equal(await p.evaluate(()=>requested),'gpt-live-1.1');
  assert.match(await q('Version').textContent(),/Requested|התבקש/);
  await chooseNext('gpt-live-1.2');
  await p.evaluate(()=>deviceEvent('pause',''));
  await q('Live').waitFor({state:'hidden'});
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&peer.connectionState==='closed'));
  await p.evaluate(()=>{deviceEvent('resume','');window.reported='gpt-live-1.1-codex'});
  await tap('Key');
  await q('Start').waitFor();
  assert.match(await q('Status').textContent(),/unavailable|לא זמין/);
  assert.match(await q('Start').textContent(),/Try Auto|אוטומטית/);
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&peer.connectionState==='closed'&&offers===4&&mutedDuringSetup&&!tracks.at(-1).enabled));
  await p.evaluate(s=>window.blockNext=s,probeFallback);
  await tap('Start');await q('Mute').waitFor();
  assert.equal(await p.evaluate(()=>requested),'');
  assert.equal(await q('Version').textContent(),'gpt-live-1.1-codex');
  await tap('Mute');
  await p.evaluate(()=>dataChannel.send(JSON.stringify({type:'session.updated',session:{model:'gpt-live-1.1-codex-2026-11-10'}})));
  await p.waitForFunction(()=>document.querySelector('#jerryVersion').textContent.endsWith('2026-11-10'));
  assert(await p.evaluate(()=>!tracks.at(-1).enabled));
  if(probeFallback){
   await p.waitForFunction(()=>window.blocked&&hasTone());
   assert(await p.evaluate(()=>quietAudio.paused&&quietAudio.muted&&!quietAudio.srcObject));
   await p.evaluate(()=>window.directAudio=document.querySelector('#jerryLive audio'));
   assert(await p.evaluate(()=>!tracks.at(-1).enabled&&directAudio.muted&&outputGain.gain.value===1));
   await switchOutput();await p.waitForFunction(()=>directPlaying());
   assert(await p.evaluate(()=>!tracks.at(-1).enabled&&!overlap&&offers===5));
   await tap('Sound');assert(await p.evaluate(()=>directAudio.muted&&outputGain.gain.value===0&&!tracks.at(-1).enabled));
   await tap('Sound');assert(await p.evaluate(()=>!directAudio.muted&&outputGain.gain.value===0&&!tracks.at(-1).enabled));
   await p.waitForFunction(()=>directPlaying());
  }
  await tap('End');await stopped();
  if(probeFallback)assert(await p.evaluate(()=>!overlap&&directAudio.paused&&directAudio.muted&&!directAudio.srcObject&&!directAudio.isConnected));
  await p.evaluate(()=>window.failure='live-link');await tap('Key');
  await q('Start').waitFor();
  assert.match(await q('Status').textContent(),/connection lost|נותק/);
  assert.equal(await p.evaluate(()=>offers),5);
  await p.evaluate(()=>window.failure='');
  if(personal){
   await p.evaluate(addNativeSink);
   // Android can receive audio samples even if the Web Audio graph is flat.
   await p.evaluate(()=>{window.silentGraph=typeof MediaStreamTrackProcessor==='function'})
  }
  await p.getByRole('button',{name:'Live 1.1',exact:true}).tap();
  await tap('Start');await q('Mute').waitFor();
  assert.equal(await q('Version').textContent(),'gpt-live-1.1-codex');
  let beforeClose;
  if(personal){
   await p.waitForFunction(()=>pcm.tone&&isSilent());
   assert(await p.evaluate(()=>!pcm.bad&&pcm.packets>0&&outputGain.gain.value===0&&document.querySelector('#jerryLive audio').muted));
   // A healthy incoming WebRTC stream wins over the same reply on the sideband.
   await p.evaluate(()=>genieJerryEvent(key,'pcm',sideTone));
   await p.waitForTimeout(300);
   assert(await p.evaluate(()=>!sidePlaying()&&!sideStarts&&!pcm.bad&&isSilent()));
   if(await p.evaluate(()=>window.silentGraph)){
    await p.waitForFunction(()=>parseFloat(document.getElementById('jerryLine').style.getPropertyValue('--power'))>0);
    await switchOutput();await p.waitForFunction(()=>directPlaying());
    const delivered=await p.evaluate(()=>pcm.packets);
    await p.waitForTimeout(100);
    assert(await p.evaluate(n=>pcm.packets===n&&!overlap,delivered));
    await switchOutput();await switchOutput();
    await p.waitForFunction(n=>pcm.packets>n&&document.querySelector('#jerryLive audio').muted,delivered);
    await p.evaluate(()=>window.silentGraph=false)
   }
   const beforeMute=await p.evaluate(()=>pcm.silences);
   await tap('Sound');
   const quiet=await p.evaluate(()=>({...pcm}));
   assert(quiet.silences>beforeMute);
   await p.waitForTimeout(140);
   assert(await p.evaluate(n=>pcm.packets===n&&isSilent()&&tracks.at(-1).enabled&&document.querySelector('#jerryLive audio').muted,quiet.packets));
   await tap('Sound');
   await p.waitForFunction(n=>pcm.packets>n,quiet.packets);
   beforeClose=await p.evaluate(()=>pcm.silences)
  }
  await p.evaluate(()=>document.querySelector('#stage').setAttribute('data-wa-screen','calling'));
  await q('Live').waitFor({state:'hidden'});
  if(personal){
   const closed=await p.evaluate(()=>({...pcm}));
   assert(closed.silences>beforeClose);
   await stopped();
   assert(await p.evaluate(n=>!pcm.bad&&pcm.packets===n,closed.packets))
  }
  await p.evaluate(()=>document.querySelector('#stage').removeAttribute('data-wa-screen'));
  if(personal){
   // Every exit has to release microphone + peer and leave the inbox cat
   // actionable. Late callbacks from an old call must not end its successor.
   const reopen=async()=>{
    const before=await p.evaluate(()=>({starts,stops,key}));
    assert(await q('Key').evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
    }));
    await tap('Key');await q('Mute').waitFor();
    await p.evaluate(old=>genieJerryEvent(old,'end','ended'),before.key);
    assert(await p.evaluate(prev=>key!==prev.key&&starts===prev.starts+1&&stops===prev.stops&&tracks.at(-1).enabled,before));
    return before.stops
   };
   const verifyExit=async before=>{
    await stopped();
    assert.equal(await p.evaluate(()=>stops),before+1);
    assert.equal(await q('Close').count(),0)
   };
   let n=await reopen();
   await tap('Close');await verifyExit(n);
   n=await reopen();
   assert(await p.evaluate(()=>deviceBack()));await verifyExit(n);
   n=await reopen();
   await p.evaluate(()=>dataChannel.close());
   await p.waitForFunction(()=>peer.connectionState==='closed'&&tracks.at(-1).readyState==='ended');
   if(await q('Live').isVisible())await tap('Close');
   await verifyExit(n);
   n=await reopen();
   await p.evaluate(()=>{
    const remote=document.querySelector('#jerryLive audio').srcObject;
    remote.removeTrack(remote.getAudioTracks()[0])
   });
   await tap('End');await verifyExit(n);
   n=await reopen();
   // The browser can dismiss an HTML dialog without clicking our controls.
   await q('Live').evaluate(el=>el.close());
   await verifyExit(n);
   n=await reopen();
   await p.keyboard.press('Escape');await verifyExit(n);
   assert.equal(await p.evaluate(()=>window.leftTask),undefined);
   n=await reopen();
   await p.evaluate(()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'))});
   await tap('End');await verifyExit(n);
   // A new page after a restart or UI update must support the first tap
   // with the mic already granted, without opening it during launch.
   assert.deepEqual(await p.evaluate(()=>jerryPanels.issues),[]);
   await p.reload();
   await p.evaluate(([w,h,d])=>{
    window.needMic=false;
    document.getElementById('stage').dir=d;deviceInsets(w,h,24,16,0)
   },[width,height,dir]);
   await inboxReady();
   assert.deepEqual(await p.evaluate(()=>[starts,offers,tracks.length]),[0,0,0]);
   await p.evaluate(()=>{
    // Keep only the approved event names, never an unexpected payload.
    const allowed=new Set(['call_connect','call_listen','call_speak','call_end','call_error','connection','service','configuration','unavailable']);
    window.callStory=[];window.unsafeStory=false;window.holdTone=true;
    GenieHost.story=function(kind,name){
     if(arguments.length===2&&kind==='event'&&allowed.has(name))callStory.push(name);
     else window.unsafeStory=true
    }
   });
   const story=async(...expected)=>{
    assert.deepEqual(await p.evaluate(()=>[unsafeStory,callStory]),[false,expected])
   };
   await ignoreKey();
   await story();
   await tap('Key');await q('Mute').waitFor();
   await p.evaluate(()=>{
    genieJerryEvent(key,'userDone','Synthetic prompt');
    genieJerryEvent(key,'assistantDone','Synthetic caption');
    dataChannel.send(JSON.stringify({type:'session.updated',session:{}}))
   });
   await p.waitForFunction(()=>directPlaying());
   await story('call_connect','call_listen');
   await p.evaluate(()=>beginTone());
   await p.waitForFunction(()=>callStory.includes('call_speak'));
   await story('call_connect','call_listen','call_speak');
   await tap('End');await verifyExit(0);await inboxReady();
   await story('call_connect','call_listen','call_speak','call_end');
   await p.evaluate(()=>window.failure='live-link');
   await tap('Key');await q('Start').waitFor();
   const retried=['call_connect','call_listen','call_speak','call_end','call_connect','call_error','connection','call_end'];
   await story(...retried);
   await tap('Close');await inboxReady();
   await story(...retried);
   // A connected call with a caption and silent incoming packets needs
   // different diagnostics from a failed connection. Never export text.
   await p.evaluate(()=>{window.failure='';window.callStory=[];window.holdTone=true});
   n=await reopen();
   await p.evaluate(()=>genieJerryEvent(key,'assistantDone','Synthetic silent response'));
   await p.waitForFunction(()=>/No voice signal|התקבל שקט/.test(document.getElementById('jerryStatus').textContent));
   await story('call_connect','call_listen');
   await tap('End');await verifyExit(n);await inboxReady();
   await story('call_connect','call_listen','call_error','service','call_end');
   // One finished, silent reply can request speech once in this same
   // session. Never pass script text, retry echoes, or speak on interruption.
   await p.evaluate(()=>{
    window.callStory=[];window.replays=0;window.invalidReplay=false;
    GenieProviders.jerryReplay=function(id){
     if(arguments.length!==1||id!==key)invalidReplay=true;
     replays++;
     beginTone();
     queueMicrotask(()=>genieJerryEvent(id,'assistantDone','Synthetic echo'));
     return true
    };
   });
   n=await reopen();
   await p.evaluate(()=>{
    genieJerryEvent(key,'assistantDone','Discard interrupted reply');
    genieJerryEvent(key,'userDelta','Synthetic interruption')
   });
   await p.waitForTimeout(2300);
   assert.equal(await p.evaluate(()=>replays),0);
   await tap('Sound');
   await p.evaluate(()=>genieJerryEvent(key,'assistantDone','Muted reply'));
   await tap('Sound');
   await p.waitForTimeout(2300);
   assert.equal(await p.evaluate(()=>replays),0);
   await p.evaluate(()=>genieJerryEvent(key,'assistantDone','Fresh synthetic reply'));
   await p.waitForFunction(()=>replays&&callStory.includes('call_speak'),undefined,{timeout:12000});
   await p.waitForTimeout(2300);
   assert(await p.evaluate(()=>!invalidReplay&&replays===1&&tracks.at(-1).enabled));
   await tap('End');await verifyExit(n);await inboxReady();
   await story('call_connect','call_listen','call_speak','call_end');
   await p.evaluate(()=>{delete GenieProviders.jerryReplay});
   console.log('Jerry recovered silent reply once, respecting mute and interruption');
   // A suspended graph must not obstruct native playback. The real
   // receiver is fed a synthetic tone after the graph has stopped.
   if(await p.evaluate(()=>typeof MediaStreamTrackProcessor==='function')){
    await p.evaluate(addNativeSink);
    await p.evaluate(()=>{window.callStory=[];window.beginTone=null});
    n=await reopen();
    await p.evaluate(async()=>{await outputGain.context.suspend();beginTone()});
    await p.waitForFunction(()=>pcm.tone&&callStory.includes('call_speak'),undefined,{timeout:14000}).catch(async error=>{
     console.error('Synthetic suspended receiver',await p.evaluate(()=>({packets:pcm.packets,tone:pcm.tone,bad:pcm.bad,signal:callStory.includes('call_speak'),state:outputGain.context.state,muted:document.querySelector('#jerryLive audio')?.muted})));
     throw error
    });
    await p.waitForTimeout(650);
    assert(await p.evaluate(()=>outputGain.context.state==='suspended'&&!overlap&&!pcm.bad&&document.querySelector('#jerryLive audio').muted));
    await tap('End');await verifyExit(n);await inboxReady();
    await story('call_connect','call_listen','call_speak','call_end');
    console.log('Jerry decoded remote tone with suspended audio graph')
    // Fresh, silent AudioData frames must not mask a real signal through
    // Web Audio. Keep the remote track, transport and graph untouched.
    await p.evaluate(addNativeSink);
    await p.evaluate(()=>{
     window.callStory=[];window.flatCopies=0;
     const copy=AudioData.prototype.copyTo;
     window.restoreAudioCopy=()=>{AudioData.prototype.copyTo=copy};
     AudioData.prototype.copyTo=function(dst,options){
      copy.call(this,dst,options);dst.fill(0);flatCopies++
     }
    });
    n=await reopen();
    await p.waitForFunction(()=>flatCopies>=20&&pcm.packets>=10);
    assert(await p.evaluate(()=>!pcm.tone&&!callStory.includes('call_speak')));
    await p.evaluate(()=>beginTone());
    await p.waitForFunction(()=>pcm.tone&&callStory.includes('call_speak'));
    const copies=await p.evaluate(()=>flatCopies);
    await p.waitForTimeout(250);
    assert(await p.evaluate(n=>flatCopies===n&&!overlap&&!pcm.bad&&
     outputGain.gain.value===0&&document.querySelector('#jerryLive audio').muted,copies));
    await tap('End');await verifyExit(n);await inboxReady();
    await story('call_connect','call_listen','call_speak','call_end');
    await p.evaluate(()=>restoreAudioCopy());
    console.log('Jerry switched from silent decoder frames to the live graph')
   }
  }
  for(let i=0;i<5;i++)await title.tap();
  assert.equal(await q('Key').count(),0);
  assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.visible.v1')),'0');
  assert.deepEqual(await p.evaluate(()=>jerryPanels.issues),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(urls,[]);
  console.log('Jerry voice passed',dir,width,height)
 }finally{await p.close()}
}
(async()=>{
 let browser;
 try{
  const out=path.join(dir,'test.html');
  execFileSync(process.execPath,['android/pack.cjs',out]);
  const html=fs.readFileSync(out,'utf8');
  // Prefer Chrome for Testing. macOS Chrome updater helpers can inherit
  // Playwright's stderr pipe and delay exit well after the browser closes.
  const channel=process.env.CHROMIUM_CHANNEL||(fs.existsSync(chromium.executablePath())?'chromium':'chrome');
  browser=await chromium.launch({channel,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']});
  for(const test of [[390,844,'rtl'],[320,650,'ltr'],[650,320,'rtl'],[840,390,'ltr']])await check(browser,html,...test)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
