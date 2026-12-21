// Exercise Home on the real shared page, offline unless an explicit host is supplied.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright-core');
const url=process.argv[2]||'https://genie.test/';
const html=fs.readFileSync('docs/demo/index.html','utf8');
async function check(browser,reducedMotion){
 const p=await browser.newPage({viewport:{width:412,height:915},reducedMotion,isMobile:true,hasTouch:true});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(4700);
 if(!process.argv[2])await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 const open=path=>p.goto(url+'?phone=1&'+path);
 const home=async()=>{
  const card=p.locator('#floatLayer[data-expanded] #utilities');
  if(reducedMotion==='no-preference'&&await card.isVisible()){
   // Expanded cards are already centered with CSS translate. The return
   // must add motion to that transform instead of resetting its first frame.
   await p.evaluate(()=>{
    const before=document.querySelector('#utilities').getBoundingClientRect().top;
    window.initialJump=new Promise(resolve=>document.querySelector('#gesture').addEventListener('click',()=>{
     const el=document.querySelector('#utilities');
     resolve(Math.abs(el.getBoundingClientRect().top-before))
    },{once:true}))
   });
   await p.locator('#gesture').tap();
   assert(await p.evaluate(()=>window.initialJump)<1,'expanded card moved on first frame');
  }else await p.locator('#gesture').tap();
  if(reducedMotion==='no-preference'){
   const moving=await p.evaluate(()=>document.querySelector('#stage').hasAttribute('data-home-fold'));
   assert(moving,'Home should reveal the launcher with a transition')
  }
  await p.waitForFunction(()=>{
   const stage=document.querySelector('#stage');
   return !stage.hasAttribute('data-home-fold')&&!stage.classList.contains('in-chat')&&
    document.querySelector('#floatLayer').hidden&&document.querySelector('#gcLayer').hidden&&
    stage.dataset.open!=='true'
  });
  await p.waitForTimeout(340);
  assert(await p.locator('#stripe').isVisible());
  assert(await p.locator('#gesture').isDisabled());
  assert.equal(await p.locator('#glass').isVisible(),false);
  assert.deepEqual(errors,[])
 };
 try{
  await open('messages=maya');
  await p.locator('#draft').fill('Unsent · טיוטה');
  const before=await p.locator('#history .post').count();
  await home();
  await p.locator('#appMessages').click();
  await p.locator('#contacts .contact').first().click();
  await p.waitForFunction(()=>document.querySelector('#draft').value==='Unsent · טיוטה');
  assert.equal(await p.locator('#history .post').count(),before);
  await home();
  for(const view of ['alarm','agenda']){
   await open('view='+view);
   await p.locator('#opalFace .upGrip').click();
   await p.waitForSelector('#floatLayer[data-expanded]:not([data-motion]) #utilities');
   await home();
  }
  await open('view=alarm');await p.waitForSelector('#floatLayer[data-compact] #opalFace');await home();
  console.log('Home passed',reducedMotion,'chat draft, compact and expanded widgets');
 }catch(err){console.log(errors.slice(0,3),await p.evaluate(()=>[location.pathname,document.querySelector('#stage')?.className,document.querySelector('#gesture')?.disabled,document.querySelector('#floatLayer')?.dataset.tool]));throw err}
 finally{await p.close()}
}
(async()=>{
 const b=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{for(const motion of ['no-preference','reduce'])await check(b,motion)}finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,480));process.exitCode=1})
