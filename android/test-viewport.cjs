// Android Checks browser regression test. Run with playwright-core and Chrome installed.
// All actions use an ephemeral, offline Android host and synthetic content.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..');

// The painted line and Android's touch center stay at the empty composer's
// position while the tabs replace the message row. Check actual hit testing.
async function stationaryDock(p){
 const line=async()=>p.evaluate(()=>{
  const rect=s=>document.querySelector(s).getBoundingClientRect();
  const target=rect('#stripe'),canvas=rect('#voiceStrip'),center=target.y+target.height/2;
  if(Math.abs(canvas.y+canvas.height*.50612-center)>.5)throw Error('Detached Magic Line');
  if(document.querySelector('#glass').matches('.thread[data-page=chat]')){
   if(rect('#appDock').height)throw Error('Dock visible while writing');
   return center
  }
  const tabs=rect('.dockTabs'),lens=document.querySelector('[aria-current=page] .dockLens'),gesture=rect('#gesture');
  const inset=parseFloat(getComputedStyle(document.querySelector('#stage')).getPropertyValue('--safe-end'))||0;
  const limit=gesture.height?gesture.top:innerHeight-inset*tabs.width/390;
  if(rect('.glass-content').bottom>target.top+.1||tabs.top<target.bottom||tabs.bottom>limit||
    lens.offsetTop!==0||lens.offsetHeight!==28||lens.offsetWidth!==64)throw Error('Overlapping dock, line or navigation');
  for(const button of document.querySelectorAll('[data-dock]')){
   const r=button.getBoundingClientRect(),icon=[...button.querySelectorAll('svg')].find(el=>el.getClientRects().length).getBoundingClientRect();
   const label=button.querySelector('span').getBoundingClientRect();
   if(icon.top<tabs.top||icon.bottom>label.top||label.bottom>tabs.bottom)throw Error('Clipped dock label or icon');
   if(button.getAttribute('aria-current')==='page'&&
      (Math.abs(icon.x+icon.width/2-r.x-r.width/2)>1||Math.abs(icon.y+icon.height/2-r.y-lens.offsetHeight*tabs.width/780)>1))
    throw Error('Lens is off center');
   for(const y of [r.top+2,r.bottom-2])
    if(!button.contains(document.elementFromPoint(r.x+r.width/2,y)))throw Error('Blocked tab tap')
  }
  return center
 });
 const inbox=await line();
 const checkLine=async action=>{
  const center=await line();
  assert(Math.abs(center-inbox)<.5,`${action} moved the Magic Line from ${inbox} to ${center} at ${p.viewportSize().width}px`)
 };
 for(const key of ['projects','wishes','calls','chat']){
  await p.click('[data-dock='+key+']');
  await checkLine(key)
 }
 await p.locator('#contacts .contact').first().click();
 await checkLine('Opening a chat');
 // A focus reveal can align the Back button with the viewport top. The
 // oversized voice canvas must not give the phone frame any scroll range.
 await p.locator('#leaveRoom').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
 await checkLine('Revealing the Back button');
 await p.click('#leaveRoom');
 await checkLine('Returning to the inbox');
 return inbox
}

// A mobile browser pans and shortens only its visual viewport. Exercise
// the published simulation without Android's host or any network access.
async function webDock(browser){
 const html=fs.readFileSync(path.join(root,'docs/demo/index.html'),'utf8');
 const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4500);
 await p.route('**/*',r=>{
  if(r.request().resourceType()==='document')return r.fulfill({contentType:'text/html',body:html});
  errors.push('unexpected network request');return r.abort()
 });
 const resize=(height,offsetTop=0,scale=1)=>p.evaluate(([height,offsetTop,scale])=>{
  for(const [key,value] of Object.entries({height,offsetTop,scale}))
   Object.defineProperty(visualViewport,key,{value,configurable:true});
  visualViewport.dispatchEvent(new Event('resize'))
 },[height,offsetTop,scale]);
 try{
  await p.goto('https://example.invalid/?phone&messages');
  const dock=p.locator('#appDock');
  await dock.waitFor();
  await stationaryDock(p);
  for(const dir of ['rtl','ltr']){
   await p.evaluate(d=>document.getElementById('stage').dir=d,dir);
   await p.focus('#searchBox');
   const stage=await p.locator('#stage').boundingBox();
   await resize(422,0,2);
   assert(await dock.isVisible(),'Zoom alone hid the dock');
   for(const list of ['#contacts','#dockPage .pageList']){
    if(list!=='#contacts'){
     await p.click('[data-dock=projects]');
     await p.focus('#dockPage .newEntry input')
    }
    const before=await p.locator(list).boundingBox();
    const fade=()=>p.locator(list).evaluate(el=>getComputedStyle(el).maskImage);
    const idleFade=await fade();
    assert.notEqual(idleFade,'none');
    await resize(520,12);
    assert(await dock.isHidden());
    assert.deepEqual(await p.locator('#stage').boundingBox(),stage);
    assert.equal(await fade(),idleFade,'Keyboard changed the list fade');
    const rows=await p.locator(list).boundingBox(),line=await p.locator('#stripe').boundingBox();
    const canvas=await p.locator('#voiceStrip').boundingBox();
    const ratio=stage.width/390,center=532-32*ratio;
    assert(Math.abs(rows.y+rows.height-center+21*ratio)<1,dir+' list clearance');
    assert(line.y+line.height<=532,dir+' clipped touch target');
    for(const y of [line.y+line.height/2,canvas.y+canvas.height*.50612])
     assert(Math.abs(y-center)<1,dir+' keyboard line '+y);
    await resize(844);
    assert(await dock.isVisible());
    assert.deepEqual(await p.locator(list).boundingBox(),before)
   }
   await p.click('[data-dock=chat]')
  }
  assert.deepEqual(errors,[]);
  console.log('Mobile web keyboard, viewport pan, zoom, and restoration passed in both directions')
 }finally{await p.close()}
}

