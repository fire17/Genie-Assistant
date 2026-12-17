// Android Checks browser regression test. Run with playwright-core and Chrome installed.
// All actions use an ephemeral, offline Android host and synthetic content.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..');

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
 if(native==='handoff'){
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
  await p.locator('#contacts .contact').first().waitFor();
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
 await p.focus('#searchBox');
 await setKeyboard(keyboard);
 const tabs=await box('#appDock .dockTabs');
 assert(tabs.y+tabs.height<=height-keyboard);
 await setKeyboard(0);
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

(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-viewport-'));
 const file=path.join(dir,'index.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required','--mute-audio']});
  await check(browser,html,390,903,0,'handoff');
  await Promise.all([check(browser,html,390,903,0,'writer'),check(browser,html,411,914,0,true)]);
  await Promise.all([[390,903,292],[360,760,325],[412,915,372]].map(args=>check(browser,html,...args)))
 }finally{
  await browser?.close();fs.rmSync(dir,{recursive:true,force:true})
 }
})().catch(e=>{console.error(e);process.exitCode=1})
