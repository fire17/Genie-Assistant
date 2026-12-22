// Synthetic native Android bridge. No microphone, browser media transports,
// accounts, stored captions or calls to any provider.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cat-native-'));
function host({personal,onboarding}){
 Object.assign(window,{needMic:true,starts:0,stops:0,setup:0,permissions:0,requested:'',
  modes:[],muted:[],hushed:[],invalid:[],reported:'',key:'',activeKey:''});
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
 const forbidden=name=>()=>{invalid.push(name);throw Error('Unexpected browser media: '+name)};
 // Keep general app feature detection intact while catching even swallowed errors.
 navigator.mediaDevices.getUserMedia=forbidden('getUserMedia');
 for(const name of ['RTCPeerConnection','webkitRTCPeerConnection','AudioContext','webkitAudioContext','Audio','MediaRecorder']){
  if(window[name])window[name]=new Proxy(window[name],{construct:forbidden(name)})
 }
 const play=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
  if(this.closest('#jerryLive'))return forbidden('media playback')();
  return play.call(this)
 };
 const seen=new Set();
 const control=(id,flag,log)=>{
  if(id!==activeKey||typeof flag!=='boolean')invalid.push('control');
  log.push(flag)
 };
 window.GenieProviders={
  request(id,msg){
   if(JSON.parse(msg).op==='manage')setup++;
   else queueMicrotask(()=>window.genieProviderReply?.(id,'{"error":"offline"}'))
  },
  jerryPersonalized(){return personal},
  jerryHasMic(){return !window.needMic},
  jerryRequestMic(){permissions++},
  jerryStartMode(id,model,mode){
   if(needMic||activeKey||seen.has(id)||!id||typeof mode!=='boolean')invalid.push('start');
   seen.add(id);window.key=window.activeKey=id;starts++;requested=model;modes.push(mode);
   const reply=()=>genieJerryEvent(id,window.failure?'end':'started',window.failure||reported);
   if(window.delayStart)window.lateStart=reply;
   else queueMicrotask(reply)
  },
  jerryMute(id,value){control(id,value,muted)},
  jerryHush(id,value){control(id,value,hushed)},
  jerryStop(id){
   if(!activeKey||id!==activeKey)invalid.push('stop');
   window.activeKey='';stops++
  }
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
  assert.equal(await q('Key').count(),1);
  assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.visible.v1')),null);
  if(!personal){
   await title.evaluate(el=>{for(let i=0;i<5;i++)el.click()});
   for(let i=0;i<4;i++)await title.tap();
   assert.equal(await q('Key').count(),1);
   await title.tap();
   assert.equal(await q('Key').count(),0);
   assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.visible.v1')),'0');
   for(let i=0;i<5;i++)await title.tap();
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
   const first=await p.evaluate(()=>[starts,stops,permissions,window.checks]);
   await q('Key').evaluate(e=>e.click());
   assert(await q('Live').isHidden());
   assert.deepEqual(await p.evaluate(()=>[starts,stops,permissions,window.checks]),first)
  };
  const toggleMode=async enabled=>{
   await tap('Model');
   const button=q('CallMode');
   assert.equal(await button.getAttribute('aria-pressed'),String(!enabled));
   assert(await button.evaluate(b=>{
    const r=b.getBoundingClientRect();
    return r.top>=0&&r.bottom<=innerHeight&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
   }),'Call mode must be reachable');
   await button.evaluate(b=>b.click());
   assert.equal(await button.getAttribute('aria-pressed'),String(!enabled));
   await tap('CallMode');
   assert.equal(await button.getAttribute('aria-pressed'),String(enabled));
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
   assert.deepEqual(await p.evaluate(()=>[activeKey,starts===stops,invalid]),['',true,[]])
  };
  await ignoreKey();await tap('Key');
  await q('Live').waitFor();
  await q('Face img').evaluate(el=>el.decode());
  assert.equal(await q('Face img').evaluate(el=>el.src.endsWith('/art/jerry.png')),personal);
  if(onboarding){
   const phase=state=>p.evaluate(s=>genieJerrySetup(s,-1),state);
   const fits=()=>q('Live').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1);
   const quiet=async()=>assert.deepEqual(await p.evaluate(()=>[starts,stops,permissions,setup]),[0,0,0,0]);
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
  assert.deepEqual(await p.evaluate(()=>[starts,stops,permissions]),[0,0,0]);
  assert(await q('Live').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1),'Dialog overflow');
  await p.evaluate(()=>{window.needMic=false;window.failure='signin'});await tap('Start');await q('Setup').waitFor();
  assert.equal(await p.evaluate(()=>permissions),0);
  await q('Setup').evaluate(e=>e.click());assert.equal(await p.evaluate(()=>setup),0);
  await tap('Setup');
  await p.evaluate(()=>{window.failure='';window.needMic=true});
  if(onboarding){
   assert.deepEqual(await p.evaluate(()=>[connects,setup]),[5,0]);
   await p.evaluate(()=>{genieJerrySetup('authorizing',-1);deviceEvent('pause','');genieJerrySetup('ready',-1)});
   assert.match(await q('Start').textContent(),/Allow microphone|לאפשר מיקרופון/);
   assert.equal(await p.evaluate(()=>permissions),0)
  }else{
   assert.equal(await p.evaluate(()=>setup),1);
   await tap('Key')
  }
  await tap('Start');
  assert.deepEqual(await p.evaluate(()=>[permissions,starts,activeKey,invalid]),[1,1,'',[]]);
  // Returning from Android permission UI requires a fresh tap.
  await p.evaluate(()=>{window.needMic=false;window.reported='gpt-live-1.2'});
  await p.getByRole('button',{name:'Live 1.2',exact:true}).tap();
  await tap('Start');await q('Mute').waitFor();
  assert.deepEqual(await p.evaluate(()=>[requested,starts,modes.at(-1)]),['gpt-live-1.2',2,false]);
  assert.equal(await q('Version').textContent(),'gpt-live-1.2');
  assert.equal(await q('Output').count(),0);
  assert.equal(await q('Live').locator('audio,video').count(),0);
  await p.evaluate(()=>{
   genieJerryEvent(key,'userDelta','שלום');genieJerryEvent(key,'assistantDone','Meow <b>היי</b>');
   genieJerryEvent('wrong','end','ended')
  });
  assert.equal(await q('Caption').textContent(),'Meow <b>היי</b>');
  await p.evaluate(d=>genieJerryEvent(key,'assistantDone',d==='rtl'?'מיאו! שומעים אותי?':'Meow! Can you hear me?'),dir);
  await snap('live');
  await q('Sound').evaluate(e=>e.click());await q('Mute').evaluate(e=>e.click());
  assert.deepEqual(await p.evaluate(()=>[muted,hushed]),[[],[]]);
  await tap('Sound');
  assert.equal(await q('Sound').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await p.evaluate(()=>[muted,hushed]),[[],[true]]);
  await p.evaluate(()=>genieJerryEvent(key,'level','99'));
  assert.equal(await q('Line').evaluate(el=>Number(el.style.getPropertyValue('--power'))),0);
  await tap('Sound');
  assert.equal(await q('Sound').getAttribute('aria-pressed'),'false');
  assert.deepEqual(await p.evaluate(()=>[muted,hushed]),[[],[true,false]]);
  await p.evaluate(()=>genieJerryEvent(key,'level','72'));
  assert.equal(await q('Line').evaluate(el=>Number(el.style.getPropertyValue('--power'))),.72);
  await p.evaluate(()=>genieJerryEvent(key,'level','0'));
  await p.waitForFunction(()=>!parseFloat(document.getElementById('jerryLine').style.getPropertyValue('--power')));
  const live=await q('Status').textContent();
  for(const status of ['silent','recovery','muted','connection']){
   await p.evaluate(status=>genieJerryEvent(key,'status',status),status);
   assert.notEqual(await q('Status').textContent(),live,status);
   await p.evaluate(()=>genieJerryEvent(key,'status','live'));
   assert.equal(await q('Status').textContent(),live)
  }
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
  await toggleMode(true);
  assert.deepEqual(await p.evaluate(()=>[requested,starts,modes.at(-1)]),['gpt-live-1.2',2,false]);
  await tap('Mute');
  assert.equal(await q('Mute').getAttribute('aria-pressed'),'true');
  await tap('Mute');
  assert.equal(await q('Mute').getAttribute('aria-pressed'),'false');
  assert.deepEqual(await p.evaluate(()=>[muted,hushed]),[[true,false],[true,false]]);
  await tap('End');await stopped();await ignoreKey();await inboxReady();
  assert.equal(await q('Caption').count(),0);

  // Stop while native setup is pending. Its late events must not affect
  // a new session, or switch the microphone on behind the owner.
  await p.evaluate(()=>{window.reported='';window.delayStart=true});
  await tap('Key');await q('End').waitFor();
  assert(await q('Mute').isHidden());
  assert.deepEqual(await p.evaluate(()=>[requested,modes.at(-1)]),['',true]);
  assert(await p.evaluate(()=>deviceBack()));await stopped();
  await p.evaluate(()=>{window.delayStart=false;window.old=key});
  await tap('Key');await q('Mute').waitFor();
  await p.evaluate(()=>{
   lateStart();genieJerryEvent(old,'status','silent');genieJerryEvent(old,'level','90');
   genieJerryEvent(old,'assistantDone','wrong');genieJerryEvent(old,'end','ended')
  });
  assert(await q('Mute').isVisible());
  assert.notEqual(await q('Caption').textContent(),'wrong');
  assert(!/1[.]2/.test(await q('Version').textContent()));
  await tap('World');assert.equal(await q('AutoWorld').getAttribute('aria-checked'),'false');
  assert.equal(await q('Worlds').locator('button').nth(2).getAttribute('aria-pressed'),'true');
  await chooseNext('gpt-live-1.1');await toggleMode(false);
  assert(await p.evaluate(()=>modes.at(-1)===true));
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await stopped();
  await tap('Key');await q('Mute').waitFor();
  assert.deepEqual(await p.evaluate(()=>[requested,modes.at(-1)]),['gpt-live-1.1',false]);
  assert.match(await q('Version').textContent(),/Requested|התבקש/);
  await chooseNext('gpt-live-1.2');
  await p.evaluate(()=>deviceEvent('pause',''));await stopped();
  await p.evaluate(()=>{deviceEvent('resume','');window.failure='live-model'});
  await tap('Key');await q('Start').waitFor();
  assert.match(await q('Status').textContent(),/unavailable|לא זמין/);
  assert.match(await q('Start').textContent(),/Try Auto|אוטומטית/);
  await p.evaluate(()=>{window.failure='';window.reported='gpt-live-1.1-codex'});
  await tap('Start');await q('Mute').waitFor();
  assert.equal(await p.evaluate(()=>requested),'');
  assert.equal(await q('Version').textContent(),'gpt-live-1.1-codex');
  await tap('Mute');await p.evaluate(()=>genieJerryEvent(key,'started',reported));
  assert.equal(await q('Mute').getAttribute('aria-pressed'),'true');
  await tap('End');await stopped();
  await p.evaluate(()=>window.failure='live-link');await tap('Key');await q('Start').waitFor();
  assert.match(await q('Status').textContent(),/connection lost|נותק/);
  await p.evaluate(()=>window.failure='');
  await p.getByRole('button',{name:'Live 1.1',exact:true}).tap();
  await tap('Start');await q('Mute').waitFor();
  assert.equal(await q('Version').textContent(),'gpt-live-1.1-codex');
  await p.evaluate(()=>document.querySelector('#stage').setAttribute('data-wa-screen','calling'));
  await stopped();
  await p.evaluate(()=>document.querySelector('#stage').removeAttribute('data-wa-screen'));
  if(personal){
   const reopen=async()=>{
    const before=await p.evaluate(()=>({starts,stops,key}));
    await tap('Key');await q('Mute').waitFor();
    await p.evaluate(old=>genieJerryEvent(old,'end','ended'),before.key);
    assert(await p.evaluate(prev=>key!==prev.key&&starts===prev.starts+1&&stops===prev.stops,before))
   };
   await reopen();await tap('Close');await stopped();
   await reopen();assert(await p.evaluate(()=>deviceBack()));await stopped();
   await reopen();await p.evaluate(()=>genieJerryEvent(key,'end','ended'));
   if(await q('Live').isVisible())await tap('Close');
   await stopped();
   await reopen();await q('Live').evaluate(el=>el.close());await stopped();
   await reopen();await p.keyboard.press('Escape');await stopped();
   assert.equal(await p.evaluate(()=>window.leftTask),undefined);
   await reopen();
   await p.evaluate(()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'))});
   await tap('End');await stopped();
   await p.reload();
   await p.evaluate(([w,h,d])=>{
    window.needMic=false;document.getElementById('stage').dir=d;deviceInsets(w,h,24,16,0);
    window.callStory=[];
    GenieHost.story=function(kind,name){
     if(arguments.length!==2||kind!=='event')invalid.push('unexpected story');
     else callStory.push(name)
    }
   },[width,height,dir]);
   await inboxReady();await ignoreKey();
   assert.deepEqual(await p.evaluate(()=>[starts,permissions,callStory]),[0,0,[]]);
   await tap('Key');await q('Mute').waitFor();
   await p.evaluate(()=>{
    genieJerryEvent(key,'userDone','Synthetic prompt');
    genieJerryEvent(key,'assistantDone','Synthetic caption')
   });
   assert.deepEqual(await p.evaluate(()=>callStory),['call_connect','call_listen']);
   await p.evaluate(()=>{genieJerryEvent(key,'level','60');genieJerryEvent(key,'level','80')});
   await tap('End');await stopped();
   assert.deepEqual(await p.evaluate(()=>callStory),['call_connect','call_listen','call_speak','call_end']);
   // Neither a status label nor an arbitrary native value may append
   // user text to diagnostics. Only allowlisted fault kinds cross over.
   await p.evaluate(()=>window.callStory=[]);
   await tap('Key');await q('Mute').waitFor();
   await p.evaluate(()=>{
    genieJerryEvent(key,'status','silent');
    genieJerryEvent('expired','fault','timeout');
    genieJerryEvent(key,'fault','Synthetic caption');
    genieJerryEvent(key,'fault','service')
   });
   assert.deepEqual(await p.evaluate(()=>callStory),['call_connect','call_listen','call_error','service']);
   await p.evaluate(()=>genieJerryEvent(key,'level','43'));
   await tap('End');await stopped();
   assert.deepEqual(await p.evaluate(()=>callStory),['call_connect','call_listen','call_error','service','call_speak','call_end']);
   await p.evaluate(()=>{window.failure='live-link';window.callStory=[]});
   await tap('Key');await q('Start').waitFor();
   await tap('Close');await stopped();
   assert.deepEqual(await p.evaluate(()=>callStory),['call_connect','call_error','connection','call_end']);
   console.log('Jerry native modes, mute and lifecycle passed')
  }
  for(let i=0;i<5;i++)await title.tap();
  assert.equal(await q('Key').count(),0);
  assert.equal(await p.evaluate(()=>localStorage.getItem('genie.jerry.visible.v1')),'0');
  assert.deepEqual(await p.evaluate(()=>jerryPanels.issues),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(urls,[]);
  console.log('Jerry native voice passed',dir,width,height)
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
  browser=await chromium.launch({channel,args:['--mute-audio']});
  for(const test of [[390,844,'rtl'],[320,650,'ltr'],[650,320,'rtl'],[840,390,'ltr']])await check(browser,html,...test)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
