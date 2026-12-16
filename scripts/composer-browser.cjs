const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const base=process.argv[2]||'http://127.0.0.1:43739/';
(async()=>{
 const browser=await chromium.launch();
 try{
  const p=await browser.newPage(),errors=[];
  p.setDefaultTimeout(8500);
  p.on('pageerror',e=>errors.push(e.message));p.on('websocket',w=>errors.push(w.url()));
  p.on('request',r=>{if(new URL(r.url()).origin!==new URL(base).origin&&!r.url().startsWith('data:'))errors.push(r.url())});
  await p.addInitScript(()=>{
   window.SpeechRecognition=class{
    start(){window.mic=this;this.onstart()}
    stop(){this.onend()}abort(){}
    say(transcript){const item=[{transcript}];item.isFinal=true;this.onresult({results:[item],resultIndex:0})}
   }
  });
  p.on('dialog',d=>d.accept());
  await p.goto(base+'composer/');await p.waitForSelector('#draft');
  await p.evaluate(async()=>{await navigator.serviceWorker.ready});
  await p.fill('#draft','Meet on Monday.');await p.click('#listen');
  await p.evaluate(()=>window.mic.say('Change Monday to Friday.'));
  assert.equal(await p.inputValue('#draft'),'Meet on Friday.');
  await p.evaluate(()=>window.mic.say('Add a red heart.'));
  assert.equal(await p.inputValue('#draft'),'Meet on Friday. ❤️');
  await p.click('#undo');assert.equal(await p.inputValue('#draft'),'Meet on Friday.');
  await p.click('#redo');await p.click('#listen');
  await p.click('#settings');await p.selectOption('#direction','rtl');await p.click('#done');
  assert.equal(await p.getAttribute('#draft','dir'),'rtl');
  for(const width of [320,375,425,632,760,1032]){
   await p.setViewportSize({width,height:720});
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('footer').getBoundingClientRect().right<=innerWidth))
  }
  await p.context().setOffline(true);await p.reload();await p.waitForSelector('#draft');
  await p.fill('#draft','בדיקה');await p.click('#listen');await p.evaluate(()=>window.mic.say('תוסיפי לב אדום'));
  assert.equal(await p.inputValue('#draft'),'בדיקה ❤️');assert.deepEqual(errors,[]);
  console.log('PASS PWA offline reload, device transcript adapter, Hebrew/English commands, undo/redo and six viewport widths')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
