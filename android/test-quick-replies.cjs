// The packaged app talks only to this in-page WhatsApp fixture.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-quick-replies-'));
 let browser;
 try{
  const file=path.join(dir,'index.html'),url='https://appassets.androidplatform.net/index.html';
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(6000);
  await page.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',path:file}):r.abort());
  const jid='100-200@g.us',revision='a'.repeat(64),labels=['א. להיפגש בבוקר','ב. בצהריים <b>OK</b>'];
  await page.addInitScript(({jid,revision,labels})=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   if(sessionStorage.panelFixture){
    let layers=[];
    Object.assign(GenieHost,{panelArt(){},clearPanels(){throw Error('Native fallback')},panels(json){
     layers=JSON.parse(json).layers.map(l=>typeof l==='number'?layers.find(x=>x.id===l):l);
     return true
    }});
    window.nativeChoices=()=>layers.find(l=>l.kind==='history')?.taps.filter(t=>labels.includes(t.label))
   }
   const at=Date.now(),group={jid,name:'Group',group:true,at};
   const choice={id:'choice',kind:'text',mine:false,sender:'Ari',text:'מתי ניפגש?',at,quickReplies:labels,quickReplyRevision:revision};
   const plain={id:'plain',kind:'text',mine:false,sender:'Ari',text:'Morning or afternoon?',at:at-60000};
   const messages=[choice,plain];
   window.sends=[];window.refreshes=[];
   window.replay=()=>{
    Object.assign(plain,{quickReplies:['Morning','Afternoon'],quickReplyRevision:'b'.repeat(64)});
    document.dispatchEvent(new Event('visibilitychange'))
   };
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);
    if(r.op==='refreshButtons'){
     window.refreshes.push(r);
     queueMicrotask(()=>waReply(id,JSON.stringify({requested:true})));
     return
    }
    if(['send','sendMention','quickReply'].includes(r.op)){
     window.sends.push(r);
     window.finish=error=>{
      if(!error)messages.unshift({id:'sent',at:Date.now(),kind:'text',mine:true,text:labels[r.offset]});
      waReply(id,JSON.stringify(error?{error}:{...messages[0],cached:true}))
     };
     return
    }
    const result=r.op==='state'?{phase:'online',linked:true,rev:messages.length+Number(!!plain.quickReplies)}:
     r.op==='list'?{chats:[group]}:r.op==='thread'?{messages}:{};
    setTimeout(()=>waReply(id,JSON.stringify(result)),0)
   }}
  },{jid,revision,labels});
  await page.goto(url);
  await page.evaluate(()=>deviceInsets(390,900,32,24,0));
  await page.locator('#chatRows .contact').first().tap();
  const buttons=page.locator('[data-wa-id=choice] .bubble .waQuickReplies > button');
  await buttons.nth(1).waitFor();
  const sends=()=>page.evaluate(()=>window.sends);
  for(const [width,dir] of [[390,'ltr'],[320,'rtl']]){
   await page.setViewportSize({width,height:900});
   await page.waitForFunction(w=>innerWidth===w,width);
   await page.evaluate(([w,d])=>{deviceInsets(w,900,32,24,0);document.getElementById('stage').dir=d},[width,dir]);
   assert.deepEqual(await buttons.allTextContents(),labels);
   assert(await buttons.evaluateAll(rows=>{
    const bubble=rows[0].closest('.bubble'),outer=bubble.getBoundingClientRect();
    let edge=bubble.querySelector('.stamp').getBoundingClientRect().bottom;
    return rows.every(row=>{
     const box=row.getBoundingClientRect(),icon=row.querySelector('svg')?.getBoundingClientRect();
     const valid=box.top>=edge-1&&box.bottom<=outer.bottom+1&&box.width>=outer.width*.87&&
      box.left>=outer.left-1&&box.right<=outer.right+1&&row.offsetHeight>=40&&row.scrollWidth<=row.clientWidth+1&&
      icon?.width>0&&icon.height>0&&!row.querySelector('b')&&getComputedStyle(row.querySelector('[dir],bdi')||row).direction==='rtl';
     edge=box.bottom;
     return valid
    })
   }),dir+' full-width reply rows with icons and literal labels below the stamp')
  }
  assert.deepEqual(await sends(),[]);
  // While selecting, a button tap must select the containing message.
  const holdPlain=()=>page.locator('[data-wa-id=plain] .bubble').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await holdPlain();
  const cancel=page.locator('#pickBar [data-act=cancel]');
  await cancel.waitFor();
  await buttons.first().tap();
  assert.equal(await page.locator('#history .picked').count(),2);
  await cancel.tap();
  assert.deepEqual(await sends(),[]);
  // Older linked messages can be text-only. Reload must target just the
  // selected item without sending its text or inventing local choices.
  await holdPlain();
  await page.locator('#pickBar [data-act=more]').tap();
  await page.locator('#pickBar [data-act=info]').tap();
  assert.deepEqual(await page.evaluate(()=>window.refreshes),[]);
  await page.locator('.selPane [data-wa-refresh]').tap();
  assert.deepEqual(await page.evaluate(()=>window.refreshes),[{op:'refreshButtons',jid,id:'plain'}]);
  assert.deepEqual(await sends(),[]);
  assert.equal(await page.locator('[data-wa-id=plain] .waQuickReplies').count(),0);
  await page.locator('#chatActions').waitFor({state:'hidden'});
  // A later replay adds choices even when the body and timestamp are unchanged.
  await page.evaluate(()=>window.replay());
  const recovered=page.locator('[data-wa-id=plain] .waQuickReplies > button');
  await recovered.nth(1).waitFor();
  assert.deepEqual(await recovered.allTextContents(),['Morning','Afternoon']);
  assert.deepEqual(await sends(),[]);
  await page.locator('#draft').fill('Keep my draft');
  await buttons.nth(1).tap();
  const expected={op:'quickReply',jid,id:'choice',offset:1,revision};
  assert.deepEqual(await sends(),[expected]);
  assert.deepEqual(await buttons.evaluateAll(rows=>rows.map(row=>row.disabled)),[true,true]);
  // Physical repeat taps, including a different choice, while the first request is in flight.
  for(const button of await buttons.all()){
   const box=await button.boundingBox();
   await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2)
  }
  assert.deepEqual(await sends(),[expected]);
  await page.evaluate(()=>window.finish('connection'));
  await buttons.first().tap();
  assert.deepEqual(await sends(),[expected,{...expected,offset:0}]);
  await page.evaluate(()=>window.finish());
  await page.locator('[data-wa-id=sent] .caption').waitFor();
  assert.equal(await page.locator('[data-wa-id=sent] .caption').textContent(),labels[0]);
  assert.equal(await page.locator('#draft').inputValue(),'Keep my draft');
  // Verify the Android scene supplies separate native actions for the rows.
  await page.evaluate(()=>sessionStorage.panelFixture='1');
  await page.setViewportSize({width:390,height:900});
  await page.reload();
  await page.evaluate(()=>deviceInsets(390,900,32,24,0));
  await page.locator('#chatRows .contact').first().evaluate(el=>el.click());
  await page.waitForFunction(()=>nativeChoices()?.length===2);
  const [first,last]=await page.evaluate(()=>nativeChoices());
  assert.deepEqual([first.label,last.label],labels);
  assert(first.hold&&last.hold&&first.id!==last.id&&first.b[1]+first.b[3]<=last.b[1]+1);
  await page.evaluate(id=>panelClient.action(id,'tap',0),last.id);
  await page.waitForFunction(()=>nativeChoices()?.length===0);
  await page.evaluate(id=>panelClient.action(id,'tap',0),first.id);
  assert.deepEqual(await sends(),[expected]);
  await page.evaluate(()=>window.finish('connection'));
  await page.waitForFunction(()=>nativeChoices()?.length===2);
  assert.deepEqual(errors,[]);
  console.log('Quick replies passed for stacked RTL labels, selection, reload, duplicate taps, retry, draft isolation and native hit targets')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1})