async function setupReturn(browser,html){
 const p=await browser.newPage({viewport:{width:360,height:765},isMobile:true,hasTouch:true});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const url='https://appassets.androidplatform.net/index.html';
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(()=>{
  window.trail=[];
  window.GenieHost={
   overlay:()=>false,chatTask:()=>false,selected:()=>localStorage.getItem('selected')==='yes',
   select:()=>{},story:(kind,name)=>trail.push([kind,name]),
   paired:()=>false,linkState:()=>'offline',lineMode:()=>'off',overlayAllowed:()=>false,
   homeAccess:()=>false,shareHealth(){},linkHealth(){},sharingHealth:()=>false,
   pinChat(){},send(){},listen(){},realtime(){}
  }
 });
 await p.goto(url);
 const page=()=>p.locator('#deviceUI').getAttribute('data-page');
 const click=()=>p.locator('#devicePrimary').click();
 assert.equal(await page(),'welcome');
 await click();
 await p.reload();
 await p.evaluate(()=>deviceEvent('resume',''));
 assert.equal(await page(),'welcome','declined role stays on welcome');
 await click();
 await p.evaluate(()=>localStorage.setItem('selected','yes'));
 await p.reload();
 await p.evaluate(()=>{deviceEvent('resume','');deviceEvent('resume','')});
 assert.equal(await page(),'link','assistant selection survives process recreation');
 assert.equal(await p.evaluate(()=>trail.filter(([,n])=>n==='role_ok').length),1);
 await p.evaluate(()=>window.deviceBack());
 assert.equal(await page(),'welcome');
 await p.reload();
 await p.evaluate(()=>deviceEvent('resume',''));
 assert.equal(await page(),'welcome','Back does not replay an old chooser');
 assert.deepEqual(errors,[]);
 await p.close();
 console.log('Setup survives role selection, process restart, decline and Back')
}

