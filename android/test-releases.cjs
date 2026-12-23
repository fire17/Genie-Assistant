// Offline, synthetic Android host. The UI must never emulate automatic installs.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..');
// The JS fixture cannot itself enforce the Android origin or gesture boundary.
function nativeControls(){
 const source=fs.readFileSync(path.join(root,'android/app/GenieSurface.java'),'utf8');
 for(const [method,action] of [['void setDevelopmentUpdates(','AppUpdates.setDevelopment('],
    ['void changeDirect(','DirectUpdates.copy('],['void changeDirect(','DirectUpdates.disable(']]){
  const begin=source.indexOf(method),end=source.indexOf(action,begin);
  assert(begin>=0&&end>begin);
  const before=source.slice(begin,end);
  for(const guard of ['releaseReady()','hasWindowFocus()','consumeSmsGesture()'])assert(before.includes(guard),method+' missing '+guard)
 }
 assert(!source.includes('DirectUpdates.key('),'recipient codes must stay outside the WebView');
 assert(source.includes('!updatesHeld')&&source.includes('development:"+AppUpdates.development('))
}
function host(){
 window.mocks={direct:false,directCalls:[],holds:[],development:false,accept:true,changes:[],installed:[],seen:[]};
 window.GenieHost={
  pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
  linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){},checkUpdates(){},
  installRelease:v=>mocks.installed.push(v),readRelease:v=>mocks.seen.push(v),
  holdUpdates:value=>mocks.holds.push(value),
  directUpdates:()=>mocks.direct,
  copyUpdateCode(){
   mocks.directCalls.push('copy');
   if(mocks.accept)mocks.direct=true;
   queueMicrotask(()=>genieDirectResult(mocks.accept))
  },
  disableDirectUpdates(){
   mocks.directCalls.push('revoke');
   if(mocks.accept)mocks.direct=false;
   queueMicrotask(()=>genieDirectResult(mocks.accept))
  },
  developmentUpdates:()=>mocks.development,
  setDevelopmentUpdates(value){
   mocks.changes.push(value);
   if(!mocks.accept)return;
   mocks.development=value;
   genieReleases.update({...mocks.state,development:value})
  }
 };
 window.publish=(phase,extra={})=>{
  mocks.state={installed:192,current:193,available:phase==='idle'?0:194,phase,whatsNew:0,...extra};
  genieReleases.update(mocks.state)
 };
 window.GenieWhatsApp={request(id,raw){
  const op=JSON.parse(raw).op;
  const result=op==='state'?{phase:'online',linked:true,rev:1}:
   op==='list'?{chats:[{name:'Example',jid:'test@s.whatsapp.net',text:'Fixture',at:Date.now()}]}:
   op==='addressBook'?{contacts:[]}:{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }}
}
async function check(browser,html,width,height,dir){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(host);
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(([w,h,d])=>{deviceInsets(w,h,24,16,0);document.querySelector('#stage').dir=d},[width,height,dir]);
  await p.locator('#chatRows .contact').first().waitFor();
  const banner=p.locator('#releaseBanner'),sheet=p.locator('#releaseSheet'),toggle=p.locator('#releaseDevelopment');
  const show=async phase=>p.evaluate(phase=>publish(phase),phase);
  const fits=async el=>assert(await el.evaluate(b=>{
   const r=b.getBoundingClientRect();
   // The clipped progress shimmer is deliberately wider during animation.
   return r.left>=-1&&r.right<=innerWidth+1&&[...b.children].every(c=>{
    const box=c.getBoundingClientRect();
    return !box.width||box.left>=r.left-1&&box.right<=r.right+1&&box.top>=r.top-1&&box.bottom<=r.bottom+1
   })
  }),await el.innerText());
  const open=async()=>{
   await p.locator('#inboxMore').tap();
   await p.locator('#menu').getByText(/Releases|גרסאות ועדכונים/).tap();await sheet.waitFor()
  };
  const back=()=>p.locator('#releaseBack').tap();
  await p.waitForFunction(()=>mocks.holds.at(-1)===false);
  await p.evaluate(()=>{
   const edit=document.body.appendChild(document.createElement('input'));edit.id='hardwareEdit';edit.focus()
  });
  await p.waitForFunction(()=>mocks.holds.at(-1)===true);
  await p.evaluate(()=>{
   const edit=document.querySelector('#hardwareEdit');edit.blur();edit.remove();
   document.body.setAttribute('data-web-modal','')
  });
  assert(await p.evaluate(()=>mocks.holds.at(-1)));
  await p.evaluate(()=>document.body.removeAttribute('data-web-modal'));
  await p.waitForFunction(()=>mocks.holds.at(-1)===false);
  await show('available');await banner.waitFor();await fits(banner);
  assert(await banner.isEnabled());
  await open();
  await fits(toggle);
  const rtl=dir==='rtl',badge=sheet.locator('.releaseCurrent .releaseStage');
  assert.equal(await badge.innerText(),rtl?'פיתוח':'Development');
  assert.equal(await sheet.locator('.releaseCurrent .releaseStatus').innerText(),rtl?'מותקנת':'Installed');
  await fits(sheet.locator('.releaseCurrent'));
  for(const [version,en,he] of [[192,'QA','בדיקות'],[191,'Beta-ready','מוכנה לבטא'],[190,'Stable','יציבה'],[189,'Experiment · B2','ניסוי · B2']]){
   const summary=sheet.locator('details[data-version="'+version+'"] summary');
   assert.equal(await summary.locator('.releaseStage').innerText(),rtl?he:en);
   await fits(summary)
  }
  assert.equal(await sheet.locator('details[data-version="188"] .releaseStage').count(),0);
  assert(await p.evaluate(()=>mocks.holds.at(-1)));
  const direct=sheet.locator('#releaseDirect'),copy=direct.locator('#copyUpdateCode'),revoke=direct.locator('#disableDirectUpdates');
  assert.equal(await direct.getAttribute('data-enabled'),'false');
  await direct.locator('summary').tap();await fits(direct);
  assert.match(await direct.innerText(),/public and signed|ציבוריים וחתומים/);
  await copy.evaluate(b=>b.click());assert.deepEqual(await p.evaluate(()=>mocks.directCalls),[]);
  await p.evaluate(()=>mocks.accept=false);
  await copy.tap();assert(await revoke.isHidden());
  assert.match(await direct.locator('[role=status]').innerText(),/Couldn’t|נכשלה/);
  await p.evaluate(()=>mocks.accept=true);
  await copy.tap();await revoke.waitFor();assert.equal(await direct.getAttribute('data-enabled'),'true');
  await fits(direct);await fits(copy);await fits(revoke);
  assert(await direct.locator('[role=status]').evaluate(el=>
   el.getBoundingClientRect().bottom<=el.closest('.infoBody').getBoundingClientRect().bottom+1
  ),'copy feedback must fit the scroll viewport');
  assert(await copy.evaluate(el=>el.getBoundingClientRect().top>=el.closest('.infoBody').getBoundingClientRect().top-1),
   'copy action must stay visible with the feedback');
  await revoke.evaluate(b=>b.click());assert(await revoke.isVisible());
  await copy.tap();await revoke.tap();assert(await revoke.isHidden());
  assert.deepEqual(await p.evaluate(()=>mocks.directCalls),['copy','copy','copy','revoke']);
  assert.match(await direct.locator('[role=status]').innerText(),/revoked|בוטל/);
  assert.deepEqual(await p.evaluate(()=>mocks.changes),[]);
  assert.deepEqual(await p.evaluate(()=>mocks.installed),[]);
  await direct.locator('summary').tap();
  assert.equal(await toggle.getAttribute('role'),'switch');
  assert.match(await toggle.innerText(),/screen on|המסך נשאר דולק/);
  assert.match(await toggle.innerText(),rtl?/חתומות.*לפני סיום הבדיקות/:/signed early builds before QA is complete/);
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await toggle.evaluate(b=>b.click());
  assert.deepEqual(await p.evaluate(()=>mocks.changes),[]);
  await p.evaluate(()=>mocks.accept=false);
  await toggle.tap();
  assert.equal(await toggle.getAttribute('aria-checked'),'false','Requires a host acknowledgement');
  await p.evaluate(()=>mocks.accept=true);
  await toggle.tap();
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert(await p.locator('#releaseInstall').isDisabled());
  await p.evaluate(()=>publish('idle',{check:'disabled',development:true}));
  assert.match(await toggle.innerText(),/Settings|הגדרות/);
  await show('available');
  await back();
  const callNotice=p.locator('#releaseCallNotice');
  for(const during of ['strip','wa','codex','jerry']){
   await show('idle');
   await p.evaluate(kind=>{
    const stage=document.querySelector('#stage');
    if(kind==='strip')stage.setAttribute('data-call-strip','');
    if(kind==='wa')stage.dataset.waScreen='calling';
    if(kind==='codex'){
     const tile=document.createElement('div');tile.id='deviceDevLiveProofs';document.body.append(tile)
    }
    if(kind==='jerry'){
     const dialog=document.createElement('dialog');dialog.id='jerryLive';dialog.dataset.phase='active';
     document.body.append(dialog);dialog.showModal()
    }
   },during);
   await show('deferred');await callNotice.waitFor();await fits(callNotice);
   assert.match(await callNotice.innerText(),/Genie 194/);
   assert(await callNotice.evaluate(el=>el.getAttribute('role')==='status'&&getComputedStyle(el).pointerEvents==='none'));
   await show('idle');assert.equal(await callNotice.count(),0);
   await p.evaluate(()=>{
    const stage=document.querySelector('#stage');
    stage.removeAttribute('data-call-strip');delete stage.dataset.waScreen;
    document.querySelector('#deviceDevLiveProofs')?.remove();document.querySelector('#jerryLive[open]')?.remove()
   })
  }
  for(const phase of ['available','installing','deferred']){
   await show(phase);await banner.waitFor();await fits(banner);
   assert(await banner.isDisabled()&&!await banner.locator('.releaseCTA').count());
   await banner.evaluate(b=>b.click())
  }
  assert.deepEqual(await p.evaluate(()=>mocks.installed),[]);
  assert.deepEqual(await p.evaluate(()=>mocks.seen),[]);
  for(const phase of ['ready','error']){
   await show(phase);await fits(banner);assert(await banner.isEnabled());await banner.tap()
  }
  assert.deepEqual(await p.evaluate(()=>mocks.installed),[194,194]);
  await show('installing');
  // A downloaded revision is not proof of a healthy page.
  await p.evaluate(()=>publish('installing',{whatsNew:194}));
  assert.deepEqual(await p.evaluate(()=>mocks.seen),[]);
  await p.evaluate(()=>{
   const stage=document.querySelector('#stage');stage.dataset.ime='1';
   document.body.setAttribute('data-web-modal','');
   publish('idle',{current:194,whatsNew:194,development:true})
  });
  assert(await sheet.isHidden()&&await banner.isHidden());
  await p.evaluate(()=>delete document.querySelector('#stage').dataset.ime);
  assert.deepEqual(await p.evaluate(()=>mocks.seen),[]);
  await p.evaluate(()=>document.body.removeAttribute('data-web-modal'));
  await p.locator('#releaseBanner[data-phase=success]').waitFor();await fits(banner);
  assert(await banner.isDisabled()&&await sheet.isHidden());
  await p.evaluate(()=>publish('idle',{current:194,whatsNew:194,development:true}));
  assert.deepEqual(await p.evaluate(()=>mocks.seen),[194]);
  if(width===390)await banner.waitFor({state:'hidden',timeout:6500});
  await p.evaluate(()=>publish('available',{current:194,available:195}));
  assert.equal(await banner.getAttribute('data-phase'),'available');
  await open();await toggle.tap();
  assert.equal(await badge.count(),0,'Dev mode cannot designate an unlabelled release');
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await back();
  assert(await banner.isEnabled());await banner.tap();
  assert.deepEqual(await p.evaluate(()=>mocks.installed),[194,194,195]);
  await p.evaluate(()=>publish('idle',{current:195,whatsNew:195}));
  await p.locator('#releaseSheet[data-fresh]').waitFor();
  assert.deepEqual(await p.evaluate(()=>mocks.seen),[194,195]);
  await back();
  await p.evaluate(()=>{delete GenieHost.developmentUpdates;delete GenieHost.setDevelopmentUpdates;delete GenieHost.copyUpdateCode;publish('idle',{current:195})});
  await open();assert.equal(await toggle.count(),0);assert.equal(await direct.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Release controls passed',width,height,dir)
 }finally{await p.close()}
}
module.exports={host};
if(require.main===module)(async()=>{
 nativeControls();
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'release-fixture-'));let browser;
 try{
  const file=path.join(dir,'android.html');
  execFileSync(process.execPath,['android/pack.cjs',file,'--preview-build'],{cwd:root});
  const fixture=[{},{},{stage:'development'},{stage:'qa'},{stage:'beta-ready'},{stage:'stable'},
   {stage:'experiment',cohort:'B2'},{}].map((tag,i)=>({version:195-i,...tag,
    title:{he:'דוגמה',en:'Example'},changes:{he:['פרטים'],en:['Details']}}));
  const html=fs.readFileSync(file,'utf8').replace(/^const releaseNotes=.*;$/m,'const releaseNotes='+JSON.stringify(fixture)+';');
  const channel=process.env.CHROMIUM_CHANNEL||(fs.existsSync(chromium.executablePath())?'chromium':'chrome');
  browser=await chromium.launch({channel});
  for(const size of [[320,700,'ltr'],[390,844,'rtl'],[520,300,'rtl'],[680,336,'ltr']])await check(browser,html,...size)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
