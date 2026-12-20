// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-quotes-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.GenieHost.watchScreenshots=r=>window.shotRoom=r;
   const at=Date.now(),text=(n)=>({id:String(n),text:'הודעה '+n,kind:'text',mine:n%2===1,at:at-(130-n)*90000});
   const batch=(n,count)=>Array.from({length:count},(_,i)=>text(n-i));
   const current=batch(130,28),old=batch(31,30);
   Object.assign(current[3],{reply:'הודעה 15',replyMine:false,replyId:'15',replyAuthor:'מיכל'});
   Object.assign(current[1],{reply:'הודעה 112',replyMine:true,replyId:'112'});
   Object.assign(current[2],{reply:'*מסר* קודם'});
   Object.assign(current[4],{reply:'🎙 Voice message',replyId:'12',replyKind:'audio',replySeconds:10});
   window.ops=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const v=r.op==='state'?{phase:'online',linked:true,rev:1}:
     r.op==='list'?{chats:[{...current[0],jid:'test@example',name:'מיכל'}]}:
     r.op==='thread'?{messages:current}:
     r.op==='quoteWindow'?window.hiddenQuote?{error:'quoteWindow'}:{anchor:r.flag?r.id:r.before,messages:r.before==='15'?old:current,historical:r.before==='15'}:{};
    if(r.op==='quoteWindow'&&window.delayLookup){
     window.resumeLookup=err=>waReply(id,JSON.stringify(err?{error:err}:v));return
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const q=s=>p.locator(s),row=id=>q('[data-wa-id="'+id+'"]');
  await q('#chatRows').getByText('מיכל').first().click();
  await q('#draft').fill('draft');
  await p.waitForTimeout(320);
  assert.equal(await row('128').locator('button.waQuote').count(),0);
  assert.equal(await row('128').locator('.snippet strong').textContent(),'מסר');
  assert.equal(await row('126').locator('.waQuote .voicePreview').count(),1);
  assert.match(await row('126').locator('.snippet').textContent(),/\(0:10\)$/);
  const top=async()=>row('127').evaluate(e=>e.getBoundingClientRect().top);
  const was=await top();
  await row('127').locator('.waQuote').tap();
  await q('[data-wa-id="15"][data-quote-focus]').waitFor();
  await q('#waQuoteBack').waitFor();
  assert(await q('.waLatest').isVisible());
  assert.equal(await q('#draft').inputValue(),'draft');
  await p.waitForTimeout(350);
  const visible=el=>{const r=el.getBoundingClientRect(),h=document.querySelector('#history').getBoundingClientRect();return r.top>=h.top&&r.bottom<h.bottom};
  assert(await row('15').evaluate(visible),'highlight must be visible after viewport resize');
  if(process.env.SHOTS){await p.screenshot({path:path.join(process.env.SHOTS,'quote-target.png')})}
  await q('#waQuoteBack').tap();
  await q('[data-wa-id="127"][data-quote-focus]').waitFor();
  await p.waitForTimeout(450);
  assert(Math.abs(await top()-was)<=2,'returned to previous offset');
  assert(!await q('.waLatest').isVisible());
  assert.equal(await q('#draft').inputValue(),'draft');
  // Measure the screenshot overlay against a settled quote. In a loaded
  // browser the final 1 px of smooth scrolling can arrive after 450 ms.
  await q('#history').evaluate(h=>{
   h.addEventListener('scrollend',function settled(){
    if(!h.querySelector('[data-wa-id="112"][data-quote-focus]'))return;
    h.removeEventListener('scrollend',settled);
    window.quoteSettled=h.scrollTop
   })
  });
  await row('129').locator('.waQuote').tap();
  await q('[data-wa-id="112"][data-quote-focus]').waitFor();
  await p.waitForFunction(()=>Number.isFinite(window.quoteSettled));
  assert(await row('112').evaluate(visible),'same-window quote should be visible');
  const back=q('#waQuoteBack'),shot=q('#recentShot');
  const scroll=()=>q('#history').evaluate(h=>h.scrollTop),atQuote=await p.evaluate(()=>window.quoteSettled);
  await p.evaluate(()=>{
   window.delayLookup=true;
   dispatchEvent(new CustomEvent('genieScreenshot',{detail:{room:window.shotRoom,id:'a'.repeat(32),thumbnail:'',expires:Date.now()+60000}}))
  });
  await shot.waitFor();await p.waitForTimeout(230);
  const a=await back.boundingBox(),b=await shot.boundingBox();
  assert(a.y+a.height<=b.y,'Return button overlaps screenshot suggestion');
  assert.equal(await scroll(),atQuote);
  await back.tap();await p.waitForFunction(()=>!!window.resumeLookup);
  await p.evaluate(()=>{delayLookup=false;resumeLookup('timeout')});
  await q('#notice').filter({hasText:/נסו שוב|Try again/}).waitFor();
  assert(await back.isVisible(),'A transient failure lost the return point');
  assert.equal(await scroll(),atQuote);
  await shot.locator('.shotClose').tap();await shot.waitFor({state:'hidden'});
  await q('#waQuoteBack').tap();await q('[data-wa-id="129"][data-quote-focus]').waitFor();
  const original=await scroll();
  await row('129').locator('.waQuote').tap();
  await q('[data-wa-id="112"][data-quote-focus]').waitFor();
  await back.tap();await q('[data-wa-id="129"][data-quote-focus]').waitFor();
  await p.waitForTimeout(400);
  assert(Math.abs(await scroll()-original)<=2,'Interrupted smooth jump moved after Back');
  assert.equal(await q('#draft').inputValue(),'draft');
  await p.evaluate(()=>{delete window.resumeLookup;window.delayLookup=true});
  await row('127').locator('.waQuote').tap();await p.waitForFunction(()=>!!window.resumeLookup);
  await q('#roomMore').tap();await q('#menu').waitFor();
  await p.evaluate(()=>{delayLookup=false;resumeLookup()});await p.waitForTimeout(130);
  assert(await row('127').isVisible(),'A late reply jump replaced the chat under its menu');
  assert.equal(await scroll(),original);assert(await back.isHidden());
  await q('#veil').tap({position:{x:10,y:390}});
  await p.evaluate(()=>window.hiddenQuote=true);await p.waitForTimeout(400);
  await row('127').locator('.waQuote').tap();await row('127').locator('.waQuote').waitFor({state:'detached'});
  assert(!(await row('127').textContent()).includes('הודעה 15'));
  assert(!(await q('#waQuoteBack').isVisible()));
  // Both controls need independent hit targets after resizing and mirroring.
  await p.evaluate(()=>window.hiddenQuote=false);
  await row('129').locator('.waQuote').tap();await back.waitFor();
  await p.evaluate(()=>dispatchEvent(new CustomEvent('genieScreenshot',{detail:{
   room:window.shotRoom,id:'b'.repeat(32),thumbnail:'',expires:Date.now()+60000
  }})));
  await shot.waitFor();await q('#notice').waitFor({state:'hidden'});
  for(const [width,height] of [[320,640],[360,800],[390,900],[432,960],[526,1040]]){
   await p.setViewportSize({width,height});
   for(const dir of ['rtl','ltr']){
    const usable=await p.evaluate(async([w,h,d])=>{
     document.getElementById('stage').dir=d;
     deviceInsets(w,h,32,24,0);
     await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
     const targets=['waQuoteBack','recentShot'].map(id=>document.getElementById(id));
     const [a,b]=targets.map(el=>el.getBoundingClientRect());
     return a.bottom<=b.top&&targets.every(el=>{
      const r=el.getBoundingClientRect();
      return r.left>=0&&r.right<=w+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
     })
    },[width,height,dir]);
    assert(usable,`Inaccessible quote return or screenshot at ${width}px in ${dir}`)
   }
  }
  assert(!await p.evaluate(()=>ops.some(r=>['send','sendReadReceipt','recover'].includes(r.op))));
  assert.deepEqual(errors,[]);
  console.log('Quote jumps, manual return, draft preservation, hidden and legacy replies passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