async function check(browser,html,width,height,keyboard,native=false){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:native?2.625:1,reducedMotion:native?'no-preference':'reduce'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(4500);
 const url='https://appassets.androidplatform.net/index.html';
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(()=>{
  window.GenieHost={
   selected:()=>true,overlay:()=>true,overlayBounds(){},dismissOverlay(){},lineMode:()=>'home',
   overlayAllowed:()=>true,homeAccess:()=>true,linkState:()=>'online',linkHealth(){},shareHealth(){},
   sharingHealth:()=>false,paired:()=>false,listen(){},directTap:()=>false,
   send(type){if(type==='B')window.started=true}
  }
 });
 await p.goto(url);
 const event=(type,data='')=>p.evaluate(a=>window.deviceEvent(...a),[type,data]);
 if(native==='tool'){
  await p.evaluate(()=>{
   window.results=[];
   GenieHost.toolResult=(id,r)=>results.push({id,...JSON.parse(r)});
   deviceInsets(390,903,32,24,0)
  });
  await event('tool',JSON.stringify({id:1,args:{kind:'alarm',seconds:120,action:'new',text:'Set an alarm in two minutes'}}));
  await p.locator('#opalFace[data-kind=alarm]').waitFor();
  await p.waitForFunction(()=>results.length===1);
  assert.equal(await p.evaluate(()=>results[0].id),1);
  assert.equal(await p.locator('#stage.in-chat').count(),0);
  assert(!await p.evaluate(()=>!!window.started));
  await event('tool',JSON.stringify({id:2,args:{kind:'agenda',action:'list'}}));
  await p.waitForFunction(()=>results.length===2);
  assert.equal(await p.evaluate(()=>results[1].id),2);
  assert(!await p.evaluate(()=>!!window.started));
  assert.deepEqual(errors,[]);
  console.log('Passed isolated assistant tools and result IDs without voice or chat startup');
  await p.close();return
 }
 if(native==='handoff'||native==='separate'){
  if(native==='separate')await p.evaluate(()=>{window.launched=0;GenieHost.openChat=()=>launched++});
  await p.evaluate(()=>{
   window.outbound=[];window.sessions=[];
   Object.assign(GenieHost,{warm:()=>true,paired:()=>true,control:m=>outbound.push(JSON.parse(m)),realtime:enabled=>sessions.push(enabled)});
   window.deviceInsets(390,903,32,24,0,0,0,735)
  });
  await event('assist','0.83');await event('J','{"type":"ready"}');
  await event('phase',JSON.stringify([3,3,195,3,1,1,1,.71,.65,.5,.8,.41,.4,.32,.55]));
  await event('adopt',JSON.stringify({active:true,turn:'native-1',pending:false,discard:false,speaking:false}));
  await event('realtime',JSON.stringify({type:'response.done',response:{status:'completed',output:[{
   type:'function_call',name:'phone_action',call_id:'once',status:'completed',arguments:JSON.stringify({kind:'messages',text:'Open messages'})
  }]}}));
  if(native==='separate'){
   await p.waitForFunction(()=>window.launched===1);
   assert.equal(await p.locator('#stage.in-chat').count(),0);
  }else await p.locator('#contacts .contact').first().waitFor();
  await p.waitForFunction(()=>outbound.some(e=>e.type==='response.create'));
  assert.deepEqual(await p.evaluate(()=>sessions),[true]);
  assert.deepEqual(await p.evaluate(()=>outbound.filter(e=>e.type==='response.create').map(e=>e.response.tool_choice)),['none']);
  assert.deepEqual(errors,[]);
  console.log('Passed native session handoff to messages with one tool result and no duplicate turn');
  await p.close();return
 }
 if(native==='writer')return checkWriting(p,event,errors);
 if(native){
  await checkNative(p,event,errors);
  return
 }
 // Exercise a dragged position far from the default. During startup neither
 // the hit target nor the canvas origin may interpolate from the default.
 const anchor=Math.round((height-56)*.67)+32;
 await p.evaluate(args=>window.deviceInsets(...args),[width,height,32,24,0,0,0,anchor]);
 await event('L');await event('assist','0.67');await p.waitForFunction(()=>window.started);
 for(const delay of [0,30,85,180]){
  if(delay)await p.waitForTimeout(delay);
  const stripe=await p.locator('#stripe').boundingBox(),canvas=await p.locator('#voiceStrip').boundingBox();
  assert(Math.abs(stripe.y+stripe.height*.5-anchor)<.55,'moving target');
  assert(Math.abs(canvas.y+canvas.height*.50612-anchor)<.55,'moving light');
 }
 await event('J','{"type":"ready"}');
 const setKeyboard=async ime=>{
  await p.evaluate(args=>window.deviceInsets(...args),[width,height,32,24,ime]);
  await p.waitForTimeout(80)
 };
 const box=async sel=>{
  const r=await p.locator(sel).first().boundingBox();
  assert(r,sel);return r
 };
 const close=(a,b)=>assert(Math.abs(a-b)<1.5,a+' ≠ '+b);
 await setKeyboard(0);
 await event('J','{"type":"open_messages"}');
 async function checkDock(field,list){
  const tabs=await box('#appDock .dockTabs'),initial=await box(list);
  const strip=list==='#contacts'?await box('#sourceStrip'):null;
  await p.focus(field);
  for(const inset of [keyboard/2,keyboard,keyboard/3]){
   await setKeyboard(inset);
   assert(await p.locator('#appDock').isHidden());
   const edge=height-inset,rows=await box(list),canvas=await box('#voiceStrip'),line=await box('#stripe');
   const ratio=width/390,center=edge-32*ratio;
   close(rows.y,initial.y);close(rows.y+rows.height,center-21*ratio);
   close(canvas.y+canvas.height*.50612,center);close(line.y+line.height/2,center);
   assert(line.y+line.height<=edge,'Clipped Magic Line touch target');
   if(list==='#contacts'){
    assert.deepEqual(await box('#sourceStrip'),strip,'Opening Search moved the source strip');
    const compose=await box('#compose');
    assert(compose.y+compose.height<=line.y,'Magic Line must not steal New chat taps')
   }
  }
  // Android Back can dismiss the IME without blurring the search field.
  await setKeyboard(0);
  assert(await p.locator(field).evaluate(el=>document.activeElement===el));
  assert.deepEqual(await box('#appDock .dockTabs'),tabs);
  assert.deepEqual(await box(list),initial)
 }
 await checkDock('#searchBox','#contacts');
 await p.click('[data-dock=projects]');
 await checkDock('#dockPage .newEntry input','#dockPage .pageList');
 await p.click('[data-dock=chat]');
 await p.locator('#contacts .contact').first().click();
 await p.waitForTimeout(400);
 const face=await box('#who .face'),record=await box('#record'),history=await box('#history');
 await p.click('#draft');
 for(const h of [keyboard/2,keyboard,0]){
  await setKeyboard(h);
  const button=await box('#record'),line=await box('#stripe');
  assert.deepEqual(await box('#who .face'),face);
  close(button.width,button.height);close(button.width,record.width);
  close(record.y-button.y,history.height-(await box('#history')).height);
  close(button.y-(line.y+line.height/2),21*width/390);
  if(h)close(button.y+button.height,height-h-7*width/390);
  else close(button.y,record.y)
 }
 await p.evaluate(()=>window.deviceBack());
 await p.waitForTimeout(430);
 for(const kind of ['timer','alarm','reminder','agenda','event','settings','actions','calculator','app','weather']){
  await event('J',JSON.stringify({type:'phone_action',id:kind,args:{kind,action:'list',text:'show '+kind}}));
  const grip=p.locator('.upGrip');
  await p.waitForTimeout(400);
  if(await grip.isVisible())await grip.click();
  await p.waitForTimeout(500);
  assert.equal(await p.locator('#floatLayer').getAttribute('data-tool'),kind);
  assert(await p.locator('#floatLayer[data-expanded] #utilities').isVisible(),kind);
  if(await p.locator('#utilities .awPlus').isVisible())await p.click('#utilities .awPlus');
  if(!await p.locator('#quickText').isVisible()&&await p.locator('#opalWrite').isVisible())await p.click('#opalWrite');
  const field=p.locator('#utilities :is(.plTitle,.awText,#quickText):visible').first();
  await field.focus();
  await setKeyboard(keyboard);
  const card=await box('#utilities');
  assert(card.y>=31&&card.y+card.height<=height-keyboard+1,kind+' '+JSON.stringify(card));
  const input=await field.boundingBox();
  const save=await p.locator('.awSave:visible').count()?await box('.awSave:visible'):null;
  if(save)assert(save.y+save.height<=card.y+card.height,kind+' clipped Save '+JSON.stringify([card,save]));
  assert(input.y>=card.y && input.y+input.height<=card.y+card.height,kind+' clipped input');
  await field.blur();
  await setKeyboard(0);
 }
 await event('J','{"type":"open_messages"}');
 await p.waitForTimeout(480);
 await event('J',JSON.stringify({type:'phone_action',id:'compose',args:{kind:'message',text:'Write to Maya',recipient:'maya'}}));
 await p.click('#gcGrip');
 await p.waitForTimeout(430);
 await p.focus('#gcDraft');
 await setKeyboard(keyboard);
 const sheet=await box('#gcSheet');
 assert(sheet.y>=31&&sheet.y+sheet.height<=height-keyboard+1,'clipped Compose');
 if(width===390){
  // The expanded voice draft, including its Finish and fold buttons,
  // stays usable above a landscape IME. No additional voice turn is sent.
  const original=await p.inputValue('#gcDraft');
  await p.setViewportSize({width:820,height:390});
  await p.evaluate(()=>deviceInsets(820,390,24,16,210,28,0));
  await p.waitForTimeout(220);
  const card=await box('#gcSheet');
  for(const id of ['gcDraft','gcFold','gcToggle','gcRead','gcUndo']){
   const b=await box('#'+id);
   assert(b.x>=card.x&&b.x+b.width<=card.x+card.width+1&&b.y>=card.y-1&&
    b.y+b.height<=Math.min(card.y+card.height,180)+1&&b.height>=28,'clipped '+id+' '+JSON.stringify(b))
  }
  await p.setViewportSize({width,height});
  await p.evaluate(args=>deviceInsets(...args),[width,height,32,24,keyboard]);
  assert.equal(await p.inputValue('#gcDraft'),original)
 }
 await setKeyboard(0);
 await p.click('#gcFold');
 await p.waitForTimeout(430);
 assert.deepEqual(errors,[]);
 console.log('Passed',width,height,'keyboard',keyboard);
 await p.close()
}

