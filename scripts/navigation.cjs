// Optional full-browser smoke test. Run with playwright-core and Chromium.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:8080/demo/',local=process.argv.includes('--local');
const origin=new URL(base).origin;
(async()=>{
 const b=await chromium.launch({args:['--mute-audio']});
 try{
 const p=await b.newPage({viewport:{width:970,height:980}}),errors=[];p.setDefaultTimeout(9000);
 p.on('pageerror',e=>errors.push(e.message));p.on('websocket',w=>errors.push(w.url()));
 p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)errors.push(r.url().slice(0,120))});
 p.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()])});
 await p.addInitScript(()=>{if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=()=>{throw Error('Unexpected microphone request')}});
 const click=s=>p.locator(s).click(),visible=s=>p.waitForSelector(s);
 const home=()=>visible('#library[open] #libList');
 const entry=async id=>{await click('[data-slug="'+id+'"]');await visible('#library[data-view="'+id+'"]')};
 const inside=s=>p.frameLocator('#libViewer iframe').locator(s);
 const close=async()=>{await click('#libClose');await p.waitForSelector('#library',{state:'hidden'})};
 await p.goto(base+'?messages=maya');await visible('#draft');await p.fill('#draft','Unsaved טיוטה');
 await click('#more');await home();assert.equal(await p.locator('[data-slug="local-ideas"]').count(),Number(local));
 await entry('requirements');await inside('#R107').waitFor({state:'attached'});await inside('#R107 summary').click();
 await inside('#R107 .note').waitFor();await click('#libBack');await home();
 await entry('vision');await inside('article').waitFor();assert.match(await inside('article').textContent(),/SELF-DOCUMENTAY/);
 await close();assert.equal(await p.inputValue('#draft'),'Unsaved טיוטה');
 await click('#more');await click('[data-page=design]');await entry('adva-flow');await inside('nav button').last().click();
 assert.equal(await inside('section[data-variant]:visible').count(),1);
 await p.goBack();await home();assert.equal(await p.getAttribute('[data-page=design]','aria-pressed'),'true');
 await p.fill('#libQuery','replay');await entry('replay');await inside('.checkpoint').first().waitFor();
 await p.keyboard.press('Escape');await home();assert.equal(await p.inputValue('#libQuery'),'replay');
 await click('[data-page=media]');await click('[data-slug=image-concepts]');
 await p.waitForFunction(()=>document.querySelector('#libViewer img')?.naturalWidth>0);await click('#libBack');await home();
 assert(await p.locator('#libList').evaluate(el=>el.scrollTop>100));
 await entry('play-genie-compose');
 await p.waitForFunction(()=>document.querySelector('#libViewer video')?.duration>18);await close();
 await click('#more');await click('[data-page=tests]');await entry('report-compose-window-final');
 await inside('#list summary').first().click();await inside('audio').first().evaluate(async a=>{a.muted=true;await a.play();a.pause()});
 await close();assert.equal(await p.inputValue('#draft'),'Unsaved טיוטה');
 for(const width of [1180,840,768,430,390,360,320]){
  await p.setViewportSize({width,height:844});await p.waitForTimeout(80);
  const rect=await p.locator('#studio header').evaluate(e=>[e.scrollWidth,e.clientWidth]);
  assert(rect[0]<=rect[1]+1,JSON.stringify({width,rect}));
  assert(await p.locator('#more').isVisible());assert(await p.locator('#settings').isVisible())
 }
 await click('#settings');await visible('#editor');await click('#more');await home();
 await entry('capabilities');await inside('#total').waitFor();await close();await visible('#editor');
 await p.goto(base+'#more/requirements');await inside('#R108').waitFor({state:'attached'});await click('#libBack');await home();await close();
 await p.goto(base+'Genie-Requirements.html');await click('#moreReturn');await home();
 assert.deepEqual(errors,[]);console.log('PASS',base,'navigation, drafts, filters, history, media, reports, audio, direct links and 7 sizes');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
