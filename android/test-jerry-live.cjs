// Loop back two real WebRTC peers using Chromium's synthetic microphone.
// No accounts, calls to a provider, persisted transcripts or real recording.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cat-rtc-'));
function host({personal,onboarding}){
 Object.assign(window,{needMic:true,offers:0,starts:0,stops:0,tracks:[],answers:0,plays:0,setup:0,requested:'',receiveAudio:false});
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){}};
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
 AudioNode.prototype.connect=function(destination,...rest){
  const result=connect.call(this,destination,...rest);
  if(this instanceof GainNode&&destination===this.context.destination&&document.querySelector('#jerryLive[open]')){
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
 const play=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
  if(this.srcObject?.getAudioTracks().length)plays++;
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
   tone.frequency.value=440;tone.connect(out);tone.start();await ctx.resume();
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
 const q=name=>p.locator('#jerry'+name),tap=name=>q(name).tap();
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
  await p.waitForFunction(()=>hasTone());
  assert.deepEqual(await p.evaluate(()=>[requested,channel,receiveAudio,plays>0,answers,paper]),['gpt-live-1.2','oai-events',true,true,1,true]);
  assert(await p.evaluate(()=>document.querySelector('#jerryLive audio').muted));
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
  await tap('Sound');await p.waitForFunction(()=>hasTone());
  await tap('World');
  const worlds=q('Worlds').locator('button');
  assert.equal(await worlds.count(),5);
  await worlds.nth(2).tap();assert(await q('Worlds').isHidden());
  assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.world.v1')),'2');
  await chooseNext('');
  assert.deepEqual(await p.evaluate(()=>[requested,offers]),['gpt-live-1.2',1]);
  await tap('Mute');assert.equal(await p.evaluate(()=>tracks.at(-1).enabled),false);
  await p.waitForFunction(()=>hasTone());
  await tap('Mute');assert.equal(await p.evaluate(()=>tracks.at(-1).enabled),true);
  await tap('End');await stopped();await ignoreKey();
  assert.equal(await q('Caption').count(),0);
  await p.evaluate(()=>{window.delayMic=true;window.old=key});
  await tap('Key');await p.waitForFunction(()=>window.releaseMic!==undefined);
  await p.evaluate(()=>{window.deviceBack();releaseMic();genieJerryEvent(old,'assistantDone','wrong')});
  await p.waitForFunction(()=>tracks.every(t=>t.readyState==='ended'));
  assert.equal(await p.evaluate(()=>offers),1);
  await p.evaluate(()=>{window.delayMic=false;window.reported=undefined});
  await tap('Key');await q('Mute').waitFor();
  assert.equal(await p.evaluate(()=>requested),'');
  assert(!/1[.]2/.test(await q('Version').textContent()));
  await tap('World');assert.equal(await q('Worlds').locator('button').nth(2).getAttribute('aria-pressed'),'true');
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
  await p.evaluate(()=>window.reported='gpt-live-1.1-codex');
  await tap('Key');
  await q('Start').waitFor();
  assert.match(await q('Status').textContent(),/unavailable|לא זמין/);
  assert.match(await q('Start').textContent(),/Try Auto|אוטומטית/);
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&peer.connectionState==='closed'&&offers===4&&mutedDuringSetup&&!tracks.at(-1).enabled));
  await tap('Start');await q('Mute').waitFor();
  assert.equal(await p.evaluate(()=>requested),'');
  assert.equal(await q('Version').textContent(),'gpt-live-1.1-codex');
  await tap('Mute');
  await p.evaluate(()=>dataChannel.send(JSON.stringify({type:'session.updated',session:{model:'gpt-live-1.1-codex-2026-11-10'}})));
  await p.waitForFunction(()=>document.querySelector('#jerryVersion').textContent.endsWith('2026-11-10'));
  assert(await p.evaluate(()=>!tracks.at(-1).enabled));
  await tap('End');await stopped();
  await p.evaluate(()=>window.failure='live-link');await tap('Key');
  await q('Start').waitFor();
  assert.match(await q('Status').textContent(),/connection lost|נותק/);
  assert.equal(await p.evaluate(()=>offers),5);
  await p.evaluate(()=>window.failure='');
  await p.getByRole('button',{name:'Live 1.1',exact:true}).tap();
  await tap('Start');await q('Mute').waitFor();
  assert.equal(await q('Version').textContent(),'gpt-live-1.1-codex');
  await p.evaluate(()=>document.querySelector('#stage').setAttribute('data-wa-screen','calling'));
  await q('Live').waitFor({state:'hidden'});
  await p.evaluate(()=>document.querySelector('#stage').removeAttribute('data-wa-screen'));
  for(let i=0;i<5;i++)await title.tap();
  assert.equal(await q('Key').count(),0);
  assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.visible.v1')),'0');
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
  browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']});
  for(const test of [[390,844,'rtl'],[320,650,'ltr'],[650,320,'rtl'],[840,390,'ltr']])await check(browser,html,...test)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
