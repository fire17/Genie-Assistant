// Synthetic chat only. Verify local date semantics across a DST boundary.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-date-test-')),file=path.join(dir,'index.html');
let html;
try{
 execFileSync(process.execPath,['android/pack.cjs',file]);
 html=fs.readFileSync(file,'utf8')
}finally{fs.rmSync(dir,{recursive:true,force:true})}
async function check(browser,dir,native){
 const page=await browser.newPage({viewport:{width:390,height:900},timezoneId:'America/Los_Angeles',isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4400);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.addInitScript(native=>{
  const host=window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
  let layers=[];window.panel=kind=>layers.find(l=>l.kind===kind);
  if(native)Object.assign(host,{panelArt(){},clearPanels(){},panelGlyphs:g=>'1'.repeat(JSON.parse(g).length),
   panels(raw){layers=JSON.parse(raw).layers.map(l=>typeof l==='number'?layers.find(v=>v.id===l):l);return true}});
  const at=(d,h=0)=>+new Date(2024,2,d,h),jid='fixture@example';
  const batch=(d)=>Array.from({length:30},(_,i)=>({id:d+'-'+i,kind:'text',text:'Message '+i,at:at(d,12)-i*60000,mine:i%2===1}));
  const current=batch(15),old=batch(9),middle=batch(11);
  current.unshift({...current[0],id:'future-year',at:+new Date(2025,0,8)});
  current.push({...current[29],id:'hidden',kind:'masked',at:at(0)},
   {...current[29],id:'early',at:+new Date(2023,11,29)});
  window.ops=[];window.mode='normal';
  window.GenieWhatsApp={request(id,raw){
   const r=JSON.parse(raw);ops.push(r);
   const v=r.op==='state'?{phase:'online',linked:true,rev:1}:
    r.op==='list'?{chats:[{...current[0],jid,name:'Example'}]}:
    r.op==='thread'?{messages:current}:
    r.op==='around'&&r.id==='9-0'?{messages:[...middle.slice(-15),...old],historical:true}:
    r.op==='findPosts'?{matches:window.mode==='empty'?[]:[{jid,id:'11-29',at:middle[29].at},{jid,id:'9-0',at:old[0].at}]}:
    r.op==='quoteWindow'?window.mode==='timeout'?{error:'timeout'}:window.mode==='revoked'?{error:'quoteWindow'}:{anchor:r.id,historical:!r.id.startsWith('15-'),
     messages:r.id.startsWith('15-')?current:r.id.startsWith('11-')?middle:old}:{};
   setTimeout(()=>waReply(id,JSON.stringify(v)),window.mode==='pending'&&r.op==='quoteWindow'?180:8)
  }};
 },native);
 const q=s=>page.locator(s),chip=q('#waScrollDate'),back=q('#waQuoteBack');
 const date=n=>q('.dateDay').filter({hasText:new RegExp('^'+n+'$')});
 const open=async()=>{
  await q('#roomMore').tap();
  for(const label of dir==='ltr'?['Search in chat','Media and files','Smart dictation','Mark as unread','Archive chat in WhatsApp']:
   ['חיפוש בשיחה','מדיה וקבצים','כתיבה קולית חכמה','סימון כלא נקרא','העברה לארכיון ב־WhatsApp']){
   assert(await q('#menu').getByText(label,{exact:true}).isVisible(),label)
  }
  await q('#menu').getByText(dir==='ltr'?'Jump to date':'מעבר לתאריך').tap();await q('.waCalendar').waitFor()
 };
 const position=()=>q('#history').evaluate(el=>el.scrollTop);
 try{
  await page.goto('https://appassets.androidplatform.net/index.html');
  await page.evaluate(d=>{deviceInsets(390,900,32,24,0);document.querySelector('#stage').dir=d},dir);
  await q('#chatRows').getByText('Example').first().click();await q('#history .post').last().waitFor();
  assert.equal(await q('#draft').getAttribute('placeholder'),dir==='ltr'?'Message':'הודעה');
  assert.equal(await q('#draft').getAttribute('aria-label'),dir==='ltr'?'Message':'הודעה');
  await q('#draft').fill('Unchanged');await q('#draft').blur();
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const size=()=>q('#history').evaluate(el=>[el.clientHeight,el.scrollHeight]);
  const before=await size();
  if(native){
   await page.waitForFunction(()=>!!panel('history'));
   await page.evaluate(()=>panelClient.action(panel('history').id,'scroll',410))
  }else await q('#history').evaluate(el=>el.scrollTop=410);
  await chip.waitFor();const top=await position();assert.equal(top,410);assert.deepEqual(await size(),before);
  if(native){
   await page.waitForFunction(()=>!!panel('dateChip')?.taps?.length);
   await page.evaluate(()=>panelClient.action(panel('dateChip').taps[0].id,'tap'))
  }else await chip.tap();
  await q('.waCalendar').waitFor();assert.equal(await q('.dateDay[aria-pressed=true]').innerText(),'15');
  assert(await q('.dateCard').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert(await q('#room .waCatchUp').isHidden(),'A covered scroll control should disappear');
  assert(await q('.dateNavigation button').evaluateAll(btns=>btns.length===2&&btns.every(btn=>{
   const path=btn.querySelector('svg path'),ctm=path.getScreenCTM();
   // The path points right, so inspect its final coordinate system,
   // including independent scale and transform properties.
   return Math.sign(ctm.a)===Math.sign(btn.getBoundingClientRect().x-innerWidth/2)
  })),'Month arrows should point outwards');
  assert.deepEqual(await q('.dateDay[data-loaded]').allTextContents(),['15']);
  assert.equal(await q('.dateDay[tabindex="0"]').count(),1);
  const near=q('.dateNear:visible');
  assert.deepEqual(await near.evaluateAll(keys=>keys.map(k=>new Date(k.day).getFullYear())),[2023,2025]);
  assert(await near.evaluateAll(keys=>keys.every(k=>{
   const box=k.getBoundingClientRect();
   return k.scrollWidth<=k.clientWidth+1&&k.getAttribute('aria-label').includes(String(new Date(k.day).getFullYear()))&&
    Math.sign(k.querySelector('svg path').getScreenCTM().a)===Math.sign(box.x-innerWidth/2)
  })),'Wrong date direction, year, or button width');
  const focusDay=async(n,month=2,year=2024)=>{
   assert.equal(await q('.dateGrid :focus').textContent(),String(n));
   assert.deepEqual(await page.locator('.dateNavigation select').evaluateAll(keys=>keys.map(k=>+k.value)),[month,year]);
   assert.equal(await q('.dateGrid [tabindex="0"]:focus').count(),1)
  };
  const key=k=>page.keyboard.press(k);
  await date(15).focus();await key(dir==='rtl'?'ArrowLeft':'ArrowRight');await focusDay(16);
  await key('Home');await focusDay(10);
  await key('ArrowUp');await focusDay(3);
  await key('PageUp');await focusDay(3,1);assert.equal(await q('.dateDay[data-loaded]').count(),0);
  await key('End');await focusDay(3,1);
  await key('PageDown');await focusDay(3);
  await key(dir==='rtl'?'ArrowRight':'ArrowLeft');await focusDay(2);
  await key('Home');await focusDay(25,1);
  await key('End');await focusDay(2);
  await date(31).focus();await key('PageUp');await focusDay(29,1);
  await key('Shift+PageUp');await focusDay(28,1,2023);
  await key('Shift+PageDown');await focusDay(28,1);
  await key('End');await focusDay(2);
  await key('ArrowDown');await focusDay(9);
  await key(dir==='rtl'?'ArrowLeft':'ArrowRight');await focusDay(10);
  assert.equal(await page.evaluate(()=>ops.filter(o=>o.op==='findPosts').length),0,'Browsing days never queries messages');
  await key('Enter');await q('[data-wa-id="9-0"][data-quote-focus]').waitFor();
  assert.equal(await page.evaluate(()=>ops.find(o=>o.op==='findPosts').fromMS===+new Date(2024,2,10)),true);
  await back.waitFor();assert(await q('.waLatest').isVisible());
  await open();assert.equal(await near.count(),0,'A single loaded day needs no other shortcut');
  await q('.dateExit').tap();await q('.waCalendar').waitFor({state:'hidden'});
  const more=q('button.waNextPage'),newerBefore=await page.evaluate(()=>ops.filter(o=>o.op==='readThrough').length);
  assert.equal(await more.textContent(),dir==='ltr'?'Newer messages':'הודעות חדשות יותר');
  await more.scrollIntoViewIfNeeded();
  const edge=q('[data-wa-id="9-0"]'),start=(await edge.boundingBox()).y;
  assert(await page.evaluate(()=>{
   const visible=el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0&&r.right<=innerWidth+1&&r.height>=40&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
   };
   return ['#waQuoteBack','.waLatest','button.waNextPage'].every(q=>visible(document.querySelector(q)))
  }),'The notice or a return button covered a history control');
  await more.tap();await q('[data-wa-id="11-15"]').waitFor();await page.waitForTimeout(170);
  assert(Math.abs((await edge.boundingBox()).y-start)<1.5,'More moved the reading position');
  assert.equal(await q('#history .day').count(),2);
  assert.equal(await page.evaluate(()=>ops.filter(o=>o.op==='readThrough').length),newerBefore);
  assert.equal(await page.evaluate(()=>ops.filter(o=>o.op==='around').length),1);
  await open();await date(10).focus();
  assert.deepEqual(await near.evaluateAll(keys=>keys.map(k=>new Date(k.day).getDate())),[9,11]);
  assert.equal(await page.evaluate(()=>ops.filter(o=>o.op==='findPosts').length),1);
  await q('.dateAfter').tap();await q('[data-wa-id="11-29"][data-quote-focus]').waitFor();
  assert.equal(await page.evaluate(()=>ops.filter(o=>o.op==='findPosts').at(-1).fromMS===+new Date(2024,2,11)),true);
  await back.tap();await q('[data-quote-focus][data-wa-id^="9-"]').waitFor();
  await back.tap();await q('[data-quote-focus][data-wa-id^="15-"]').waitFor();
  const restored=await position();
  assert(Math.abs(restored-top)<=2,`restore previous scroll: expected ${top}, got ${restored}`);
  // Browser compositor deltas may arrive after the focused row appeared.
  // Sample the whole settling interval, not just the synchronous scroll.
  const drift=await q('#history').evaluate((el,start)=>new Promise(done=>{
   const until=performance.now()+450;let worst=0;
   function sample(now){
    worst=Math.max(worst,Math.abs(el.scrollTop-start));
    if(now<until)requestAnimationFrame(sample);else done(worst)
   }
   requestAnimationFrame(sample)
  }),top);
  assert(drift<=2,`rapid calendar Back moved by ${drift}px after restore`);
  assert.equal(await q('#draft').inputValue(),'Unchanged');
  if(!native){
   await open();await date(11).tap();await q('[data-wa-id="11-29"][data-quote-focus]').waitFor();
   await back.tap();await back.waitFor({state:'hidden'});
   await page.evaluate(()=>window.mode='empty');await open();await date(10).tap();
   await q('.dateStatus').filter({hasText:/No available|אין הודעות/}).waitFor();
   await page.evaluate(()=>window.mode='timeout');await date(10).tap();
   await q('.dateStatus').filter({hasText:/load messages|לא ניתן לטעון/}).waitFor();
   await page.evaluate(()=>window.mode='revoked');await date(10).tap();
   await q('.dateStatus').filter({hasText:/no longer|כבר אינה/}).waitFor();
   await page.evaluate(()=>window.mode='pending');await date(10).tap();await q('.dateExit').click();
   await q('#history .post .bubble').nth(5).dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
   await q('#pickBar').waitFor();await q('#history').evaluate(el=>el.scrollTop=80);
   await page.waitForTimeout(250);assert(await chip.isHidden());assert(await back.isHidden())
  }
  assert.deepEqual(await page.evaluate(()=>ops.filter(o=>o.op==='quoteWindow'&&!o.flag||['dial','earlier','send','sendReadReceipt','recover'].includes(o.op))),[]);
  assert.deepEqual(errors,[]);
  console.log('Calendar jumps, DST, return offset, draft and privacy checks passed',dir,native?'native':'touch')
 }catch(e){console.error(errors);throw e}finally{await page.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{await check(browser,'rtl',false);await check(browser,'ltr',true)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
