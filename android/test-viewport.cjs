// Android Checks browser regression test. Run with playwright-core and Chrome installed.
// All actions use an ephemeral, offline Android host and synthetic content.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..');

async function check(browser,html,width,height,keyboard){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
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

(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-viewport-'));
 const file=path.join(dir,'index.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required','--mute-audio']});
  await Promise.all([[390,903,292],[360,760,325],[412,915,372]].map(args=>check(browser,html,...args)))
 }finally{
  await browser?.close();fs.rmSync(dir,{recursive:true,force:true})
 }
})().catch(e=>{console.error(e);process.exitCode=1})