// A paired phone receives both meters from the Android bridge. Exercise the
// animated path with a fractional pixel density and no emulator audio stream.
async function checkNative(p,event,errors){
 await p.evaluate(()=>{
  window.events=[];
  Object.assign(GenieHost,{
   paired:()=>true,
   realtime:(enabled,gain)=>events.push([enabled,gain]),
   control:raw=>events.push(JSON.parse(raw).type),
   overlayPainted:()=>window.painted=true,
   dismissOverlay:()=>window.dismissed=true
  });
  window.deviceInsets(1080,2400,84,63,0,0,0,1594)
 });
 await event('assist','0.67');
 await event('J','{"type":"ready"}');
 await p.waitForFunction(()=>window.painted);
 const turn=(type,id)=>event('realtime',JSON.stringify({type,item_id:id}));
 await turn('input_audio_buffer.speech_started');
 await turn('input_audio_buffer.speech_stopped');
 await turn('input_audio_buffer.committed','first');
 await turn('response.created');
 for(let i=0;i<9;i++){
  await event('duplex','0.75,0.9');
  await p.waitForTimeout(30)
 }
 await p.waitForFunction(()=>Number(stage.dataset.user)>.1&&Number(stage.dataset.ai)>.1);
 await turn('input_audio_buffer.speech_started');
 await turn('response.done');
 await turn('input_audio_buffer.speech_stopped');
 await turn('input_audio_buffer.committed','second');
 await p.click('#stripe');
 for(const delay of [0,100,160,215]){
  if(delay)await p.waitForTimeout(delay);
  const canvas=await p.locator('#voiceStrip').boundingBox();
  assert(Math.abs((canvas.y+canvas.height*.50612)*2.625-1594)<.6,'moving line on dismissal');
 }
 await p.waitForFunction(()=>window.dismissed);
 const events=await p.evaluate(()=>window.events);
 assert(events[0][0]===true&&events[0][1]>=0&&events[0][1]<=1);
 assert.deepEqual(events.slice(1),['response.create','response.cancel','response.create',[false,0]]);
 assert.deepEqual(errors,[]);
 console.log('Passed native bridge, simultaneous meters, interruption, dismissal');
 await p.close()
}

