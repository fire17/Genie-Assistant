// One real packaged UI, fake host and local synthetic media. No external requests.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),crypto=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {host}=require('./test-releases.cjs');
const root=path.resolve(__dirname,'..'),url='https://appassets.androidplatform.net/index.html';
async function check(browser,html,media,width,height,dir){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(5000);
 const errors=[],gets=[],catalogs=[];p.on('pageerror',e=>errors.push(e.message));
 const id=crypto.createHash('sha256').update(media).digest('hex'),bad='a'.repeat(64);
 const clip={id,bytes:media.length,revision:2,lang:'both'};
 let ready=false;
 try{
  await p.route('**/*',r=>{
   const req=r.request(),u=req.url();
   if(u===url)return r.fulfill({contentType:'text/html',body:html});
   if(!u.startsWith('https://raw.githubusercontent.com/fire17/Genie-Assistant/genie-release-media/v1/'))return r.abort();
   const file=u.split('/').pop(),headers={'access-control-allow-origin':'*','cache-control':'no-store'};
   if(file.endsWith('.mp4')){
    gets.push(file);return r.fulfill({headers,body:media,contentType:'video/mp4'})
   }
   const lane=file.split('.')[0];catalogs.push(lane);
   const clips=ready?{257:clip,258:clip,259:{...clip,id:bad},260:clip,256:{...clip,id:'../test'}}:{};
   return r.fulfill({headers,json:{format:1,audience:lane,target:'android',clips,revisions:{257:2,258:2,259:2},omitted:lane==='public'?[258]:[]}})
  });
  await p.addInitScript(host);
  async function open(previous,admin=false){
   await p.goto(url);
   await p.evaluate(([w,h,d])=>{deviceInsets(w,h,24,16,0);document.querySelector('#stage').dir=d},[width,height,dir]);
   await p.locator('#chatRows .contact').first().waitFor();
   await p.evaluate(([previous,admin])=>{
    if(admin){
     window.genieBeta={filmRole:()=> 'owner',updateDevelopment(){}};
     window.genieLab={betaAccount:()=> 'fixture',filmDestination:()=>({label:'Test'}),filmReview:(a,d,text)=>{window.reviewText=text}}
    }
    publish('idle',{installed:259,current:259,previous,development:admin})
   },[previous,admin]);
   assert(!gets.length);
   await p.evaluate(()=>genieReleases.open());
   await p.locator('.rfSince').waitFor();
  }
  await open(256);
  assert.equal(await p.locator('.rfSince').inputValue(),'256');
  await p.waitForFunction(()=>document.querySelector('.rfStatus').textContent.includes('2'));
  assert.equal(catalogs[0],'public');assert.equal(await p.locator('.rfLane').count(),0);
  await p.locator('.rfStart').click();
  await p.locator('.rfCard').waitFor();
  assert.equal(await p.locator('.rfVersion').textContent(),'Genie 257');
  await p.locator('.rfNext').click();
  assert.equal(await p.locator('.rfVersion').textContent(),'Genie 259');
  await p.locator('.rfStop').click();
  ready=true;
  await open(259,true); // Seen has moved. The installed range must survive.
  assert.equal(await p.locator('.rfSince').inputValue(),'256');
  await p.waitForFunction(()=>document.querySelector('.rfStatus').textContent.includes('3'));
  assert.equal(catalogs.at(-1),'beta');assert(!gets.length);
  await p.locator('.rfStart').click();await p.locator('.rfVideo').waitFor();
  await p.locator('.rfReview summary').click();
  await p.locator('.rfScrub').fill('1.5');
  assert(Math.abs(await p.locator('.rfVideo').evaluate(e=>e.currentTime)-1.5)<.1);
  await p.locator('.rfReview textarea').fill('Hold shot longer');await p.locator('.rfFix').click();
  assert.equal(await p.evaluate(()=>window.reviewText),['Genie release film v1','android/257/beta','revision 2','asset '+id,'decision revise','Hold shot longer'].join('\n'));
  assert(gets.length<=2);
  assert(await p.evaluate(()=>document.querySelector('.releaseFilms').scrollWidth<=document.querySelector('.releaseFilms').clientWidth+1));
  if(process.env.GENIE_FILM_CHECK)await p.screenshot({path:path.join(process.env.GENIE_FILM_CHECK,dir+width+'.png')});
  await p.locator('.rfNext').click();await p.locator('.rfVideo').waitFor();
  await p.locator('.rfNext').click();await p.locator('.rfCard').waitFor();
  assert.equal(await p.locator('.rfVersion').textContent(),'Genie 259');
  assert(gets.includes(bad+'.mp4'));
  await p.locator('.rfSince').selectOption('258');
  assert.equal(await p.locator('.rfStatus').textContent(),dir==='rtl'?'סרטון מוכן':'Film ready');
  assert.equal(await p.locator('.rfActions .rfSingle').isVisible(),false);
  await p.locator('.rfSince').selectOption('256');
  assert.equal(await p.locator('.rfActions .rfSingle').isVisible(),true);
  await p.locator('.rfLane').selectOption('public');
  await p.waitForFunction(()=>document.querySelector('.rfStatus').textContent.includes('3'));
  assert.equal(catalogs.at(-1),'review');
  await p.locator('details[data-version="257"] > summary').click();
  await p.locator('details[data-version="257"] .rfSingle').click();
  await p.locator('details[data-version="257"] video').waitFor();
  await p.locator('details[data-version="257"] > summary').click();
  await p.locator('video.rfVideo').waitFor({state:'detached'});
  await p.evaluate(()=>publish('idle',{current:262,installed:262,previous:256,development:true}));
  assert.equal(await p.locator('.rfSince').inputValue(),'259');
  await p.locator('.rfSince').selectOption('261');
  await p.locator('.rfLatest').waitFor();
  assert.equal(await p.locator('.rfStatus').textContent(),dir==='rtl'?'תקציר הגרסה':'Release recap');
  await p.locator('.rfLatest').click();
  await p.locator('.rfVideo').waitFor();
  await p.locator('#releaseBack').click();
  await p.locator('.releaseFilms').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('Release films passed',width,height,dir);
 }finally{await p.close()}
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'film-test-'));let browser;
 try{
  const file=path.join(tmp,'android.html'),mp4=path.join(tmp,'demo.mp4');
  execFileSync(process.execPath,['android/pack.cjs',file,'--preview-build'],{cwd:root});
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=0x186579:s=640x360:d=6','-c:v','libx264','-threads','1','-movflags','+faststart',mp4]);
  const notes=Array.from({length:8},(_,i)=>({version:262-i,title:{he:'צילום',en:'Film'},changes:{he:['דוגמה'],en:['Example']}}));
  const html=fs.readFileSync(file,'utf8').replace(/^const releaseNotes=.*;$/m,'const releaseNotes='+JSON.stringify(notes)+';');
  browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||'chrome'});
  for(const size of [[390,844,'rtl'],[320,700,'ltr'],[650,320,'rtl']])await check(browser,html,fs.readFileSync(mp4),...size)
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