// Start inside a live call exactly as the paired phone does. The old Android
// adapter silently ignored 'screen' and disconnected this panel after 3.4s.
async function checkWriting(p,event,errors){
 await p.evaluate(()=>{
  window.outbound=[];window.sessions=[];
  Object.assign(GenieHost,{
   paired:()=>true,control:m=>outbound.push(JSON.parse(m)),
   realtime:enabled=>sessions.push(enabled)
  });
  window.deviceInsets(390,903,32,24,0,0,0,735)
 });
 const app=m=>event('J',JSON.stringify(m)),rt=m=>event('realtime',JSON.stringify(m));
 await event('assist','0.83');await app({type:'ready'});
 await app({type:'open_messages'});
 await p.locator('#contacts .contact').first().click();
 await p.click('#roomMore');
 await p.getByRole('button',{name:'כתיבה קולית חכמה',exact:true}).click();
 await p.waitForFunction(()=>document.getElementById('dictTitle').textContent==='מקשיבה');
 await p.waitForTimeout(3600);
 assert.equal(await p.textContent('#dictTitle'),'מקשיבה');
 assert.deepEqual(await p.evaluate(()=>sessions),[true]);
 assert.equal(await p.evaluate(()=>outbound[0].session.audio.input.transcription.model),'gpt-realtime-whisper');
 async function utterance(item_id,text){
  await rt({type:'input_audio_buffer.speech_started',item_id});
  await rt({type:'conversation.item.input_audio_transcription.delta',item_id,delta:text});
  assert.equal(await p.textContent('#draftStream'),text);
  await rt({type:'input_audio_buffer.speech_stopped',item_id});
  await rt({type:'input_audio_buffer.committed',item_id});
  const r=await p.evaluate(()=>outbound.at(-1).response);
  assert.equal(r.conversation,'none');
  assert.deepEqual(r.tools.map(tool=>tool.name),['revise_draft']);
  assert.equal(r.input[1].id,item_id);
  return r.metadata
 }
 const edit=(metadata,text)=>rt({type:'response.done',response:{metadata,status:'completed',output:[
  {type:'function_call',status:'completed',name:'revise_draft',arguments:JSON.stringify({action:'write',text})}
 ]}});
 const meta=await utterance('a','ניפגש בשש בעצם בשבע ותוסיפי לב');
 assert.equal(await p.inputValue('#draft'),'');
 assert(await p.locator('#draftStream mark').count()>0);
 await edit(meta,'ניפגש בשבע ❤️');
 assert.equal(await p.inputValue('#draft'),'ניפגש בשבע ❤️');
 await p.click('#dictRead');
 const read=await p.evaluate(()=>outbound.at(-1).response);
 assert.deepEqual(read.tools,[]);
 await rt({type:'response.created',response:{id:'reader',metadata:read.metadata}});
 await rt({type:'read.started',tag:read.metadata.readback});
 assert.equal(await p.textContent('#dictTitle'),'מקריאה');
 await rt({type:'response.done',remainingMs:200,response:{status:'completed',metadata:read.metadata}});
 await p.waitForFunction(()=>document.getElementById('dictTitle').textContent==='מקשיבה');
 const late=await utterance('b','הוסיפי עוד לב');
 await p.fill('#draft','שינוי ידני');
 await edit(late,'Late reply');
 assert.equal(await p.inputValue('#draft'),'שינוי ידני');
 await p.click('#dictButton');
 await p.waitForFunction(()=>sessions.length===2);
 assert.equal(await p.inputValue('#draft'),'שינוי ידני');
 await p.click('#dictButton');await app({type:'ready'});
 await p.waitForFunction(()=>document.getElementById('dictTitle').textContent==='מקשיבה');
 assert.deepEqual(await p.evaluate(()=>sessions),[true,false,true]);
 const last=await utterance('last','תוסיפי לב');
 await p.click('#dictButton');
 assert.equal(await p.evaluate(()=>outbound.at(-1).type),'finish_writing');
 await edit(last,'שינוי ידני ❤️');
 await p.waitForFunction(()=>sessions.length===4);
 assert.equal(await p.inputValue('#draft'),'שינוי ידני ❤️');
 assert.deepEqual(errors,[]);
 console.log('Passed paired Smart Dictation start, live highlights, edit, readback, manual conflict, finish and restart');
 await p.close()
}

// Simulated host, with a fresh document for each native voice session.
async function standaloneChat(browser,html){
 const page=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6500);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.addInitScript(()=>{
  window.GenieHost={
   pinChat(){window.pin=true},chatReady(){window.readyFrames=(window.readyFrames||0)+1},
   showTool(id,data){window.forwarded=JSON.parse(data);deviceEvent('toolResult',id+'\n{"status":"shown"}')},
   chatTask:()=>true,leaveChatTask:()=>window.exited=true,overlay:()=>false,selected:()=>false,paired:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
   linkHealth(){},shareHealth(){},send(){},listen(on){window.started=true;window.mic=on},realtime(){window.started=true}
  }
 });
 try{
  await page.goto('https://appassets.androidplatform.net/index.html');
  await page.evaluate(()=>deviceInsets(390,900,32,24,0));
  await page.waitForFunction(()=>window.readyFrames===1);
  assert(await page.locator('#deviceUI').isHidden());
  assert(!await page.evaluate(()=>window.pin));
  for(const [width,height,inset] of [[528,1312,39],[320,640,48],[390,900,0],[390,900,24]]){
   await page.setViewportSize({width,height});
   // Establish the new physical screen before comparing the inbox to a
   // conversation. The visual viewport resize can arrive a frame later.
   await page.waitForFunction(([w,h])=>innerWidth===w&&innerHeight===h&&
    Math.abs(visualViewport.height-h)<1&&Math.abs(visualViewport.width-w)<1,[width,height]);
   await page.evaluate(([w,h,b])=>deviceInsets(w,h,32,b,0),[width,height,inset]);
   const center=await stationaryDock(page);
   const expected=height-Math.max(31*width/390,inset+7*width/390)-67*width/390;
   assert(Math.abs(center-expected)<.5,`Unexpected dock center ${center} at ${width} × ${height}`);
   if(width===528)assert(Math.abs(center-1173)<1,'Tall phone composer moved')
  }
  // Older WebViews already shrink to the keyboard before reporting insets.
  await page.focus('#searchBox');
  await page.setViewportSize({width:390,height:580});
  await page.evaluate(()=>deviceInsets(390,900,32,48,320));
  assert(await page.locator('#appDock').isHidden());
  assert(Math.abs(await page.locator('#contacts').evaluate(el=>el.getBoundingClientRect().bottom)-(580-53))<1);
  await page.setViewportSize({width:390,height:900});
  await page.evaluate(()=>deviceInsets(390,900,32,24,0));
  assert(await page.locator('#appDock').isVisible());
  await page.locator('#inboxMore').click();
  assert.equal(await page.getByText('הוספת Genie Chat למסך הבית',{exact:true}).count(),0);
  await page.getByText('הגדרות ג׳יני',{exact:true}).filter({visible:true}).first().click();
  await page.locator('#deviceUI[data-page=hub] #assistantEntry').click();
  await page.locator('#deviceUI[data-page=settings] #chooseLine').click();
  await page.locator('#deviceUI[data-page=line] #lineModes').waitFor();
  for(const [width,height,right] of [[320,640,0],[820,420,40],[390,900,0]]){
   await page.setViewportSize({width,height});
   await page.evaluate(([w,h,r])=>deviceInsets(w,h,32,24,0,0,r),[width,height,right]);
   assert(await page.locator('#deviceUI').evaluate(el=>el.scrollWidth<=el.clientWidth));
   const box=await page.locator('#lineModes').boundingBox();
   assert(box.x>=0&&box.x+box.width<=width-right)
  }
  await page.evaluate(()=>deviceBack());
  await page.locator('#chooseMore').click();
  assert.equal(await page.evaluate(()=>window.forwarded.args.kind),'settings');
  await page.locator('#assistantTools').click();
  assert.equal(await page.evaluate(()=>window.forwarded.args.kind),'actions');
  assert(!await page.evaluate(()=>window.started));
  await page.locator('#assistantTalk').click();
  await page.waitForFunction(()=>window.mic===true);
  await page.evaluate(()=>deviceBack());
  await page.waitForFunction(()=>window.mic===false);
  assert(await page.locator('#assistantTalk').isVisible());
  await page.evaluate(()=>window.started=false);
  await page.evaluate(()=>{deviceBack();deviceBack()});
  assert.equal(await page.evaluate(()=>window.readyFrames),1);
  assert(await page.locator('#floatLayer').isHidden());
  await page.locator('#stage.in-chat #contacts .contact').first().click();
  await page.locator('#draft').fill('Local draft');
  await page.evaluate(()=>{deviceEvent('chatCover','1');deviceEvent('home');deviceEvent('chatCover','0')});
  assert.equal(await page.locator('#draft').inputValue(),'Local draft');
  assert(await page.locator('#room').isVisible());
  // A route can open another page over an existing thread. Keep that
  // conversation mounted while the project editor owns the keyboard.
  await page.locator('[data-dock=projects]').evaluate(button=>button.click());
  await page.focus('#dockPage .newEntry input');
  await page.evaluate(()=>deviceInsets(390,900,32,24,160,0,0,-1,true));
  assert(await page.locator('#appDock').isHidden(),'Mounted thread intercepted dock IME animation');
  await page.evaluate(()=>deviceInsets(390,900,32,24,315));
  assert(await page.locator('#appDock').isHidden());
  assert(Math.abs(await page.locator('#dockPage .pageList').evaluate(el=>el.getBoundingClientRect().bottom)-(585-53))<1);
  await page.evaluate(()=>deviceInsets(390,900,32,24,0));
  await page.click('[data-dock=chat]');
  assert(await page.locator('#appDock').isHidden());
  assert.equal(await page.locator('#draft').inputValue(),'Local draft');
  await page.evaluate(()=>deviceBack());
  await page.locator('#inbox .contact').first().waitFor();
  // The navigation inset was subtracted twice on the sources page,
  // exposing part of an inbox row below the settings.
  await page.evaluate(()=>window.chatFeeds.sources());
  for(const inset of [0,24,48]){
   await page.evaluate(px=>deviceInsets(390,900,32,px,0),inset);
   await page.waitForFunction(()=>Math.abs(document.querySelector('#chatInfo').getBoundingClientRect().bottom-
    parseFloat(document.getElementById('stage').style.getPropertyValue('--dock-y')))<1.5,null,{timeout:1500});
  }
  await page.click('#chatInfo .infoBar button');
  await page.evaluate(()=>deviceBack());
  assert(await page.evaluate(()=>!!window.exited&&!window.started&&document.querySelector('#stage').dataset.open!=='true'));
  assert.deepEqual(errors,[]);
  console.log('Chat launcher opens the inbox without setup or audio, Back unwinds before leaving')
 }catch(error){console.log(errors.slice(0,3));throw error}
 finally{await page.close()}
}

async function cards(browser,html){
 const p=await browser.newPage({viewport:{width:390,height:903},hasTouch:true,isMobile:true});
 p.setDefaultTimeout(4300);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const url='https://appassets.androidplatform.net/index.html';
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(()=>{
  window.results=[];window.covers=[];window.meterCount=0;
  window.GenieHost={separateLine:()=>true,displayLine:v=>window.showLine=v,labMeter:()=>window.meterCount++,
   lineCover:(...bounds)=>window.covers.push(bounds),selected:()=>true,overlay:()=>true,overlayBounds(){},dismissOverlay(){},lineMode:()=>'home',
   overlayAllowed:()=>true,homeAccess:()=>true,linkState:()=>'online',linkHealth(){},shareHealth(){},sharingHealth:()=>false,
   paired:()=>false,listen(){},directTap:()=>false,
   exactClocks:()=>true,clockData:()=>localStorage.testClocks||'',
   saveClocks:raw=>{localStorage.testClocks=raw;return 'exact'},
   send(type,raw){if(type==='T')results.push(JSON.parse(raw))}
  };
 });
 let id=0;
 const event=(type,data='')=>p.evaluate(pair=>deviceEvent(...pair),[type,data]);
 async function open(){
  await p.goto(url);
  await p.evaluate(()=>deviceInsets(390,903,32,24,0,0,0,735));
  await event('clockResume');await event('L');await event('assist','.83');await event('J','{"type":"ready"}');
 }
 async function tool(kind,text,fields={}){
  await event('J',JSON.stringify({type:'phone_action',id:String(++id),args:{kind,text,...fields}}));
  await p.waitForFunction(id=>results.some(r=>r.type==='phone_result'&&r.id===id),String(id));
  const result=await p.evaluate(()=>results.filter(r=>r.type==='phone_result').at(-1).result);
  assert(!/דף פתוח|לשונית|בדפדפן/.test(result.summary),result.summary);
  return result.status
 }
 const big=p.locator('#floatLayer[data-expanded]:not([data-motion]):not([data-arriving]) #utilities');
 async function size(margin=12){
  await big.waitFor();
  const b=await big.boundingBox();
  assert(Math.abs(b.height-572)<1&&Math.abs(b.y+286-455.5)<1,JSON.stringify(b));
  assert.equal(b.x,margin);assert.equal(b.width,390-2*margin);
  assert.equal(await p.locator('#downGrip').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
 }
 const outside=async()=>{
  await p.touchscreen.tap(82,70);await p.waitForSelector('#floatLayer[hidden]',{state:'attached'});
  assert.equal(await p.locator('#stage.in-chat').count(),0)
 };
 try{
  await open();
  assert.equal(await tool('alarm','תראי את השעונים המעוררים שלי',{action:'new',time:'07:30'}),'listed');
  await size();assert(await p.locator('.awEmpty').isVisible());
  assert(await p.evaluate(()=>window.showLine&&window.meterCount>0&&
   getComputedStyle(document.querySelector('#voiceStrip')).visibility==='hidden'&&
   window.covers.some(([l,t,r,b])=>l>0&&r>l&&b>t)),'A single renderer must own the line and respect expanded card bounds');
  assert.equal(await p.locator('.awEdit:visible').count(),0);
  await outside();
  assert.equal(await tool('alarm','Set an alarm for two minutes from now',{seconds:120}),'started');
  const face=p.locator('#floatLayer[data-compact]:not([data-arriving]):not([data-motion]) #opalFace');
  await face.waitFor();
  assert.equal((await face.boundingBox()).x,12);
  await p.locator('#opalFace .upGrip').tap();
  await size();await outside();
  await open();
  assert.equal(await tool('alarm','Show my alarms',{action:'list'}),'listed');
  await size();assert.equal(await p.locator('.awRow').count(),1);
  const reduced=await p.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  if(!reduced){
   for(let pass=0;pass<2;pass++){
    await p.locator('#downGrip').tap();
    await face.waitFor();
    assert(await p.evaluate(()=>window.covers.at(-1).every(v=>v===0)),'Compact view should release the moving mask');
    await p.locator('#opalFace .upGrip').tap();
    await size();
    assert.equal(await p.locator('.travelPart').count(),0,'Traveling text remained after arrival')
   }
  }
  await outside();
  for(const [kind,text] of [['wishes','בבקשה לפתוח את הקלנדר'],['apps','Open my calendar'],['timer','Show my timers'],['reminder','Show my reminders']]){
   assert.equal(await tool(kind,text),'listed');
   await size();assert.equal(await big.locator('.planRoot').count(),1);
   if(kind==='wishes'||kind==='apps')assert.equal(await p.locator('#floatLayer').getAttribute('data-tool'),'agenda');
   await outside()
  }
  // The voice action opens Settings on the next frame. A tap here races
  // the transition and would conceal a broken auto-open on a slow device.
  assert.equal(await tool('settings','Open Genie settings'),'shown');
  await size();
  const range=p.locator('#utilities input[name=inset]');
  await range.focus();await range.press('Home');
  await p.locator('.gpBtns button').first().click();
  await size(4);await outside();
  await open();await tool('timer','Start a five minute timer',{seconds:300});
  await face.waitFor();
  assert.equal((await face.boundingBox()).x,4);
  await p.locator('#opalFace .upGrip').tap();await size(4);
  await p.locator('#downGrip').tap();await face.waitFor();await outside();
  assert.deepEqual(errors,[]);
  console.log('Passed intent, empty alarm list, persistence, synchronized insets, uniform height and one-tap outside dismissal')
 }catch(e){console.error(errors,await p.evaluate(()=>[document.querySelector('#floatLayer')?.outerHTML.slice(0,160),window.results?.at(-1)?.result]));throw e}
 finally{await p.close()}
}

(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-viewport-'));
 const file=path.join(dir,'index.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required','--mute-audio']});
  await webDock(browser);
  await setupReturn(browser,html);
  await standaloneChat(browser,html);
  await cards(browser,html);
  await Promise.all(['separate','handoff','tool'].map(mode=>check(browser,html,390,903,0,mode)));
  await Promise.all([check(browser,html,390,903,0,'writer'),check(browser,html,411,914,0,true)]);
  await Promise.all([[390,903,292],[360,760,325],[412,915,372]].map(args=>check(browser,html,...args)))
 }finally{
  await browser?.close();fs.rmSync(dir,{recursive:true,force:true})
 }
})().catch(e=>{console.error(e);process.exitCode=1})
